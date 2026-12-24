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
  if (!archives.has(name)) archives.set(name, new PMTiles(name))
  try {
    const tile = await archives.get(name).getZxy(zoom, x, y, AbortSignal.timeout(9000))
    // An answer without data means that nothing stands here, which is worth knowing too.
    return tile?.data ?? new ArrayBuffer(0)
  } catch {
    return undefined
  }
}
