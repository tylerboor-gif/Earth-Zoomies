import test from 'node:test'
import assert from 'node:assert/strict'
import { Turns } from '../src/turns.js'

test('background work waits for the streets, then goes one at a time by rank', async () => {
  let time = 0
  const turns = new Turns(() => time), order = []
  turns.clear = false
  const work = (rank, name) => turns.take(rank).then(release => { order.push(name); return release })
  const scan = work(2, 'scan'), yards = work(1, 'yards')
  turns.next()
  await Promise.resolve()
  assert.deepEqual(order, [])
  assert.equal(turns.idle, false)
  turns.clear = true
  turns.next()
  const release = await yards
  assert.deepEqual(order, ['yards'])
  release()
  release()
  ;(await scan)()
  assert.deepEqual(order, ['yards', 'scan'])
  assert.equal(turns.idle, true)
})

test('streets that never come hold nobody up for long', async () => {
  let time = 0
  const turns = new Turns(() => time)
  turns.clear = false
  const turn = turns.take(1)
  time = 9000
  turns.next()
  assert.equal(typeof await turn, 'function')
})
