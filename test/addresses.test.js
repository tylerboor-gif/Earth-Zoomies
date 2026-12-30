import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PbfWriter } from 'pbf'
import { askCensus, findAddress, parseAddress, readZips, scanAddresses, streetScore } from '../src/addresses.js'

const LAT = 40, LON = -90, N = 2 ** 14
const X = Math.floor((LON + 180) / 360 * N), Y = Math.floor((1 - Math.asinh(Math.tan(LAT * Math.PI / 180)) / Math.PI) / 2 * N)

/** A map tile with house points: [{ number, street, ... }], all in the middle. */
function addressTile(houses) {
  const keys = [...new Set(houses.flatMap(Object.keys))], values = [...new Set(houses.flatMap(Object.values))]
  const pbf = new PbfWriter()
  pbf.writeMessage(3, (_, out) => {
    out.writeVarintField(15, 2)
    out.writeStringField(1, 'address')
    houses.forEach(house => out.writeMessage(2, (__, feature) => {
      feature.writePackedVarint(2, Object.entries(house).flatMap(([key, value]) => [keys.indexOf(key), values.indexOf(value)]))
      feature.writeVarintField(3, 1)
      feature.writePackedVarint(4, [9, 4096, 4096])
    }, null))
    keys.forEach(key => out.writeStringField(3, key))
    values.forEach(value => out.writeMessage(4, (__, entry) => entry.writeStringField(1, value), null))
    out.writeVarintField(5, 4096)
  }, null)
  return pbf.finish()
}
const only = houses => async (theme, zoom, x, y) => x === X && y === Y ? addressTile(houses) : new ArrayBuffer(0)
const place = { latitude: LAT, longitude: LON }
const silent = async () => []

test('an address is taken apart however it is written', () => {
  const full = parseAddress('123 N. Elm St Apt 4, Springfield, IL 62704-1234')
  assert.deepEqual([full.number, full.street, full.town, full.state, full.zip], ['123', ['north', 'elm', 'street'], 'springfield', 'il', '62704'])
  assert.deepEqual(parseAddress('12 E Main St, Troy, New York').street, ['east', 'main', 'street'])
  assert.equal(parseAddress('12 E Main St, Troy, New York').state, 'new york')
  assert.equal(parseAddress('221B Baker Street').number, '221b')
  assert.equal(parseAddress('Springfield, IL'), undefined)
  assert.equal(parseAddress('90210'), undefined)
})

test('streets match over abbreviations but not over different names', () => {
  const elm = parseAddress('5 North Elm Street, Troy')
  assert.equal(streetScore('N ELM ST', elm), 3)
  assert.ok(streetScore('Elm St', elm) > 0)
  for (const other of ['S Elm St', 'N Elm Ave', 'Elm Grove Rd', 'Elmwood St']) assert.equal(streetScore(other, elm), 0, other)
  assert.ok(streetScore('Elm Street', parseAddress('5 elm st troy ohio')) > 0)
  assert.equal(streetScore('Elm', parseAddress('5 elm grove rd troy ohio')), 0)
  assert.equal(streetScore('Southbridge Street Court', parseAddress('13 Southbridge St, Auburn')), 0)
})

test('the exact door wins, and without it the nearest one on the same side in the same town', async () => {
  const houses = [{ number: '121', street: 'Elm Street', postcode: '62704' }, { number: '124', street: 'Elm Street', postcode: '62704' }, { number: '123', street: 'Oak Street', postcode: '62704' }]
  const wanted = parseAddress('123 Elm St, Springfield, IL 62704')
  const near = await scanAddresses(wanted, [place], { tile: only(houses) })
  assert.equal(near.exact, undefined)
  assert.equal(near.nearest.number, '121')
  const sure = await scanAddresses(wanted, [place], { tile: only([...houses, { number: '123', street: 'ELM ST', postcode: '62704' }]) })
  assert.equal(sure.exact.number, '123')
  assert.ok(Math.abs(sure.exact.latitude - LAT) < .02 && Math.abs(sure.exact.longitude - LON) < .02)
  const elsewhere = await scanAddresses(parseAddress('123 Elm St, Troy, IL 62294'), [place], { tile: only(houses) })
  assert.equal(elsewhere.nearest, undefined)
})

test('the Census Bureau finds the block and the address list finds the door', async () => {
  // Half a block from the middle of the tile, where the door is.
  const block = { latitude: Math.atan(Math.sinh(Math.PI * (1 - 2 * (Y + .5) / N))) * 180 / Math.PI + .001, longitude: (X + .5) / N * 360 - 180 }
  const census = async () => [{ line: '123 Elm St', town: 'Springfield', state: 'IL', zip: '62704', ...block }]
  const { places: [exact] } = await findAddress('123 elm st springfield il', { census, tile: only([{ number: '123', street: 'Elm Street' }]) })
  assert.ok(exact.exact && exact.name === '123 Elm St' && exact.latitude !== block.latitude)
  const { places: [rough] } = await findAddress('123 elm st springfield il', { census, tile: async () => undefined })
  assert.ok(rough.exact && rough.latitude === block.latitude)
})

test('a new street is found from its ZIP code, and a list that is down is told from an empty one', async () => {
  const centre = async () => place, tile = only([{ number: '7', street: 'Brand New Way', postcode: '62704' }])
  const down = async () => { throw new Error('down') }
  assert.equal((await findAddress('7 Brand New Way, Springfield, IL 62704', { census: silent, centre, tile })).places[0].name, '7 Brand New Way')
  assert.ok((await findAddress('7 Brand New Way, Springfield, IL 62704', { census: down, centre, tile })).places[0].exact)
  const lost = await findAddress('8 Nowhere Rd, Springfield, IL', { census: down, tile })
  assert.deepEqual(lost, { places: [], failed: true })
  const area = await findAddress('8 Nowhere Rd, Springfield, IL 62704', { census: silent, centre, tile })
  assert.ok(area.places[0].closest && area.places[0].name === 'ZIP code 62704')
})

test('a suburb several miles from the middle of its town is still searched', async () => {
  const seen = new Set(), tile = async (theme, zoom, x, y) => { seen.add(`${x}/${y}`); return new ArrayBuffer(0) }
  await findAddress('3608 W Marble St, San Tan Valley, AZ', { census: silent, cities: [{ latitude: 33.1911, longitude: -111.528 }], tile })
  const x = Math.floor((-111.60493 + 180) / 360 * 2 ** 14), y = Math.floor((1 - Math.asinh(Math.tan(33.20299 * Math.PI / 180)) / Math.PI) / 2 * 2 ** 14)
  assert.ok(seen.has(`${x}/${y}`))
})

test('a slow or stumbling list still gives the house, and the ZIP code area shows meanwhile', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const house = only([{ number: '7', street: 'Brand New Way', postcode: '62704' }]), asked = new Map(), shown = []
  const tile = async (...at) => {
    await new Promise(resolve => setTimeout(resolve, 5000))
    const key = at.join('/'), times = (asked.get(key) ?? 0) + 1
    asked.set(key, times)
    return times < 2 ? undefined : house(...at)
  }
  let result
  findAddress('7 Brand New Way, Springfield, IL 62704', { census: silent, centre: async () => place, tile, onWait: places => shown.push(places[0].name) }).then(value => { result = value })
  for (let step = 0; step < 400 && !result; step++) { t.mock.timers.tick(500); await new Promise(resolve => setImmediate(resolve)) }
  assert.deepEqual(shown, ['ZIP code 62704'])
  assert.ok(result.places[0].exact && result.places[0].name === '7 Brand New Way')
})

test('a house in a part of the list that would not load is not called missing', async () => {
  const { places, failed } = await findAddress('7 Brand New Way, Springfield, IL 62704', { census: silent, centre: async () => place, tile: async (theme, zoom, x, y) => (x + y) % 9 ? new ArrayBuffer(0) : undefined })
  assert.ok(places[0].closest && places[0].unsure && failed)
})

test('answers of the Census Bureau are checked before they are used', async () => {
  const good = { coordinates: { x: -90, y: 40 }, matchedAddress: '1 MAIN ST NW, TROY, IL, 62294' }
  const ask = async () => ({ result: { addressMatches: [good, { coordinates: { x: 'far', y: 1 }, matchedAddress: 'A, B' }, {}] } })
  assert.deepEqual(await askCensus('1 main st', { ask }), [{ line: '1 Main St NW', town: 'Troy', state: 'IL', zip: '62294', latitude: 40, longitude: -90 }])
  await assert.rejects(askCensus('1 main st', { ask: async () => ({ failed: true }) }))
})

test('the bundled ZIP codes unpack to real places', () => {
  const zips = readZips(readFileSync(new URL('../public/places/us-zips.txt', import.meta.url), 'utf8'))
  assert.ok(zips.size > 41000 && zips.has('85144'))
  const { latitude, longitude } = zips.get('27601')
  assert.ok(Math.abs(latitude - 35.77) < .05 && Math.abs(longitude + 78.63) < .05)
})
