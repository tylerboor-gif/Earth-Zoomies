// Builds the trees of src/plants/trees.js from Poly Haven scans (CC0).
//
//     node tools/plants/bake_trees.mjs [work folder] && python tools/plants/pack_trees.py [work folder]
//
// Needs Playwright with a Chromium that has WebGL 2.
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { createServer } from 'vite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const work = path.resolve(process.argv[2] ?? '/tmp/plant-bake'), scans = path.join(work, 'scans')
const globalModules = execFileSync('npm', ['root', '-g']).toString().trim()
const { chromium } = createRequire(`${globalModules}/`)('playwright')
mkdirSync(scans, { recursive: true })

// Kinds that scan_trees.py has made from whole scanned trees.
const scanned = ['oak', 'maple', 'locust', 'linden', 'birch', 'pine', 'spruce'].filter(id => existsSync(path.join(scans, `tree_${id}_full.points`)))

const leaf = (name, colour, alpha) => [[`${name}_${colour}.jpg`, name, colour, '2k'], [`${name}_${alpha}.jpg`, name, alpha, '2k']]
const NEEDED = [
  ...['shrub_01', 'shrub_02', 'shrub_03', 'shrub_04'].flatMap(name => leaf(name, 'Diffuse', 'Alpha')),
  ...['island_tree_01', 'jacaranda_tree'].flatMap(name => leaf(name, 'leaves_diff', 'leaves_alpha')),
  ...['pine_tree_01', 'fir_tree_01'].flatMap(name => leaf(name, 'twig_diff', 'twig_alpha')),
  ...['jolcham_oak_bark_01', 'japanese_zelkova_bark', 'palm_tree_bark', 'pine_bark', 'bark_platanus', 'japanese_cedar_bark', 'bark_willow'].map(name => [`bark_${name}.jpg`, name, 'Diffuse', '1k']),
]
await Promise.all(NEEDED.map(async ([file, asset, map, size]) => {
  const to = path.join(scans, file)
  if (existsSync(to)) return
  // curl follows the proxy settings of the machine by itself.
  const list = JSON.parse(execFileSync('curl', ['-sf', `https://api.polyhaven.com/files/${asset}`], { maxBuffer: 1e8 }))
  execFileSync('curl', ['-sf', '-o', to, list[map][size].jpg.url])
}))

const server = await createServer({ root, configFile: false, server: { port: 0 }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
try {
  const page = await browser.newPage()
  page.on('pageerror', error => console.error(error))
  await page.route('**/plant-scans/*', route => route.fulfill({ body: readFileSync(path.join(scans, path.basename(route.request().url()))), contentType: 'image/jpeg' }))
  await page.route('**/plant-bake', route => route.fulfill({ body: '<script type="module" src="/tools/plants/tree-bake.js"></script>', contentType: 'text/html' }))
  await page.goto(`http://localhost:${server.config.server.port || server.httpServer.address().port}/plant-bake`)
  await page.waitForFunction(() => window.bake)
  const files = await page.evaluate(ids => window.bake(ids), scanned)
  for (const [name, data] of Object.entries(files)) writeFileSync(path.join(work, name), Buffer.from(data, 'base64'))
} finally {
  await browser.close()
  await server.close()
}
