// Pictures of a real place with the game's own meshes and material code, without Unreal. The light is a plain stand-in: a sun with
// shadows and a sky, no bounced light. For shapes, windows and colours, not for judging the sun or the speed.
// usage: look.mjs <views.json> <folder> [--fresh]   views: [{ name, place, lat, lon, east, north, up, heading, pitch, fov }]
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gather, meshOf } from './place.mjs'
import { SLOTS } from '../skin.js'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright')
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '../..'), ART = join(ROOT, 'unreal/Plugins/ZoomiesWorld/Art')
const views = JSON.parse(readFileSync(process.argv[2])), out = process.argv[3], fresh = process.argv.includes('--fresh')
mkdirSync(out, { recursive: true })
execFileSync('python3', [join(ROOT, 'place/test/materials.py'), '--dump', '/tmp/look-materials.json'])
const materials = JSON.parse(readFileSync('/tmp/look-materials.json'))

/** All triangles of a slot around the player, in the forms the game would show. */
function sceneOf(place) {
  const { blocks, at } = place, parts = SLOTS.map(() => []), table = new DataView(blocks.find(({ name, better }) => name === 'BLDG' && !better).data), full = new Set(), near = new Map()
  for (const { name, data } of blocks) if (name === 'NEAR') { const mesh = meshOf(data); near.set(`${mesh.high}/${mesh.low}`, mesh) }
  for (let i = 0; i < table.byteLength; i += 64) if (near.has(`${table.getUint32(i + 4, true)}/${table.getUint32(i, true)}`)) full.add(i / 64)
  const add = (mesh, hidden) => {
    if (hidden && mesh.ranges.length) {
      for (let i = 0; i < mesh.ranges.length; i += 4) if (!hidden.has(mesh.ranges[i])) parts[mesh.sections[mesh.ranges[i + 1] * 3]].push([mesh, mesh.ranges[i + 2], mesh.ranges[i + 3]])
    } else for (let i = 0; i < mesh.sections.length; i += 3) parts[mesh.sections[i]].push([mesh, mesh.sections[i + 1], mesh.sections[i + 2]])
  }
  const far = new Map(), middle = new Map(), rest = [], count = {}
  const drives = blocks.findLast(({ name, data }) => name === 'ROAD' && meshOf(data).low === 1)
  for (const { name, data, better } of blocks) {
    if (name === 'FAR_') { const mesh = meshOf(data); if (mesh.index.length) far.set(mesh.low, mesh) }
    else if (name === 'MID_') { const mesh = meshOf(data); middle.set(mesh.low, mesh) }
    else if (['ROAD', 'THNG', 'WIRE', 'WATR', 'LAND', 'FARX'].includes(name) && (!better || name === 'ROAD') && !(name === 'ROAD' && data !== drives?.data && meshOf(data).low === 1)) rest.push(meshOf(data))
  }
  for (const mesh of near.values()) add(mesh)
  for (const [block, mesh] of far) add(middle.get(block) ?? mesh, full)
  for (const mesh of rest) add(mesh)
  const pieces = [], chunks = []
  let offset = 0
  parts.forEach((list, slot) => {
    if (!list.length) return
    const used = list.reduce((sum, [, , n]) => sum + n, 0), index = new Uint32Array(used), names = new Map()
    let corners = 0, k = 0
    for (const [mesh, first, n] of list) {
      let seen = names.get(mesh)
      if (!seen) names.set(mesh, seen = new Map())
      for (let i = first; i < first + n; i++) { const c = mesh.index[i]; let to = seen.get(c); if (to === undefined) seen.set(c, to = corners++); index[k++] = to }
    }
    const data = new ArrayBuffer(corners * 36), f = new Float32Array(data), b = new Uint8Array(data)
    for (const [mesh, seen] of names) for (const [from, to] of seen) {
      f.set(mesh.position.subarray(from * 3, from * 3 + 3), to * 9)
      f.set(mesh.uv.subarray(from * 2, from * 2 + 2), to * 9 + 3)
      if (mesh.more) f.set(mesh.more.subarray(from * 2, from * 2 + 2), to * 9 + 5)
      b.set(new Uint8Array(mesh.normal.buffer, mesh.normal.byteOffset + from * 4, 4), to * 36 + 28)
      b.set(mesh.colour.subarray(from * 4, from * 4 + 4), to * 36 + 32)
    }
    count[SLOTS[slot]] = used / 3
    pieces.push({ slot: SLOTS[slot], corners: [offset, data.byteLength], index: [offset + data.byteLength, index.byteLength], count: used })
    chunks.push(Buffer.from(data), Buffer.from(index.buffer))
    offset += data.byteLength + index.byteLength
  })
  // Copies: the finest form close by, pictures far away.
  const copies = [], put = (mesh, rows) => {
    if (!rows.length) return
    for (let i = 0; i < mesh.sections.length; i += 3) {
      const n = mesh.sections[i + 2], corners = mesh.position.length / 3, data = new ArrayBuffer(corners * 36), f = new Float32Array(data), b = new Uint8Array(data)
      for (let c = 0; c < corners; c++) { f.set(mesh.position.subarray(c * 3, c * 3 + 3), c * 9); f.set(mesh.uv.subarray(c * 2, c * 2 + 2), c * 9 + 3); b.set(new Uint8Array(mesh.normal.buffer, mesh.normal.byteOffset + c * 4, 4), c * 36 + 28); b.set(mesh.colour.subarray(c * 4, c * 4 + 4), c * 36 + 32) }
      const index = mesh.index.slice(mesh.sections[i + 1], mesh.sections[i + 1] + n), stand = new Float32Array(rows.flat())
      copies.push({ slot: SLOTS[mesh.sections[i]], corners: [offset, data.byteLength], index: [offset + data.byteLength, index.byteLength], stand: [offset + data.byteLength + index.byteLength, stand.byteLength], count: n, times: rows.length, kind: mesh.low })
      chunks.push(Buffer.from(data), Buffer.from(index.buffer, index.byteOffset, index.byteLength), Buffer.from(stand.buffer))
      offset += data.byteLength + index.byteLength + stand.byteLength
    }
  }
  const forms = kind => name => place.models.filter(block => block.name === name).map(({ data }) => meshOf(data)).filter(({ low }) => low === kind).sort((a, b) => a.high - b.high)
  const rowsOf = (name, size) => { const block = blocks.findLast(one => one.name === name && (!one.better || name === 'CARS' || name === 'PROP')), all = block ? new Float32Array(block.data) : [], rows = []; for (let i = 0; i < all.length; i += size) rows.push(Array.from(all.subarray(i, i + size))); return rows }
  const eye = views.filter(({ place: name }) => name === place.name).map(({ east = 0, north = 0 }) => [at[0] + east, at[1] + north]), away = row => Math.min(...eye.map(([x, y]) => Math.hypot(row[0] - x, row[1] - y)))
  // As the game shows them: tall, turned by their seed, tinted.
  const trees = process.env.BARE ? [] : rowsOf('TREE', 8)
  for (let kind = 0; kind < 16; kind++) {
    const list = forms(kind)('TMDL'), mine = trees.filter(row => row[4] === kind), bins = list.map(() => [])
    for (const row of mine) { const d = process.env.FAR ? 900 : away(row), form = d < 70 && list.length > 2 ? 0 : d < 180 ? Math.min(1, list.length - 1) : d < 420 && list.length > 3 ? 2 : list.length - 1; bins[form].push([row[0], row[1], row[2], row[3], -row[5] * 6.283, row[6], row[7], row[5], row[3] * (.86 + .30 * (row[5] * 11.3 % 1))]) }
    list.forEach((mesh, form) => put(mesh, bins[form]))
  }
  for (const [name, model, pick] of [['PROP', 'PMDL', d => d < 40 ? 0 : 1], ['CARS', 'CMDL', d => d < 25 ? 0 : d < 60 ? 1 : 2]]) {
    const rows = rowsOf(name, 7)
    for (const row of rows) row.away = away(row.slice(1))
    for (const kind of new Set(rows.map(row => row[0]))) {
      const list = forms(kind)(model), bins = list.map(() => [])
      if (!list.length) continue
      for (const row of rows) if (row[0] === kind && row.away < 900) bins[Math.min(pick(row.away), list.length - 1)].push([row[1], row[2], row[3], 1, row[4], ...paintOf(row[5]), 1])
      list.forEach((mesh, form) => put(mesh, bins[form]))
    }
  }
  const grid = new Float32Array(blocks.find(({ name }) => name === 'GRND').data, 8), half = [place.wide, place.deep]
  const cells = Math.sqrt(grid.length) - 2
  const ground = (x, y) => { const u = Math.max(0, Math.min(cells + .99, (x / half[0] + .5) * cells + .5)), v = Math.max(0, Math.min(cells + .99, (.5 - y / half[1]) * cells + .5)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, g = (p, q) => grid[q * (cells + 2) + p]; return a > b ? g(i, j) + (g(i + 1, j) - g(i, j)) * a + (g(i + 1, j + 1) - g(i + 1, j)) * b : g(i, j) + (g(i, j + 1) - g(i, j)) * b + (g(i + 1, j + 1) - g(i, j + 1)) * a }
  // Grass, as ZoomiesLawn.cpp sows it.
  for (let form = 0; form < 3 && place.lawn; form++) {
    const rows = [], from = [0, 5.5, 14][form], to = [5.5, 14, 32][form]
    for (const [ex, ey] of eye) for (let j = Math.floor((ey - to) * 2); j < (ey + to) * 2; j++) for (let i = Math.floor((ex - to) * 2); i < (ex + to) * 2; i++) {
      const luck = k => Math.abs(Math.sin(i * 12.9 + j * 78.2 + k * 3.7)) * 43758.5 % 1, x = i / 2 + .25 + (luck(1) - .5) * .2, y = j / 2 + .25 + (luck(2) - .5) * .2, d = Math.hypot(x - ex, y - ey), k = Math.floor((.5 - y / half[1]) * 4096) * 4096 + Math.floor((x / half[0] + .5) * 4096)
      if (d >= from && d < to && place.lawn[k >> 3] >> (k & 7) & 1) rows.push([x, y, ground(x, y), (.75 + luck(3) * .5) * Math.max(0, 1 - Math.max(0, (d - 18) / 11) ** 1.5), luck(0) * 6.283, 0, 0, 0, 1 + luck(4) * .25])
    }
    forms(form)('GMDL').forEach(mesh => put(mesh, rows))
  }
  console.log(place.name, Object.entries(count).map(([name, n]) => `${name} ${Math.round(n / 100) / 10}k`).join(', '), '| near', near.size, Math.round([...near.values()].reduce((sum, { index }) => sum + index.length / 3, 0) / 1000) + 'k')
  return { pieces, copies, bytes: Buffer.concat(chunks), ground, at, wide: place.wide, deep: place.deep, photo: place.photo }
}
const paintOf = c => [(c >> 16 & 255) / 255, (c >> 8 & 255) / 255, (c & 255) / 255]

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const names = [...new Set(views.map(({ place }) => place))]
for (const name of names) {
  const mine = views.filter(({ place }) => place === name), [one] = mine, scene = sceneOf({ ...gather({ ...one, name, fresh }), name }), page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('console', message => console.log('page:', message.text()))
  page.on('pageerror', error => console.log('page error:', error.message))
  const server = createServer(({ url }, answer) => {
    const path = url.slice(1), send = (type, body) => answer.writeHead(200, { 'content-type': type }).end(body)
    if (path === '') return send('text/html', `<!doctype html><body style="margin:0"><canvas></canvas><script>window.place = ${JSON.stringify({ wide: scene.wide, deep: scene.deep })}</script><script type="module" src="page.js"></script>`)
    if (path === 'page.js') return send('text/javascript', readFileSync(join(HERE, 'page.js')))
    if (path === 'scene.bin') return send('application/octet-stream', scene.bytes)
    if (path === 'photo.bin' && scene.photo) return send('application/octet-stream', scene.photo)
    if (path === 'scene.json') return send('application/json', JSON.stringify({ pieces: scene.pieces, copies: scene.copies, materials }))
    const file = ['jpg', 'png'].map(kind => join(ART, `${path}.${kind}`)).find(existsSync)
    return file ? send(file.endsWith('png') ? 'image/png' : 'image/jpeg', readFileSync(file)) : answer.writeHead(404).end()
  }).listen(0, '127.0.0.1')
  await new Promise(done => server.once('listening', done))
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  await page.waitForFunction(() => window.draw, undefined, { timeout: 300000 })
  for (const view of mine) {
    const began = Date.now(), x = scene.at[0] + (view.east ?? 0), y = scene.at[1] + (view.north ?? 0)
    await page.evaluate(view => window.draw(view), { ...view, eye: [x, y, scene.ground(x, y) + view.up] })
    await page.locator('canvas').screenshot({ path: join(out, `${view.name}.png`), timeout: 300000 })
    console.log(view.name, Date.now() - began, 'ms')
  }
  await page.close()
  server.close()
}
await browser.close()
