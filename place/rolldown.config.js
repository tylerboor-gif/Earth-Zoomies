import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const at = path => fileURLToPath(new URL(path, import.meta.url)), out = '../unreal/Plugins/ZoomiesWorld/Content/Place/'
mkdirSync(at(out), { recursive: true })
copyFileSync(at('../node_modules/laz-perf/lib/worker/laz-perf.wasm'), at(`${out}laz-perf.wasm`))
copyFileSync(at('../public/world/lidar/sources.json'), at(`${out}sources.json`))
// The models are large and come from public/world/plants, so this copy stays out of Git.
copyFileSync(at('../unreal/Plugins/ZoomiesTerrain/Content/Data/seas.bin'), at(`${out}seas.bin`))
copyFileSync(at('../public/world/plants/ecoregions.bin'), at(`${out}ecoregions.bin`))
for (const name of ['trees.bin', 'trees.json']) copyFileSync(at(`../node_modules/.cache/trees/${name}`), at(`${out}${name}`))

// All parked cars in one file: how long the list is, the list of where each begins, then their files as they are.
{
  const { CARS } = await import('../src/cars/catalog.js'), files = [...CARS.map(({ name }) => name), 'far'].map(name => [name, readFileSync(at(`../public/world/cars/${name}.bin`))])
  const listOf = start => { let next = start; return JSON.stringify(Object.fromEntries(files.map(([name, { length }]) => { const here = next; next += length + 3 & ~3; return [name, here] }))) }
  const start = 1024, list = Buffer.from(listOf(start)), whole = Buffer.alloc(start + files.reduce((sum, [, { length }]) => sum + (length + 3 & ~3), 0)), places = JSON.parse(list)
  whole.writeUInt32LE(list.length, 0)
  list.copy(whole, 4)
  for (const [name, bytes] of files) bytes.copy(whole, places[name])
  writeFileSync(at(`${out}cars.bin`), whole)
}

// What vite calls "?url" is a file beside the scripts here.
const files = { name: 'files', resolveId: id => id.endsWith('?url') ? `\0${id}` : undefined, load: id => id.startsWith('\0') && id.endsWith('?url') ? `export default 'game://${id.split('/').at(-1).slice(0, -4)}'` : undefined }

export default ['builder', 'tiles', 'lidar', 'photo'].map(name => ({
  input: at(`${name}.js`), plugins: [files], transform: { define: { 'import.meta.env': 'undefined', 'import.meta.env.BASE_URL': '"game://"' } }, output: { file: at(`${out}${name}.js`), format: 'iife', minify: true },
}))
