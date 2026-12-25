// The player's own Google Maps key: where it is kept, and what to say when Google turns it down.
// The key is never logged, never put in a message, and never sent anywhere but Google.
export const KEY_PATTERN = /^[\w-]{20,120}$/

const STORE_PATH = '/_earth_zoomies/key'
const STORE_HEADER = { 'X-Earth-Zoomies': 'key' }
const BROWSER_KEY = 'earth-zoomies-google-key'
const APP_ADDRESS = 'http://127.0.0.1:41837'

/**
 * The macOS app keeps the key in a private file, so it survives a change of address.
 * Anywhere else it stays in this browser's storage for this address.
 */
export async function openKeyStore({ fetch = globalThis.fetch, storage } = {}) {
  const request = (options = {}) => fetch(STORE_PATH, { cache: 'no-store', ...options, headers: STORE_HEADER })
  try {
    const response = await request()
    if (response.ok && response.headers.get('X-Earth-Zoomies-Key-Store') === 'app') {
      let key = (await response.text()).trim()
      const change = async options => {
        const changed = await request(options)
        if (!changed.ok) throw new Error('The key could not be changed.')
      }
      return {
        inApp: true,
        load: () => key,
        async save(value) { await change({ method: 'PUT', body: value }); key = value },
        async remove() { await change({ method: 'DELETE' }); key = '' },
      }
    }
  } catch {
    // Not the macOS app.
  }
  const local = () => storage ?? globalThis.localStorage
  return {
    inApp: false,
    load() {
      try { return local().getItem(BROWSER_KEY) ?? '' } catch { return '' }
    },
    async save(value) { local().setItem(BROWSER_KEY, value) },
    async remove() { local().removeItem(BROWSER_KEY) },
  }
}

/** Why Google refused, from the status and body of its error reply. */
export function rejectionKind(status, body) {
  let error = body
  if (typeof body === 'string') {
    try { error = JSON.parse(body) } catch { error = { message: body } }
  }
  error = error?.error ?? error ?? {}
  const reasons = Array.isArray(error.details) ? error.details.map(detail => detail?.reason).filter(Boolean) : []
  const text = `${reasons.join(' ')} ${error.status ?? ''} ${error.message ?? ''}`
  if (status === 429 || /RESOURCE_EXHAUSTED|RATE_LIMIT_EXCEEDED/.test(text)) return 'quota'
  if (/API_KEY_INVALID|API_KEY_EXPIRED|API key not valid|API key expired/i.test(text)) return 'invalid'
  if (/BILLING_DISABLED|requires billing|billing (?:account|to be enabled)/i.test(text)) return 'billing'
  if (/HTTP_REFERRER_BLOCKED|referr?er .*blocked/i.test(text)) return 'referrer'
  if (/IP_ADDRESS_BLOCKED|ANDROID_APP_BLOCKED|IOS_APP_BLOCKED/.test(text)) return 'app-restricted'
  if (/SERVICE_DISABLED|has not been used|it is disabled/i.test(text)) return 'api-off'
  if (/API_KEY_SERVICE_BLOCKED|are blocked/i.test(text)) return 'api-blocked'
  return status ? 'other' : 'unreachable'
}

/** Refusals that Google's other 3D map would run into as well. */
export const isFinal = kind => ['quota', 'invalid', 'billing', 'referrer', 'app-restricted', 'unreachable'].includes(kind)

export function rejectionMessage(kind, { origin = '', status } = {}) {
  const messages = {
    quota: 'Google Maps Platform quota reached. Open scenery is active.',
    invalid: 'Google does not accept this key. Check that you copied all of it, then save it again.',
    billing: 'Billing is off for this key’s Google Cloud project. Turn billing on, wait a few minutes, then try again.',
    'api-off': 'The Map Tiles API is off for this key’s Google Cloud project. Turn it on, wait a few minutes, then try again.',
    'api-blocked': 'This key is not allowed to use the Map Tiles API. Add it to the key’s API restrictions, then try again.',
    referrer: `This key’s website restriction blocks ${origin}/. Add that address to the key’s allowed websites, then try again.`,
    'app-restricted': 'This key is limited to certain servers or phone apps. Use a key with a website restriction, or none.',
    unreachable: 'Google could not be reached. Check your internet connection, then try again.',
    other: `Google refused the request${status ? ` (error ${status})` : ''}. Open scenery is active.`,
  }
  let message = messages[kind] ?? messages.other
  // The app takes another port when its usual one is busy, which a restricted key will not know about.
  if (kind === 'referrer' && origin.startsWith('http://127.0.0.1:') && origin !== APP_ADDRESS) {
    message += ` Earth Zoomies usually runs at ${APP_ADDRESS}/ but that was busy. Quitting the other copy and reopening the game also fixes this.`
  }
  return message
}
