// Draws the quest's things inside the browser game's Hanging Gardens, with the shader code of zoomiesquest_setup.py.
// usage: node look.mjs <things.json from look.cpp> <picture prefix> 'name|camera x,y,z|target x,y,z|fov' ...  (y up, z south)
//   Needs the game's dev server (PORT, default 3999) and Playwright.
import fs from 'fs'
import path from 'path'
import { createRequire } from 'module'
import { fileURLToPath } from 'url'
const { chromium } = createRequire('/')('playwright')
const [, , things, prefix, ...views] = process.argv, PORT = process.env.PORT ?? 3999, [W, H] = (process.env.SIZE ?? '1280x720').split('x').map(Number)
const setup = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../Content/Python/zoomiesquest_setup.py'), 'utf8')
/** From Unreal's shader language to the browser's. */
const code = name => { const m = setup.match(new RegExp(`^${name} = (NOISE \\+ )?"""([^]*?)"""`, 'm')); if (!m) throw new Error(name); return glsl(m[2]) }
const glsl = s => s.replace(/(\d)f\b/g, '$1').replace(/\bfloat([234])\b/g, 'vec$1').replace(/\bfrac\(/g, 'fract(').replace(/\blerp\(/g, 'mix(').replace(/\bfmod\(/g, 'mod(').replace(/\bsaturate\(/g, 'sat(').replace(/\bN\./g, '')
const noise = code('NOISE').replace(/struct Noises\s*\{/, '').replace(/\};\s*Noises N;/, '')
const shaders = Object.fromEntries([['Fire', 'FIRE'], ['Shaft', 'SHAFT'], ['Veil', 'VEIL'], ['Tail', 'TAIL'], ['Glow', 'GLOW']].map(([k, n]) => [k, code(n)])); shaders.Light = 'return Color.rgb * Corner.r * Strength;'
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: W, height: H } }); page.setDefaultTimeout(600000)
page.on('pageerror', e => console.log('error', e.stack)); page.on('console', m => { if (m.type() === 'error' && !/vite|WebSocket|GPU stall/.test(m.text())) console.log(m.text().slice(0, 900)) })
await page.goto(`http://localhost:${PORT}/tools/unreal/page.html`)
await page.evaluate(async ({ W, H, parts, noise, shaders }) => {
  const get = WebGL2RenderingContext.prototype.getParameter; WebGL2RenderingContext.prototype.getParameter = function (p) { return p === 37446 ? 'GPU' : get.call(this, p) }
  const box = document.getElementById('c'); box.style.cssText = `width:${W}px;height:${H}px;position:fixed;inset:0`
  const realm = new (await import('/src/wonders/babylon-realm.js')).BabylonRealm(box, 'high'); if (realm.ready) await realm.ready
  await new Promise(ok => setTimeout(ok, 4000))
  const THREE = await import(performance.getEntriesByType('resource').map(e => e.name).find(n => /deps\/three\.js/.test(n)))
  const turning = [], shafts = [], K = 1.25                                                     // about what the eye's setting divides by here
  for (const p of parts) {
    const g = new THREE.BufferGeometry(), swap = (a, n) => { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i += 3) { o[i] = a[i]; o[i + 1] = a[i + 2]; o[i + 2] = a[i + 1] } return new THREE.BufferAttribute(o, n) }
    g.setAttribute('position', swap(p.points, 3)); g.setAttribute('normal', swap(p.normals, 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.uv), 2)); g.setAttribute('shade', new THREE.BufferAttribute(new Float32Array(p.shade), 1)); g.setIndex(p.corners)
    let m
    if (p.material === 'Metal') m = new THREE.MeshStandardMaterial({ color: new THREE.Color(...p.color), metalness: 1, roughness: .32, side: THREE.DoubleSide, emissive: new THREE.Color(...p.color), emissiveIntensity: p.strength / K })
    else m = new THREE.ShaderMaterial({
      uniforms: { Color: { value: new THREE.Vector3(...p.color) }, Strength: { value: p.strength / K }, Time: { value: 3.3 } }, side: THREE.DoubleSide, transparent: p.material !== 'Light', depthWrite: p.material === 'Light', blending: p.material === 'Light' ? THREE.NormalBlending : THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: 'attribute float shade; varying vec2 vUv; varying vec3 vN, vC; varying float vS; void main() { vUv = uv; vS = shade; vec4 w = modelMatrix * vec4(position, 1.); vN = mat3(modelMatrix) * normal; vC = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying vec2 vUv; varying vec3 vN, vC; varying float vS; uniform vec3 Color; uniform float Strength, Time; float sat(float v) { return clamp(v, 0., 1.); }\n${noise}\nvec3 look(vec2 UV, vec3 Corner, float Facing) {${shaders[p.material].replaceAll('Color.rgb', 'Color')}}\nvoid main() { gl_FragColor = vec4(look(vUv, vec3(vS), abs(dot(normalize(vN), normalize(vC)))), 1.); }`,
    })
    const o = new THREE.Mesh(g, m); o.position.set(p.at[0], p.at[2], p.at[1]); o.scale.set(p.size[0], p.size[2], p.size[1]); o.rotation.set(p.material === 'Metal' && p.yaw ? p.yaw * .01 : 0, -p.yaw * Math.PI / 180, 0); o.frustumCulled = false; if (p.turns) turning.push(o); if (p.material === 'Shaft') shafts.push([o, p.strength / K]); realm.scene.add(o)
  }
  window.shot = (at, to, fov) => {
    const r = realm; r.camera.fov = fov; r.camera.aspect = W / H; r.camera.near = .2; r.camera.up.set(0, 1, 0); r.camera.position.set(...at); r.camera.lookAt(...to); r.camera.updateProjectionMatrix(); r.camera.updateMatrixWorld()
    for (const o of turning) o.rotation.y = -Math.atan2(at[2] - o.position.z, at[0] - o.position.x)
    for (const [o, s] of shafts) o.material.uniforms.Strength.value = s * Math.min(1, Math.max(0, (Math.hypot(at[0] - o.position.x, at[2] - o.position.z) - 25) / 80))
    if (r.width !== W) { r.width = W; r.height = H; r.renderer.setPixelRatio(1); r.renderer.setSize(W, H, false); r.pipeline?.setPixelRatio(1); r.pipeline?.setSize(W, H) }
    r.lastTime = 12; if (r.step) for (let k = 0; k < 2; k++) r.step(12, null, 3)
    r.render(); return r.canvas.toDataURL('image/jpeg', .92)
  }
}, { W, H, parts: JSON.parse(fs.readFileSync(things, 'utf8')), noise, shaders })
for (const v of views) {
  const [title, a, t, fov] = v.split('|'), began = Date.now(), url = await page.evaluate(([a, t, f]) => shot(a, t, f), [a.split(',').map(Number), t.split(',').map(Number), +(fov || 75)])
  fs.writeFileSync(`${prefix}-${title}.jpg`, Buffer.from(url.split(',')[1], 'base64')); console.log(title, Date.now() - began, 'ms')
}
await browser.close()
