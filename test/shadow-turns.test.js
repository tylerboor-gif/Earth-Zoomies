import assert from 'node:assert/strict'
import test from 'node:test'
import { Cartesian4, Matrix4, PerspectiveFrustum } from 'cesium'
import { cornersOf, holds, LONGEST, ringsToDraw } from '../src/shadow-turns.js'

test('a still view draws at most two rings a frame and none grows too old', () => {
  let ages = [Infinity, Infinity, Infinity, Infinity], drawn = 0
  const oldest = [0, 0, 0, 0]
  for (let frame = 0; frame < 200; frame++) {
    const covers = ages.map(Number.isFinite), draw = ringsToDraw(ages, covers), count = draw.filter(Boolean).length
    if (frame === 0) assert.equal(count, 4)
    else {
      assert.ok(count <= 2, `frame ${frame} drew ${count}`)
      drawn += count
      draw.forEach((yes, ring) => { if (yes) oldest[ring] = Math.max(oldest[ring], ages[ring]) })
    }
    ages = ages.map((age, ring) => draw[ring] ? 1 : age + 1)
  }
  oldest.forEach((age, ring) => assert.ok(age <= LONGEST[ring] + 2, `ring ${ring} was ${age} frames old`))
  assert.ok(drawn / 199 < 1.6)
})

test('a ring that lost its part of the view is drawn at once', () => {
  assert.deepEqual(ringsToDraw([1, 1, 1, 1], [true, false, true, false]), [false, true, false, true])
})

test('the corners of a view fill its own picture and leave it when the view turns', () => {
  const frustum = new PerspectiveFrustum({ fov: 1, aspectRatio: 1.7, near: 1, far: 50 })
  const corners = cornersOf(frustum, 1, 50, Array.from({ length: 8 }, () => new Cartesian4()))
  for (const corner of corners) {
    const { x, y, w } = Matrix4.multiplyByVector(frustum.projectionMatrix, corner, new Cartesian4())
    assert.ok(Math.abs(Math.abs(x / w) - 1) < 1e-9 && Math.abs(Math.abs(y / w) - 1) < 1e-9)
  }
  // A box of 100 m around the eye, as a ring's matrix.
  const box = Matrix4.fromTranslation({ x: .5, y: .5, z: .5 })
  Matrix4.multiplyByUniformScale(box, 1 / 102, box)
  assert.ok(holds(box, corners))
  assert.ok(!holds(Matrix4.multiplyByTranslation(box, { x: 30, y: 0, z: 0 }, new Matrix4()), corners))
})
