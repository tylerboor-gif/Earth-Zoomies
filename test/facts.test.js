import assert from 'node:assert/strict'
import test from 'node:test'
import { blocksOf, halfOf } from '../src/facts/blocks.js'
import { blackDrive } from '../src/city/homes-style.js'
import { driveBeside, pathToDrive, straightTo, walksToStreet } from '../src/facts/drives.js'
import { houseOf } from '../src/facts/house.js'
import { isListed, listUrl, readList, takeList } from '../src/facts/list.js'
import { oldPorch, porchBefore } from '../src/facts/porches.js'
import { formOf, judge } from '../src/facts/style.js'
import { drivesInWinter } from '../src/facts/winter-drives.js'
import { dropIslands } from '../place/yards.js'
import { identify } from '../src/city/identify.js'
import { layOut } from '../src/yards/plan.js'
import { GROUND } from '../src/yards/yard-map.js'
import { isAwake, letRest, squaresWithHomes, winterSources, winterUrl } from '../src/facts/winter.js'

// The same dice every time.
const dice = (seed = 11) => () => (seed = seed * 16807 % 2147483647) / 2147483647
const areaOf = ring => Math.abs(ring.reduce((sum, [a, b], i) => { const [p, q] = ring[(i + 1) % ring.length]; return sum + a * q - p * b }, 0) / 2)

/** A split level as a laser sees it: a high part with its gable to the street, a low wing beside it, a carport at its end that stands open, and a chimney. */
function scan() {
  const roll = dice(), points = [], roofAt = (x, y) => {
    if (x > 1 && x < 9 && y > -5 && y < 5) return 5.2 + (4 - Math.abs(x - 5)) * .4
    if (x > -11 && x <= 1 && y > -4 && y < 4) return 2.9 + (4 - Math.abs(y)) * .4
    return undefined
  }
  for (let n = 0; n < 4200; n++) {
    const x = -16 + roll() * 30, y = -10 + roll() * 20, roof = roofAt(x, y), noise = (roll() - .5) * .05
    // From the side it comes in under the carport.
    if (roof !== undefined && x < -6.5 && roll() < .25) points.push([x, y, 100 + noise, 0, false])
    else points.push(roof === undefined ? [x, y, 100 + noise, 0, false] : [x, y, 100 + roof + noise, roof, true])
  }
  for (let n = 0; n < 9; n++) points.push([-2.4 + roll() * .8, 1.2 + roll() * .6, 105.6 + roll() * .1, 5.6, true])
  return points
}
const ring = [[-10.5, -3.5], [8.5, -4.5], [8.5, 4.5], [-10.5, 3.5]]

test('a split level comes out of its laser points with its parts, chimney and carport', () => {
  const found = blocksOf(ring, { middle: [0, 0], points: scan() })
  assert.ok(found.on > .9, `${found.on}`)
  const large = found.blocks.filter(({ r }) => (r[2] - r[0]) * (r[3] - r[1]) > 20)
  assert.equal(large.length, 2)
  const [high, low] = large.sort((a, b) => b.planes[0][2] - a.planes[0][2])
  assert.ok(Math.abs(high.r[2] - high.r[0] - 8) < .8 && Math.abs(low.r[3] - low.r[1] - 8) < .8)
  assert.equal(found.chimneys.length, 1)
  assert.ok(Math.hypot(found.chimneys[0][0] + 2, found.chimneys[0][1] - 1.5) < .8)
  assert.equal(found.open.length, 1)
  assert.ok(found.open[0][0] < -10 && found.open[0][2] < -5)
})

test('walls stand inside the edge of the roof, and not under an open carport', () => {
  const { blocks, open, chimneys } = blocksOf(ring, { middle: [0, 0], points: scan() }), lower = blocks.map(block => ({ ...block, planes: block.planes.map(([a, b, c]) => [a, b, c - 100]) })), place = (x, y) => [x, y]
  const closed = houseOf(lower, place), house = houseOf(lower, place, { open, chimneys: chimneys.map(([x, y, z]) => [x, y, z - 100]) })
  const roofs = blocks.reduce((sum, { r }) => sum + (r[2] - r[0]) * (r[3] - r[1]), 0)
  assert.ok(areaOf(closed.ring) < roofs && areaOf(closed.ring) > roofs * .75)
  assert.ok(areaOf(house.ring) < areaOf(closed.ring) - 18)
  assert.equal(house.porches.length, 1)
  assert.ok(house.porches[0].posts.length >= 3)
  for (const [x, y, z] of house.porches[0].posts) assert.ok(x > -11 && x < -4 && Math.abs(y) < 4 && z + house.eave > 2.2)
  assert.ok(house.chimneys[0][2] + house.eave > 5)
  assert.equal(formOf(closed, 0, () => 0, 150), 'split')
})

test('a gable of which the scan saw half gets its other half, and a true single slope stays one', () => {
  const scanOf = (roofAt, seen = () => true) => {
    const roll = dice(), points = []
    for (let n = 0; n < 5200; n++) {
      const x = -12 + roll() * 24, y = -12 + roll() * 24, roof = roofAt(x, y)
      if (roof !== undefined && !seen(x, y)) continue
      points.push([x, y, 100 + (roof ?? 0) + (roll() - .5) * .05, roof ?? 0, roof === undefined ? 0 : 1])
    }
    return points
  }
  const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], halves = ({ blocks }) => blocks.filter(block => halfOf(block, blocks.filter(one => one !== block)))
  // The wing reaches out towards the street, and a tree hides most of its right slope.
  const body = (x, y) => Math.abs(x) < 8 && Math.abs(y) < 4 ? 3 + (4 - Math.abs(y)) * .5 : -1, wing = (x, y) => x > 0 && x < 6 && y > -8 && y < 0 ? 3 + (3 - Math.abs(x - 3)) * .6 : -1
  const house = blocksOf([[-8, -4], [0, -4], [0, -8], [6, -8], [6, -4], [8, -4], [8, 4], [-8, 4]], { middle: [0, 0], points: scanOf((x, y) => { const top = Math.max(body(x, y), wing(x, y)); return top > 0 ? top : undefined }, (x, y) => !(x > 3.3 && y < -3)) })
  assert.ok(house.on > .85, `${house.on}`)
  assert.equal(halves(house).length, 0)
  assert.ok(house.blocks.some(({ r, planes }) => planes.length > 1 && r[1] < -6), 'the wing keeps its gable')
  const shed = blocksOf(box(-5, -4, 5, 4), { middle: [0, 0], points: scanOf((x, y) => Math.abs(x) < 5 && Math.abs(y) < 4 ? 3 + (y + 4) * .3 : undefined) })
  assert.ok(shed.blocks.length === 1 && shed.blocks[0].planes.length === 1)
})

test('two roofs with a narrow gap between them stay one house', () => {
  const flat = (r, top) => ({ r, planes: [[0, 0, top]] }), house = houseOf([flat([0, 0, 9.4, 9], 5), flat([9.7, 0, 18, 9], 3)], (x, y) => [x, y])
  assert.ok(areaOf(house.ring) > 130)
})

test('the national list of buildings is asked for a tile and finds its homes', () => {
  assert.ok(isListed(38, -84.5) && !isListed(48.8, 2.3))
  assert.match(listUrl(-84.52, 38, -84.5, 38.02), /^https:\/\/nsi\.sec\.usace\.army\.mil\//)
  const list = readList({ features: [{ properties: { x: -84.5, y: 38, occtype: 'RES1-2SWB', bldgtype: 'M', sqft: 2100, med_yr_blt: 1968, num_story: 2, found_type: 'B' } }] })
  assert.equal(list.length, 1)
  assert.ok(list[0].home && list[0].brick && list[0].cellar && list[0].floors === 2 && list[0].year === 1968)
  const building = { rings: [[{ x: 90, y: 90 }, { x: 110, y: 90 }, { x: 110, y: 110 }, { x: 90, y: 110 }]], bounds: [90, 90, 110, 110], x: 100, y: 100, area: 180 }
  takeList([building], list, () => ({ x: 101, y: 102 }), 1)
  assert.equal(building.facts.year, 1968)
})

test('four homes under one roof stay homes, and a large building with one of them does not', () => {
  const row = { rings: [[{ x: 0, y: 0 }, { x: 72, y: 0 }, { x: 72, y: 20 }, { x: 0, y: 20 }]], x: 36, y: 10, area: 1440, long: 72, wide: 20, height: 9 }, alone = { ...row }, spots = [[9, 10], [27, 10], [45, 10], [63, 10]], homes = spots.map(([x, y]) => ({ home: true, floors: 2, year: 2004, area: 300, lat: y, lon: x }))
  const suburb = { land: 'residential', neighbours: 12, bigger: 100, typical: 200 }, place = (lat, lon) => ({ x: lon, y: lat })
  takeList([row], homes, place, 1)
  takeList([alone], homes.slice(1, 2), place, 1)
  assert.equal(row.homes, 4)
  assert.equal(identify(row, suburb), 'house')
  assert.notEqual(identify(alone, suburb), 'house')
  // Where two such outlines touch they stay homes, and the narrow ones of an old city are row houses.
  assert.equal(identify(row, { ...suburb, touching: true, suburb: true }), 'house')
  assert.equal(identify({ ...row, area: 290, long: 24, wide: 12, height: undefined, homes: 1 }, { ...suburb, touching: true }), 'house')
  assert.equal(identify({ ...row, area: 90, long: 15, wide: 6, homes: 1 }, { ...suburb, touching: true, suburb: true }), 'rowhouse')
})

test('an old split level is never dated before they were built', () => {
  const building = { kind: 'house', style: 'america', seed: .37, area: 150, facts: { floors: 2, year: 1948 }, around: ring, house: { parts: [{ r: [1, -5, 9, 5], planes: [[0, 0, 5.4]] }, { r: [-11, -4, 1, 4], planes: [[0, 0, 2.9]] }], walls: [] } }
  judge(building, [40, -83], () => 0)
  assert.equal(building.form, 'split')
  assert.ok(building.year >= 1956)
})

test('a straight drive meets the street, and a path leads from the door to it', () => {
  const road = { at: [0, 20], half: 4, distance: 20 }, normal = [.1, .995]
  const end = straightTo(road, [0, 0], [6, 5], normal)
  assert.ok(Math.abs(end[1] - 16) < .1)
  assert.equal(straightTo(road, [0, 0], [6, 5], [1, 0]), undefined)
  const path = pathToDrive([0, 6], [0, 1], [7, 5], 3)
  assert.ok(path.length === 3 && Math.abs(Math.abs(path[2][0]) - 5.5) < .01 && path[2][0] > 0)
  assert.equal(pathToDrive([0, 6], [0, 1], [1, 5], 3), undefined)
  const home = { kind: 'house', style: 'america', year: 1969, seed: .3, area: 150 }, outline = [[-8, -5], [8, -5], [8, 5], [-8, 5]]
  const made = driveBeside(home, outline, [[-8, 5], [8, 5]], [0, 1])
  assert.ok(Math.abs(made.start[0]) > 9 && made.start[1] < 5)
  assert.equal(driveBeside({ ...home, year: 1910 }, outline, [[-8, 5], [8, 5]], [0, 1]), undefined)
  assert.ok(walksToStreet({ style: 'europe' }, 30) && walksToStreet({ ...home, year: 1920 }, 30))
  const black = (lat, lon) => Array.from({ length: 400 }, (_, i) => blackDrive([i * 97, i * 61], [lat, lon], 'america', i / 400)).filter(Boolean).length / 400
  assert.ok(black(32.8, -96.9) < .25 && black(42.4, -71.1) > .6)
})

test('a drive shows in a winter photograph, also where a tree and its shadow hide a part of it', () => {
  const size = 240, rgb = new Uint8Array(size * size * 3), side = 120, metre = 1, roads = new Uint8Array(side * side), roll = dice(5)
  // The street is a grey with a blue tint, the lawn dry, and the drive runs from the first house to it at x = 41.
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const mx = x / 2, my = y / 2, noise = (roll() - .5) * 24, street = my > 70 && my < 79, drive = mx > 39.5 && mx < 42.5 && my > 48 && my <= 70, shade = my > 55 && my < 59
    const colour = street ? [120, 126, 132] : drive ? [165, 168, 172] : [168, 150, 108]
    colour.forEach((value, c) => { rgb[(y * size + x) * 3 + c] = Math.max(0, (value + noise) * (shade ? .45 : 1)) })
    if (street) roads[Math.floor(my) * side + Math.floor(mx)] = 1
  }
  const homes = [{ id: 'with', ring: [[30, 40], [46, 40], [46, 50], [30, 50]] }, { id: 'without', ring: [[66, 40], [82, 40], [82, 50], [66, 50]] }]
  const drives = drivesInWinter({ size, rgb }, homes, { roads, width: side, height: side, metre, side })
  assert.ok(drives.get('with').sure && !drives.has('without'))
  const { point, width, beside, pale, front } = drives.get('with')
  assert.ok(Math.abs(point[0] - 41) < 1 && Math.abs(point[1] - 50) < .5)
  assert.ok(width === 3 && !beside && pale && front.out[1] > .99)
})

test('around a turning circle a drive slants over the yard to the curb', () => {
  // Two pixels a metre. The home stands south-east of the circle and looks north. Its concrete runs from the left end of its front to the curb.
  const size = 240, rgb = new Uint8Array(size * size * 3), side = 120, metre = 1, roads = new Uint8Array(side * side), roll = dice(5), circle = [50, 40, 12], start = [66, 74], foot = [54.6, 51.1], long = Math.hypot(foot[0] - start[0], foot[1] - start[1])
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const mx = x / 2, my = y / 2, noise = (roll() - .5) * 16, round = Math.hypot(mx - circle[0], my - circle[1]) < circle[2] || Math.abs(mx - 50) < 4 && my < 40 || my < 8
    const along = ((mx - start[0]) * (foot[0] - start[0]) + (my - start[1]) * (foot[1] - start[1])) / long, aside = Math.abs((mx - start[0]) * (foot[1] - start[1]) - (my - start[1]) * (foot[0] - start[0])) / long
    const colour = round ? [120, 126, 132] : along > 0 && along < long + 1 && aside < 1.5 ? [200, 198, 192] : [136, 132, 96]
    colour.forEach((value, c) => { rgb[(y * size + x) * 3 + c] = value + noise })
    if (round) roads[Math.floor(my) * side + Math.floor(mx)] = 1
  }
  const homes = [{ id: 'home', ring: [[62, 74], [78, 74], [78, 84], [62, 84]] }], map = { roads, width: side, height: side, metre, side }
  const drive = drivesInWinter({ size, rgb }, homes, { ...map, circles: [circle] }).get('home')
  assert.ok(Math.hypot(drive.foot[0] - foot[0], drive.foot[1] - foot[1]) < 1.6, `foot at ${drive.foot}`)
  assert.ok(Math.abs(drive.point[0] - start[0]) < 1.6 && Math.abs(drive.point[1] - 74) < .5 && drive.width === 3 && drive.pale && !drive.beside)
  // And so it is poured, a little into the house and a little over the curb.
  const slabs = [], planes = { paved: new Uint8Array(side * side), hard: new Uint8Array(side * side) }
  layOut({ ...planes, ...map }, homes, new Map([['home', drive]]), [], 1.5, slabs, true)
  assert.ok(Math.hypot(slabs[0].far[0] - foot[0], slabs[0].far[1] - foot[1]) < 2 && slabs[0].near[1] > 74.5)
  const on = [0, 1].map(k => Math.round((start[k] + foot[k]) / 2))
  assert.ok(planes.paved[on[1] * side + on[0]] > 130 && !planes.paved[on[1] * side + on[0] + 6], `paved ${planes.paved[on[1] * side + on[0]]}`)
})

test('a drive that winds through a garden is followed to the street, and a row of trees is none', () => {
  const size = 320, rgb = new Uint8Array(size * size * 3), side = 160, metre = 1, roads = new Uint8Array(side * side), roll = dice(3)
  // From the west end of the house it swings far out, and the other house has a hedge with its shadow where a drive might be.
  const way = y => 38 + 16 * Math.sin((y - 30) / 52 * Math.PI), homes = [{ id: 'winding', ring: [[34, 82], [52, 82], [52, 92], [34, 92]] }, { id: 'hedge', ring: [[112, 82], [130, 82], [130, 92], [112, 92]] }]
  const roofs = new Float32Array(side * side)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const mx = x / 2, my = y / 2, noise = (roll() - .5) * 18, street = my > 20 && my < 30, drive = my >= 30 && my < 82 && Math.abs(mx - way(my)) < 2.2, hedge = my > 31 && my < 82 && Math.abs(mx - 121) < 1.7, roof = homes.some(({ ring: [[a, b], , [c, d]] }) => mx > a && mx < c && my > b && my < d)
    const colour = street || drive ? [124, 128, 132] : hedge ? roll() > .45 ? [58, 66, 52] : [112, 108, 92] : roof ? [90, 84, 80] : [138, 134, 98]
    colour.forEach((value, c) => { rgb[(y * size + x) * 3 + c] = value + noise })
    if (street) roads[Math.floor(my) * side + Math.floor(mx)] = 1
    if (roof) roofs[Math.floor(my) * side + Math.floor(mx)] = 1
  }
  const found = drivesInWinter({ size, rgb }, homes, { roads, roofs, width: side, height: side, metre, side }), { traced, pale, width } = found.get('winding')
  assert.ok(!pale && width === 3, `${width} m wide`)
  assert.ok(Math.abs(traced[0][1] - 82) < .5 && traced.at(-1)[1] < 30.5, `from ${traced[0]} to ${traced.at(-1)}`)
  assert.ok(traced.every(([x, y]) => y > 80 || Math.abs(x - way(Math.max(30, y))) < 2), 'it strays from the photograph')
  assert.ok(!found.get('hedge')?.traced)
  // Its tarmac is as grey as the street.
  assert.ok(found.get('winding').grey > 92 && found.get('winding').grey <= 150)
})

test('paving in the middle of a lawn becomes lawn, and what touches the street or a pool stays', () => {
  const width = 80, height = 60, paved = new Uint8Array(width * height), kind = new Uint8Array(width * height).fill(GROUND.growing), roads = new Uint8Array(width * height), homely = new Uint8Array(width * height).fill(1)
  const fill = (x, y, w, h, set) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) set(j * width + i) }, pave = at => { paved[at] = 255; kind[at] = GROUND.paved }
  fill(0, 0, width, 6, at => { roads[at] = 1; paved[at] = 255 })
  fill(10, 6, 3, 20, pave)
  fill(30, 30, 8, 5, pave)
  fill(50, 30, 8, 5, pave)
  fill(58, 30, 6, 5, at => { kind[at] = GROUND.pool })
  dropIslands({ paved, kind, homely, roads, width, height, metre: 1 })
  const at = (x, y) => paved[y * width + x]
  assert.deepEqual([at(11, 20), at(33, 32), at(53, 32), at(40, 3)], [255, 0, 255, 255])
  assert.equal(kind[32 * width + 33], GROUND.shade)
})

test('old houses side by side have no drive, and the walk to a front door is none', () => {
  const size = 240, rgb = new Uint8Array(size * size * 3), side = 120, metre = 1, roads = new Uint8Array(side * side), roll = dice(7)
  // Walks of 1.2 m lead to the street, and the gaps between the houses lie in the shade.
  const homes = [30, 40, 50, 60].map(x => ({ id: x, ring: [[x, 40], [x + 8.5, 40], [x + 8.5, 52], [x, 52]] }))
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const mx = x / 2, my = y / 2, noise = (roll() - .5) * 20, street = my > 62 && my < 71, walk = my > 52 && my <= 62 && homes.some(({ id }) => Math.abs(mx - id - 2.5) < .6), gap = my < 54 && my > 38 && homes.some(({ id }) => mx > id + 8.5 && mx < id + 10)
    const colour = street ? [120, 126, 132] : walk ? [170, 170, 168] : gap ? [60, 62, 66] : [140, 145, 100]
    colour.forEach((value, c) => { rgb[(y * size + x) * 3 + c] = Math.max(0, value + noise) })
    if (street) roads[Math.floor(my) * side + Math.floor(mx)] = 1
  }
  const drives = drivesInWinter({ size, rgb }, homes, { roads, width: side, height: side, metre, side })
  assert.ok([...drives.values()].every(({ none }) => none))
  assert.deepEqual([...drives.keys()], [30, 40, 50, 60])
})

test('states are asked for winter photographs by where they lie', () => {
  const [first] = winterSources(38.97, -77.05), names = winterSources(35.8, -78.7).map(({ credit }) => credit)
  assert.ok(first.credit.startsWith('DC GIS'))
  assert.deepEqual(names, ['NC OneMap'])
  assert.equal(winterSources(34, -118).length, 0)
  assert.match(winterUrl(first, 16, 18739, 25070, 1024), /size=1024,1024&bbox=-85\d+\.\d\d,\d+\.\d\d,-85\d+\.\d\d,\d+\.\d\d$/)
  assert.match(winterUrl(winterSources(35.8, -78.7)[0], 18, 1, 2, 256), /\/tile\/18\/2\/1$/)
})

test('only squares with homes are asked of the winter photographs, and a server that fails is left alone for a while', () => {
  // One home in the upper left corner of a tile 1,000 m wide, one barn much too large, one shed.
  const box = (x, y, w, h) => [4, x, y, x + w, y, x + w, y + h, x, y + h], rings = [...box(.03, .03, .012, .01), ...box(.5, .5, .1, .1), ...box(.9, .9, .003, .003)]
  const squares = squaresWithHomes(rings, 16, 1000)
  assert.ok(squares.length >= 1 && squares.length <= 4 && squares.includes(0))
  const [source] = winterSources(40.44, -80)
  assert.ok(source.credit.includes('PASDA') && isAwake(source, 1000))
  letRest(source, 1000)
  assert.ok(!isAwake(source, 500000) && isAwake(source, 700000))
})

test('the low roof before the front of an old house is an open porch, and a room elsewhere', () => {
  // A house of two storeys under a hipped roof, a low block from the porch through the house to the kitchen behind it, and the street in the west.
  const main = { r: [-5, -4, 5, 4], planes: [[.6, 0, 10.4], [-.6, 0, 10.4], [0, .6, 9.8], [0, -.6, 9.8]] }, low = { r: [-7.5, -3.6, 7, 3.6], planes: [[.3, 0, 6.6], [-.3, 0, 6.6]] }, known = { parts: [main, low], angle: 0 }
  const old = { facts: { year: 1925 }, seed: .5 }, west = [-20, 1]
  assert.deepEqual(oldPorch(old, known, west), [-7.5, -3.6, -4.6, 3.6])
  assert.equal(oldPorch({ ...old, facts: { year: 1985 } }, known, west), undefined)
  // Nothing low stands towards the north, and what the scan shows as open already needs no guess.
  assert.equal(oldPorch(old, known, [1, 20]), undefined)
  assert.equal(oldPorch(old, { ...known, open: [[-7.5, -3, -5, 3]] }, west), undefined)
  // The front of a shed at the same place is as high as the windows upstairs.
  assert.equal(oldPorch(old, { ...known, parts: [main, { r: low.r, planes: [[0, 0, 7.4]] }] }, west), undefined)
  const house = houseOf(known.parts, (u, v) => [u, v], { open: [[-7.5, -3.6, -4.6, 3.6]], old: undefined }), [porch] = house.porches
  assert.ok(Math.min(...house.ring.map(([x]) => x)) > -5)
  assert.ok(Math.abs(porchBefore([porch], [-4.6, 0], [-1, 0]) - 2.4) < .3)
  assert.equal(porchBefore([porch], [4.6, 0], [1, 0]), undefined)
  // The boards between its beams and its roof count from the eaves like all heights here, and end below the roof.
  for (const [a, b, roof] of porch.beams) for (const [[x,, z], under] of [[a, roof[0]], [b, roof[1]]]) {
    assert.ok(Math.abs(under + house.eave - (.3 * x + 6.6)) < .15, `boards at ${x} up to ${under + house.eave}`)
    assert.ok(under > z - .01)
  }
})

test('a tall wall goes down to the low roof before it, also where a gable stands in the same line', () => {
  // The main house, a gable across its left half with the same front wall, and a low roof all along the front.
  const main = { r: [-6, -6, 6, 7], planes: [[0, .5, 9], [0, -.5, 10]] }, gable = { r: [-6, -6, 0, -2], planes: [[.6, 0, 10], [-.6, 0, 6.4]] }, low = { r: [-6, -8, 5, -5], planes: [[0, .2, 4.8]] }, deck = { r: [-2, 6.5, 2, 9.5], planes: [[0, 0, 1.3]] }
  const house = houseOf([main, gable, low, deck], (u, v) => [u, v]), closed = (x, y, z) => house.skirts.some(([a, b, , d]) => Math.abs(a[1] - y) < .05 && Math.abs(b[1] - y) < .05 && x >= Math.min(a[0], b[0]) - .01 && x <= Math.max(a[0], b[0]) + .01 && z > a[2] + house.eave && z < d[2] + house.eave + .3)
  for (let x = -5.5; x < 4.5; x += .25) for (const z of [3.8, 4.5, 5.2, 5.9]) assert.ok(closed(x, -5.6, z), `front at ${x}, ${z}`)
  for (let x = -1.5; x < 1.5; x += .25) for (const z of [1.5, 3, 4.5, 6]) assert.ok(closed(x, 6.6, z), `back at ${x}, ${z}`)
})

test('a drive in the shade is concrete where its neighbours are, and a black one in the sun stays black', () => {
  // Four homes in a row with a street to their south, 2 pixels a metre. The sun leaves the third front in the shade, and the second has a drive of fresh asphalt.
  const metre = 2, side = 320, size = side * 2, rgb = new Uint8Array(size * size * 3), roads = new Uint8Array(side * side), ring = x => [[x, 100], [x + 28, 100], [x + 28, 124], [x, 124]]
  const fill = (x0, y0, x1, y1, tone) => { for (let y = y0 * 2; y < y1 * 2; y++) for (let x = x0 * 2; x < x1 * 2; x++) rgb.set(tone, (y * size + x) * 3) }
  fill(0, 0, side, side, [118, 112, 84])
  const homes = [0, 1, 2, 3, 4, 5].map(k => ({ id: k, ring: ring(12 + k * 50) }))
  homes.forEach((_, k) => fill(44 + k * 50, 104, 50 + k * 50, 176, k === 1 ? [70, 70, 72] : [172, 168, 160]))
  for (let y = 250; y < 352; y++) for (let x = 200; x < 300; x++) for (let c = 0; c < 3; c++) rgb[((y * size) + x + 24) * 3 + c] *= .42
  fill(0, 176, side, 192, [130, 130, 130])
  for (let y = 176; y < 192; y++) roads.fill(1, y * side, (y + 1) * side)
  const drives = drivesInWinter({ size, rgb }, homes, { roads, width: side, height: side, metre, side })
  assert.deepEqual([...drives].sort(([a], [b]) => a - b).map(([, { pale }]) => pale), [true, false, true, true, true, true])
})

test('a part that stands a hand before or behind the wall of the house leaves no gap above it', () => {
  // A cross gable with one slope, whose narrow walls end 2 cm inside the line of the front.
  const main = { r: [-6.23, -3.03, 6.45, 3.06], planes: [[0, .15, 4.13], [0, -.15, 4.18], [-.15, 0, 4.76]] }, cross = { r: [-3.88, -2.98, 5.49, .1], planes: [[0, .96, 8.7]] }
  const house = houseOf([cross, main], (u, v) => [u, v]), front = Math.min(...house.ring.map(([, y]) => y))
  for (let x = -3.2; x < 4.8; x += .4) for (const z of [4, 5, 6]) assert.ok(house.skirts.some(([a, b, , d]) => Math.abs(a[1] - front) < .01 && Math.abs(b[1] - front) < .01
    && x > Math.min(a[0], b[0]) && x < Math.max(a[0], b[0]) && z - house.eave > a[2] && z - house.eave < d[2]), `front at ${x}, ${z}`)
})

test('a drive ends at a lane that the map has a little beside the photograph, and no second lane is laid along it', () => {
  // One pixel a metre on the map, two in the photograph. A street in the south, and a gravel lane to it that the map has 4 m too far west.
  const side = 200, size = side * 2, rgb = new Uint8Array(size * size * 3), roads = new Uint8Array(side * side), lanes = new Uint8Array(side * side)
  const fill = (x0, y0, x1, y1, tone) => { for (let y = y0 * 2; y < y1 * 2; y++) for (let x = x0 * 2; x < x1 * 2; x++) rgb.set(tone, (y * size + x) * 3) }
  fill(0, 0, side, side, [110, 112, 70])
  fill(0, 170, side, 180, [130, 130, 130])
  fill(98, 20, 101, 171, [140, 140, 138])
  fill(135, 74, 138, 100, [140, 140, 138])
  fill(100, 97, 138, 100, [140, 140, 138])
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) { if (y >= 170 && y < 180) roads[y * side + x] = 1; if (x >= 92 && x < 96 && y > 20 && y < 171) roads[y * side + x] = lanes[y * side + x] = 1 }
  const homes = [{ id: 'field', ring: [[130, 50], [144, 50], [144, 74], [130, 74]] }], map = { roads, width: side, height: side, metre: 1, side }
  const { traced } = drivesInWinter({ size, rgb }, homes, { ...map, lanes }).get('field'), end = traced.at(-1)
  assert.ok(Math.abs(end[1] - 98) < 4 && end[0] < 97, String(end))
  assert.ok(traced.every(([, y]) => y < 103), 'it goes on along the lane')
})
