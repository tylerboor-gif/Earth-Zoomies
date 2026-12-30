// Writes a wonder out as glTF for Unreal: named parts, materials, full-size textures, and where every copy stands.
//
// usage: node tools/unreal/export_wonder.mjs <wonder> <output folder> [folder with finer files]
//   needs the dev server (PORT, default 3999) and Playwright. The folder with finer files may hold
//   stone/<name>_<part>.jpg from fetch_scans.py and <file>.glb from tools/wonders/build_*.py run with DETAIL=12;
//   they take the place of the small ones the game loads. Pictures drawn by the game are drawn DRAW (4) times as large.
import { createRequire } from 'module'
import fs from 'fs'
import http from 'http'
import path from 'path'
const { chromium } = createRequire('/')('playwright')

const [, , name, out, finer] = process.argv, PORT = process.env.PORT ?? 3999, DRAW = +(process.env.DRAW ?? 4), dir = path.join(out, name)
// parts to leave out: portals, and shapes that stand in for finer ones
const SKIP = {
  '': [/portal$/i, /^Portal$/i, /spray/i, /mirage/i, /return gate/i],
  giza: [/^Pyramid blocks near$/], artemis: [/, mirrored$/],
}
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(path.join(dir, 'textures'), { recursive: true }); fs.mkdirSync(path.join(out, 'stone'), { recursive: true })

const bin = fs.createWriteStream(path.join(dir, `${name}.bin`)), used = new Set()
const server = http.createServer((q, r) => {
  const head = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, file = decodeURIComponent(q.url.slice(1)); if (q.method === 'OPTIONS') { r.writeHead(204, head); return r.end() }
  if (!/^[\w./-]+$/.test(file) || file.includes('..')) { r.writeHead(400, head); return r.end() }
  if (q.method === 'GET') { r.writeHead(200, head); return fs.createReadStream(path.join(finer, file.replace(/^finer\//, ''))).pipe(r) }
  const parts = []; q.on('data', d => parts.push(d)); q.on('end', () => { const d = Buffer.concat(parts), done = e => { r.writeHead(e ? 500 : 200, head); r.end() }; if (file === 'bin') bin.write(d, done); else fs.writeFile(path.join(dir, file), d, done) })
}).listen(0)
await new Promise(ok => server.once('listening', ok))

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--js-flags=--max-old-space-size=9000'] })
const page = await browser.newPage({ viewport: { width: 64, height: 64 } })
page.on('pageerror', e => console.log('error', e.stack)); page.on('console', m => { if (/vite|WebSocket/.test(m.text())) return; if (['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text()) || m.text().startsWith('::')) console.log(m.text().slice(0, 600)) })
await page.addInitScript(S => {
  // a hidden canvas S times as large under everything the wonders draw for themselves
  const get = HTMLCanvasElement.prototype.getContext, P = CanvasRenderingContext2D.prototype, draw = P.drawImage
  HTMLCanvasElement.prototype.getContext = function (kind, options) {
    const c = get.call(this, kind, options); if (kind !== '2d' || S === 1 || this.__real || options?.willReadFrequently || /pbr-synth/.test(new Error().stack)) return c
    const w = this.width, h = this.height, s = Math.min(S, 8192 / Math.max(w, h)); this.width = w * s; this.height = h * s
    Object.defineProperties(this, { __real: { value: [w * s, h * s] }, __times: { value: s }, width: { value: w }, height: { value: h } }); c.scale(s, s); return c
  }
  P.drawImage = function (image, ...a) {
    const s = image.__times; if (!s) return draw.call(this, image, ...a)
    if (a.length === 2) return draw.call(this, image, ...a, image.width, image.height)
    return a.length === 4 ? draw.call(this, image, ...a) : draw.call(this, image, ...a.slice(0, 4).map(v => v * s), ...a.slice(4))
  }
}, DRAW)
// the plainer shapes for far away aren't exported, and making them from the finest statues would run out of memory
await page.route(/\/src\/wonders\/detail\.js/, async route => { const r = await route.fetch(), text = await r.text(), plain = text.replace(/export function coarser\(([^)]*)\) \{/, 'export function coarser($1) { if (geometry) return geometry;'); if (plain === text) console.log('detail.js has changed: coarser() was not found'); return route.fulfill({ response: r, body: plain }) })
if (finer) await page.route(/\/world\/wonders\/(stone\/)?[\w-]+\.(jpg|glb)/, route => {
  const file = /wonders\/((?:stone\/)?[\w-]+\.(?:jpg|glb))/.exec(route.request().url())[1], at = path.join(finer, file)
  if (!fs.existsSync(at)) return route.continue()
  used.add(file); if (file.startsWith('stone/')) fs.copyFileSync(at, path.join(out, file)); return fs.statSync(at).size > 3e7 ? route.continue({ url: `http://localhost:${server.address().port}/finer/${file}` }) : route.fulfill({ path: at })   // large ones would break Playwright's own pipe
})
await page.goto(`http://localhost:${PORT}/tools/unreal/page.html`)
const result = await page.evaluate(async ({ name, port, skip }) => {
  const REALMS = { giza: ['giza', 'GizaRealm'], babylon: ['babylon', 'BabylonRealm'], pharos: ['pharos', 'PharosRealm'], rhodes: ['rhodes', 'RhodesRealm'], olympia: ['olympia', 'OlympiaRealm'], artemis: ['artemis', 'ArtemisRealm'], mausoleum: ['mausoleum', 'MausoleumRealm'] }
  const [file, cls] = REALMS[name], module = await import(`/src/wonders/${file}-realm.js`), { exportWonder, settled } = await import('/tools/unreal/page.js')
  const realm = new module[cls](document.getElementById('c'), 'high'); if (realm.ready) await realm.ready
  await settled(realm, 8000)                                  // pictures and figures that arrive later
  window.realm = realm; const post = async (file, blob) => { const r = await fetch(`http://localhost:${port}/${file}`, { method: 'POST', body: blob }); if (!r.ok) throw Error(`could not write ${file}`) }
  return exportWonder(name, realm, { post, skip: skip.map(s => new RegExp(...s)), note: t => console.log('::', t) })
}, { name, port: server.address().port, skip: [...SKIP[''], ...SKIP[name] ?? []].map(r => [r.source, r.flags]) }).catch(e => ({ failed: e.stack ?? String(e) }))
for (const set of Object.keys(result.scans ?? {})) for (const part of ['color', 'normal', 'rough']) fs.copyFileSync(path.join(finer ?? '', 'stone', `${set}_${part}.jpg`), path.join(out, 'stone', `${set}_${part}.jpg`))
await browser.close(); await new Promise(ok => bin.end(ok)); server.close()
console.log(JSON.stringify(result, null, 1)); console.log('finer files used:', [...used].join(', ')); process.exit(result.failed ? 1 : 0)
