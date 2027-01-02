// Reads the binary form of a place (pack.js) and asks the place builder for one, as the game does.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '../..')
export const SCRIPTS = process.env.SCRIPTS ?? join(ROOT, 'unreal/Plugins/ZoomiesWorld/Content/Place')

export function blocksOf(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), blocks = []
  for (let at = 0; at + 8 <= bytes.length;) {
    const name = String.fromCharCode(...bytes.subarray(at, at + 4)), size = view.getUint32(at + 4, true)
    blocks.push({ name, data: bytes.buffer.slice(bytes.byteOffset + at + 8, bytes.byteOffset + at + 8 + size) })
    at += 8 + size + 7 & ~7
  }
  return blocks
}

export function meshOf(data) {
  const [low, high, corners, indices, sections, ranges, second] = new Uint32Array(data, 0, 8)
  let at = 32
  const take = (Type, count) => { const part = new Type(data, at, count); at += part.byteLength; return part }
  const mesh = { low, high, position: take(Float32Array, corners * 3), uv: take(Float32Array, corners * 2), more: second ? take(Float32Array, corners * 2) : undefined }
  Object.assign(mesh, { normal: take(Int8Array, corners * 4), colour: take(Uint8Array, corners * 4), index: take(Uint32Array, indices), sections: take(Uint32Array, sections * 3) })
  mesh.ranges = take(Uint32Array, ranges * 4)
  return mesh
}

const tileOf = (lat, lon) => { const r = lat * Math.PI / 180; return [(lon + 180) / 360 * 16384, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 16384] }

/** Everything the game would have around this spot. Kept in a folder of its own until fresh is asked for. */
export function gather({ lat, lon, name, fresh, skyline = 0, full = 260, flat = 850, measured = true }) {
  const folder = join('/tmp/look', name), host = '/tmp/look/host'
  if (fresh) rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  execFileSync('sh', ['-c', `g++ -std=c++20 -O2 -DZOOMIES_PLACE_TEST -I${ROOT}/place/test ${ROOT}/place/test/host.cpp ${ROOT}/unreal/Plugins/ZoomiesWorld/Source/ZoomiesWorld/Private/Core/PlaceHost.cpp ${ROOT}/unreal/Plugins/ZoomiesWorld/Source/ZoomiesWorld/Private/Core/PlaceRemote.cpp -o ${host} $(ls /usr/lib/*/libjavascriptcoregtk-6.0.so.1) -lcurl -ljpeg -lwebp -lpng -lpthread`.replace(/^/, `[ -x ${host} ] || `)])
  const [fx, fy] = tileOf(lat, lon), [x, y] = [Math.floor(fx), Math.floor(fy)]
  if (!existsSync(join(folder, 'done'))) {
    const run = (sub, jobs) => {
      mkdirSync(join(folder, sub), { recursive: true })
      writeFileSync(join(folder, sub, 'log.txt'), execFileSync(host, [SCRIPTS, 'builder.js', ...jobs.map(job => JSON.stringify({ x, y, ...job }))], { cwd: join(folder, sub), maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'pipe'] }))
      return readdirSync(join(folder, sub))
    }
    const read = file => blocksOf(readFileSync(join(folder, file)))
    run('first', [{ op: 'tile' }])
    const blocks = read('first/answer-0.bin'), [, , wide, deep] = new Float64Array(blocks.find(({ name }) => name === 'PLAC').data, 16, 4), table = new DataView(blocks.find(({ name }) => name === 'BLDG').data)
    const at = [(fx - x - .5) * wide, (.5 - fy + y) * deep], keys = []
    for (let i = 0; i < table.byteLength; i += 64) if (Math.hypot(table.getFloat32(i + 8, true) - at[0], table.getFloat32(i + 12, true) - at[1]) - table.getFloat32(i + 32, true) < full) keys.push(`${table.getUint32(i + 4, true)}/${table.getUint32(i, true)}`)
    const near = Array.from({ length: 64 }, (_, k) => k).filter(k => Math.hypot(((k % 8 + .5) / 8 - .5) * wide - at[0], ((k >> 3) + .5 - 4) / 8 * deep - at[1]) < flat)
    run('all', [{ op: 'tile' }, ...measured ? [{ op: 'measure', lat, lon, whole: true }] : [], { op: 'photo', zoom: process.env.EARLY ? 17 : 18 }, { op: 'trees' }, { op: 'middle', blocks: near }, { op: 'near', keys }])
    writeFileSync(join(folder, 'done'), JSON.stringify({ at, wide, deep, x, y }))
  }
  if (fresh) rmSync('/tmp/look/models', { recursive: true, force: true })
  if (!existsSync('/tmp/look/models')) {
    mkdirSync('/tmp/look/models')
    execFileSync(host, [SCRIPTS, 'builder.js', JSON.stringify({ op: 'models' })], { cwd: '/tmp/look/models', stdio: 'ignore' })
  }
  const horizon = []
  if (skyline) {
    const { wide, deep } = JSON.parse(readFileSync(join(folder, 'done'))), jobs = [], n = Math.ceil(skyline / wide), sub = join(folder, `skyline-${skyline}`)
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) if ((i || j) && Math.hypot(i * wide, j * deep) < skyline) jobs.push({ op: 'skyline', x: x + i, y: y + j })
    if (!existsSync(sub)) { mkdirSync(sub); execFileSync(host, [SCRIPTS, 'builder.js', ...jobs.map(job => JSON.stringify(job))], { cwd: sub, maxBuffer: 1e8 }) }
    for (const file of readdirSync(sub)) {
      const blocks = blocksOf(readFileSync(join(sub, file))), data = blocks.find(({ name }) => name === 'FAR_')?.data, [tx, ty] = new Int32Array(blocks.find(({ name }) => name === 'PLAC').data, 0, 2)
      if (!data) continue
      const { position } = meshOf(data)
      for (let k = 0; k < position.length; k += 3) position[k] += (tx - x) * wide, position[k + 1] -= (ty - y) * deep
      horizon.push({ name: 'FARX', data })
    }
  }
  const all = horizon, files = readdirSync(join(folder, 'all'))
  for (const file of files.filter(name => /^(answer|better)-/.test(name)).sort((a, b) => a.startsWith('better') - b.startsWith('better'))) all.push(...blocksOf(readFileSync(join(folder, 'all', file))).map(block => ({ ...block, better: file.startsWith('better') })))
  const photo = files.find(name => name.startsWith('photo')), lawn = files.find(name => name.startsWith('lawn'))
  return { ...JSON.parse(readFileSync(join(folder, 'done'))), blocks: all, photo: photo && readFileSync(join(folder, 'all', photo)), lawn: lawn && readFileSync(join(folder, 'all', lawn)), models: blocksOf(readFileSync('/tmp/look/models/answer-0.bin')), log: readFileSync(join(folder, 'all/log.txt'), 'utf8') }
}
