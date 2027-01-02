// A scan is some fifty files, and one request in a dozen hangs or breaks off. One that failed for good used to take the whole scan with it, and then every house
// around him kept a guessed roof.

/** Nobody answered, which another time may be different. */
export class Unreached extends Error {}

/** The first answer. One that takes longer than `slow` milliseconds is asked for a second time beside the first. */
function first(url, signal, slow) {
  return new Promise((resolve, reject) => {
    let out = 0, timer
    const go = () => {
      out++
      fetch(url, { signal }).then(response => { clearTimeout(timer); resolve(response) }, error => {
        if (--out) return
        clearTimeout(timer)
        reject(error)
      })
    }
    go()
    timer = setTimeout(go, slow)
  })
}

/** What lies at an address, read `as` json or arrayBuffer, asked for up to three times. Throws Unreached where nobody answered, and another error where nothing lies there. */
export async function ask(url, signal, as = 'json', { slow = 5000, last = 20000, pause = 400 } = {}) {
  for (let left = 2; ; left--) {
    try {
      const response = await first(url, AbortSignal.any([signal, AbortSignal.timeout(last)]), slow)
      if (response.ok) return await response[as]()
      throw Object.assign(new Error(`The scan answered ${response.status}.`), { final: response.status < 500 && response.status !== 429 })
    } catch (error) {
      signal.throwIfAborted()
      if (error.final) throw error
      if (!left) throw new Unreached(error.message)
      await new Promise(resolve => setTimeout(resolve, pause))
    }
  }
}
