import { isPyramid } from './landmarks.js'

// Works out what a building is from everything open maps say about it: its tags,
// the shops and schools inside it, the land around it, its size and its
// neighbours. Most homes have no tags at all, so size and setting must do.
const TYPES = {
  house: 'house', detached: 'house', bungalow: 'house', cabin: 'house', farm: 'house', semidetached_house: 'house', semi: 'house',
  static_caravan: 'house', trullo: 'house', stilt_house: 'house', residential: undefined, terrace: 'rowhouse',
  garage: 'garage', garages: 'garage', carport: 'garage', shed: 'shed', hut: 'shed', outbuilding: 'shed', allotment_house: 'shed',
  barn: 'barn', farm_auxiliary: 'barn', stable: 'barn', cowshed: 'barn', sty: 'barn', agricultural: 'barn', silo: 'silo', storage_tank: 'silo',
  greenhouse: 'greenhouse', glasshouse: 'greenhouse',
  apartments: 'apartments', dormitory: 'apartments', hotel: 'apartments', ger: 'house',
  retail: 'shop', supermarket: 'shop', kiosk: 'shop', commercial: undefined, office: 'office', bank: 'shop',
  industrial: 'warehouse', warehouse: 'warehouse', factory: 'warehouse', manufacture: 'warehouse', hangar: 'warehouse',
  transportation: 'warehouse', parking: 'parking', train_station: 'civic',
  school: 'civic', university: 'civic', college: 'civic', kindergarten: 'civic', library: 'civic', government: 'civic', public: 'civic',
  civic: 'civic', hospital: 'civic', fire_station: 'civic', post_office: 'civic', museum: 'civic', townhall: 'civic',
  church: 'church', chapel: 'church', cathedral: 'church', mosque: 'civic', synagogue: 'civic', temple: 'civic', shrine: 'civic',
  roof: 'canopy', stadium: 'civic', grandstand: 'civic',
}
const GREAT = new Set(['temple', 'mosque', 'synagogue', 'shrine', 'stadium', 'grandstand'])
const SUBTYPES = { agricultural: 'barn', religious: 'church', education: 'civic', civic: 'civic', medical: 'civic', industrial: 'warehouse' }

function fromPlace(name = '') {
  if (/school|college|university|library|town_?hall|fire|police|hospital|post_office|community|government|museum/.test(name)) return 'civic'
  if (/church|worship|christian|cathedral/.test(name)) return 'church'
  if (/farm|agricult/.test(name)) return undefined
  if (/warehouse|industrial|manufactur|storage|freight/.test(name)) return 'warehouse'
  if (/shop|store|restaurant|cafe|fast_food|bar|pub|grocery|supermarket|fuel|gas|pharmacy|bank|salon|retail|car|auto|bakery|beer|clothing/.test(name)) return 'shop'
  if (/office|lawyer|account|insur|company|professional|clinic|dentist|doctor/.test(name)) return 'office'
  return undefined
}

// What a name says about a large building that has no other tag. The United States' House of Representatives had shop windows, for the gift shop in it,
// and Rome's Palazzo Venezia was a warehouse.
const STATELY = /\b(office building|court ?house|supreme court|ministry|minist[eè]re|ministero|ministerio|department of|embassy|capitol|(town|city) hall|rathaus|h[oô]tel de ville|ayuntamiento|municipio|cabinet office|high commission|recreation center|community cent(er|re)|convento?|monaster\w+|abbey|gallery|palace|palais|palazzo|palacio|schloss|ch[aâ]teau|residenz|museum|mus[eé]e|museo|museu|library|biblioth?[eè]\w+|biblioteca|universit\w+|college|school|hospital|institute|academy|parliament|senate|bahnhof|stazione|(train|railway) station)\b/i
const LODGING = /\bh[oô]tel\b|gasthof|auberge|\binn\b|\bresort\b|\bhostel\b|casino/i
const FARM = /barn|stable|farm|ranch|\bstall|scheune|hangar|\bshed|storage|warehouse|depot|maintenance|plant\b|factory|sawmill|greenhouse/i

// Sights of which the walls are bare.
const STRONG = /\bfort|citadel|castle|\bcastel|rocca|\bwall|mauer|statue|monument|memorial|tomb|mausol|pyramid|\barc\b|\barch|\barco|gate\b|tor\b|temple|tempio|parthenon|stele|pagoda|ruin|bridge|amphi|arena|stadi/i

/** Gates, temples, arenas and ruins, which stand open to the sky or on columns. */
export const isOpen = ({ type, name }) => GREAT.has(type) || /\barc\b|\barch|\barco|gate\b|tor\b|temple|tempio|parthenon|ruin|bridge|amphi|arena|stadi/i.test(name ?? '')

/** How high a building is on average that is mapped piece by piece. The map often knows only the lobby of the whole, or nothing: PENN 1 is 7 metres high on it. */
export function massOf({ area }, pieces) {
  const tall = ({ height, floors }) => height ?? (floors ?? 0) * 3.6
  return Math.min(Math.max(0, ...pieces.map(tall)), pieces.reduce((sum, piece) => sum + Math.max(0, tall(piece) - (piece.bottom ?? 0)) * piece.area, 0) / area)
}

/**
 * building: { area, long, wide, height, floors, type, subtype, place }
 * setting: { land, homes, neighbours, touching, bigger, typical }
 *   land: mapped land use, neighbours: buildings of house size or more within 120 m,
 *   touching: shares walls, bigger: metres to the nearest larger building, typical: median area nearby,
 *   core: among the towers of a city centre, suburb: many American houses within 300 m, and more buildings of its size next to it, blocks: how many of those.
 */
export function identify(building, setting) {
  const { area, long, wide, floors } = building
  const told = building.height ?? (floors ? floors * 3.1 : undefined)
  const tall = building.mass >= 45 && building.mass > (told ?? 0) * 1.5 ? building.mass : told ?? 0
  if (isPyramid(building)) return 'monument'
  // Temples and arenas mapped piece by piece are walls of stone or concrete, not floors of flats.
  if (area < 1500 && !(floors > 1) && /\b(memorial|monument|monumento|statue|estatua|obelisk|obelisco|denkmal)\b|^column |colonne /i.test(building.name ?? '') && !/museum|hospital|library|hall|centre|center|church|chapel|school|hotel/i.test(building.name)) return 'monument'
  if (building.hasParts && GREAT.has(building.type)) return building.material === 'glass' ? 'tower' : 'monument'
  const tagged = TYPES[building.type] ?? SUBTYPES[building.subtype]
  // A tag can be sloppy, but size can only overrule it when the tag is impossible.
  if (tagged === 'house' && (tall > 22 || area > 2200)) return 'apartments'
  if (tagged === 'office' && tall > 60) return 'tower'
  // Nobody has a clapboard house or a garden shed between skyscrapers.
  // But towers also look down on old streets of houses, which stand free and among others of their size.
  if (setting.core && tagged === 'house' && !setting.touching && area < 420 && setting.neighbours > 6 && setting.typical < 340) return 'house'
  if (setting.core && ['house', 'garage', 'shed', 'barn'].includes(tagged)) return area < 420 && tagged === 'house' ? 'rowhouse' : 'pavilion'
  if (tagged) return tagged
  if (/colosse|coliseum|amphithea|arena d|anfiteat/i.test(building.name ?? '')) return 'arcade'
  if (/rockefeller|empire state|chrysler building/i.test(building.name ?? '')) return 'deco'
  if (building.hasParts && building.subtype === 'entertainment') {
    // Sights. A wide one without columns is a palace, and has windows all along: the Doge's Palace, or the Procuratie around St. Mark's Square.
    if (building.material === 'glass') return 'tower'
    return area > 900 && tall < 60 && !(building.columns > 5) && !STRONG.test(building.name ?? '') ? 'civic' : 'monument'
  }
  if (tall >= 70 || floors >= 20) return 'tower'

  const residential = building.subtype === 'residential' || building.type === 'residential' || setting.land === 'residential'
  const business = ['commercial', 'retail', 'industrial'].includes(setting.land) || building.subtype === 'commercial'
  const rural = setting.neighbours < 7
  const open = setting.land === 'park' && !rural
  if (area < 14) return setting.core || open ? 'kiosk' : 'shed'
  if ((setting.core || open) && area < 62 && tall < 6) return 'kiosk'
  if (area < 62 && setting.bigger < 45 && tall < 6) return area < 24 ? 'shed' : 'garage'
  // The national list knows homes for one family, also where a cellar that opens downhill makes them as tall as flats, and where several under one roof share their walls.
  // A wall shared in a suburb makes no row houses of them, as long as each has the room of a home of its own.
  const alone = !setting.touching || (setting.suburb || building.facts?.year > 1950) && area > 150 * Math.max(1, building.homes ?? 1)
  if (building.listed && building.facts.home && !(building.facts.floors > 3) && !setting.core && alone && area < Math.max(800, Math.min(2600, building.homes * 480)) && tall < 17) return 'house'
  const name = building.name ?? '', lodging = LODGING.test(name) && !/h[oô]tel (de ville|dieu)/i.test(name)
  if (area > 900 && !lodging && STATELY.test(name)) return 'civic'
  const place = area > 90 && !(residential && area < 420) ? fromPlace(building.place) : undefined
  if (place) return place === 'shop' && tall > 16 ? (residential ? 'apartments' : 'office') : place

  if (tall >= 11.5 || floors >= 4) {
    if (building.subtype === 'commercial' || setting.land === 'commercial') return 'office'
    return tall > 45 && !residential ? 'office' : 'apartments'
  }
  // Cafes, ticket halls and park buildings, and low shops at the foot of the towers.
  if (open && area < 2600) return 'pavilion'
  if (setting.core && !(setting.touching && residential)) return setting.touching || business || area > 260 ? 'shop' : 'pavilion'
  if (setting.touching && area < 420) return area < 160 || residential ? 'rowhouse' : 'apartments'
  // A long ranch house or one with wings is still a house.
  // Blocks among homes, on no map but as a shape: two or four homes under one roof with drives of their own, flats, or rows of town houses.
  if (setting.suburb && setting.blocks > 3 && !business && setting.land !== 'industrial' && area > 430 && area < 1000 && wide > 15 && long < 46) return 'house'
  if (setting.suburb && !business && setting.land !== 'industrial' && area > 430 && area < 2600 && wide > 9 && wide < 34 && long > wide * 1.6 && long > 34) return 'apartments'
  if (rural && !business) {
    if (area <= 430 && long < 42 && wide > 3.6) return 'house'
    // Nobody gives a barn a name, or draws it piece by piece: the red gate of the Taj Mahal was one of sheet metal.
    if ((name || building.hasParts) && !FARM.test(name)) return lodging ? 'apartments' : 'civic'
    if (area > 2600) return 'warehouse'
    return 'barn'
  }
  if (setting.land === 'industrial') return area > 160 ? 'warehouse' : 'shed'
  if (setting.land === 'retail') return 'shop'
  if (setting.land === 'commercial') return area > 700 && tall > 7 ? 'office' : 'shop'
  if (area <= 520) return 'house'
  const amongHomes = residential || setting.typical < 340
  if (area <= 950 && amongHomes) return tall > 8.5 ? 'apartments' : 'house'
  if (area > 3200) return residential ? 'civic' : 'warehouse'
  return amongHomes ? 'apartments' : 'shop'
}

/** What people build with here. Rough regions, since that is how styles really change. */
export function styleAt(lat, lon) {
  if (lon > -170 && lon < -50 && lat > 24.5) {
    // Stucco and clay tiles reach from southern California to New Mexico.
    if (lat < 36.6 && lon < -103) return 'southwest'
    if (lat < 33.5 && lon < -96) return 'south'
    return lat < 33 ? 'south' : 'america'
  }
  if (lat > 49.8 && lat < 60.9 && lon > -11 && lon < 1.9) return 'britain'
  if (lat > 34 && lat < 45.8 && lon > -10 && lon < 40 && !(lat > 44.4 && lon < 6)) return 'mediterranean'
  if (lat > 55 && lon > 4 && lon < 45) return 'nordic'
  if (lat > 44 && lon > -6 && lon < 45) return 'europe'
  if (lat > 30 && lat < 46 && lon > 128 && lon < 146) return 'japan'
  if (lat < -10 && lon > 110) return 'australia'
  if (Math.abs(lat) < 30) return 'tropics'
  return 'europe'
}

const hex = value => [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4), 16)]
const palettes = new Map()
function palette(text) {
  if (!palettes.has(text)) palettes.set(text, text.split(' ').map(hex))
  return palettes.get(text)
}
const US_SIDING = palette('e6e4dc dcd7c8 c9c5b8 b9bfc2 9fb0b8 a9b29a d8c9a6 8f9aa0 cfcac4 efece4')
const BRICK = palette('8e5442 9c6048 7d4a3b a56f56 6f4438')
const SHINGLE = palette('4a4744 5a5550 3d3f42 6a5f54 55504c 73695f')
const TILE = palette('a0593c b06a47 94502f a8644a 8a4b34')
// New desert suburbs have flat concrete tiles in browns and greys, with red clay here and there.
const DESERT_TILE = palette('8c7763 9e8872 7b6a5d 86695b 927463 776f69 948270')
const STYLES = {
  america: { walls: [[1, .72, US_SIDING], [2, 1, BRICK]], roof: [20, SHINGLE], pitch: .50, hip: .28, eave: .45, garage: .62, porch: .55, floor: 2.75 },
  south: { walls: [[2, .62, BRICK.concat(palette('b58f74 c2a184'))], [1, 1, US_SIDING]], roof: [20, SHINGLE], pitch: .48, hip: .66, eave: .5, garage: .66, porch: .5, floor: 2.9 },
  southwest: { walls: [[3, 1, palette('d3c3a8 c6b397 ddd0ba bfa88c cbbda6 b9ac99')]], roof: [21, DESERT_TILE], pitch: .30, hip: .6, eave: .5, garage: .7, porch: .3, floor: 2.9 },
  britain: { walls: [[2, .74, BRICK.concat(palette('a8765a b58a68'))], [3, 1, palette('e4dfd2 d9d2c0 cfc9bb')]], roof: [21, palette('5a4a44 6e4a3c 4c4a4c 7c4f3e')], pitch: .72, hip: .3, eave: .25, garage: .15, porch: .2, floor: 2.6 },
  europe: { walls: [[3, 1, palette('ece7da e2d6bd d9ccb4 e8dcc8 d6cfc4 e5cfa8')]], roof: [21, palette('8a4b38 9a5540 6e443a 5a4e4a 7d5142')], pitch: .84, hip: .25, eave: .5, garage: .15, porch: .12, floor: 2.8 },
  mediterranean: { walls: [[3, 1, palette('e8d8b8 dfc498 e9e2d2 d9b288 e3cda6 d6a57e')]], roof: [21, TILE], pitch: .36, hip: .55, eave: .4, garage: .1, porch: .15, floor: 3 },
  nordic: { walls: [[1, 1, palette('8f3a30 a34a38 d9cfae e6e2d6 c79a4e 6f7f86')]], roof: [21, palette('4a4442 6e4238 3e4042')], pitch: .70, hip: .1, eave: .45, garage: .2, porch: .3, floor: 2.6 },
  japan: { walls: [[3, .7, palette('ddd8cd cfc8bb e6e3dc b8b2a8')], [1, 1, palette('8a7a68 a3988a c9c4ba')]], roof: [21, palette('4a4e55 3e4148 5a5a5c 6b4a40')], pitch: .46, hip: .6, eave: .6, garage: .15, porch: .1, floor: 2.7 },
  australia: { walls: [[2, .6, BRICK.concat(palette('b8916e'))], [1, 1, US_SIDING]], roof: [21, palette('8a5140 5a5554 6e6a66 9a5e48')], pitch: .42, hip: .75, eave: .6, garage: .6, porch: .4, floor: 2.8 },
  tropics: { walls: [[3, 1, palette('e6d9b8 d8b48c c9d2c0 e2c0a0 d9d4c8 b9cdd0 e8cf8a')]], roof: [22, palette('8a6a58 9aa0a2 7a4a3c a6a49c')], pitch: .30, hip: .3, flat: .45, eave: .5, garage: .08, porch: .3, floor: 2.9 },
}

const pick = (list, seed) => list[Math.floor(seed * 7919 % 1 * list.length)]

/** Colours, wall material and roof for one building. Every choice comes from its own seed, so it never changes. */
export function dress(kind, style, seed, building = {}) {
  const local = STYLES[style] ?? STYLES.europe
  const wall = local.walls.find(([, share]) => seed * 31 % 1 < share)
  const [roofKind, roofs] = local.roof
  const home = { wall: wall[0], colour: pick(wall[2], seed), roof: roofKind, roofColour: pick(roofs, seed + .37), pitch: local.pitch * (.86 + seed * 13 % 1 * .28),
    shape: seed * 57 % 1 < (local.flat ?? 0) ? 'flat' : seed * 57 % 1 < (local.flat ?? 0) + local.hip ? 'hip' : 'gable', eave: local.eave,
    garage: seed * 83 % 1 < local.garage, porch: seed * 97 % 1 < local.porch, chimney: seed * 43 % 1 < .5, floor: local.floor }
  const plain = { roof: 23, roofColour: pick(palette('8a8880 9a978e 75746f a6a298 6b6a68'), seed), shape: 'flat', pitch: 0, eave: 0, floor: 3.2 }
  // Tall buildings wear stone, glass and pale brick. Bright red belongs on low streets.
  const old = style === 'america' && seed * 19 % 1 < .42
  const lofty = pick(palette('b9ab94 a7978a c4b8a2 9c8478 8f7a6e b0a698'), seed)
  const made = {
    house: home,
    rowhouse: { ...home, garage: false, porch: false, eave: .2 },
    garage: { ...home, wall: 5, garage: true, porch: false, chimney: false, shape: home.shape === 'flat' ? 'flat' : 'gable', eave: .25 },
    shed: { ...home, wall: 5, colour: pick(palette('8a6f56 9c8a74 b9b2a4 7d6a58 8a3b30'), seed), garage: false, porch: false, chimney: false, shape: 'gable', pitch: .42, eave: .2 },
    barn: { wall: 4, colour: style === 'america' && seed * 7 % 1 < .55 ? hex('8a3a2e') : pick(palette('a9a79e 8f8a7e b8b4a8 7f8a86 c8c4ba 6f5a48'), seed), roof: 22, roofColour: pick(palette('8f9496 a8aaa8 7a5a4c 6d7274 b4b2aa'), seed),
      shape: 'gable', pitch: .42, eave: .35, floor: 4 },
    warehouse: { ...plain, wall: 10, colour: pick(palette('c4c6c4 b0b5b8 d2cfc6 9ea8ac bfb6a4 8d99a2'), seed), floor: 5 },
    apartments: { ...plain, wall: 6, colour: style === 'america' || style === 'britain' ? pick(BRICK.concat(palette('c4b49a b8a890 a89888')), seed) : pick(palette('dccfb4 d6c6a6 e2d8c4 cbbfa8 c9b89a ddd6c8'), seed),
      ...(style === 'europe' || style === 'mediterranean' ? { roof: style === 'europe' ? 22 : 21, roofColour: style === 'europe' ? pick(palette('5f666c 6a7076 7d5142 565c62'), seed) : pick(TILE, seed), shape: 'mansard' } : {}) },
    shop: { ...plain, wall: 11, colour: pick(palette('c9bda6 b39a80 d6d0c2 9c6048 a8a49a bfae92'), seed), floor: 4.2 },
    pavilion: { ...plain, wall: 11, colour: pick(palette('cfc8b8 b9b4a8 d8d4ca a8a296 c2b49c'), seed), floor: 4.2 },
    kiosk: { ...plain, wall: 15, colour: pick(palette('5c6660 6e6a62 4a5458 8a8478'), seed), floor: 3 },
    office: { ...plain, wall: 8, colour: pick(palette('b8b2a6 a59f94 c4bcae 8e8a84 9aa2a6 b7a68e'), seed), floor: 3.7 },
    tower: { ...plain, wall: seed * 19 % 1 < .5 ? 9 : 8, colour: pick(palette('8a9aa6 a8a294 b9b0a0 6f8290 c2b8a4 7a8a8e 9a8a78'), seed), floor: 3.7 },
    // Stone piers that run from the street to the sky, as New York built between the wars.
    deco: { ...plain, wall: 18, colour: pick(palette('cac3a9 c9bda2 d2c8b2 b8aa90'), seed), floor: 3.7 },
    monument: { ...plain, wall: 17, colour: hex('d6cdb8'), roofColour: hex('c9c1ae'), floor: 8 },
    arcade: { ...plain, wall: 16, colour: hex('cdb48c'), roofColour: hex('b7a583'), floor: 10.5 },
    civic: { ...plain, wall: 11, colour: pick(BRICK.concat(palette('c9b896 bfb5a2 b4a58c')), seed), floor: 3.8, ...(building.area < 900 ? { shape: 'hip', pitch: .4, eave: .5, roof: 20, roofColour: pick(SHINGLE, seed) } : {}) },
    church: { wall: 12, colour: pick(style === 'america' || style === 'south' ? palette('e8e6df 9c6048 8e5442 dcd8cc') : palette('b4aa94 a89c86 c4b89c 9a9080'), seed), roof: 20, roofColour: pick(SHINGLE, seed), shape: 'gable', pitch: .95, eave: .3, floor: 6 },
    parking: { ...plain, wall: 13, colour: hex('b0aca2'), floor: 3 },
    greenhouse: { wall: 14, colour: hex('c9d6d4'), roof: 24, roofColour: hex('c4d4d4'), shape: 'gable', pitch: .5, eave: .05, floor: 3 },
    canopy: { ...plain, wall: 15, colour: hex('c8c6c0') },
    silo: { wall: 10, colour: hex('bfc3c4'), roof: 22, roofColour: hex('a4a8aa'), shape: 'cone', pitch: .5, eave: .1, floor: 9 },
  }
  if (building.core && kind === 'rowhouse') return { ...made.rowhouse, wall: 2, colour: pick(BRICK, seed), shape: 'flat', roof: 23, roofColour: plain.roofColour }
  if (old && (kind === 'tower' || kind === 'office' && building.height > 45)) return made.deco
  if (kind === 'apartments' && building.garden) return { ...made.apartments, shape: seed * 23 % 1 < .5 ? 'hip' : 'gable', pitch: .42, eave: .5, roof: style === 'southwest' ? 21 : 20, roofColour: pick(style === 'southwest' ? palette('a08a72 9a8068 8f7a66 a48c74') : SHINGLE, seed) }
  if (kind === 'apartments' && building.height > 32) return { ...made.apartments, colour: lofty, shape: 'flat', roof: 23, roofColour: plain.roofColour }
  return made[kind] ?? home
}

/** A believable height where the survey has none. */
export function usualHeight(kind, area, seed) {
  const storeys = { house: area > 190 && seed < .35 || area < 95 ? 1.75 : seed < .55 ? 1 : 2, rowhouse: 2 + Math.round(seed), apartments: 3 + Math.round(seed * 3), office: 3 + Math.round(seed * 3), tower: 22 }[kind]
  if (storeys) return storeys * 2.9 + (kind === 'house' ? 2 : .6)
  return { pavilion: 5, kiosk: 3, garage: 3.6, shed: 2.6, barn: 6 + Math.min(5, area / 200), warehouse: 8, shop: 5.4, civic: 7.5, church: 11, parking: 9, greenhouse: 4, canopy: 4.5, silo: 14 }[kind] ?? 6
}
