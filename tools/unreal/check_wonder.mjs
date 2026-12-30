// Loads an exported wonder again and photographs it in the game's own light, beside the wonder as the game draws it.
//
// usage: node tools/unreal/check_wonder.mjs <wonder> <export folder> <picture prefix> 'name|camera x,y,z|target x,y,z|fov' ...
//   The hillsides' trees are the game's own unless TREES=1 (tens of thousands of models, slow).
//   ONLY=files or ONLY=game takes one of the two. Needs the dev server (PORT, default 3999) and Playwright.
import { createRequire } from 'module'
import fs from 'fs'
import http from 'http'
import path from 'path'
const { chromium } = createRequire('/')('playwright')
const [, , name, dir, prefix, ...views] = process.argv, PORT = process.env.PORT ?? 3999, [W, H] = (process.env.SIZE ?? '1280x720').split('x').map(Number)
const server = http.createServer((q, r) => { const f = path.join(dir, path.normalize(decodeURIComponent(q.url))); r.setHeader('Access-Control-Allow-Origin', '*'); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end() } fs.createReadStream(f).pipe(r) }).listen(0)
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
for (const which of ['game', 'files']) {
  if (process.env.ONLY && process.env.ONLY !== which) continue
  const page = await browser.newPage({ viewport: { width: W, height: H } }); page.setDefaultTimeout(900000)
  page.on('pageerror', e => console.log('error', e.stack)); page.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/vite|WebSocket|GPU stall/.test(m.text())) console.log(m.type(), m.text().slice(0, 300)) })
  await page.goto(`http://localhost:${PORT}/tools/unreal/page.html`)
  await page.evaluate(async ({ name, which, W, H, port, trees }) => {
    // the game mustn't take this software renderer for one, or it draws less
    const get = WebGL2RenderingContext.prototype.getParameter; WebGL2RenderingContext.prototype.getParameter = function (p) { return p === 37446 ? 'GPU' : get.call(this, p) }
    const box = document.getElementById('c'); box.style.cssText = `width:${W}px;height:${H}px;position:fixed;inset:0`
    const Name = name[0].toUpperCase() + name.slice(1), realm = new (await import(`/src/wonders/${name}-realm.js`))[`${Name}Realm`](box, 'high'); if (realm.ready) await realm.ready
    await new Promise(ok => setTimeout(ok, 5000)); window.realm = realm; window.known = {}
    if (which === 'files') {
      const { GLTFLoader } = await import('/tools/unreal/page.js')
      const { scene } = await new GLTFLoader().loadAsync(`http://localhost:${port}/${name}/${name}.gltf`); let meshes = 0
      const own = []; realm.scene.traverse(o => { if (o.isMesh && !o.material.isShaderMaterial && (trees || o.name !== 'Tree pictures')) own.push(o) }); for (const o of own) o.layers.set(31)
      if (!trees) for (const o of scene.children.flatMap(c => [c, ...c.children])) if (/_Tree\w+(Bark|Leaves)/.test(o.name)) o.visible = false
      scene.traverse(o => { if (o.isMesh) { meshes++; o.castShadow = o.receiveShadow = true; if (o.isInstancedMesh) o.frustumCulled = false } }); realm.scene.add(scene); window.known = { meshes }
    }
    window.shot = (at, to, fov) => {
      const r = realm; r.camera.fov = fov; r.camera.aspect = W / H; r.camera.near = .2; r.camera.up.set(0, 1, 0); r.camera.position.set(...at); r.camera.lookAt(...to); r.camera.updateProjectionMatrix(); r.camera.updateMatrixWorld()
      if (r.width !== W) { r.width = W; r.height = H; r.renderer.setPixelRatio(1); r.renderer.setSize(W, H, false); r.pipeline?.setPixelRatio(1); r.pipeline?.setSize(W, H); r.composer?.setPixelRatio(1); r.composer?.setSize(W, H) }
      if (r.step) { r.lastTime = 12; for (let k = 0; k < 3; k++) r.step(12, null, 3) } else { r.sky?.update(12, r.camera); r.monument?.update?.(12, r.camera); for (const l of [r.landscape, r.harbor, r.colossus, r.garden]) try { l?.update?.(12, r.camera, null, 3) } catch { /* not every part takes these */ } }
      r.renderer.info.autoReset = false; r.renderer.info.reset(); r.render(); return { url: r.canvas.toDataURL('image/jpeg', .92), triangles: r.renderer.info.render.triangles }
    }
  }, { name, which, W, H, port: server.address().port, trees: !!process.env.TREES })
  console.log(which, JSON.stringify(await page.evaluate('known')))
  for (const v of views) {
    const [title, a, t, fov] = v.split('|'), began = Date.now(), r = await page.evaluate(([a, t, f]) => shot(a, t, f), [a.split(',').map(Number), t.split(',').map(Number), +(fov || 60)])
    fs.writeFileSync(`${prefix}-${title}-${which}.jpg`, Buffer.from(r.url.split(',')[1], 'base64')); console.log(which, title, r.triangles, 'triangles', Date.now() - began, 'ms')
  }
  await page.close()
}
await browser.close(); server.close()
