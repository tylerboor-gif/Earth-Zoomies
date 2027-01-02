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
