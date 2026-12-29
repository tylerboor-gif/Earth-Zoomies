// What the iPhone app around the game can do for it. In a browser these do nothing.
import { shell } from './device.js'

const ask = (name, value) => globalThis.webkit.messageHandlers.zoomies.postMessage({ name, value })

export function tellApp(name, value) {
  if (shell) void ask(name, value).catch(() => {})
}

/** The player's Google key lives in the phone's keychain. Same shape as the stores in google-key.js. */
export async function keychain() {
  let key = await ask('key-load')
  return {
    inApp: true,
    load: () => key,
    async save(value) { await ask('key-save', value); key = value },
    async remove() { await ask('key-remove'); key = '' },
  }
}
