import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { boxFronts, coarser, detailReach, fewerLeaves, scatterByDistance } from '../src/wonders/detail.js'
import { house } from '../src/wonders/town-kit.js'
import { leafTree } from '../src/wonders/flora.js'

const triangles = g => (g.index ? g.index.count : g.attributes.position.count) / 3

test('every place is drawn once, finely near by and plainly far off', () => {
  const group = new THREE.Group(), rows = Array.from({ length: 40 }, (_, i) => [i * 10, 0, 0, 1, 1, 1])
  const { meshes: [fine, plain], update } = scatterByDistance(group, [{ geometry: new THREE.SphereGeometry(1), within: 100, most: 6 }, { geometry: new THREE.BoxGeometry() }], new THREE.Material(), rows, { tints: ['#ff0000', '#0000ff'] })
  const where = mesh => Array.from({ length: mesh.count }, (_, i) => { const m = new THREE.Matrix4(), c = new THREE.Color(); mesh.getMatrixAt(i, m); mesh.getColorAt(i, c); return [Math.round(m.elements[12]), c.r > c.b] })
  for (const x of [0, 200, 395, -2000]) {
    update(new THREE.Vector3(x, 0, 0)); const near = where(fine), far = where(plain)
    assert.deepEqual([...near, ...far].map(p => p[0]).sort((a, b) => a - b), rows.map(r => r[0]))
    assert.ok(near.length <= 6 && near.every(([at]) => Math.abs(at - x) < 100))
    for (const [at, red] of [...near, ...far]) assert.equal(red, at % 20 === 0, 'each keeps its own colour')
  }
  // the nearest are served first when there is not room for all
  update(new THREE.Vector3(202, 0, 0)); assert.deepEqual(where(fine).map(p => p[0]).sort((a, b) => a - b), [180, 190, 200, 210, 220, 230])
})

test('balanced keeps fine shapes less far than high, and low less still', () => {
  assert.ok(detailReach('high') > detailReach('balanced') && detailReach('balanced') > detailReach('low'))
})

test('plain windows, trim, leaves and statues are lighter and fill the same space', () => {
  const same = (a, b, slack) => { a.computeBoundingBox(); b.computeBoundingBox(); for (const side of ['min', 'max']) assert.ok(a.boundingBox[side].distanceTo(b.boundingBox[side]) < slack) }
  const kit = house(3), dark = boxFronts(kit.dark), trim = boxFronts(kit.trim, 2.5)
  assert.equal(triangles(dark) * 6, triangles(kit.dark)); assert.ok(dark.attributes.cell); same(dark, kit.dark, .3)
  assert.ok(triangles(trim) < triangles(kit.trim) / 2); same(trim, kit.trim, .3)
  const { leaves } = leafTree(5, 'broad', 240), few = fewerLeaves(leaves, 3, 1.5); assert.equal(triangles(few), triangles(leaves) / 3); same(few, leaves, 2)
  const ball = new THREE.SphereGeometry(1, 120, 80), rough = coarser(ball, 20); assert.ok(triangles(rough) < triangles(ball) / 3); same(rough, ball, .1)
  // light falls on the outside of it, as before
  const p = rough.attributes.position, n = rough.attributes.normal; for (let i = 0; i < p.count; i++) assert.ok(p.getX(i) * n.getX(i) + p.getY(i) * n.getY(i) + p.getZ(i) * n.getZ(i) > .5)
})
