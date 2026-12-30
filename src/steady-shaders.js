import { Cartesian4, ShadowMapShader, TerrainQuantization } from 'cesium'

// A shader that is drawn for the first time stops the game until the graphics card has it ready, a third of a
// second for a big one. Cesium writes another shader for the ground whenever a tile has one more picture on it,
// a picture with its own brightness, or a little haze, so a fall met a dozen new ones on the way down. Here all
// tiles share one shader with room for every picture, and what differs is only numbers.

// Rooms for pictures on one tile. Two sizes, so that common tiles need not carry the empty rooms of rare ones.
// An iPhone, and Safari on a Mac, let a shader read 16 textures. The ground needs one for shadows and three for holes.
export const ROOMS = [8, 12]
// Haze is worked out for every tile below this height. It comes to nothing close by.
const HAZE_BELOW = 50000

const NOTHING = new Cartesian4()

export function roomsFor(pictures) {
  return ROOMS.find(room => pictures <= room) ?? pictures
}

/** Fills the rooms that a tile does not use with a picture nobody sees. */
export function fillRooms(properties, from, to, blank) {
  for (let i = from; i < to; i++) {
    properties.dayTextures[i] = blank
    properties.dayTextureTranslationAndScale[i] = NOTHING
    properties.dayTextureTexCoordsRectangle[i] = NOTHING
    properties.dayTextureUseWebMercatorT[i] = false
    for (const name of ['Alpha', 'NightAlpha', 'DayAlpha', 'Brightness', 'Contrast', 'Hue', 'Saturation', 'OneOverGamma', 'Split']) properties[`dayTexture${name}`][i] = 0
    properties.dayTextureCutoutRectangles[i] ??= new Cartesian4()
    properties.colorsToAlpha[i] ??= new Cartesian4()
  }
}

const DOOR = /(vec4 sampleAndBlend\([^)]*\)\s*\{)/

/** An empty room is never read. */
export function skipEmpty(source) {
  return source.replace(DOOR, '$1\n    if (textureAlpha <= 0.0) return previousColor;\n')
}

/**
 * Cesium throws a shader away with the last thing that wore it, and a drop to a new place throws away everything.
 * Kept instead, it is there at once when the next place asks for the same one. There are about a hundred in all.
 */
export function keepShaders({ shaderCache }) {
  shaderCache.destroyReleasedShaderPrograms = () => {}
}

/** True when all of `inner` lies in `outer`. Both are Cesium rectangles. */
export const holds = (outer, inner) => inner.west > outer.west && inner.south > outer.south && inner.east < outer.east && inner.north < outer.north

/** The same tile, but with its heights said to be packed the other way. */
function repacked(tile) {
  const { encoding } = tile.renderedMesh, { NONE, BITS12 } = TerrainQuantization
  const quantization = { value: encoding.quantization === NONE ? BITS12 : NONE }
  return Object.create(tile, { renderedMesh: { value: { encoding: Object.create(encoding, { quantization }) } }, surfaceShader: { value: undefined, writable: true } })
}

/**
 * Works on Cesium's own objects, so it belongs to one version of Cesium. Two differences are left, how heights are
 * packed and whether the ground has holes for prepared places. For a drawing that nobody sees, set `turn` to 1, 2
 * and 3 in the returned object, and every tile wears the other shaders.
 */
export function steadyGlobe(globe) {
  const set = globe._surfaceShaderSet, provider = globe._surface?._tileProvider
  const steady = { turn: 0, cleared: () => [] }
  if (typeof set?.getShaderProgram !== 'function' || !provider?._uniformMaps) return steady
  // Cesium draws a tile under a hole in the globe like any other, and throws every pixel of it away at the end. That
  // was a quarter of the work on a street. It still loads them, for the heights and for when the hole closes.
  const { showTileThisFrame } = provider
  provider.showTileThisFrame = function (tile, frameState) {
    showTileThisFrame.call(this, tile, frameState)
    // Ground still on its way gets a stand-in shape, which Cesium finishes only while it draws the tile. The
    // neighbours borrow its edges and stop the game when it is missing.
    if (!tile.data.vertexArray) return
    if (!steady.cleared().some(hole => holds(hole, tile.rectangle))) return
    const sets = this._tilesToRenderByTextureCount
    for (const tiles of sets) if (tiles?.at(-1) === tile) tiles.pop()
  }
  const { getShaderProgram } = set
  let patched
  set.getShaderProgram = function (options) {
    const base = this.baseFragmentShaderSource
    if (base !== patched) {
      base.sources = base.sources.map(source => typeof source === 'string' ? skipEmpty(source) : source)
      patched = base
    }
    const { frameState } = options, properties = provider._uniformMaps[provider._usedDrawCommands - 1].properties
    const rooms = roomsFor(options.numberOfDayTextures)
    fillRooms(properties, options.numberOfDayTextures, rooms, frameState.context.defaultTexture)
    options.numberOfDayTextures = rooms
    options.applyAlpha = options.applyBrightness = options.applyContrast = options.applySaturation = options.applyGamma = true
    if (frameState.fog.enabled && frameState.fog.renderable && frameState.camera.positionCartographic.height < HAZE_BELOW) options.enableFog = true
    const { surfaceTile } = options
    if (steady.turn & 1) options.enableClippingPolygons = false
    if (steady.turn & 2) options.surfaceTile = repacked(surfaceTile)
    const program = getShaderProgram.call(this, options)
    options.surfaceTile = surfaceTile
    return program
  }
  return steady
}

/**
 * Some ground comes with the lean of each corner and some without, and shadows were written once more for each. The
 * globe only catches shadows and never throws one, so the lean changes nothing that shows.
 */
export function steadyShadows(shaders = ShadowMapShader) {
  for (const [name, terrain] of [['getShadowReceiveShaderKeyword', 2], ['createShadowReceiveVertexShader', 1], ['createShadowReceiveFragmentShader', 3]]) {
    const original = shaders[name]
    shaders[name] = function (...values) {
      if (values[terrain]) values[terrain + 1] = false
      return original.apply(this, values)
    }
  }
}
