import test from 'node:test'
import assert from 'node:assert/strict'
import { loadSoon } from '../place/load.js'

/** Answers each call in turn: after so many milliseconds with a status, or never. */
const server = (...plan) => {
  const calls = []
  globalThis.fetch = (url, { signal }) => new Promise((resolve, reject) => {
    const [wait, status] = plan[calls.length] ?? [Infinity]
    calls.push(url)
    signal.addEventListener('abort', () => reject(new Error('Too late.')))
    if (wait < Infinity) setTimeout(() => status ? resolve({ status, ok: status < 400, call: calls.length }) : reject(new Error('fetch failed')), wait)
  })
  return calls
}

test('a call that hangs does not keep anybody waiting: the next one answers', async () => {
  const calls = server([Infinity], [10, 200]), began = performance.now(), response = await loadSoon('x', 400, [40, 90])
  assert.equal(response.status, 200)
  assert.ok(performance.now() - began < 90)
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal(calls.length, 2)
})

test('a server that answers at once is asked once', async () => {
  const calls = server([5, 200])
  await loadSoon('x', 300, [40, 90])
  await new Promise(resolve => setTimeout(resolve, 120))
  assert.equal(calls.length, 1)
})

test('it gives up when every call failed', async () => {
  const calls = server([5], [5, 500], [5])
  await assert.rejects(loadSoon('x', 300, [20, 40]))
  assert.equal(calls.length, 3)
})
