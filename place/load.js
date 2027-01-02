// What the contexts share.
export const ZOOM = 14

/** The latitude of a row of tiles, or of a point within one. */
export const latOf = row => Math.atan(Math.sinh(Math.PI * (1 - 2 * row / 2 ** ZOOM))) * 180 / Math.PI

export async function load(url, wait = 15000, again = 2) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(wait) })
      if (response.status === 404 || response.status === 204) return undefined
      if (!response.ok) throw new Error(`The server answered ${response.status}.`)
      return response
    } catch (error) {
      if (attempt >= again) throw error
      await new Promise(resolve => setTimeout(resolve, 400 * 2 ** attempt))
    }
  }
}

/** For servers that often leave one call hanging: a second and a third one go out while the first still waits, and whichever answers first counts. after: when they do, in milliseconds. */
export async function loadSoon(url, wait, after = [1500, 3500]) {
  let done = false
  const one = async pause => {
    await new Promise(resolve => setTimeout(resolve, pause))
    if (done) throw new Error('No longer needed.')
    const response = await load(url, wait - pause, 0)
    done = true
    return response
  }
  return new Promise((resolve, reject) => {
    let left = after.length + 1
    for (const pause of [0, ...after]) one(pause).then(resolve, error => { if (!--left) reject(error) })
  })
}
