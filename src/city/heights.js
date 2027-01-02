// How high a building is of which no map says so: about as high as those around it. In Rome six buildings in ten have no height, in London and Lisbon
// half, in Istanbul and Mexico City nearly all. By its use alone a palazzo with a shop became a hut of 5 metres in a street of 20.
// Measured on 8,600 buildings of known height in eight cities: half of the guesses were more than 6 metres off before, now one in eight.

// Square metres from which on a building counts, and from which on one that stands alone is not a shed in a court.
const COUNTS = 60, LARGE = 300
// Those around it, how many of them at least, and how low they may be: in a street of bungalows its use says more.
const REACH = 120, NEAREST = 15, FEW = 5, LOW = 8
// Where nobody around has a height, a whole part of town of them says it. Mappers like the high ones more, so a little less.
const TOWN = 20, MODEST = .85
// What these are says more about their height than any neighbour.
const USES = ['apartments', 'office', 'shop', 'rowhouse', 'house', 'civic']

/** whole: all buildings with their centre, area and touching. Gives a function that guesses for one of them, for what it is taken for, or says nothing. */
export function heightsAround(whole, surveys) {
  const cells = new Map(), key = (x, y) => Math.floor(x / REACH) * 8192 + Math.floor(y / REACH), rows = []
  for (const { id, key: name, area, bottom, height, floors, touching, centre, hasParts } of whole) {
    // A tower may give its height to all that stands below it.
    if (!(height || floors) || surveys?.[name] || area < COUNTS || bottom >= 1 || hasParts) continue
    const tall = height ?? floors * 3.1 + 1, at = key(...centre)
    if (!cells.has(at)) cells.set(at, [])
    cells.get(at).push([...centre, tall, id])
    if (touching) rows.push(tall)
  }
  rows.sort((a, b) => a - b)
  const town = rows.length >= TOWN ? rows[rows.length >> 1] * MODEST : 0
  return ({ id, centre: [x, y], area, bottom, touching, seed }, kind) => {
    if (!USES.includes(kind) || bottom >= 1 || area < (touching ? COUNTS : LARGE)) return undefined
    const near = []
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const [p, q, tall, other] of cells.get(key(x + i * REACH, y + j * REACH)) ?? []) {
      const away = Math.hypot(p - x, q - y)
      if (away < REACH && other !== id) near.push([away, tall])
    }
    const tops = near.sort((a, b) => a[0] - b[0]).slice(0, NEAREST).map(([, tall]) => tall).sort((a, b) => a - b)
    if (tops.length < FEW) return touching && town >= LOW ? town * (.9 + seed * 97 % 1 * .2) : undefined
    // Not all alike: one of those in the middle.
    return tops[tops.length >> 1] >= LOW ? tops[Math.floor(tops.length * (.35 + seed * 97 % 1 * .3))] : undefined
  }
}
