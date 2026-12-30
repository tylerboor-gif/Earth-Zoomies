import { copyFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const at = path => fileURLToPath(new URL(path, import.meta.url)), out = '../unreal/Plugins/ZoomiesWorld/Content/Place/'
mkdirSync(at(out), { recursive: true })
copyFileSync(at('../node_modules/laz-perf/lib/worker/laz-perf.wasm'), at(`${out}laz-perf.wasm`))
copyFileSync(at('../public/world/lidar/sources.json'), at(`${out}sources.json`))
// The models are large and come from public/world/plants, so this copy stays out of Git.
for (const name of ['ecoregions.bin', 'trees.bin', 'trees.json']) copyFileSync(at(`../public/world/plants/${name}`), at(`${out}${name}`))

// What vite calls "?url" is a file beside the scripts here.
const files = { name: 'files', resolveId: id => id.endsWith('?url') ? `\0${id}` : undefined, load: id => id.startsWith('\0') && id.endsWith('?url') ? `export default 'game://${id.split('/').at(-1).slice(0, -4)}'` : undefined }

export default ['builder', 'lidar', 'photo'].map(name => ({
  input: at(`${name}.js`), plugins: [files], transform: { define: { 'import.meta.env': 'undefined', 'import.meta.env.BASE_URL': '"game://"' } }, output: { file: at(`${out}${name}.js`), format: 'iife', minify: true },
}))
