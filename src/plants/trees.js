import {
  BoundingSphere, Buffer, BufferUsage, Cartesian3, Cartesian4, ComponentDatatype, DepthFunction, DrawCommand, IndexDatatype, Pass, PrimitiveType,
  RenderState, Sampler, ShaderProgram, ShaderSource, Texture, TextureMagnificationFilter, TextureMinificationFilter, TextureWrap, VertexArray,
} from 'cesium'
import { cellOf, treeRuns } from '../live-ground/recipe.js'
import { LEAFY } from '../lidar/grid.js'
import { besideCar, parkedAround } from './beside-cars.js'
import { grownKind, KIND, measuredHeight, packTree, SPECIES, heightOf, kindOf } from './species.js'
import { meshShaders, pictureShaders } from './tree-shaders.js'

const BASE = `${import.meta.env?.BASE_URL ?? './'}world/plants/`
const FAR_CELL = 1024
const HEADROOM = 45
// Metres the camera may move before the trees around it are gathered again.
const STRIDE = 3
const LOCATIONS = { corner: 0, slant: 1, look: 2, tree: 3, stand: 4, up: 5, side: 6 }
// A tree near by is sent as the four numbers of its packed form and the height of the ground it stands on.
const NEAR_STRIDE = 12

/**
 * Every tree is a flat picture taken from all sides, except those that look big. `full` and `plain` say
 * from how many of its own heights away a tree gets its whole model or its lighter one, and the
 * furthest that may be in metres. Trees then thin out from `thin` on and end at `reach`.
 */
export const TREE_QUALITY = {
  low: { full: 0, fullMost: 0, plain: 3.5, plainMost: 45, thin: 550, reach: 3600, shadows: 0 },
  balanced: { full: 2.4, fullMost: 34, plain: 7.5, plainMost: 105, thin: 750, reach: 7000, shadows: 300 },
  phone: { full: 1.6, fullMost: 14, plain: 5, plainMost: 60, thin: 550, reach: 5000, shadows: 120 },
  high: { full: 3.4, fullMost: 58, plain: 13, plainMost: 210, thin: 1900, reach: 11000, shadows: 620 },
}

const picture = async (name, scale = 1) => {
  const response = await fetch(`${BASE}${name}`)
  if (!response.ok) throw new Error(`${name} returned HTTP ${response.status}`)
  const options = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }
  const image = await createImageBitmap(await response.blob(), options)
  if (scale === 1) return image
  const smaller = await createImageBitmap(image, { ...options, resizeWidth: image.width * scale, resizeHeight: image.height * scale, resizeQuality: 'high' })
  image.close()
  return smaller
}

/** The models and pictures of all kinds, made by tools/plants. They load once and every place shares them. */
export class TreeModels {
  load(quality) {
    const scale = quality === 'low' || quality === 'phone' ? .5 : 1
    return this.loading ??= Promise.all([fetch(`${BASE}trees.json`).then(response => response.json()), fetch(`${BASE}trees.bin`).then(response => response.arrayBuffer()),
      picture('sprays.webp', scale), picture('bark.webp', scale), picture('far-colour.webp', scale), picture('far-shape.webp', scale), picture('far-grain.webp', scale)])
      .then(files => { this.files = files }, error => {
        this.loading = undefined
        throw error
      })
  }

  upload(context) {
    if (this.kinds) return
    const [about, bytes, sprays, bark, colour, shape, grain] = this.files
    this.files = undefined
    const texture = (source, mips, wrapT = TextureWrap.CLAMP_TO_EDGE, wrapS = TextureWrap.CLAMP_TO_EDGE) => {
      const result = new Texture({ context, source, flipY: false, sampler: new Sampler({ wrapS, wrapT,
        minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR, maximumAnisotropy: mips }) })
      result.generateMipmap()
      source.close()
      return result
    }
    this.textures = { sprayMap: texture(sprays, 2), barkMap: texture(bark, 4, TextureWrap.REPEAT), farColour: texture(colour, 1), farShape: texture(shape, 1), farGrain: texture(grain, 1, TextureWrap.REPEAT, TextureWrap.REPEAT) }
    const mesh = ({ vertices: [at, size], indices: [from, count] }) => ({
      vertices: Buffer.createVertexBuffer({ context, typedArray: new Uint8Array(bytes, at, size), usage: BufferUsage.STATIC_DRAW }),
      indices: Buffer.createIndexBuffer({ context, typedArray: new Uint16Array(bytes, from, count), usage: BufferUsage.STATIC_DRAW, indexDatatype: IndexDatatype.UNSIGNED_SHORT }),
      count,
    })
    this.kinds = about.trees.map(({ full, plain }) => ({ full: mesh(full), plain: mesh(plain) }))
    this.reach = about.trees.map(({ reach }) => reach)
    this.corners = Buffer.createVertexBuffer({ context, typedArray: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), usage: BufferUsage.STATIC_DRAW })
    this.square = Buffer.createIndexBuffer({ context, typedArray: new Uint16Array([0, 1, 2, 0, 2, 3]), usage: BufferUsage.STATIC_DRAW, indexDatatype: IndexDatatype.UNSIGNED_SHORT })
    const program = ([vertexShaderSource, fragment], attributeLocations, ...defines) => ShaderProgram.fromCache({ context, attributeLocations,
      vertexShaderSource: new ShaderSource({ defines, sources: [vertexShaderSource] }),
      // Cesium only honours holes in a shadow for shaders with this define, and leaves need them.
      fragmentShaderSource: new ShaderSource({ defines: ['HAS_CLIPPING_PLANES', 'LOG_DEPTH_READ_ONLY', ...defines], sources: [fragment] }) })
    this.meshProgram = program(meshShaders, LOCATIONS)
    this.coverProgram = program(meshShaders, LOCATIONS, 'COVER')
    this.pictureProgram = program(pictureShaders, { corner: 0, tree: 1 })
    this.state = RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true, cull: { enabled: false } })
    // Models are drawn twice: first how near they are, in plain shade, then the light on what is nearest.
    this.lightState = RenderState.fromCache({ ...this.state, depthTest: { enabled: true, func: DepthFunction.LESS_OR_EQUAL }, depthMask: false, polygonOffset: { enabled: true, factor: -1, units: -4 } })
  }
}

/** Group trees by key in random order, so that any first part of a group is evenly spread. */
function shuffleInto(trees, keyOf) {
  const groups = new Map()
  for (let tree = 0; tree < trees.length / 4; tree++) {
    const key = keyOf(tree)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(tree)
  }
  const result = new Uint16Array(trees.length)
  let at = 0, seed = 1864
  for (const group of groups.values()) {
    for (let i = group.length - 1; i >= 0; i--) {
      seed = (seed * 16807) % 2147483647
      const pick = seed % (i + 1), tree = group[pick]
      group[pick] = group[i]
      for (let k = 0; k < 4; k++) result[at++] = trees[tree * 4 + k]
    }
  }
  return result
}

/** Models of one kind around the camera, in one buffer that is filled again as the player moves. */
class NearList {
  constructor(layer, kind, detail) {
    Object.assign(this, { layer, kind, detail, count: 0, room: 0, found: [] })
  }

  /** Send the trees that are in view. A model has thousands of corners, so none is drawn behind the player's back. */
  upload(context, visible, camera) {
    this.count = 0
    const { found } = this
    if (!found.length) return
    if (this.room < found.length) {
      this.release()
      this.room = Math.max(32, found.length * 2)
      this.data = new Uint16Array(this.room * NEAR_STRIDE / 2)
      this.stands = new Float32Array(this.data.buffer)
      this.buffer = Buffer.createVertexBuffer({ context, sizeInBytes: this.data.byteLength, usage: BufferUsage.DYNAMIC_DRAW })
      const mesh = this.layer.models.kinds[this.kind][this.detail]
      const { BYTE, SHORT, UNSIGNED_SHORT } = ComponentDatatype
      const corner = (index, componentsPerAttribute, componentDatatype, offsetInBytes) => ({ index, vertexBuffer: mesh.vertices, componentsPerAttribute, componentDatatype,
        normalize: true, offsetInBytes, strideInBytes: 24 })
      this.array = new VertexArray({ context, indexBuffer: mesh.indices, attributes: [corner(0, 4, SHORT, 0), corner(1, 4, BYTE, 8), corner(2, 2, UNSIGNED_SHORT, 12), corner(5, 3, BYTE, 16), corner(6, 3, BYTE, 20),
        { index: 3, vertexBuffer: this.buffer, componentsPerAttribute: 4, componentDatatype: UNSIGNED_SHORT, offsetInBytes: 0, strideInBytes: NEAR_STRIDE, instanceDivisor: 1 },
        { index: 4, vertexBuffer: this.buffer, componentsPerAttribute: 1, componentDatatype: ComponentDatatype.FLOAT, offsetInBytes: 8, strideInBytes: NEAR_STRIDE, instanceDivisor: 1 }] })
      const { layer } = this
      const { models } = layer, both = { owner: layer, primitiveType: PrimitiveType.TRIANGLES, modelMatrix: layer.scene.frame, vertexArray: this.array, count: mesh.count,
        pass: Pass.OPAQUE, cull: true, occlude: false, castShadows: false, boundingVolume: new BoundingSphere(),
        uniformMap: { ...layer.uniforms, u_whole: () => this.detail === 'full' ? 1 : 0 } }
      this.cover = new DrawCommand({ ...both, shaderProgram: models.coverProgram, renderState: models.state })
      this.command = new DrawCommand({ ...both, shaderProgram: models.meshProgram, renderState: models.lightState })
    }
    for (const { packed, stand, sphere, east, north, middle, nearest, furthest, cell } of found) {
      const away = Math.hypot(east - camera.x, north - camera.y, middle - camera.z)
      const grown = this.layer.grown(cell)
      if (grown === 1 && away < nearest || away > furthest || !visible(sphere)) continue
      const at = this.count++ * NEAR_STRIDE / 2
      this.data.set(packed, at)
      if (grown < 1) this.data[at + 2] = packed[2] & ~1023 | Math.max(1, (packed[2] & 1023) * grown)
      this.stands[at / 2 + 2] = stand
    }
    if (!this.count) return
    this.buffer.copyFromArrayView(this.data.subarray(0, this.count * NEAR_STRIDE / 2))
    this.command.instanceCount = this.cover.instanceCount = this.count
  }

  release() {
    // The mesh belongs to every place, so only what is this list's own goes.
    this.array?._vao?.destroy?.()
    this.buffer?.destroy()
  }
}

/** All trees and shrubs of one place. */
export class TreeLayer {
  constructor(scene) {
    this.scene = scene
    this.models = scene.models
    this.lists = SPECIES.flatMap((_, kind) => ['full', 'plain'].map(detail => new NearList(this, kind, detail)))
    this.gathered = new Cartesian3(NaN, NaN, NaN)
    this.trees = scene.trees
    this.blocks = this.sort()
    this.added = []
    // Shrubs beside the homes around the player.
    this.beds = []
  }

  /** Trees arrive sorted by cell, so each cell is one run of the shared buffer. */
  sort() {
    const { scene } = this, { width, height, treeCell } = scene.place
    const near = this.runs(this.trees, treeCell, scene.treeRuns)
    // Distant forest draws in blocks of a kilometre, to keep the number of draw calls low.
    this.farTrees = scene.farTrees ?? shuffleInto(this.trees, tree => cellOf(this.trees, tree, width, height, FAR_CELL))
    const blocks = this.runs(this.farTrees, FAR_CELL, scene.farRuns)
    for (const block of blocks) {
      block.far = true
      block.cells = near.filter(({ west, south }) => west >= block.west && west < block.west + FAR_CELL && south >= block.south && south < block.south + FAR_CELL)
    }
    scene.trees = scene.farTrees = undefined
    return blocks
  }

  runs(trees, size, counted) {
    const { scene } = this, { width, height } = scene.place, columns = width / size
    const list = counted ?? treeRuns(trees, width, height, size), cells = []
    for (let i = 0; i < list.length; i += 4) {
      const [cell, start, count] = list.subarray(i, i + 4)
      const west = cell % columns * size - width / 2, south = height / 2 - (Math.floor(cell / columns) + 1) * size
      cells.push({ start, count, west, south, size, ...scene.bounds(west, south, size, size, HEADROOM) })
    }
    return cells
  }

  build(context, uniforms) {
    const { models, scene } = this
    models.upload(context)
    this.context = context
    const limits = new Cartesian4()
    this.uniforms = { ...uniforms, u_reach: () => models.reach,
      u_limits: () => {
        const { full, fullMost, plain, plainMost } = scene.quality.trees
        return Cartesian4.fromElements(full, fullMost, plain, plainMost, limits)
      },
      ...Object.fromEntries(Object.entries(models.textures).map(([name, value]) => [`u_${name}`, () => value])) }
    // Open sea and desert can have no trees at all, but a buffer cannot be empty.
    const upload = typedArray => scene.sent.vertices(typedArray.length ? typedArray : new Uint16Array(4))
    this.nearBuffer = upload(this.trees)
    this.farBuffer = upload(this.farTrees)
    if (this.waiting) this.measure(this.waiting)
  }

  commandOf(cell, buffer) {
    if (cell.command) return cell.command
    const { models } = this
    cell.array = new VertexArray({ context: this.context, indexBuffer: models.square, attributes: [
      { index: 0, vertexBuffer: models.corners, componentsPerAttribute: 2, componentDatatype: ComponentDatatype.FLOAT, offsetInBytes: 0, strideInBytes: 8 },
      { index: 1, vertexBuffer: buffer, componentsPerAttribute: 4, componentDatatype: ComponentDatatype.UNSIGNED_SHORT, offsetInBytes: cell.start * 8, strideInBytes: 8, instanceDivisor: 1 }] })
    return cell.command = new DrawCommand({ owner: this, primitiveType: PrimitiveType.TRIANGLES, modelMatrix: this.scene.frame, vertexArray: cell.array, count: 6,
      shaderProgram: models.pictureProgram, renderState: models.state, pass: Pass.OPAQUE, cull: true, occlude: false, boundingVolume: cell.sphere,
      uniformMap: { ...this.uniforms, u_share: () => cell.share, u_grown: () => this.grown(cell) } })
  }

  /** Trees that a laser scan adds under the player's eyes grow up within two seconds, and never pop up. */
  grown({ born }) {
    if (born === undefined) return 1
    const t = Math.min(1, (performance.now() - born) / 2000)
    return Math.max(.05, t * t * (3 - 2 * t))
  }

  collect(cell, visible, found) {
    const { thin, reach } = this.scene.quality.trees, distance = this.scene.distance(cell)
    if (distance > reach || !visible(cell.sphere)) return
    if (cell.far && distance < thin * .5) {
      for (const part of cell.cells) this.collect(part, visible, found)
      return
    }
    cell.away = distance
    found.push(cell)
  }

  update({ commandList, camera, context }, visible) {
    const { scene } = this, { quality: { trees: quality } } = scene
    if (scene.place.far) return
    const found = []
    for (const block of this.blocks) this.collect(block, visible, found)
    for (const cell of this.added.concat(this.beds)) this.collect(cell, visible, found)
    // Nearest first, so that crowns in front spare the graphics card the ones behind.
    found.sort((a, b) => a.away - b.away)
    this.gather(quality)
    const { rehearsing } = scene.daylight
    if (rehearsing) this.rehearse(camera)
    for (const list of this.lists) list.upload(context, visible, scene.camera)
    const near = this.lists.filter(list => list.count)
    for (const { cover } of near) {
      Cartesian3.clone(camera.positionWC, cover.boundingVolume.center)
      cover.boundingVolume.radius = quality.plainMost + HEADROOM
      commandList.push(cover)
    }
    for (const cell of found) {
      const command = this.commandOf(cell, cell.buffer ?? (cell.far ? this.farBuffer : this.nearBuffer))
      // Far away, fewer but slightly wider trees cover the ground just as well.
      cell.share = cell.away <= quality.thin ? 1 : Math.max(.22, quality.thin / cell.away)
      command.instanceCount = Math.max(1, Math.round(cell.count * cell.share))
      command.castShadows = cell.away < quality.shadows
      commandList.push(command)
    }
    for (const { command } of near) commandList.push(command)
    if (rehearsing) commandList.push(this.trial(camera))
  }

  /** Behind the title screen: one tree of each kind right here, so that their shaders are drawn also in a city without any. */
  rehearse({ positionWC }) {
    const { x, y, z } = this.scene.camera
    for (const { found } of this.lists) {
      found.push({ cell: {}, packed: new Uint16Array(4), stand: z, sphere: new BoundingSphere(positionWC, 1000), east: x, north: y, middle: z, nearest: 0, furthest: Infinity })
    }
    // The next look around forgets them again.
    this.gathered.x = NaN
  }

  /** And one far tree that throws a shadow. */
  trial({ positionWC }) {
    this.trialCell ??= { start: 0, share: 1 }
    const command = this.trialCell.trial ??= Object.assign(DrawCommand.shallowClone(this.commandOf(this.trialCell, this.nearBuffer)),
      { castShadows: true, instanceCount: 1, boundingVolume: new BoundingSphere(new Cartesian3(), 1000) })
    Cartesian3.clone(positionWC, command.boundingVolume.center)
    return command
  }

  /** Find the trees near enough for a model. The shader draws the same line, tree by tree. */
  gather({ full, fullMost, plain, plainMost }) {
    const { scene } = this, { camera } = scene
    if (Cartesian3.distance(camera, this.gathered) < STRIDE && this.gatheredFor === plainMost) return
    Cartesian3.clone(camera, this.gathered)
    this.gatheredFor = plainMost
    for (const list of this.lists) list.found.length = 0
    const { width, height } = scene.place, lists = this.lists
    let crowns = 0
    const scan = (cell, trees) => {
      if (scene.distance(cell) > plainMost + STRIDE) return
      for (let i = cell.start * 4, end = i + cell.count * 4; i < end; i += 4) {
        const size = heightOf(trees[i + 2]), limit = Math.min(size * plain, plainMost) + STRIDE + 1
        const east = (trees[i] / 65535 - .5) * width - camera.x, north = (.5 - trees[i + 1] / 65535) * height - camera.y
        const flat = east * east + north * north
        if (flat > limit * limit) continue
        const x = east + camera.x, y = north + camera.y, stand = scene.heights.at(x, y), middle = stand + size * .5
        const up = middle - camera.z, away = Math.sqrt(flat + up * up)
        if (away > limit) continue
        // How many crowns lie over the camera, for eyes that get used to the dark.
        const wide = size * SPECIES[kindOf(trees[i + 3])].spread * .5
        if (flat < 400 && stand + size > camera.z + 4) crowns += wide * wide / 400
        const kind = kindOf(trees[i + 3]), whole = Math.min(size * full, fullMost)
        const tree = { cell, packed: trees.slice(i, i + 4), stand, east: x, north: y, middle, sphere: new BoundingSphere(scene.world(x, y, middle), size * this.models.reach[kind] * 1.7 + 1) }
        // Each tree has its own line between .84 and 1 of the limit, which the shader draws exactly.
        if (away < whole + STRIDE + 1) lists[kind * 2].found.push({ ...tree, nearest: 0, furthest: whole + .5 })
        if (away > whole * .82 - STRIDE - 1) lists[kind * 2 + 1].found.push({ ...tree, nearest: whole * .83 - .5, furthest: Math.min(size * plain, plainMost) + .5 })
      }
    }
    for (const block of this.blocks) if (scene.distance(block) < plainMost + STRIDE) for (const cell of block.cells) scan(cell, this.trees)
    for (const cell of this.added.concat(this.beds)) scan(cell, cell.trees)
    this.canopy = crowns
  }

  /**
   * Correct the trees by a laser scan of the neighbourhood, see src/lidar. The photograph has said where a
   * tree still stands, and the scan says how tall it is, and finds the crowns that hide in closed woods.
   */
  measure(grid) {
    const { scene } = this, { place } = scene
    if (!this.nearBuffer) {
      this.waiting = grid
      return
    }
    this.waiting = undefined
    if (!grid || grid.lat < place.south || grid.lat > place.north || grid.lon < place.west || grid.lon > place.east) return
    const middleEast = ((grid.lon - place.west) / (place.east - place.west) - .5) * place.width
    const middleNorth = ((grid.lat - place.south) / (place.north - place.south) - .5) * place.height
    const { size, reach, height, marks } = grid
    const taken = new Uint8Array(size * size)
    const crownAt = (x, y, radius, any) => {
      let best = 0
      for (let j = -radius; j <= radius; j++) for (let i = -radius; i <= radius; i++) {
        const u = x + i, v = y + j
        if (i * i + j * j > radius * radius + 1 || u < 0 || v < 0 || u >= size || v >= size || !any && !(marks[v * size + u] & LEAFY)) continue
        best = Math.max(best, height[v * size + u])
      }
      return best / 10
    }
    // Where the scan has a hole, everything is zero for many metres around.
    const scanned = (x, y) => {
      for (let v = Math.max(0, y - 9); v <= Math.min(size - 1, y + 9); v += 3) for (let u = Math.max(0, x - 9); u <= Math.min(size - 1, x + 9); u += 3) if (height[v * size + u] || marks[v * size + u]) return true
      return false
    }
    const square = { west: middleEast - reach, south: middleNorth - reach, size: reach * 2 }
    const touches = ({ west, south, size: wide }) => west < square.west + square.size && west + wide > square.west && south < square.south + square.size && south + wide > square.south
    const correct = (cell, trees, buffer, marking) => {
      if (!touches(cell)) return
      for (let i = cell.start * 4, end = i + cell.count * 4; i < end; i += 4) {
        const x = Math.floor((trees[i] / 65535 - .5) * place.width - square.west), y = Math.floor((.5 - trees[i + 1] / 65535) * place.height - square.south)
        if (x < 0 || y < 0 || x >= size || y >= size) continue
        const top = crownAt(x, y, 3)
        if (marking) {
          const clear = Math.round(Math.max(3, Math.min(7, top * .36)))
          for (let v = Math.max(0, y - clear); v <= Math.min(size - 1, y + clear); v++) for (let u = Math.max(0, x - clear); u <= Math.min(size - 1, x + clear); u++) taken[v * size + u] = 1
        }
        if (top <= 2.5 && !scanned(x, y)) continue
        if (top > 2.5) trees[i + 3] = trees[i + 3] & ~(15 << 5) | grownKind(kindOf(trees[i + 3]), top) << 5
        trees[i + 2] = trees[i + 2] & ~1023 | Math.min(1023, Math.round(measuredHeight((trees[i + 2] & 1023) / 10, top, grid.year, top > 2.5 ? 0 : crownAt(x, y, 3, true)) * 10))
      }
      buffer.copyFromArrayView(trees.subarray(cell.start * 4, (cell.start + cell.count) * 4), cell.start * 8)
    }
    for (const block of this.blocks) {
      if (!touches(block)) continue
      correct(block, this.farTrees, this.farBuffer, false)
      for (const cell of block.cells) correct(cell, this.trees, this.nearBuffer, true)
    }
    this.addFrom(grid, taken, square)
    this.gathered.x = NaN
  }

  /** Crowns that the scan shows and nobody planted yet. They take the kind of the nearest planted trees. */
  addFrom({ size, height, marks }, taken, square) {
    const { place } = this.scene, tops = []
    for (let y = 3; y < size - 3; y++) for (let x = 3; x < size - 3; x++) {
      const at = y * size + x, top = height[at]
      if (top < 45 || taken[at] || !(marks[at] & LEAFY)) continue
      const radius = top > 160 ? 3 : 2
      let highest = true, leafy = 0
      for (let j = -radius; j <= radius && highest; j++) for (let i = -radius; i <= radius; i++) {
        const other = at + j * size + i
        if (height[other] > top || height[other] === top && other < at) { highest = false; break }
        if (marks[other] & LEAFY) leafy++
      }
      if (highest && leafy > 5) tops.push([x, y, top])
    }
    // The tallest first, and none in the crown of another.
    tops.sort((a, b) => b[2] - a[2])
    const known = this.kindsAround(square), packed = []
    for (const [x, y, top] of tops) {
      if (taken[y * size + x]) continue
      const clear = Math.round(Math.max(3, Math.min(6, top * .032)))
      for (let j = -clear; j <= clear; j++) for (let i = -clear; i <= clear; i++) taken[Math.max(0, Math.min(size - 1, y + j)) * size + Math.max(0, Math.min(size - 1, x + i))] = 1
      const like = known(x, y)
      if (!like) continue
      const seed = (Math.imul(x * 7919 + y, 2654435761) >>> 0) / 4294967296
      const u = (square.west + x + .5) / place.width + .5, v = .5 - (square.south + y + .5) / place.height
      const tree = packTree(Math.round(u * 65535), Math.round(v * 65535), { height: top / 10, kind: grownKind(kindOf(like[3]), top / 10), seed, sun: (like[3] & 31) / 31 })
      tree[2] = tree[2] & 1023 | like[2] & ~1023
      packed.push(...tree)
    }
    this.dropAdded()
    if (!packed.length) return
    const trees = new Uint16Array(packed)
    this.added = [{ born: performance.now(), start: 0, count: trees.length / 4, west: square.west, south: square.south, size: square.size, trees,
      buffer: Buffer.createVertexBuffer({ context: this.context, typedArray: trees, usage: BufferUsage.STATIC_DRAW }),
      ...this.scene.bounds(square.west, square.south, square.size, square.size, HEADROOM) }]
  }

  /** Looks up a planted tree of tree height in the same corner of the neighbourhood. */
  kindsAround(square) {
    const { place } = this.scene, wide = 33, parts = Math.ceil(square.size / wide), bins = Array.from({ length: parts * parts }, () => [])
    for (const block of this.blocks) for (const cell of block.cells) {
      if (cell.west > square.west + square.size || cell.west + cell.size < square.west || cell.south > square.south + square.size || cell.south + cell.size < square.south) continue
      for (let i = cell.start * 4, end = i + cell.count * 4; i < end; i += 4) {
        const x = Math.floor(((this.trees[i] / 65535 - .5) * place.width - square.west) / wide), y = Math.floor(((.5 - this.trees[i + 1] / 65535) * place.height - square.south) / wide)
        if (x >= 0 && y >= 0 && x < parts && y < parts && !SPECIES[kindOf(this.trees[i + 3])].low) bins[y * parts + x].push(i)
      }
    }
    return (x, y) => {
      const cx = Math.floor(x / wide), cy = Math.floor(y / wide)
      for (let ring = 0; ring < 5; ring++) {
        const near = []
        for (let j = -ring; j <= ring; j++) for (let i = -ring; i <= ring; i++) {
          if (Math.max(Math.abs(i), Math.abs(j)) === ring && cx + i >= 0 && cy + j >= 0 && cx + i < parts && cy + j < parts) near.push(...bins[(cy + j) * parts + cx + i])
        }
        if (near.length) return this.trees.subarray(near[(x * 31 + y * 17) % near.length], near[(x * 31 + y * 17) % near.length] + 4)
      }
      return undefined
    }
  }

  /** Plants shrubs where people have them. shrubs: { east, north, height, seed } in metres from the middle of the place. */
  setBeds(shrubs) {
    if (!this.nearBuffer) return false
    const { place } = this.scene, packed = []
    let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity
    for (const { east: x, north: y, height, seed } of shrubs) {
      const u = x / place.width + .5, v = .5 - y / place.height
      if (u <= 0 || v <= 0 || u >= 1 || v >= 1) continue
      packed.push(...packTree(Math.round(u * 65535), Math.round(v * 65535), { height, kind: KIND.shrub, seed, sun: 1, light: .15 + seed * 5 % 1 * .5, warm: .2 + seed * 11 % 1 * .5 }))
      west = Math.min(west, x)
      east = Math.max(east, x)
      south = Math.min(south, y)
      north = Math.max(north, y)
    }
    this.beds = this.dropCells(this.beds)
    this.gathered.x = NaN
    if (!packed.length) return true
    const trees = new Uint16Array(packed), size = Math.max(east - west, north - south) + 4
    this.beds = [{ start: 0, count: trees.length / 4, west: west - 2, south: south - 2, size, trees,
      buffer: Buffer.createVertexBuffer({ context: this.context, typedArray: trees, usage: BufferUsage.STATIC_DRAW }), ...this.scene.bounds(west - 2, south - 2, size, size, HEADROOM) }]
    return true
  }

  /** Moves trunks out of the cars of one street tile. toPlace turns metres of the tile into metres of the place. */
  clearCars(cars, toPlace, [west, south, east, north]) {
    if (!this.nearBuffer) return false
    const { width, height } = this.scene.place, carAt = parkedAround(cars, toPlace)
    const clear = (cell, trees, buffer) => {
      if (cell.west > east || cell.west + cell.size < west || cell.south > north || cell.south + cell.size < south) return
      let first = Infinity, last = -1
      for (let i = cell.start * 4, end = i + cell.count * 4; i < end; i += 4) {
        const spot = besideCar(carAt, (trees[i] / 65535 - .5) * width, (.5 - trees[i + 1] / 65535) * height)
        if (spot === undefined) continue
        if (spot) {
          trees[i] = Math.round((spot[0] / width + .5) * 65535)
          trees[i + 1] = Math.round((.5 - spot[1] / height) * 65535)
        } else trees[i + 2] &= ~1023
        first = Math.min(first, i)
        last = i + 4
      }
      if (last > 0) buffer.copyFromArrayView(trees.subarray(first, last), first * 2)
    }
    for (const block of this.blocks) {
      clear(block, this.farTrees, this.farBuffer)
      for (const cell of block.cells) clear(cell, this.trees, this.nearBuffer)
    }
    for (const cell of this.added) clear(cell, cell.trees, cell.buffer)
    this.gathered.x = NaN
    return true
  }

  dropCells(cells) {
    for (const { array, buffer } of cells) {
      array?._vao?.destroy?.()
      buffer.destroy()
    }
    return []
  }

  dropAdded() {
    this.added = this.dropCells(this.added)
  }

  isDestroyed() {
    return false
  }

  destroy() {
    for (const list of this.lists) list.release()
    this.dropAdded()
    this.beds = this.dropCells(this.beds)
    for (const block of this.blocks) for (const { array } of [block, ...block.cells]) array?._vao?.destroy?.()
    this.trialCell?.array?._vao?.destroy?.()
    this.nearBuffer?.destroy()
    this.farBuffer?.destroy()
    this.blocks = []
  }
}

