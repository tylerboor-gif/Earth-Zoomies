import assert from 'node:assert/strict'
import test from 'node:test'
import { dress } from '../src/city/identify.js'

test('flats among American lawns have shingled roofs, those in town stay flat', () => {
  for (const seed of [.1, .4, .8]) {
    assert.ok(['hip', 'gable'].includes(dress('apartments', 'america', seed, { garden: true, height: 10 }).shape))
    assert.equal(dress('apartments', 'america', seed, { garden: false, height: 10 }).shape, 'flat')
  }
})
