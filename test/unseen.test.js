import test from 'node:test'
import assert from 'node:assert/strict'
import { cornerError } from '../src/city/layer.js'
import { holds, steadyGlobe } from '../src/steady-shaders.js'
import { outOfView, scatter, squareSpans } from '../src/plants/ground-plants.js'
import { Realm } from '../src/wonders/realm.js'

test('depth from the corners is used only where it is good enough', () => {
  assert.ok(cornerError(20, 400) < .2)
  assert.ok(cornerError(400, 100) > 1.5)
  assert.equal(cornerError(20, 0), Infinity)
})

test('a tile of the globe is left out only when it lies wholly in the hole', () => {
  const hole = { west: 0, south: 0, east: 10, north: 10 }
  assert.ok(holds(hole, { west: 1, south: 1, east: 9, north: 9 }))
  assert.ok(!holds(hole, { west: 1, south: 1, east: 11, north: 9 }))
})

test('squares hold all the plants, each its own', () => {
  const { seeds, starts } = scatter(500, 4)
  assert.equal(seeds.length, 2000)
  assert.equal(starts.at(-1), 500)
  for (let square = 0; square < 16; square++) for (let i = starts[square]; i < starts[square + 1]; i++) {
    assert.equal(Math.floor(seeds[i * 4 + 1] * 4) * 4 + Math.floor(seeds[i * 4] * 4), square)
  }
})

test('no plant in view is left out with its square', () => {
  const ring = { squares: 4, patch: 40, reach: 20 }
  for (let turn = 0; turn < 6.3; turn += .4) for (const camera of [{ x: 3, y: 7 }, { x: -1234.5, y: 998.7 }]) {
    const view = { aside: [Math.cos(turn) * 1.2, -Math.sin(turn) * 1.2], ahead: [Math.sin(turn), Math.cos(turn)] }
    const drawn = Array.from({ length: 16 }, (_, square) => squareSpans(square, ring, camera).some(span => !outOfView(span, view)))
    for (let i = 0; i < 400; i++) {
      const seed = [Math.random(), Math.random()], [x, y] = ['x', 'y'].map((axis, n) => {
        const at = seed[n] - camera[axis] / ring.patch
        return (at - Math.floor(at) - .5) * ring.patch
      })
      const w = x * view.ahead[0] + y * view.ahead[1], across = x * view.aside[0] + y * view.aside[1]
      if (Math.hypot(x, y) < ring.reach && w > 0 && Math.abs(across) < w) {
        assert.ok(drawn[Math.floor(seed[1] * 4) * 4 + Math.floor(seed[0] * 4)], `a plant ${x.toFixed(1)}, ${y.toFixed(1)}`)
      }
    }
  }
})

test('a wonder can be built bit by bit, at once, or not at all', () => {
  const done = []
  class Small extends Realm {
    * build(container, name) {
      this.container = container
      done.push(`${name} 1`)
      yield
      done.push(`${name} 2`)
    }
    * warmUp() { yield; done.push('warm') }
    dispose() { done.push('gone') }
  }
  const shown = [], container = { append: canvas => shown.push(canvas) }
  assert.ok(new Small(container, 'at once').built)
  assert.deepEqual(done.splice(0), ['at once 1', 'at once 2'])

  const later = new Small(container, 'later', true)
  assert.deepEqual(done, [])
  let steps = 0
  while (!later.advance()) steps++
  assert.ok(steps > 1)
  assert.deepEqual(done.splice(0), ['later 1', 'later 2', 'warm'])
  assert.equal(shown.length, 0, 'nothing shows before the player comes in')
  later.open()
  assert.equal(shown.length, 1)

  const early = new Small(container, 'early', true)
  early.advance()
  early.open()
  assert.deepEqual(done.splice(0), ['early 1', 'early 2'], 'a player who is quicker still gets a whole wonder')
  early.discard()
  assert.deepEqual(done, ['gone'])
})

test('ground that is still on its way is drawn even under a hole, or its neighbours stop the game', () => {
  const provider = { _uniformMaps: [], _tilesToRenderByTextureCount: [[]], showTileThisFrame(tile) { this._tilesToRenderByTextureCount[0].push(tile) } }
  const steady = steadyGlobe({ _surfaceShaderSet: { getShaderProgram() {} }, _surface: { _tileProvider: provider } })
  steady.cleared = () => [{ west: 0, south: 0, east: 10, north: 10 }]
  const rectangle = { west: 1, south: 1, east: 2, north: 2 }
  const loaded = { rectangle, data: { vertexArray: {} } }, coming = { rectangle, data: {} }, outside = { rectangle: { ...rectangle, east: 12 }, data: { vertexArray: {} } }
  for (const tile of [loaded, coming, outside]) provider.showTileThisFrame(tile, {})
  assert.deepEqual(provider._tilesToRenderByTextureCount[0], [coming, outside])
})
