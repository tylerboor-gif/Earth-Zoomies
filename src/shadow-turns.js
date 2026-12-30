import { Cartesian4, ClearCommand, Matrix4 } from 'cesium'

// Cesium draws all four rings of its shadow map again for every frame, and each tree and house in them.
// The sun stands still, so a ring stays right for as long as it covers what the player sees of it.
// Here the rings take turns: a few frames apart in turn, and at once when the view moves out of one.

// The most frames a ring may be shown for, from the nearest to the widest. Leaves sway, so near ones are redrawn soonest.
export const LONGEST = [2, 3, 4, 4]
// How much further than the view each ring reaches on every side, as a share of its width.
const SPARE = [.05, .06, .07, .07]
const CORNERS = [-1, 1].flatMap(x => [-1, 1].flatMap(y => [0, 1].map(end => ({ x, y, end }))))

/** Which rings to draw now. ages: frames since each was drawn. covers: whether it still holds its part of the view. */
export function ringsToDraw(ages, covers) {
  const draw = ages.map((age, ring) => !covers[ring] || age >= LONGEST[ring])
  // Two rings that are due together would make one slow frame after several quick ones.
  if (covers.every(Boolean)) {
    const due = draw.flatMap((yes, ring) => yes && ages[ring] < LONGEST[ring] + 2 ? [ring] : [])
    due.sort((a, b) => (ages[b] - LONGEST[b]) - (ages[a] - LONGEST[a]) || a - b)
    for (const ring of due.slice(2)) draw[ring] = false
  }
  return draw
}

/** The corners of one ring's part of the view, in eye space. */
export function cornersOf(frustum, near, far, out) {
  const { projectionMatrix } = frustum
  // Half the width and height of the view one metre away, and how far its middle lies off the axis.
  const wide = 1 / projectionMatrix[0], high = 1 / projectionMatrix[5]
  CORNERS.forEach(({ x, y, end }, i) => {
    const away = end ? far : near
    Cartesian4.fromElements((x + projectionMatrix[8]) * wide * away, (y + projectionMatrix[9]) * high * away, -away, 1, out[i])
  })
  return out
}

/** Whether all corners fall inside a ring's picture, where every coordinate runs from 0 to 1. */
export function holds(matrix, corners, scratch = new Cartesian4()) {
  return corners.every(corner => {
    const { x, y, z } = Matrix4.multiplyByVector(matrix, corner, scratch)
    return x >= 0 && x <= 1 && y >= 0 && y <= 1 && z >= -.002 && z <= 1.002
  })
}

function widen(frustum, spare) {
  const x = (frustum.right - frustum.left) * spare, y = (frustum.top - frustum.bottom) * spare
  frustum.left -= x
  frustum.right += x
  frustum.bottom -= y
  frustum.top += y
  frustum.far += (frustum.far - frustum.near) * spare
}

/**
 * Rounds to what the graphics card keeps. Cesium compares a list of numbers with what it sent last, and sends it
 * again for every single thing in view when they differ in digits that only JavaScript has.
 */
export function asSent(values) {
  for (let i = 0; i < 16 && values[i] !== undefined; i++) values[i] = Math.fround(values[i])
  return values
}

/** Makes a cascaded shadow map draw its rings in turns. Works on Cesium's own object, so it belongs to one version of Cesium. */
export function takeTurns(shadowMap) {
  const passes = shadowMap._passes
  if (passes?.length !== 4 || typeof shadowMap.updatePass !== 'function') return
  const { update } = shadowMap
  const rings = passes.map(pass => ({ world: new Matrix4(), drawn: -1, resting: false, list: pass.commandList }))
  // Cesium hands every caster to every ring that sees it. A resting ring drops them.
  const nobody = { length: 0, push() {} }
  const eye = new Matrix4(), corners = CORNERS.map(() => new Cartesian4()), splits = []
  const clear = new ClearCommand({ depth: 1 })
  let texture, last = -1

  shadowMap.update = function (frameState) {
    update.call(this, frameState)
    const now = frameState.frameNumber
    // After a pause, or in a new picture, nothing drawn before counts.
    if (this.outOfView || last < now - 1 || texture !== this._shadowMapTexture) for (const ring of rings) ring.drawn = -1
    last = now
    texture = this._shadowMapTexture
    if (this.outOfView) return
    const view = this._sceneCamera
    Cartesian4.pack(this._cascadeSplits[0], splits, 0)
    splits[4] = this._cascadeSplits[1].w
    const covers = rings.map((ring, i) => {
      if (ring.drawn < 0) return false
      Matrix4.multiply(ring.world, view.inverseViewMatrix, eye)
      return holds(eye, cornersOf(view.frustum, splits[i], splits[i + 1], corners))
    })
    const draw = ringsToDraw(rings.map(ring => ring.drawn < 0 ? Infinity : now - ring.drawn), covers)
    rings.forEach((ring, i) => {
      const pass = passes[i], { camera } = pass
      ring.resting = !draw[i]
      pass.commandList = ring.resting ? nobody : ring.list
      if (draw[i]) {
        widen(camera.frustum, SPARE[i])
        pass.cullingVolume = camera.frustum.computeCullingVolume(camera.positionWC, camera.directionWC, camera.upWC)
        Matrix4.clone(camera.getViewProjection(), ring.world)
        ring.drawn = now
      }
      const matrix = this._cascadeMatrices[i]
      Matrix4.multiply(ring.world, view.inverseViewMatrix, matrix)
      asSent(Matrix4.multiply(pass.textureOffsets, matrix, matrix))
    })
    for (const split of this._cascadeSplits) for (const axis of ['x', 'y', 'z', 'w']) split[axis] = Math.fround(split[axis])
    // Whatever throws a shadow into the spare rim has to be let in as well.
    const whole = this._shadowMapCamera
    widen(whole.frustum, .08)
    this._shadowMapCullingVolume = whole.frustum.computeCullingVolume(whole.positionWC, whole.directionWC, whole.upWC)
  }

  // Cesium wipes the whole picture before the first ring. Here each ring wipes only its own quarter.
  shadowMap.updatePass = function (context, i) {
    if (rings[i].resting) return
    const pass = passes[i]
    clear.framebuffer = pass.framebuffer
    clear.execute(context, { ...pass.passState, scissorTest: { enabled: true, rectangle: pass.passState.viewport } })
  }
}
