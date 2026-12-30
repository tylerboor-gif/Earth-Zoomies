import { PMTiles } from 'pmtiles'

// Overture joins OpenStreetMap with buildings that computers found in aerial
// photographs. In the countryside that is most of the houses there are.
const BUCKET = 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/'
const KNOWN_RELEASE = '2026-12-16.0'
let release
const archives = new Map()

/** Old releases are deleted after a while, so ask which one is newest. */
async function newest() {
  const response = await fetch(`${BUCKET}?list-type=2&delimiter=/&prefix=tiles/`, { signal: AbortSignal.timeout(5000) })
  const names = [...(await response.text()).matchAll(/<Prefix>tiles\/([\d.-]+)\/<\/Prefix>/g)].map(match => match[1])
  return names.sort().at(-1) ?? KNOWN_RELEASE
}

export async function surveyTile(theme, zoom, x, y) {
  release ??= newest().catch(() => KNOWN_RELEASE)
  const name = `${BUCKET}tiles/${await release}/${theme}.pmtiles`
  let archive = archives.get(name)
  if (!archive) archives.set(name, archive = new PMTiles(name))
  let timer
  try {
    // The archive's own index is fetched without the time limit, so a stalled server needs one here too.
    const late = new Promise((_, reject) => { timer = setTimeout(reject, 10000, new Error('The buildings took too long.')) })
    const tile = await Promise.race([archive.getZxy(zoom, x, y, AbortSignal.timeout(9000)), late])
    // An answer without data means that nothing stands here, which is worth knowing too.
    return tile?.data ?? new ArrayBuffer(0)
  } catch {
    // An archive remembers a failed index for good. A new one asks again.
    if (archives.get(name) === archive) archives.delete(name)
    return undefined
  } finally {
    clearTimeout(timer)
  }
}
