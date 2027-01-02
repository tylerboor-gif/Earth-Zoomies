// Northern New Mexico: homes, shops and even hotels are flat there, of earth coloured stucco with a soft parapet, and round beams stick out below it.
// Santa Fe has asked for it by law since 1957, Taos and the villages on the Rio Grande build so anyway, and Albuquerque does in part.
const palette = text => text.split(' ').map(value => [0, 2, 4].map(at => parseInt(value.slice(at, at + 2), 16)))
const EARTH = palette('b8926f ab8565 c39f7c a57d5f c6a98a b39474 9c775b bd9a80 cdb697 8f7359 b79d83')
const GRAVEL = palette('a99d8a b7ab98 9a8f80 c2b8a6 a3927c')
// Doors and windows: weathered wood, white, and the blue that keeps ghosts out.
const WOODWORK = palette('5d4433 6e503a 7a5c43 e2dccd 3f6a78 4b7f86')
const BEAM = [92, 70, 52]
const BUILT = new Set(['house', 'rowhouse', 'garage', 'apartments', 'shop', 'office', 'civic', 'pavilion'])
/** Metres: how high the parapet stands over the roof, and how thick it is. */
export const PARAPET = .5, THICK = .34
const wrap = value => (value % 1 + 1) % 1
const pick = (list, roll) => list[Math.floor(wrap(roll) * list.length)]

/** The share of adobe among the buildings of a place, from 0 to 1. */
export function adobeShare(lat, lon) {
  if (lat > 35.42 && lat < 36.75 && lon > -106.45 && lon < -105.4) return .94
  if (lat > 34.9 && lat <= 35.42 && lon > -106.95 && lon < -106.3) return .38
  return lat > 34 && lat < 36.9 && lon > -107.5 && lon < -104.9 ? .25 : 0
}

/** The dry uplands between its mountains, where pinyon and juniper stand on bare ground. */
export const isUpland = (lat, lon) => lat > 34.9 && lat < 36.6 && lon > -107.2 && lon < -105.87

/** Marks the outlines of a tile that are adobe, before anything guesses a pitched roof for them. What a scan has seen, or the map says of a roof, stays. */
export function markAdobe(buildings, surveys, lat, lon) {
  const share = adobeShare(lat, lon)
  if (!share) return
  for (const building of buildings) {
    if (building.hasParts || building.parent || building.roofShape && building.roofShape !== 'flat' || building.height > 22 || building.area > 4500) continue
    const survey = surveys?.[building.key]
    if (survey && (survey.blocks || survey.wings?.some(wing => wing && wing.shape !== 'flat'))) continue
    if (wrap(building.seed * 719.3) < share) building.adobe = true
  }
}

/** Whether one that was marked is of a kind that is built so. Churches there are as well, but their towers ask for more. */
export const isAdobe = ({ adobe, kind, core }) => Boolean(adobe) && !core && BUILT.has(kind)

/** How tall one is that no map knows the height of: most have one floor, and hardly any more than three. */
export function adobeHeight({ kind, area, floors }, seed) {
  const usual = kind === 'garage' ? 1 : kind === 'apartments' || kind === 'office' ? 2 + (area > 500 && wrap(seed * 5.7) < .4 ? 1 : 0) : kind === 'house' || kind === 'rowhouse' ? area > 130 && wrap(seed * 5.7) < .22 ? 2 : 1 : 1
  return (floors || usual) * 3.1 + (kind === 'garage' ? -.2 : .3)
}

/** What dress() chose, turned into adobe. */
export function adobeLook(look, seed) {
  const plain = { ...look }
  for (const key of ['below', 'front', 'gable']) delete plain[key]
  return { ...plain, wall: 3, colour: pick(EARTH, seed * 911.3), roof: 23, roofColour: pick(GRAVEL, seed * 83.7), shape: 'flat', pitch: 0, usualPitch: undefined, eave: 0, floor: 3.1, porch: false, dormers: 0, chimney: false, timber: pick(WOODWORK, seed * 677.1) }
}

/**
 * The parapet on a wall from a to b, and the beams below it. n: outward. eave: where the roof lies, lowest: the ground. Beams stand on the two long sides only,
 * since they carry the roof from one to the other.
 */
export function addParapet(mesh, a, b, n, { eave, colour, seed, beams }) {
  const wide = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (wide < .3) return
  const dir = [(b[0] - a[0]) / wide, (b[1] - a[1]) / wide], middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], at = (along, out) => [middle[0] + dir[0] * along + n[0] * out, middle[1] + dir[1] * along + n[1] * out]
  mesh.box(at(0, .02 - THICK / 2), wide / 2 + .02, THICK / 2, dir, eave - .05, eave + PARAPET, colour, 3)
  if (!beams || wide < 3.2) return
  const count = Math.max(3, Math.round((wide - 1.2) / (.85 + wrap(seed * 17.9) * .35))), step = (wide - 1.2) / (count - 1)
  for (let i = 0; i < count; i++) mesh.small.box(at(i * step - (wide - 1.2) / 2, .16), .085, .18, dir, eave - .2, eave - .03, BEAM)
}
