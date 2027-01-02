import test from 'node:test'
import assert from 'node:assert/strict'
import { ask, Unreached } from '../src/lidar/ask.js'

const answer = (status, value) => ({ ok: status < 400, status, json: async () => value }), real = globalThis.fetch
const playing = async (list, work) => {
  let calls = 0
  globalThis.fetch = (url, { signal }) => { const one = list[Math.min(calls++, list.length - 1)]; return one === 'hangs' ? new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))) : one instanceof Error ? Promise.reject(one) : Promise.resolve(one) }
  try { return [await work(), calls] } finally { globalThis.fetch = real }
}
const quick = { slow: 20, last: 500, pause: 1 }, signal = new AbortController().signal

test('a file that breaks off or hangs is asked for again', async () => {
  assert.deepEqual(await playing([new Error('broke off'), answer(200, 7)], () => ask('a', signal, 'json', quick)), [7, 2])
  assert.deepEqual(await playing(['hangs', answer(200, 8)], () => ask('a', signal, 'json', quick)), [8, 2])
  assert.deepEqual(await playing([answer(503), answer(200, 9)], () => ask('a', signal, 'json', quick)), [9, 2])
})

test('what is not there is asked for once, and a server that never answers three times', async () => {
  let calls
  await assert.rejects(playing([answer(404)], () => ask('a', signal, 'json', quick)), error => !(error instanceof Unreached) && /404/.test(error.message))
  await playing([new Error('broke off')], async () => { await assert.rejects(ask('a', signal, 'json', quick), Unreached) }).then(([, many]) => { calls = many })
  assert.equal(calls, 3)
})
