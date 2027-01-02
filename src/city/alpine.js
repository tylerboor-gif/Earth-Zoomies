// Mountain towns of the Alps: even hotels of five floors are chalets there, with a rendered ground floor, dark boards above, a wide low roof and balconies.
import { storeyOf } from './storeys.js'

const palette = text => text.split(' ').map(value => [0, 2, 4].map(at => parseInt(value.slice(at, at + 2), 16)))
// Larch turns nearly black in the sun of a few summers.
const WOOD = palette('5c4331 6a4d37 4b382b 755840 54402f 83654a')
/** The render of a ground floor. Its number travels with the walls, see homeWall() in place/openings.js. */
export const RENDER = palette('dcd8cd e2ddcf d3cdbf d9cfba')
/** Where those numbers begin: the bricks of American homes come before. */
export const RENDERED = 24
const ROOFS = palette('6b6a67 5b5652 4e4a48 76716a 6a5143 7c7a76')
const CHALETS = new Set(['house', 'rowhouse', 'apartments', 'shop', 'pavilion', 'office'])
const wrap = value => (value % 1 + 1) % 1
const pick = (list, roll) => list[Math.floor(wrap(roll) * list.length)]

/** Whether a spot lies in a mountain town. up: metres above the sea. In the large valleys lie ordinary towns, and between the two it is up to each building. */
export const isAlpine = (lat, lon, up, seed) => lat > 43.9 && lat < 48 && lon > 5.6 && lon < 16 && up > 620 + wrap(seed * 47.1) * 220

/** Whether a building there is a chalet. Only the largest hotels are not. */
export function isChalet({ kind, area, height = 9, parent, hasParts, rings }) {
  return CHALETS.has(kind) && !parent && !hasParts && !(rings?.length > 1) && area > 40 && area < 1300 && height < 21
}

/** How tall one is that no map knows the height of. */
export const chaletHeight = (area, seed) => (area < 110 ? 2 : area < 260 ? 2 + Math.round(wrap(seed * 3.3)) : 3 + Math.round(wrap(seed * 3.3) * 1.4)) * 2.75 + 2.2

/** What dress() chose, turned into a chalet. */
export function chaletLook(look, seed) {
  const way = wrap(seed * 503.9), wood = pick(WOOD, seed * 911.3), index = Math.floor(wrap(seed * 677.1) * RENDER.length)
  const home = { ...look, roof: 20, roofColour: pick(ROOFS, seed * 83.7), shape: 'gable', pitch: .40 + wrap(seed * 13) * .1, usualPitch: .45, eave: 1.05, garage: false, porch: false, chimney: wrap(seed * 43) < .7, dormers: 0, timber: wood }
  if (way < .74) return { ...home, wall: 1, colour: wood, below: { wall: 3, colour: RENDER[index], index: RENDERED + index } }
  if (way < .84) return { ...home, wall: 1, colour: wood }
  return { ...home, wall: 3, colour: RENDER[index], gable: { wall: 1, colour: wood } }
}

/** Balconies of boards along a wall from a to b, one to a floor above the ground. n: outward. top: of the wall over the floor. */
export function addBalconies(mesh, a, b, n, { floor, top, colour, seed }) {
  const wide = Math.hypot(b[0] - a[0], b[1] - a[1]), storey = storeyOf(top), half = wide * (.36 + wrap(seed * 29.3) * .11), deep = .62
  if (wide < 4.6) return
  const dir = [(b[0] - a[0]) / wide, (b[1] - a[1]) / wide], middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], at = (along, out) => [middle[0] + dir[0] * along + n[0] * out, middle[1] + dir[1] * along + n[1] * out]
  const dark = colour.map(value => Math.round(value * .82)), pale = colour.map(value => Math.round(Math.min(255, value * 1.18)))
  for (let level = 1; (level + 1) * storey < top + .5; level++) {
    const z = floor + level * storey - .04
    mesh.box(at(0, deep), half, deep, dir, z - .16, z, dark)
    // Three boards and a rail, with air between them.
    for (const [low, high, out] of [[.10, .36, .03], [.42, .66, .03], [.72, .92, .03], [.96, 1.04, .07]]) {
      mesh.box(at(0, deep * 2 - .04), half, out, dir, z + low, z + high, out > .05 ? dark : pale)
      for (const side of [-1, 1]) mesh.box(at(side * (half - .03), deep), out, deep, dir, z + low, z + high, out > .05 ? dark : pale)
    }
  }
}
