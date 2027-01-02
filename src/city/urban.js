import { ATTIC, FAMILY, ROLE, SHOPS } from './facade-shaders.js'
import { mainAngle } from './roofs.js'

// City buildings: how the fronts are built, of what, and in which colours. What the map says about a
// building comes first (material, colour, floors, height, use). Where it says nothing, the choice is
// what that city really built at that height.
export const CITY_WALL = 19
const PLAIN = 0, BLANK = 3
// Masonry with a dressed front and a plain back. Newer buildings look the same all around.
const PLAIN_BACKS = new Set([FAMILY.sash, FAMILY.frame, FAMILY.paris, FAMILY.georgian, FAMILY.classical])
const MOST_ESCAPES = 16000
const URBAN = new Set(['apartments', 'shop', 'office', 'tower', 'deco', 'civic', 'pavilion'])
const { sash, frame, piers, ribbon, curtain, steel, grid, balcony, paris, georgian, shutters, tiled, classical, panels } = FAMILY

const hex = value => [0, 2, 4].map(i => parseInt(value.slice(i, i + 2), 16))
const palette = text => text.split(' ').map(hex)
const P = {
  red: palette('8a4b3c 94553f 7d4538 9c604a 85503f'),
  brown: palette('6f4a3a 7a5342 634336 85604c'),
  tan: palette('b59a78 a88c6c c0a786 b09374 9d8466'),
  brownstone: palette('6b4a3c 74513f 7d5a47 624539'),
  painted: palette('d9d4c6 c4bfb0 8a8f8c 5d5f60 b9a88c a9553f e2ddcf 6f7a72'),
  limestone: palette('c9bfa8 bdb29a d2c9b4 b5aa94 c6baa0'),
  terracotta: palette('d8d2c0 cbc3ae ddd8ca c2b89f d0c4a6'),
  granite: palette('9b958b 8b8882 a69a90 7f7b76 a58d80'),
  concrete: palette('a9a59b b6b1a5 989489 c0bbae 8f8b82'),
  white: palette('dcd9d0 e4e1d8 d0ccc1 e0dbcd'),
  // London's brick is brown and its Portland stone a weathered grey, never the orange and cream of a new wall.
  portland: palette('bbb7ac aeaa9f c5c1b6 a29e94 b4ada0'),
  stock: palette('8f7f68 857660 98866c 776a58 8b775f'),
  redbrick: palette('7e5347 875e50 734c42 8c6557 6b4a42'),
  paris: palette('d6c9ab cdbf9e ddd2b8 c8ba98 d9cdb2'),
  stucco: palette('e2d3b0 dcc79c e6dcc6 d6b98c e0cda8 d2ad84'),
  bright: palette('d99a6c c96f52 e0c07c 9db5b0 d8b4a0 c7a05c b9c2a4 cf8a70'),
  dutch: palette('5c3a30 6b4436 4a322b 7a4e3c 8a6a52 d6cfbe'),
  sand: palette('d4c09a c8b288 dccaa8 c0a87e'),
  tiles: palette('b8ab98 cfc8bb a08d7a c4bcae 8d7f72 d9d4c8 9a9a96'),
  dark: palette('2a2b2c 34332f 25282b 3a352d'),
  bronze: palette('4a3b2c 54432f 3f342a'),
  blue: palette('6a8398 5b768c 7890a0 527088 8298a4'),
  green: palette('6f8a86 5f7f7c 7d9490 86a09a'),
  silver: palette('8d979c 9aa3a6 7e898f a5abab'),
}

// Each line: share, family, colours. Low is up to five storeys, middle up to about fifteen, high above.
const mix = (...rows) => rows
const REGIONS = {
  america: {
    low: mix([.52, sash, P.red], [.16, sash, P.tan], [.12, sash, P.painted], [.10, frame, P.limestone], [.10, ribbon, P.concrete]),
    mid: mix([.24, sash, P.red], [.14, sash, P.tan], [.16, frame, P.limestone], [.12, grid, P.concrete], [.12, ribbon, P.tan], [.12, curtain, P.blue], [.10, panels, P.granite]),
    high: mix([.30, curtain, P.blue], [.12, curtain, P.silver], [.14, piers, P.limestone], [.14, grid, P.concrete], [.12, ribbon, P.granite], [.10, steel, P.dark], [.08, balcony, P.concrete]),
  },
  britain: {
    low: mix([.44, georgian, P.stock], [.28, georgian, P.redbrick], [.18, georgian, P.white], [.10, frame, P.portland]),
    mid: mix([.26, classical, P.portland], [.22, georgian, P.redbrick], [.18, ribbon, P.portland], [.14, panels, P.stock], [.20, curtain, P.green]),
    high: mix([.46, curtain, P.blue], [.18, curtain, P.silver], [.16, grid, P.concrete], [.20, balcony, P.stock]),
  },
  europe: {
    low: mix([.42, shutters, P.stucco], [.24, frame, P.limestone], [.20, sash, P.red], [.14, panels, P.white]),
    mid: mix([.34, paris, P.stucco], [.20, panels, P.white], [.18, ribbon, P.concrete], [.14, balcony, P.white], [.14, curtain, P.green]),
    high: mix([.40, curtain, P.blue], [.20, grid, P.concrete], [.20, balcony, P.white], [.20, ribbon, P.silver]),
  },
  mediterranean: {
    low: mix([.80, shutters, P.stucco], [.20, shutters, P.bright]),
    mid: mix([.46, shutters, P.stucco], [.30, balcony, P.white], [.14, balcony, P.tan], [.10, ribbon, P.concrete]),
    high: mix([.36, balcony, P.white], [.34, curtain, P.blue], [.30, grid, P.concrete]),
  },
  nordic: {
    low: mix([.40, shutters, P.stucco], [.36, sash, P.red], [.24, panels, P.white]),
    mid: mix([.36, frame, P.stucco], [.28, sash, P.red], [.20, panels, P.white], [.16, curtain, P.green]),
    high: mix([.55, curtain, P.blue], [.25, panels, P.white], [.20, balcony, P.white]),
  },
  japan: {
    low: mix([.62, tiled, P.tiles], [.22, panels, P.white], [.16, ribbon, P.concrete]),
    mid: mix([.42, tiled, P.tiles], [.24, balcony, P.tiles], [.18, ribbon, P.silver], [.16, curtain, P.silver]),
    high: mix([.42, curtain, P.silver], [.24, grid, P.granite], [.20, balcony, P.tiles], [.14, ribbon, P.silver]),
  },
  tropics: {
    low: mix([.46, shutters, P.bright], [.30, tiled, P.painted], [.24, ribbon, P.white]),
    mid: mix([.42, balcony, P.white], [.24, tiled, P.painted], [.20, ribbon, P.white], [.14, curtain, P.green]),
    high: mix([.42, balcony, P.white], [.38, curtain, P.blue], [.20, grid, P.white]),
  },
  desert: {
    low: mix([.70, tiled, P.sand], [.30, shutters, P.sand]),
    mid: mix([.44, balcony, P.sand], [.30, panels, P.sand], [.26, curtain, P.blue]),
    high: mix([.56, curtain, P.blue], [.14, curtain, P.silver], [.30, balcony, P.sand]),
  },
}
REGIONS.alpine = { ...REGIONS.europe, low: mix([.62, shutters, P.white], [.38, balcony, P.white]), mid: mix([.5, shutters, P.white], [.5, balcony, P.white]) }
REGIONS.south = { ...REGIONS.america, low: mix([.50, sash, P.red], [.18, sash, P.painted], [.16, sash, P.tan], [.16, ribbon, P.concrete]) }
REGIONS.southwest = { ...REGIONS.america, low: mix([.45, shutters, P.sand], [.30, ribbon, P.stucco], [.25, sash, P.tan]), mid: mix([.3, grid, P.sand], [.25, ribbon, P.concrete], [.25, balcony, P.stucco], [.2, curtain, P.blue]) }
REGIONS.australia = { ...REGIONS.america, low: mix([.45, sash, P.red], [.3, georgian, P.painted], [.25, ribbon, P.white]), high: mix([.5, curtain, P.blue], [.3, balcony, P.white], [.2, grid, P.concrete]) }

// Cities with a look of their own. Middle, reach in kilometres, and what differs from their region.
const CITIES = [
  { name: 'chicago', at: [41.883, -87.632], reach: 16, tank: .3, low: mix([.46, sash, P.red], [.22, sash, P.brown], [.20, frame, P.terracotta], [.12, sash, P.tan]),
    mid: mix([.30, frame, P.terracotta], [.20, frame, P.limestone], [.18, sash, P.red], [.14, sash, P.brown], [.10, ribbon, P.granite], [.08, curtain, P.blue]),
    high: mix([.20, steel, P.dark], [.20, piers, P.limestone], [.16, frame, P.terracotta], [.20, curtain, P.blue], [.08, curtain, P.green], [.10, grid, P.concrete], [.06, balcony, P.concrete]) },
  { name: 'newyork', at: [40.745, -73.975], reach: 17, tank: .6, escapes: true, low: mix([.34, sash, P.red], [.22, sash, P.brownstone], [.18, sash, P.painted], [.14, frame, P.painted], [.12, sash, P.tan]),
    mid: mix([.34, sash, P.tan], [.22, sash, P.red], [.20, frame, P.limestone], [.10, sash, P.brown], [.08, ribbon, P.white], [.06, curtain, P.blue]),
    high: mix([.26, piers, P.limestone], [.16, sash, P.tan], [.10, sash, P.brown], [.18, curtain, P.blue], [.08, curtain, P.silver], [.12, steel, P.dark], [.10, ribbon, P.white]) },
  { name: 'boston', at: [42.357, -71.063], reach: 12, low: mix([.80, sash, P.red], [.12, frame, P.brownstone], [.08, frame, P.limestone]), mid: mix([.5, sash, P.red], [.25, frame, P.limestone], [.25, curtain, P.blue]) },
  { name: 'philadelphia', at: [39.952, -75.165], reach: 12, low: mix([.86, sash, P.red], [.14, frame, P.limestone]) },
  { name: 'washington', at: [38.9, -77.035], reach: 12, low: mix([.55, sash, P.red], [.25, sash, P.painted], [.20, frame, P.limestone]), mid: mix([.34, ribbon, P.limestone], [.26, grid, P.limestone], [.20, classical, P.limestone], [.20, curtain, P.green]) },
  { name: 'sanfrancisco', at: [37.785, -122.42], reach: 11, low: mix([.40, georgian, P.painted], [.32, frame, P.painted], [.28, sash, P.tan]), mid: mix([.45, frame, P.terracotta], [.25, sash, P.tan], [.15, grid, P.concrete], [.15, curtain, P.blue]) },
  { name: 'miami', at: [25.78, -80.17], reach: 22, low: mix([.6, ribbon, P.white], [.4, shutters, P.bright]), mid: mix([.7, balcony, P.white], [.3, ribbon, P.white]), high: mix([.66, balcony, P.white], [.34, curtain, P.blue]) },
  { name: 'losangeles', at: [34.05, -118.25], reach: 30, low: mix([.40, ribbon, P.stucco], [.32, shutters, P.stucco], [.28, sash, P.tan]), mid: mix([.4, frame, P.terracotta], [.3, balcony, P.stucco], [.3, grid, P.concrete]) },
  { name: 'neworleans', at: [29.955, -90.07], reach: 9, low: mix([.6, shutters, P.bright], [.4, sash, P.red]) },
  { name: 'london', at: [51.51, -.11], reach: 18, low: mix([.50, georgian, P.stock], [.18, georgian, P.redbrick], [.18, georgian, P.white], [.14, classical, P.portland]),
    mid: mix([.42, classical, P.portland], [.18, frame, P.portland], [.10, georgian, P.redbrick], [.12, panels, P.stock], [.18, curtain, P.green]) },
  { name: 'paris', at: [48.862, 2.34], reach: 9, mansard: true, low: mix([.72, paris, P.paris], [.28, shutters, P.paris]), mid: mix([.88, paris, P.paris], [.07, balcony, P.white], [.05, curtain, P.green]) },
  { name: 'amsterdam', at: [52.372, 4.895], reach: 9, low: mix([.86, georgian, P.dutch], [.14, frame, P.dutch]) },
  { name: 'berlin', at: [52.52, 13.4], reach: 18, low: mix([.7, frame, P.stucco], [.3, panels, P.white]), mid: mix([.44, frame, P.stucco], [.26, panels, P.white], [.18, grid, P.concrete], [.12, curtain, P.green]) },
  { name: 'barcelona', at: [41.395, 2.17], reach: 9, low: mix([1, shutters, P.stucco]), mid: mix([.74, shutters, P.stucco], [.16, balcony, P.tan], [.10, ribbon, P.concrete]) },
  { name: 'edinburgh', at: [55.95, -3.19], reach: 9, low: mix([1, georgian, P.sand]), mid: mix([.8, georgian, P.sand], [.2, curtain, P.green]) },
  { name: 'dubai', at: [25.17, 55.27], reach: 45, region: 'desert' }, { name: 'abudhabi', at: [24.47, 54.37], reach: 30, region: 'desert' }, { name: 'doha', at: [25.3, 51.52], reach: 25, region: 'desert' },
  { name: 'riyadh', at: [24.71, 46.68], reach: 35, region: 'desert' }, { name: 'cairo', at: [30.05, 31.24], reach: 35, region: 'desert' },
  { name: 'hongkong', at: [22.3, 114.17], reach: 25, low: mix([.7, tiled, P.painted], [.3, ribbon, P.white]), mid: mix([.7, tiled, P.tiles], [.3, ribbon, P.white]), high: mix([.52, tiled, P.tiles], [.32, curtain, P.blue], [.16, grid, P.white]) },
]

// Old towns where hardly anything new was built: balconies and bands of glass belong to the suburbs around them. Middle and reach in kilometres.
const SOUTHERN = { low: mix([.92, shutters, P.stucco], [.08, classical, P.limestone]), mid: mix([.84, shutters, P.stucco], [.12, classical, P.limestone], [.04, balcony, P.tan]) }
const CENTRAL = { low: mix([.60, shutters, P.stucco], [.40, frame, P.stucco]), mid: mix([.50, frame, P.stucco], [.38, shutters, P.stucco], [.12, classical, P.limestone]) }
const OLD_TOWNS = [
  [SOUTHERN, 41.8985, 12.478, 2.6, 'rome'], [SOUTHERN, 43.771, 11.254, 2, 'florence'], [SOUTHERN, 45.436, 12.333, 3.5, 'venice'], [SOUTHERN, 40.847, 14.253, 2.5, 'naples'], [SOUTHERN, 44.494, 11.343, 1.6, 'bologna'],
  [SOUTHERN, 43.3185, 11.331, 1.3, 'siena'], [SOUTHERN, 43.716, 10.4, 1.3, 'pisa'], [SOUTHERN, 45.439, 10.994, 1.5, 'verona'], [SOUTHERN, 44.409, 8.931, 1.6, 'genoa'], [SOUTHERN, 45.07, 7.685, 1.8, 'turin'], [SOUTHERN, 45.465, 9.188, 1.3, 'milan'],
  [SOUTHERN, 38.713, -9.137, 2, 'lisbon'], [SOUTHERN, 41.145, -8.613, 1.6, 'porto'], [SOUTHERN, 37.388, -5.992, 1.6, 'seville'], [SOUTHERN, 37.177, -3.595, 1.5, 'granada'], [SOUTHERN, 39.858, -4.024, 1, 'toledo'], [SOUTHERN, 40.415, -3.708, 1.5, 'madrid'],
  [SOUTHERN, 43.697, 7.275, 1, 'nice'], [SOUTHERN, 42.641, 18.109, .9, 'dubrovnik'], [CENTRAL, 50.087, 14.416, 2, 'prague'], [CENTRAL, 50.061, 19.937, 1.2, 'krakow'], [CENTRAL, 48.208, 16.371, 2, 'vienna'], [CENTRAL, 47.5, 19.045, 2, 'budapest'],
  [CENTRAL, 47.8, 13.046, 1, 'salzburg'], [CENTRAL, 48.137, 11.575, 1, 'munich'], [CENTRAL, 49.378, 10.18, .8, 'rothenburg'],
]
for (const [look, lat, lon, reach, name] of OLD_TOWNS) CITIES.push({ name, at: [lat, lon], reach, ...look })

// Famous fronts that everybody would miss. Everything here is seen from the street or in any guide.
const KNOWN = [
  [/willis tower|sears tower/i, steel, '26272a', 0], [/hancock center|875 north michigan/i, steel, '262524', 0], [/aon center/i, piers, 'dcdad2', 2], [/prudential plaza/i, piers, 'b9b3a4', 6],
  [/tribune tower/i, piers, 'c6bfae', 3], [/wrigley building/i, frame, 'e6e4da', 9], [/crain communications|smurfit|150 north michigan/i, ribbon, 'd3d3ce', 5], [/330 north wabash/i, steel, '2b2926', 0], [/333 wacker/i, curtain, '4d8071', 2], [/merchandise mart/i, frame, 'cfc3a6', 3], [/london guarantee/i, frame, 'cdc3a8', 6],
  [/marina city/i, balcony, 'b3ada0', 12],
  [/trump/i, curtain, '7f94a3', 2], [/seagram/i, steel, '3c2f22', 2], [/lever house/i, curtain, '5f8784', 2], [/metlife building/i, grid, 'a9a396', 4], [/equitable building/i, frame, 'bdb298', 8],
  [/flatiron/i, frame, 'c5b799', 9], [/woolworth/i, piers, 'd4ccb6', 3], [/one world trade|freedom tower/i, curtain, '7c97ab', 1], [/transamerica/i, ribbon, 'd9d8d2', 4],
  [/salesforce tower/i, curtain, '92a4ae', 1], [/the shard/i, curtain, '93a6b0', 1], [/gherkin|30 st mary axe/i, curtain, '4f6a76', 8], [/lloyd's/i, steel, '8d9296', 9], [/walkie|20 fenchurch/i, curtain, '7e94a0', 2],
  [/burj khalifa/i, curtain, '93a2ab', 1], [/tour montparnasse/i, steel, '33302c', 2], [/wells fargo capitol/i, curtain, '93a08f', 2], [/pnc plaza/i, curtain, '8399a5', 2],
]

const pick = (list, seed) => list[Math.floor(seed % 1 * list.length)]
function choose(rows, seed) {
  let left = seed % 1 * rows.reduce((sum, [share]) => sum + share, 0)
  for (const row of rows) if ((left -= row[0]) < 0) return row
  return rows.at(-1)
}

export function cityAt(lat, lon) {
  return CITIES.find(({ at, reach }) => Math.hypot((lat - at[0]) * 111, (lon - at[1]) * 111 * Math.cos(lat * Math.PI / 180)) < reach)
}

export const isUrban = building => URBAN.has(building.kind) || building.core && building.kind === 'rowhouse'

/** Map makers note the colour of fresh paint. Outside, no wall is as pale or as strong as that. */
export function weathered(paint) {
  const light = bright(paint), dim = light > 178 ? (178 + (light - 178) * .4) / light : 1
  const strong = Math.max(...paint) - Math.min(...paint), keep = strong > 34 ? (34 + (strong - 34) * .3) / strong : 1
  return paint.map(value => Math.round((light + (value - light) * keep) * dim))
}

const bright = colour => colour[0] * .3 + colour[1] * .59 + colour[2] * .11

/** Everything about one front that the shader needs. Every choice has its own seed, so it never changes. */
export function urbanLook(building, city) {
  const { kind, seed, style, height, name = '', material, paint } = building
  const region = REGIONS[city?.region ?? style] ?? REGIONS.europe
  const tables = { ...region, ...city }
  const size = height > 48 ? 'high' : height > 19 ? 'mid' : 'low'
  let [, family, colours] = choose(tables[size], seed * 191)
  let colour, variant = Math.floor(seed * 733 % 1 * 16)
  const homes = kind === 'apartments' || kind === 'rowhouse'
  if (homes && (family === steel || family === ribbon || family === curtain && size !== 'high')) {
    const rows = tables[size].filter(row => ![steel, ribbon, curtain].includes(row[1]))
    if (rows.length) [, family, colours] = choose(rows, seed * 371)
  }
  if (kind === 'deco') [family, colours] = [piers, P.limestone]
  if (building.domed) [family, colours] = [classical, P.white]
  else if (kind === 'civic') [family, colours] = height > 40 ? [family, colours] : seed * 37 % 1 < .55 ? [classical, style === 'britain' ? P.portland : P.limestone] : [frame, style === 'america' || style === 'south' ? P.red : colours]
  if (kind === 'pavilion') [family, colours] = seed * 37 % 1 < .5 ? [curtain, P.green] : [grid, P.limestone]
  // What the map says about the walls wins.
  if (material === 'glass') [family, colours] = [curtain, choose([[.6, 0, P.blue], [.2, 0, P.green], [.2, 0, P.silver]], seed * 83)[2]]
  else if (material === 'brick' && ![sash, georgian].includes(family)) [family, colours] = style === 'britain' ? [georgian, P.redbrick] : [sash, P.red]
  else if (['stone', 'limestone', 'marble', 'granite', 'sandstone'].includes(material) && ![frame, piers, classical, paris, georgian].includes(family)) [family, colours] = [size === 'high' ? piers : frame, P.limestone]
  else if (['concrete', 'cement_block'].includes(material) && ![grid, balcony, ribbon, tiled].includes(family)) [family, colours] = [homes ? balcony : grid, P.concrete]
  else if (material === 'metal' && ![steel, curtain, ribbon].includes(family)) [family, colours] = [size === 'low' ? ribbon : steel, P.dark]
  else if (material === 'plaster' && ![shutters, paris, georgian].includes(family)) [family, colours] = [shutters, P.stucco]
  if (paint) {
    colour = weathered(paint)
    const [r, g, b] = paint, light = bright(paint)
    if (!material && [curtain, steel].includes(family) && light > 150 && r > b) family = size === 'high' ? piers : frame
    if (!material && light < 75 && Math.max(r, g, b) - Math.min(r, g, b) < 40 && size === 'high') family = steel
    if (!material && b > r + 16 && size !== 'low') family = curtain
    // Glass is never as pale as its tag.
    if (family === curtain && light > 160) colour = paint.map((value, i) => Math.round(value * .35 + [106, 131, 148][i] * .65))
  }
  const known = KNOWN.find(([pattern]) => pattern.test(name))
  if (known) {
    family = known[1]
    colour = hex(known[2])
    variant = known[3]
  }
  colour ??= pick(colours, seed * 577).map(value => Math.max(0, Math.min(255, Math.round(value * (.94 + seed * 911 % 1 * .12)))))
  const mansard = homes && [paris, frame, georgian, shutters].includes(family) && (city?.mansard || !city && style === 'europe' && seed * 97 % 1 < .3)
  return { family, colour, variant, homes, mansard }
}

const BAY = { [sash]: 2.5, [frame]: 5.2, [piers]: 3, [ribbon]: 6, [curtain]: 1.6, [steel]: 1.7, [grid]: 3.4, [balcony]: 4.6, [paris]: 2.7, [georgian]: 2.6, [shutters]: 3.1, [tiled]: 3.3, [classical]: 4.2, [panels]: 3.6 }
const STOREY = { [paris]: 3.2, [georgian]: 3.1, [shutters]: 3.3, [balcony]: 3, [tiled]: 3.1, [sash]: 3.2, [classical]: 4.4, [panels]: 3.2 }

/** The walls of one ring as runs without sharp corners, so that a round tower has one row of windows. */
export function wallRuns(ring, hole) {
  let turn = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) turn += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
  // Go round so that the outside is always on the right.
  const points = turn > 0 !== Boolean(hole) ? ring.slice() : ring.slice().reverse()
  const sides = points.map((a, i) => {
    const b = points[(i + 1) % points.length], width = Math.hypot(b[0] - a[0], b[1] - a[1])
    return { a, b, width, n: width ? [(b[1] - a[1]) / width, (a[0] - b[0]) / width] : [1, 0] }
  }).filter(({ width }) => width > .03)
  if (!sides.length) return []
  const sharp = i => {
    const p = sides[(i + sides.length - 1) % sides.length].n, q = sides[i].n
    return p[0] * q[0] + p[1] * q[1] < .90
  }
  let first = sides.findIndex((_, i) => sharp(i))
  if (first < 0) first = 0
  const runs = []
  for (let k = 0; k < sides.length; k++) {
    const i = (first + k) % sides.length
    if (!k || sharp(i)) runs.push({ sides: [], width: 0 })
    const run = runs.at(-1)
    sides[i].from = run.width
    run.sides.push(sides[i])
    run.width += sides[i].width
  }
  return runs
}

/** Mouldings that run around the building: strips between points given as distance out and height. */
function moulding(mesh, runs, profile, colour) {
  const sides = runs.flatMap(run => run.sides)
  // Only fronts that people see from the street are dressed.
  const dressed = side => !side.party && !side.plain && side.width >= .3
  const corner = (side, end, out) => {
    const i = sides.indexOf(side), other = sides[(i + (end ? 1 : sides.length - 1)) % sides.length]
    const point = end ? side.b : side.a
    const joined = other && dressed(other) && Math.hypot((end ? other.a : other.b)[0] - point[0], (end ? other.a : other.b)[1] - point[1]) < .1
    if (!out) return point
    if (!joined) return [point[0] + side.n[0] * out, point[1] + side.n[1] * out]
    const x = side.n[0] + other.n[0], y = side.n[1] + other.n[1], along = Math.max(.55, (x * side.n[0] + y * side.n[1]))
    return [point[0] + x / along * out, point[1] + y / along * out]
  }
  sides.forEach(side => {
    if (!dressed(side)) return
    for (let k = 1; k < profile.length; k++) {
      const [o0, z0] = profile[k - 1], [o1, z1] = profile[k]
      const rise = z1 - z0, out = o1 - o0, size = Math.hypot(rise, out) || 1
      const normal = [side.n[0] * rise / size, side.n[1] * rise / size, -out / size]
      const p = corner(side, false, o0), q = corner(side, true, o0), r = corner(side, true, o1), s = corner(side, false, o1)
      const start = mesh.vertex([...p, z0], 0, k * .3, 0, 0, colour, normal, PLAIN, BLANK)
      mesh.vertex([...q, z0], side.width, k * .3, 0, 0, colour, normal, PLAIN, BLANK)
      mesh.vertex([...r, z1], side.width, k * .3 + .3, 0, 0, colour, normal, PLAIN, BLANK)
      mesh.vertex([...s, z1], 0, k * .3 + .3, 0, 0, colour, normal, PLAIN, BLANK)
      mesh.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
    }
    // Where it stops at a bare wall its end is closed, or one would look into a thin sheet.
    for (const end of [false, true]) {
      const i = sides.indexOf(side), other = sides[(i + (end ? 1 : sides.length - 1)) % sides.length], at = end ? side.b : side.a, next = end ? other.a : other.b
      if (dressed(other) && Math.hypot(next[0] - at[0], next[1] - at[1]) < .1) continue
      const way = end ? 1 : -1, normal = [-side.n[1] * way, side.n[0] * way, 0]
      const first = mesh.count
      for (const [o, z] of profile) mesh.vertex([at[0] + side.n[0] * o, at[1] + side.n[1] * o, z], o, z - profile[0][1], 0, 0, colour, normal, PLAIN, BLANK)
      for (let k = 2; k < profile.length; k++) mesh.indices.push(first, ...(end ? [first + k, first + k - 1] : [first + k - 1, first + k]))
    }
  })
}

/** Water tanks on legs, as they stand on old roofs in New York and Chicago. */
function waterTank(mesh, [x, y], base) {
  const wood = [104, 84, 66], radius = 1.7, low = base + 3, high = low + 3.6, count = 10
  for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) mesh.box([x + i * 1.05, y + j * 1.05], .12, .12, [1, 0], base, low, [70, 68, 66])
  const at = k => [Math.cos(k / count * 2 * Math.PI), Math.sin(k / count * 2 * Math.PI)]
  for (let k = 0; k < count; k++) {
    const p = at(k), q = at(k + 1), m = at(k + .5)
    mesh.wall([x + p[0] * radius, y + p[1] * radius], [x + q[0] * radius, y + q[1] * radius], low, high, low, 3.6, m, wood, PLAIN, BLANK)
    mesh.polygon([[x + p[0] * (radius + .15), y + p[1] * (radius + .15), high], [x + q[0] * (radius + .15), y + q[1] * (radius + .15), high], [x, y, high + 1.3]], [88, 80, 72], PLAIN, { up: true })
  }
}

/** Iron landings and ladders on the street fronts of old walk-ups. */
function fireEscape(mesh, side, at, floor, ground, storey, floors) {
  const { a, n } = side, along = [-n[1], n[0]], iron = [46, 44, 42]
  const middle = out => [a[0] + along[0] * at + n[0] * out, a[1] + along[1] * at + n[1] * out]
  mesh.upClose(() => {
    for (let level = 1; level < floors; level++) {
      const z = floor + ground + level * storey - .35
      mesh.box(middle(.55), 1.7, .5, along, z, z + .06, iron)
      mesh.box(middle(1.03), 1.7, .025, along, z + .9, z + .95, iron)
      mesh.box(middle(1.03), 1.7, .02, along, z + .45, z + .48, iron)
      for (const end of [-1.68, -.56, .56, 1.68]) mesh.box([middle(1.03)[0] + along[0] * end, middle(1.03)[1] + along[1] * end], .025, .025, along, z, z + .95, iron)
      if (level === floors - 1) continue
      // A stair up to the next landing, leaning the other way each time.
      const lean = level % 2 ? 1 : -1, foot = middle(.62), start = [foot[0] - along[0] * 1.2 * lean, foot[1] - along[1] * 1.2 * lean, z], end = [foot[0] + along[0] * 1.1 * lean, foot[1] + along[1] * 1.1 * lean, z + storey]
      const wide = .28
      const face = [start, end].map(p => [[p[0] - n[0] * wide, p[1] - n[1] * wide, p[2]], [p[0] + n[0] * wide, p[1] + n[1] * wide, p[2]]])
      mesh.polygon([face[0][0], face[0][1], face[1][1], face[1][0]], iron, PLAIN, { up: true })
    }
  })
}

const inside = (ring, x, y) => {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j]
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) hit = !hit
  }
  return hit
}

/**
 * All walls of one city building, from the street to the parapet.
 * at: { floor: z of the ground floor, foot: where walls start, eave, wallTop, mansard, pitched }
 * around: { roadNear, near(x, y): buildings whose walls could touch, city }
 */
export function raiseCity(mesh, building, { floor, foot, eave, wallTop, mansard, pitched }, { roadNear, near, city }) {
  const { metres, seed, kind } = building
  const { family, colour, variant, homes } = urbanLook(building, city)
  const raised = building.bottom > 1, low = wallTop < 6.5
  const attic = mansard
  const glazed = [curtain, steel, balcony].includes(family)
  const usual = STOREY[family] ?? (homes ? 3.1 : 3.9)
  const runs = metres.flatMap((ring, index) => wallRuns(ring, index > 0))

  // Shops line the streets of a centre, but not every front of flats has one.
  const shops = !raised && !glazed && kind !== 'civic' && (kind === 'shop' || kind === 'pavilion' || building.core || !homes || seed * 47 % 1 < .4) && seed * 53 % 1 < (homes ? .72 : .93)
  const wish = raised ? 0 : low ? Math.max(2.7, wallTop - .1) : glazed && wallTop > 25 ? 5.4 : shops ? 4.2 : kind === 'civic' || wallTop > 40 ? 4.8 : 3.6
  // Four bits say how tall the ground floor is, in steps of 30 cm.
  const step = raised ? 0 : Math.max(1, Math.min(15, Math.round((Math.min(wish, wallTop) - 2.4) / .3)))
  const ground = step ? 2.4 + step * .3 : 0
  const above = Math.max(0, wallTop - ground)
  const known = building.floors && !building.parent ? building.floors - (raised ? 0 : 1) : 0
  const floors = above < 2 ? 0 : known > 0 && above / known > 2.5 && above / known < 5.6 ? known : Math.max(1, Math.round(above / usual))
  const storey = floors ? above / floors : 0
  const parapet = mansard || pitched ? 0 : building.parent && raised && wallTop < 4 ? 0 : Math.min(1.1, .35 + wallTop * .03)
  const top = eave + parapet

  mesh.family = family + step * 16
  const fronts = raised ? undefined : building.fronts ??= []
  const neighbours = building.touching && !building.parent ? [...near(...building.centre)].filter(other => other !== building && other.touching) : []
  let best
  for (const run of runs) {
    const bays = Math.max(1, Math.round(run.width / (BAY[family] * (.92 + seed * 17 % 1 * .16))))
    const bay = run.width / bays
    for (const side of run.sides) {
      const middle = [(side.a[0] + side.b[0]) / 2 + side.n[0] * .7, (side.a[1] + side.b[1]) / 2 + side.n[1] * .7]
      let role = ROLE.street, neighbour
      if (neighbours.length && side.width > .8) neighbour = neighbours.find(other => inside(other.metres[0], ...middle))
      if (neighbour) {
        side.party = true
        // A taller tower keeps its windows above the roof next door.
        if (building.height < 38 || neighbour.height >= building.height) role = ROLE.party
      } else if (run.width > 3) {
        const road = !building.parent || !raised ? roadNear(...middle, 36) : undefined
        side.street = Boolean(road) && (road.at[0] - middle[0]) * side.n[0] + (road.at[1] - middle[1]) * side.n[1] > road.distance * .5
        // Backs show only on old masonry. A tower looks the same all around, and so does a capitol.
        if (!side.street && !raised && PLAIN_BACKS.has(family) && kind !== 'pavilion' && !building.domed && building.height < 60) role = ROLE.back
        side.plain = !side.street && wallTop < 60
      }
      const flags = role + (attic ? ATTIC : 0) + (shops && role === ROLE.street ? SHOPS : 0) + variant * 16
      const start = mesh.count
      for (const [point, u, z] of [[side.a, side.from, foot], [side.b, side.from + side.width, foot], [side.b, side.from + side.width, top], [side.a, side.from, top]]) {
        mesh.vertex([point[0], point[1], z], u, z - floor, bays * 2048 + run.width, floors * 2048 + wallTop, colour, [side.n[0], side.n[1], 0], CITY_WALL, flags)
      }
      mesh.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
      if (fronts && side.street && side.width > 3 && role === ROLE.street) {
        fronts.push({ a: side.a, b: side.b, n: side.n, floor, sign: ground - .6, ground, bay: run.sides.length === 1 ? bay : side.width / Math.max(1, Math.round(side.width / bay)) })
        if (!(side.width < best?.width)) best = side
      }
    }
  }
  mesh.family = 0

  // Cornice, courses and parapet.
  const stone = colour.map((value, i) => Math.round(value * .55 + [200, 194, 178][i] * .45))
  const old = [sash, frame, piers, paris, georgian, classical, shutters].includes(family)
  const tall = wallTop > 60
  if (!raised || wallTop > 3) {
    if (old && !building.parent) {
      const out = family === georgian ? .22 : family === piers ? .18 : Math.min(1.1, .35 + wallTop * .012 + (variant % 4) * .08)
      const metal = family === sash && variant % 5 < 2 ? [92, 86, 78] : stone
      const attach = attic && !mansard ? eave - storey : top
      const crown = () => moulding(mesh, runs, tall ? [[0, attach - 1.1], [out, attach - .5], [out + .05, attach], [-.35, attach + .02]]
        : [[0, attach - .85], [out * .8, attach - .3], [out + .05, attach], [-.35, attach + .02]], metal)
      // A tower's crown shows for miles. On a low street it is too thin to see from afar.
      if (wallTop > 40) crown()
      else mesh.upClose(crown)
      if (!raised && !low && ground && wallTop > 7) mesh.upClose(() => moulding(mesh, runs, [[0, floor + ground - .10], [.18, floor + ground], [.16, floor + ground + .2]], stone))
    } else {
      const cap = glazed ? [112, 116, 118] : stone
      const rim = () => moulding(mesh, runs, [[.06, top - .16], [.06, top], [-.32, top]], cap)
      if (wallTop > 40 && !raised) rim()
      else mesh.upClose(rim)
    }
  }
  if (city?.escapes && best && family === sash && homes && floors >= 3 && floors <= 6 && best.width > 7 && seed * 61 % 1 < .7 && mesh.escapes < MOST_ESCAPES) {
    const before = mesh.fine.length
    fireEscape(mesh, best, best.width * (.3 + seed * 23 % 1 * .4), floor, ground, storey, floors)
    mesh.escapes += (mesh.fine.length - before) / 3
  }

  if (building.parent || mansard || pitched) return { fronts, top }
  // What stands on the roof: a plant room, lift heads, and tanks where the city has them.
  const [ring] = metres
  const angle = mainAngle(ring), dir = [Math.cos(angle), Math.sin(angle)]
  const [x, y] = building.centre
  const fits = (px, py, i, j) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].every(([s, t]) => inside(ring, px + dir[0] * i * s - dir[1] * j * t, py + dir[1] * i * s + dir[0] * j * t))
  if (building.area > 420 && wallTop > 16) {
    const reach = Math.sqrt(building.area) * .30, wide = reach * (.8 + seed * 29 % 1 * .5), deep = reach * (.7 + seed * 41 % 1 * .4)
    if (fits(x, y, wide + 1, deep + 1)) mesh.box([x, y], wide, deep, dir, eave, eave + (tall ? 6.5 : 3.6), glazed ? [104, 108, 110] : colour.map(value => Math.round(value * .82)))
  }
  if (city?.tank && old && wallTop > 17 && building.area > 180 && seed * 67 % 1 < city.tank) {
    const away = Math.sqrt(building.area) * .30, spot = [x + dir[0] * away, y + dir[1] * away]
    if (fits(...spot, 2.2, 2.2)) waterTank(mesh, spot, eave)
  }
  return { fronts, top }
}
