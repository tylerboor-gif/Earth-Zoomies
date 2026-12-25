import test from 'node:test'
import assert from 'node:assert/strict'
import { isFinal, openKeyStore, rejectionKind, rejectionMessage } from '../src/google-key.js'

const reply = (code, reason, message) => JSON.stringify({ error: { code, message, details: reason ? [{ reason }] : [] } })

test('names why Google turned a key down', () => {
  assert.equal(rejectionKind(400, reply(400, 'API_KEY_INVALID', 'API key not valid. Please pass a valid API key.')), 'invalid')
  assert.equal(rejectionKind(403, reply(403, 'SERVICE_DISABLED', 'Map Tiles API has not been used in project 1 before or it is disabled.')), 'api-off')
  assert.equal(rejectionKind(403, reply(403, 'BILLING_DISABLED', 'This API method requires billing to be enabled.')), 'billing')
  assert.equal(rejectionKind(403, reply(403, 'API_KEY_HTTP_REFERRER_BLOCKED', 'Requests from referer http://127.0.0.1:5000/ are blocked.')), 'referrer')
  assert.equal(rejectionKind(403, reply(403, 'API_KEY_SERVICE_BLOCKED', 'Requests to this API are blocked.')), 'api-blocked')
  assert.equal(rejectionKind(429, ''), 'quota')
  assert.equal(rejectionKind(undefined, undefined), 'unreachable')
  assert.equal(rejectionKind(500, 'oops'), 'other')
  assert.equal(isFinal('invalid'), true)
  assert.equal(isFinal('api-off'), false)
})

test('says which address a restricted key has to allow', () => {
  const usual = rejectionMessage('referrer', { origin: 'http://127.0.0.1:41837' })
  assert.match(usual, /blocks http:\/\/127\.0\.0\.1:41837\//)
  assert.doesNotMatch(usual, /busy/)
  assert.match(rejectionMessage('referrer', { origin: 'http://127.0.0.1:50123' }), /was busy/)
})

test('keeps the key in the app when there is one, and in the browser otherwise', async () => {
  let saved = 'first'
  const app = await openKeyStore({ fetch: async (path, { method = 'GET', body, headers }) => {
    assert.equal(headers['X-Earth-Zoomies'], 'key')
    assert.ok(!path.includes('first'))
    if (method === 'PUT') saved = body
    if (method === 'DELETE') saved = ''
    return new Response(method === 'GET' ? saved : null, { status: method === 'GET' ? 200 : 204, headers: { 'X-Earth-Zoomies-Key-Store': 'app' } })
  } })
  assert.equal(app.inApp, true)
  assert.equal(app.load(), 'first')
  await app.save('second')
  assert.equal(saved, 'second')
  await app.remove()
  assert.equal(app.load(), '')

  const items = new Map()
  const storage = { getItem: k => items.get(k) ?? null, setItem: (k, v) => items.set(k, v), removeItem: k => items.delete(k) }
  // A development server answers an unknown path with its page, which must not read as a key.
  const web = await openKeyStore({ fetch: async () => new Response('<!doctype html>'), storage })
  assert.equal(web.inApp, false)
  assert.equal(web.load(), '')
  await web.save('mine')
  assert.equal(web.load(), 'mine')
  await web.remove()
  assert.equal(web.load(), '')
})
