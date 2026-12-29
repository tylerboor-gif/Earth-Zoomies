import assert from 'node:assert/strict'
import { test } from 'node:test'

import { PerformanceLog, bytesOf } from '../src/performance-log.js'

test('a late frame is kept with what the graphics card was given in it', () => {
  let now = 0
  const log = new PerformanceLog(() => now), card = { linkProgram() { now += 30 }, bufferData() { now += 5 } }
  log.watch(card)
  log.event('first drop')
  for (let i = 0; i < 60; i++) {
    now += 16
    log.frame(16, { mode: 'drop', height: 900, step: 3, draws: 200 })
  }
  assert.equal(log.late.length, 0)
  log.time('world', () => {
    card.linkProgram()
    card.bufferData(1, new Uint8Array(2 ** 21))
  })
  now += 100
  log.frame(135, { mode: 'drop', height: 800, step: 3, draws: 200 })
  const [late] = log.late
  assert.deepEqual([late.gap, late.links, late.linkMs, late.sentMB, late.world, late.height], [135, 1, 30, 2, 35, 800])
  const text = log.text({ browser: 'test' })
  assert.match(text, /first drop/)
  assert.match(text, /135\tdrop\t800/)
})

test('a pause is no late frame, and pictures count by their size', () => {
  const log = new PerformanceLog(() => 0)
  log.frame(9000, {})
  log.frame(0, {})
  assert.equal(log.late.length + log.seconds.length, 0)
  assert.equal(bytesOf([3, { width: 10, height: 10 }]), 400)
})
