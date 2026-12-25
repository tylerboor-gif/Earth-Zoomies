import { ATLAS_WIDTH, FACE_COUNT, ROW, SignAtlas, coverage, drawLettering, isEastern, sheet } from './sign-atlas.js'

// Real names over real doors. The map says which shops, cafes and offices are in a building and
// about where. Each gets a sign on the front nearest to that spot.
const SIGN = 7
const PLAIN_FACE = 0, LETTERS = 1, STRIPES = 2
const WHITE = 0, BLACK = 1, CREAM = 2, GOLD = 3, RED = 4, GREEN = 5, NAVY = 6, YELLOW = 7
const MOST_TRIANGLES = 24000
const REACH = 12

const hex = value => [0, 2, 4].map(i => parseInt(value.slice(i, i + 2), 16))
// Panel colour and letter colour, as shops of each trade like to paint them.
const paint = text => text.split(' ').map(pair => [hex(pair.slice(0, 6)), Number(pair.slice(7))])
const PAINTS = {
  food: paint('7a2420:2 1f2a24:2 232222:0 e8e2d2:4 3a2a20:2 9a3a2c:0 b98d36:1 243a52:0 e9e4d8:1 5b1f2c:3'),
  cafe: paint('24382c:2 3b2a20:2 e9e2d0:5 222222:0 5a4636:0 ece8de:1 2c4a55:0'),
  bar: paint('1c1c1e:3 2a1a18:2 14261f:3 1b2338:3 3a1518:2 222222:0'),
  shop: paint('ece9e2:1 242424:0 2c4668:0 f0ede6:4 8a2b2b:0 3f5b4c:0 dcd6c8:6 4a4a4e:0 c8963a:1 efece4:5'),
  bank: paint('1f3354:0 23402f:0 6a2328:0 e8e6e0:6 35383c:0'),
  health: paint('eceae4:5 2f6a4c:0 e9e9e6:6 2f5f7a:0'),
  office: paint('3a3b3c:0 57534b:0 2a2d31:2 6b6458:0'),
  hotel: paint('2a2320:3 4a1d22:3 1f2836:2 2b2b2b:0'),
  stage: paint('ece6d2:1 ece6d2:4'),
}
const CANVAS = paint('7a2a26:2 24463a:2 26354f:0 2b2b2b:0 8a6a3a:2 a8442e:2 e2d9c4:4 5c2434:2')

const TRADES = {
  restaurant: 'food', fast_food: 'food', ice_cream: 'cafe', cafe: 'cafe', bakery: 'cafe', bar: 'bar', beer: 'bar', alcohol_shop: 'shop',
  shop: 'shop', clothing_store: 'shop', grocery: 'shop', butcher: 'shop', music: 'shop', bicycle: 'shop', car: 'shop', laundry: 'shop', hairdresser: 'shop',
  bank: 'bank', post: 'bank', pharmacy: 'health', dentist: 'health', doctors: 'health', veterinary: 'health', hospital: 'health',
  office: 'office', town_hall: 'office', library: 'office', museum: 'office', college: 'office', art_gallery: 'office', police: 'office', school: 'office',
  lodging: 'hotel', theatre: 'stage', cinema: 'stage',
}
const NOT_SIGNED = /artwork|atm|parcel_locker|post_box|vending|ticket|food_court|apartment|charging|kindergarten|chalet|mall/

function hashOf(text) {
  let hash = 11
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash, 31) + text.charCodeAt(i) | 0
  for (const shift of [16, 13, 16]) hash = Math.imul(hash ^ hash >>> shift, 0x45d9f3b)
  return (hash >>> 0) % 99991 / 99991
}
const pick = (list, seed) => list[Math.floor(seed % 1 * list.length)]

/** What a shop would really paint over its door: without branch, address or small print. */
export function signText(name) {
  if (typeof name !== 'string') return undefined
  let text = name.replace(/\s*[（(［[].*?[)）\]］]/g, '').split(/\s[-–—|/:]\s|,|;/)[0].replace(/\s+/g, ' ').trim()
  const branch = /^(.{2,}?)[\s　]+\S{1,8}店$/.exec(text)
  if (branch) text = branch[1]
  const most = isEastern(text) ? 14 : 27
  if ([...text].length > most) {
    if (isEastern(text)) return undefined
    text = text.slice(0, most + 1).replace(/\s+\S*$/, '').replace(/\s+(&|and|of|the|at|de|for)$/i, '')
  }
  return text.length < 2 || text.length > most || !/\p{L}/u.test(text) || /https?:|www\./.test(text) ? undefined : text
}

function readNames(layer, extent) {
  const names = [], seen = new Set()
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i)
    const { name, class: kind, subclass, level } = feature.properties
    const trade = TRADES[kind]
    if (feature.type !== 1 || !trade || NOT_SIGNED.test(subclass ?? '') || level < 0) continue
    const text = signText(name)
    if (!text) continue
    const [{ x, y }] = feature.loadGeometry()[0]
    if (x < 0 || y < 0 || x >= layer.extent || y >= layer.extent) continue
    const key = `${text}/${Math.round(x / layer.extent * 250)}/${Math.round(y / layer.extent * 250)}`
    if (seen.has(key)) continue
    seen.add(key)
    names.push({ text, trade, kind, x: x * extent / layer.extent, y: y * extent / layer.extent, level: Number(level) || 0, seed: hashOf(text) })
  }
  // The places people look for come first, and the rest in no order, so that a full tile thins out evenly.
  const rank = trade => trade === 'stage' || trade === 'hotel' ? 0 : trade === 'office' ? 2 : 1
  return names.sort((a, b) => rank(a.trade) - rank(b.trade) || a.seed - b.seed)
}

/** Boxes, canvas and lettering, all in the one sign material. */
class Painter {
  constructor(mesh, atlas) {
    this.mesh = mesh
    this.atlas = atlas
  }

  /** The cell says which name to show. The shader keeps to it, so a board can be larger than its lettering. */
  face(points, uvs, colour, normal, flag, ink = 0, cell) {
    const { mesh } = this
    mesh.family = ink
    const start = mesh.count, from = cell ? cell.x + cell.y / ROW * ATLAS_WIDTH * 2 : 0
    points.forEach((point, i) => mesh.vertex(point, uvs[i][0], uvs[i][1], from, cell?.width ?? 0, colour, normal, SIGN, flag))
    for (let i = 2; i < points.length; i++) mesh.indices.push(start, start + i - 1, start + i)
  }

  plain(points, colour, normal) {
    this.face(points, points.map(() => [0, 0]), colour, normal, PLAIN_FACE)
  }

  /** One side of a board that faces n, with its lettering in the middle. Size: how tall a row of the picture is, in metres. */
  board([x, y], n, half, low, high, colour, ink, cell, size) {
    const at = (along, z) => [x - n[1] * along, y + n[0] * along, z], normal = [n[0], n[1], 0]
    const points = [at(-half, low), at(half, low), at(half, high), at(-half, high)]
    if (!cell) return this.plain(points, colour, normal)
    // Texture positions are in pixels of the picture.
    const pixel = ROW / size, tall = (high - low) / 2 * pixel, wide = half * pixel
    const across = cell.x + cell.width / 2, middle = cell.y + ROW / 2
    this.face(points, cell.vertical ? [[across + tall, middle + wide], [across + tall, middle - wide], [across - tall, middle - wide], [across - tall, middle + wide]]
      : [[across - wide, middle + tall], [across + wide, middle + tall], [across + wide, middle - tall], [across - wide, middle - tall]], colour, normal, LETTERS, ink, cell)
  }

  /** A box whose front faces n. Sides given a cell carry it too. */
  box([x, y], n, half, deep, low, high, colour, { front, back, sides, ink, size, open } = {}) {
    const right = [-n[1], n[0]]
    this.board([x + n[0] * deep, y + n[1] * deep], n, half, low, high, colour, ink, front, size)
    if (!open) this.board([x - n[0] * deep, y - n[1] * deep], [-n[0], -n[1]], half, low, high, colour, ink, back, size)
    for (const side of [-1, 1]) {
      this.board([x + right[0] * half * side, y + right[1] * half * side], [right[0] * side, right[1] * side], deep, low, high, colour, ink, sides, size)
    }
    const corner = (i, j, z) => [x + right[0] * half * i + n[0] * deep * j, y + right[1] * half * i + n[1] * deep * j, z]
    for (const [z, up] of [[low, -1], [high, 1]]) this.plain([corner(-1, -1, z), corner(1, -1, z), corner(1, 1, z), corner(-1, 1, z)], colour, [0, 0, up])
  }

  awning([x, y], n, half, out, high, drop, [colour, second], striped) {
    const right = [-n[1], n[0]], fall = Math.hypot(out, drop), slope = [n[0] * drop / fall, n[1] * drop / fall, out / fall]
    const at = (along, away, z) => [x + right[0] * along + n[0] * away, y + right[1] * along + n[1] * away, z]
    const stripes = Math.max(3, Math.round(half * 2 / .32)), flag = striped ? STRIPES : PLAIN_FACE
    const low = high - drop, hem = low - .22
    this.face([at(-half, out, low), at(half, out, low), at(half, .03, high), at(-half, .03, high)], [[0, 0], [stripes, 0], [stripes, 1], [0, 1]], colour, slope, flag, second)
    this.face([at(-half, out, hem), at(half, out, hem), at(half, out, low), at(-half, out, low)], [[0, 2], [stripes, 2], [stripes, 3], [0, 3]], colour, [n[0], n[1], 0], flag, second)
    for (const side of [-1, 1]) this.plain([at(half * side, .03, low), at(half * side, out, low), at(half * side, .03, high)], colour, [right[0] * side, right[1] * side, 0])
  }
}

const CITY = new Set(['apartments', 'shop', 'office', 'tower', 'deco', 'civic', 'pavilion', 'rowhouse', 'parking', 'kiosk'])

/** Walls of a building that face a street, for buildings that do not say so themselves. */
export function streetFronts(building, roadNear) {
  if (building.fronts) return building.fronts
  if (!CITY.has(building.kind) || building.bottom > 1) return building.fronts = []
  const [ring] = building.metres, fronts = []
  let turn = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) turn += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], width = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (width < 3) return
    const sign = turn > 0 ? 1 : -1, n = [(b[1] - a[1]) / width * sign, (a[0] - b[0]) / width * sign]
    const middle = [(a[0] + b[0]) / 2 + n[0], (a[1] + b[1]) / 2 + n[1]]
    const road = roadNear(...middle, 32)
    if (!road || (road.at[0] - middle[0]) * n[0] + (road.at[1] - middle[1]) * n[1] < road.distance * .55) return
    const ground = Math.min(4.2, building.height * .85)
    fronts.push({ a, b, n, floor: building.floor, sign: ground - .55, ground, bay: width / Math.max(1, Math.round(width / 4.2)) })
  })
  return building.fronts = fronts
}

/** Lets each name take whole bays of a front, so that signs sit over shop windows and never overlap. */
function bayRoom(front, along, bays) {
  const width = Math.hypot(front.b[0] - front.a[0], front.b[1] - front.a[1])
  const count = Math.max(1, Math.round(width / front.bay))
  front.taken ??= new Array(count).fill(false)
  bays = Math.min(bays, count)
  const wish = Math.max(0, Math.min(count - bays, Math.round(along / width * count - bays / 2)))
  for (let shift = 0; shift < Math.min(count, 5); shift++) {
    for (const first of shift ? [wish - shift, wish + shift] : [wish]) {
      if (first < 0 || first + bays > count || front.taken.slice(first, first + bays).some(Boolean)) continue
      front.taken.fill(true, first, first + bays)
      return { middle: (first + bays / 2) / count, half: width / count * bays / 2, first, count }
    }
  }
  return undefined
}

/**
 * Signs for one tile. inside(building, x, y) and near(x, y, reach) work in tile units and metres;
 * prepare(building) readies the mesh to sink and hide with that building.
 */
export function addSigns(mesh, buildings, { street, extent, toMetres, roadNear, near, inside, prepare, region }) {
  const atlas = new SignAtlas()
  const painter = new Painter(mesh, atlas)
  const names = readNames(street.poi, extent)
  const { eastern, british } = region
  const before = mesh.fine.length / 3
  let count = 0
  const enough = () => mesh.fine.length / 3 - before > MOST_TRIANGLES
  mesh.upClose(() => {
    for (const { text, trade, kind, x, y, level, seed } of names) {
      if (enough()) break
      const spot = toMetres(x, y)
      let home, closest = Infinity
      const choices = []
      for (const building of near(...spot)) {
        if (!home && inside(building, x, y)) home = building
      }
      for (const building of home ? [home] : near(...spot)) {
        for (const front of streetFronts(building, roadNear)) {
          const dx = front.b[0] - front.a[0], dy = front.b[1] - front.a[1], size = dx * dx + dy * dy
          const t = Math.max(0, Math.min(1, ((spot[0] - front.a[0]) * dx + (spot[1] - front.a[1]) * dy) / size))
          const away = Math.hypot(front.a[0] + dx * t - spot[0], front.a[1] + dy * t - spot[1])
          if (home || away < REACH) choices.push({ building, front, along: t * Math.sqrt(size), away })
          closest = Math.min(closest, away)
        }
      }
      choices.sort((a, b) => a.away - b.away)
      let done = false
      for (const { building, front, along } of choices.slice(0, 3)) {
        const room = level > 0 ? undefined : bayRoom(front, along, trade === 'stage' || kind === 'grocery' || kind === 'car' ? 3 : front.bay < 3.4 ? 2 : 1)
        if (!room) continue
        prepare(building)
        done = shopFront(painter, front, room, { text, trade, kind, seed }, { eastern, british })
        if (done) break
      }
      // Tenants upstairs, and those with no room below, hang their names over the street.
      if (!done && eastern && choices.length && trade !== 'office') {
        prepare(choices[0].building)
        done = hangingSign(painter, choices[0].front, choices[0].building, choices[0].along, { text, trade, seed })
      }
      if (done) count++
    }
    for (const building of buildings) {
      if (enough()) break
      if (!building.name || !(building.area > 500 || building.height > 30) || !CITY.has(building.kind)) continue
      const text = signText(building.name)
      const fronts = text && streetFronts(building, roadNear)
      if (!fronts?.length) continue
      const front = fronts.reduce((a, b) => Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1]) > Math.hypot(a.b[0] - a.a[0], a.b[1] - a.a[1]) ? b : a)
      const width = Math.hypot(front.b[0] - front.a[0], front.b[1] - front.a[1])
      if (width < 5) continue
      const room = bayRoom(front, width / 2, front.bay < 3.4 ? 2 : 1)
      if (!room) continue
      prepare(building)
      if (shopFront(painter, front, room, { text, trade: 'office', kind: 'name', seed: hashOf(text) }, { eastern, british })) count++
    }
  })
  mesh.family = 0
  if (!atlas.cells.size) return undefined
  const cells = [...atlas.cells.values()], { height } = atlas
  const signs = { width: ATLAS_WIDTH, height, count }
  const drawing = sheet(ATLAS_WIDTH, height)
  if (!drawing) return { ...signs, cells }
  drawLettering(drawing, cells)
  return { ...signs, data: coverage(drawing.getImageData(0, 0, ATLAS_WIDTH, height), cells) }
}

function shopFront(painter, front, room, { text, trade, kind, seed }, { british }) {
  const { a, b, n, floor, ground } = front
  const at = [a[0] + (b[0] - a[0]) * room.middle, a[1] + (b[1] - a[1]) * room.middle]
  const middle = floor + front.sign, right = [-n[1], n[0]]
  const out = (distance, along = 0) => [at[0] + n[0] * distance + right[0] * along, at[1] + n[1] * distance + right[1] * along]
  const [colour, ink] = pick(PAINTS[trade], seed * 97)
  const { atlas } = painter
  const face = isEastern(text) ? seed < .8 ? 0 : 1 : trade === 'office' || trade === 'bank' ? pick([0, 1, 3], seed * 53) : trade === 'hotel' ? pick([1, 3, 4], seed * 53)
    : trade === 'stage' ? 2 : trade === 'health' ? 0 : Math.floor(seed * 53 % 1 * FACE_COUNT)
  const cell = atlas.place(text, face)
  if (!cell) return false
  const reach = room.half - .14
  // The tallest lettering that fits the board from end to end.
  const fit = (most, half) => Math.min(most, (half * 2 - .1) * ROW / cell.width)

  if (trade === 'stage' && ground > 3.4) {
    // A marquee: a deep box over the pavement, with the name on three sides.
    const half = Math.min(reach, 5), deep = 1.15, size = fit(1.1, half)
    const side = cell.width / ROW * size < deep * 2 ? cell : undefined
    painter.box(out(deep + .02), n, half, deep, middle - .65, middle + .65, colour, { front: cell, sides: side, ink, size, open: true })
    painter.box(out(deep + .02), n, half + .06, deep + .06, middle + .65, middle + .80, hex('8a2a24'), { open: true })
    const letters = [...text]
    const tall = letters.length <= 12 && atlas.place(text, 2, true)
    if (tall) {
      const size = 1.15, high = tall.width / ROW * size + .3
      painter.box(out(.95, half - .3), right, .7, .16, middle + 1.6, middle + 1.6 + high, hex('8a2a24'), { front: tall, back: tall, ink: CREAM, size })
    }
    return true
  }
  if (trade === 'hotel') {
    const half = Math.min(reach, 2.4), deep = 1.35, size = fit(.62, half)
    painter.box(out(deep + .02), n, half, deep, middle - .30, middle + .30, colour, { front: cell, ink, size, open: true })
    return true
  }
  if (trade === 'office') {
    // Small lettering on a narrow plate, near the entrance.
    const size = fit(.46, reach), half = Math.min(reach, cell.width / ROW * size / 2 + .14)
    painter.box(out(.05), n, half, .04, middle - .24, middle + .24, colour, { front: cell, ink, size, open: true })
    return true
  }
  const high = british ? .36 : .30 + seed * 41 % 1 * .10
  const size = fit(high * 1.9, reach)
  // Some boards run the whole width of the shop, and others only as far as the name.
  const board = seed * 59 % 1 < .62 ? reach : Math.min(reach, cell.width / ROW * size / 2 + .25)
  painter.box(out(.08), n, board, .07, middle - high, middle + high, colour, { front: cell, ink, size, open: true })
  const social = ['food', 'cafe', 'bar'].includes(trade)
  if (seed * 71 % 1 < (trade === 'cafe' ? .75 : trade === 'food' ? .5 : trade === 'shop' ? .3 : .08) && ground > 3) {
    const canvas = pick(CANVAS, seed * 29), top = middle - high - .04
    painter.awning(at, n, reach, 1.1 + seed * 13 % 1 * .4, top, Math.min(.75, top - floor - 2.35), canvas, seed * 17 % 1 < .4 && top - floor > 2.6)
  } else if (kind === 'beer' && british || seed * 37 % 1 < (social ? .55 : .35)) {
    // A board on a bracket, for people who walk along the street.
    if (cell.width / ROW < 5.2) {
      const half = kind === 'beer' && british ? .42 : .48, size = (half * 2 - .06) * ROW / cell.width, tall = kind === 'beer' && british ? .52 : Math.max(.2, size * .6)
      const base = middle + high + .35 + tall, side = room.half - .35
      painter.box(out(half + .22, side), right, half, .04, base - tall, base + tall, colour, { front: cell, back: cell, ink, size })
      painter.box(out(half + .1, side), right, half + .12, .02, base + tall + .04, base + tall + .08, hex('2a2a2a'))
    }
  }
  return true
}

/** Upright boards, one above the other, on the corner between two bays. */
function hangingSign(painter, front, building, along, { text, trade, seed }) {
  const width = Math.hypot(front.b[0] - front.a[0], front.b[1] - front.a[1])
  const column = Math.max(0, Math.min(Math.floor(width / 3.2), Math.round(along / 3.2)))
  front.columns ??= new Map()
  const { atlas } = painter
  const upright = [...text].length <= (isEastern(text) ? 12 : 9)
  const cell = atlas.place(text, isEastern(text) ? 0 : 2, upright)
  if (!cell) return false
  const [colour, ink] = pick(PAINTS[trade === 'office' ? 'shop' : trade], seed * 97)
  const half = .42, size = upright ? .78 : (half * 2 - .04) * ROW / cell.width
  const tall = upright ? cell.width / ROW * size + .16 : Math.max(.5, size * 1.2)
  for (const shift of [0, 1, -1]) {
    const post = column + shift
    if (post < 0 || post * 3.2 > width) continue
    const low = front.columns.get(post) ?? front.floor + front.ground + .4
    if (low + tall > Math.min(building.roof ?? building.floor + building.height, front.floor + 26) - .3) continue
    front.columns.set(post, low + tall + .12)
    const t = Math.min(width - .2, Math.max(.2, post * 3.2)) / width, right = [-front.n[1], front.n[0]]
    const at = [0, 1].map(i => front.a[i] + (front.b[i] - front.a[i]) * t + front.n[i] * (half + .12))
    painter.box(at, right, half, .1, low, low + tall, colour, { front: cell, back: cell, ink, size })
    return true
  }
  return false
}
