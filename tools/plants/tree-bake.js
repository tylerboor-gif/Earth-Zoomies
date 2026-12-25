// Runs in a browser page that bake_trees.mjs opens: draws the leaf sprays and bark from the
// scans, then photographs every tree from all sides for the distance.
import * as THREE from 'three'
import { SPECIES } from '../../src/plants/species.js'
import { growTree, meshTree, packMesh } from './tree-shapes.js'

const CELL = 512, DRAWN = 1024, FRAME = 128, FRAMES = 6, OVER = 4
const TAU = Math.PI * 2
let seed = 1
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const range = (a, b) => a + (b - a) * random()
const sheet = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d', { willReadFrequently: true }) }
const scans = new Map()
async function scan(name) {
  if (!scans.has(name)) scans.set(name, (async () => createImageBitmap(await (await fetch(`/plant-scans/${name}`)).blob()))())
  return scans.get(name)
}

/** One leaf, cut from a scan. The box is in 480ths of the sheet, and the turn makes its stalk point down. */
async function cut(picture, mask, [x0, y0, x1, y1], turn = 0, keep = () => true) {
  const [colour, alpha] = await Promise.all([scan(picture), scan(mask)])
  const k = colour.width / 480, w = (x1 - x0) * k, h = (y1 - y0) * k, flat = sheet(w, h), holes = sheet(w, h)
  flat.drawImage(colour, x0 * k, y0 * k, w, h, 0, 0, w, h)
  holes.drawImage(alpha, x0 * alpha.width / 480, y0 * alpha.width / 480, (x1 - x0) * alpha.width / 480, (y1 - y0) * alpha.width / 480, 0, 0, w, h)
  const a = flat.getImageData(0, 0, w, h), b = holes.getImageData(0, 0, w, h)
  for (let i = 0; i < a.data.length; i += 4) a.data[i + 3] = b.data[i] > 110 && keep((i / 4 % a.width) / a.width, Math.floor(i / 4 / a.width) / a.height) ? 255 : 0
  flat.putImageData(a, 0, 0)
  if (!turn) return flat.canvas
  const around = turn % 2 ? sheet(h, w) : sheet(w, h)
  around.translate(around.canvas.width / 2, around.canvas.height / 2)
  around.rotate(turn * Math.PI / 2)
  around.drawImage(flat.canvas, -w / 2, -h / 2)
  return around.canvas
}

/** A leaf of another shape, filled with the skin of a scanned one. */
function shaped(leaf, outline, veins) {
  const { width: w, height: h } = leaf, ctx = sheet(w, h)
  ctx.beginPath()
  const points = [...outline, ...outline.map(([x, y]) => [-x, y]).reverse()]
  points.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo']((x * .5 + .5) * w, (1 - y) * h))
  ctx.closePath()
  ctx.fillStyle = '#546b2a'
  ctx.fill()
  ctx.globalCompositeOperation = 'source-atop'
  ctx.drawImage(leaf, w * .24, h * .22, w * .52, h * .5, 0, 0, w, h)
  ctx.strokeStyle = 'rgba(196,206,130,.55)'
  ctx.lineWidth = w * .016
  for (const [x, y, from = 0] of veins) for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(w / 2, (1 - from) * h); ctx.lineTo((side * x * .5 + .5) * w, (1 - y) * h); ctx.stroke()
  }
  return ctx.canvas
}
const OAK = [[0, 0], [.05, .10], [.16, .16], [.30, .20], [.36, .27], [.22, .33], [.26, .38], [.56, .43], [.62, .52], [.34, .55], [.36, .60], [.70, .68], [.68, .78], [.38, .78], [.40, .84], [.46, .93], [.26, .97], [0, 1]]
const OAK_VEINS = [[0, .98], [.3, .26, .1], [.55, .48, .3], [.62, .73, .5], [.38, .92, .7]]
const MAPLE = [[0, .02], [.04, .15], [.42, .06], [.38, .17], [.66, .20], [.58, .30], [.99, .48], [.80, .53], [.88, .66], [.60, .62], [.40, .55], [.50, .80], [.32, .78], [.24, .86], [0, 1]]
const MAPLE_VEINS = [[0, .98, .14], [.9, .5, .14], [.45, .77, .14], [.4, .09, .14]]

const tinted = new Map()
let calm = .74
/** The same leaf in another light and colour. */
function shade(leaf, light, tint = [1, 1, 1]) {
  const key = Math.round(light * 9), id = `${leaf.uid ??= Math.random()}/${key}/${tint}`
  if (!tinted.has(id)) {
    const ctx = sheet(leaf.width, leaf.height)
    ctx.drawImage(leaf, 0, 0)
    const data = ctx.getImageData(0, 0, leaf.width, leaf.height)
    for (let i = 0; i < data.data.length; i += 4) {
      const grey = data.data[i] * .3 + data.data[i + 1] * .55 + data.data[i + 2] * .15
      // Scans of single leaves are more vivid than a crown in daylight.
      for (let k = 0; k < 3; k++) data.data[i + k] = Math.min(255, (grey + (data.data[i + k] - grey) * calm) * key / 9 * tint[k])
    }
    ctx.putImageData(data, 0, 0)
    tinted.set(id, ctx.canvas)
  }
  return tinted.get(id)
}

/** Leaves along twigs that branch from one stalk at the bottom of the cell. */
function spray(ctx, { leaves, twigs = 7, along = 13, size = .15, squash = [.45, 1], angle = [.5, 1.2], reach = .5, tint, twig = '#5b4a34', thick = .010, light = [.62, 1.12], top = .93 }) {
  const K = DRAWN, foot = [.5, .985]
  const lines = []
  for (let i = 0; i < twigs; i++) {
    const t = (i + .5) / twigs, side = i % 2 ? 1 : -1
    const from = [.5 + Math.sin(t * 3) * .02, foot[1] - t * top * .62]
    const a = side * range(angle[0], angle[1]) * (1 - t * .55), long = reach * (1 - Math.abs(t - .38) * .75) * range(.85, 1.1)
    lines.push({ from, to: [from[0] + Math.sin(a) * long, from[1] - Math.cos(a) * long] })
  }
  lines.push({ from: foot, to: [.5, 1 - top] })
  ctx.lineCap = 'round'
  const placed = []
  for (const { from, to } of lines) {
    ctx.strokeStyle = twig
    ctx.lineWidth = K * thick * (from === foot ? 1.3 : .75)
    ctx.beginPath(); ctx.moveTo(from[0] * K, from[1] * K); ctx.lineTo(to[0] * K, to[1] * K); ctx.stroke()
    const way = Math.atan2(to[0] - from[0], from[1] - to[1])
    for (let j = 0; j <= along; j++) {
      const t = (from === foot ? .3 : .14) + (from === foot ? .7 : .86) * j / along
      placed.push({ x: from[0] + (to[0] - from[0]) * t, y: from[1] + (to[1] - from[1]) * t,
        turn: way + (j === along ? 0 : (j % 2 ? 1 : -1) * range(.35, 1.25)), depth: random() })
    }
  }
  placed.sort((a, b) => a.depth - b.depth)
  for (const { x, y, turn, depth } of placed) {
    const leaf = shade(leaves[Math.floor(random() * leaves.length)], light[0] + (light[1] - light[0]) * depth + range(-.08, .08), tint)
    const s = size * range(.72, 1.15) * K, w = s * leaf.width / leaf.height * range(...squash), h = s * range(.7, 1)
    ctx.save()
    ctx.translate(x * K, y * K)
    ctx.rotate(turn)
    ctx.transform(1, range(-.25, .25), 0, 1, 0, 0)
    ctx.drawImage(leaf, -w / 2, -h, w, h)
    ctx.restore()
  }
}

/** Whole scanned twigs laid along a stem, for needles and feathered leaves. */
function boughs(ctx, { twigs, count, size, fan = 1.1, tint, light = [.7, 1.15], stem = '#4a3a28', spread = .30, base = .1, stretch = 1 }) {
  const K = DRAWN
  ctx.strokeStyle = stem; ctx.lineWidth = K * .011; ctx.lineCap = 'round'
  ctx.beginPath(); ctx.moveTo(K / 2, K * .99); ctx.lineTo(K / 2, K * .2); ctx.stroke()
  for (let i = 0; i < count; i++) {
    const t = base + (1 - base) * i / (count - 1), side = i % 2 ? 1 : -1, last = i === count - 1
    const turn = last ? 0 : side * fan * range(.8, 1.15) * (1 - t * .45), twig = shade(twigs[Math.floor(random() * twigs.length)], range(...light), tint)
    const h = size * K * (last ? 1 : range(.8, 1.1) * (1 - Math.abs(t - .35) * .5)), w = h * twig.width / twig.height * stretch
    const x = .5, y = .99 - t * (1 - size * .92) * .98
    ctx.save(); ctx.translate(x * K, y * K); ctx.rotate(turn); ctx.drawImage(twig, -w / 2, -h, w, h); ctx.restore()
    void spread
  }
}

async function drawSprays() {
  const from = (name, colour, mask) => (box, turn, keep) => cut(`${name}_${colour}`, `${name}_${mask}`, box, turn, keep)
  const birch = from('shrub_01', 'Diffuse.jpg', 'Alpha.jpg'), heart = from('shrub_03', 'Diffuse.jpg', 'Alpha.jpg'), long = from('shrub_02', 'Diffuse.jpg', 'Alpha.jpg')
  const grey = from('shrub_04', 'Diffuse.jpg', 'Alpha.jpg'), island = from('island_tree_01', 'leaves_diff.jpg', 'leaves_alpha.jpg')
  const feather = from('jacaranda_tree', 'leaves_diff.jpg', 'leaves_alpha.jpg'), pine = from('pine_tree_01', 'twig_diff.jpg', 'twig_alpha.jpg'), fir = from('fir_tree_01', 'twig_diff.jpg', 'twig_alpha.jpg')
  const birches = await Promise.all([birch([97, 196, 226, 388]), birch([210, 2, 328, 192]), birch([340, 188, 446, 372]), birch([356, 60, 424, 182])])
  const hearts = await Promise.all([heart([15, 148, 150, 314]), heart([228, 288, 362, 450]), heart([152, 58, 246, 168])])
  const longs = await Promise.all([long([80, 138, 148, 406]), long([248, 150, 300, 410]), long([328, 194, 382, 396])])
  const greys = await Promise.all([grey([112, 306, 158, 426]), grey([180, 334, 232, 446]), grey([264, 326, 306, 424]), grey([252, 34, 294, 164])])
  const islands = await Promise.all([island([78, 6, 164, 190]), island([7, 8, 72, 192]), island([246, 20, 314, 176])])
  const feathers = await Promise.all([feather([76, 10, 476, 228], 3), feather([112, 280, 480, 480], 1)])
  const pines = await Promise.all([pine([14, 18, 106, 214], 0, (x, y) => y < .56 || Math.abs(x - .52) < .16)]), firs = await Promise.all([fir([148, 190, 308, 376], 0, (x, y) => y < .8 || Math.abs(x - .5) < .15), fir([304, 214, 456, 402], 0, (x, y) => y < .72 || Math.abs(x - .5) < .2), fir([312, 18, 452, 182])])
  const oaks = [birches[0], hearts[0], birches[1]].map(leaf => shaped(leaf, OAK, OAK_VEINS)), maples = [birches[0], birches[1], birches[2]].map(leaf => shaped(leaf, MAPLE, MAPLE_VEINS))
  const petals = [0, 1, 2].map(i => {
    const ctx = sheet(120, 120)
    for (let k = 0; k < 15; k++) {
      const a = k * 2.4, r = Math.sqrt(k / 15) * 42
      ctx.fillStyle = `hsl(${332 + i * 6 + range(-5, 5)} ${range(42, 60)}% ${range(56, 80)}%)`
      ctx.beginPath(); ctx.ellipse(60 + Math.cos(a) * r, 60 + Math.sin(a) * r, 15, 11, a, 0, TAU); ctx.fill()
    }
    return ctx.canvas
  })
  const draw = {
    oak: ctx => spray(ctx, { leaves: oaks, twigs: 11, along: 13, size: .118, squash: [.5, .9], reach: .46, tint: [.70, .84, .66] }),
    maple: ctx => spray(ctx, { leaves: maples, twigs: 11, along: 12, size: .122, squash: [.65, 1.05], reach: .46, tint: [.72, .78, .62] }),
    linden: ctx => spray(ctx, { leaves: hearts, twigs: 11, along: 13, size: .100, squash: [.6, 1], reach: .46, tint: [.58, .76, .62] }),
    locust: ctx => boughs(ctx, { twigs: feathers, count: 16, size: .36, fan: 1.05, tint: [1.02, 1.12, .84], stretch: .85 }),
    birch: ctx => spray(ctx, { leaves: birches, twigs: 11, along: 13, size: .085, squash: [.55, 1], reach: .50, tint: [.80, .86, .66], thick: .006 }),
    pine: ctx => boughs(ctx, { twigs: pines, count: 21, size: .34, fan: 1.05, tint: [1.02, 1.22, .92], stretch: 1.12, light: [.8, 1.35] }),
    spruce: ctx => boughs(ctx, { twigs: firs, count: 17, size: .36, fan: 1.0, tint: [1.05, 1.2, 1.08], light: [.8, 1.3], stretch: 1.1 }),
    cypress: ctx => boughs(ctx, { twigs: firs, count: 24, size: .36, fan: .42, tint: [1.05, 1.22, .85], light: [.7, 1.3], stretch: 1.5 }),
    palm: ctx => {
      const K = DRAWN
      for (let i = 0; i < 46; i++) for (const side of [-1, 1]) {
        const t = i / 46, y = .985 - t * .94, long_ = .47 * Math.min(1, .42 + t * 3.2) * (t > .62 ? 1 - (t - .62) * 1.7 : 1) * range(.9, 1.05)
        const leaf = shade(islands[i % 2], range(.72, 1.22), [.92, 1.02, .78]), a = side * (1.18 - t * .55 + range(-.07, .07))
        ctx.save(); ctx.translate(K / 2, y * K); ctx.rotate(a); ctx.drawImage(leaf, leaf.width * .32, leaf.height * .25, leaf.width * .34, leaf.height * .5, -K * .0075, -long_ * K, K * .015, long_ * K); ctx.restore()
      }
      ctx.strokeStyle = '#8f8f4a'; ctx.lineWidth = K * .012; ctx.beginPath(); ctx.moveTo(K / 2, K); ctx.lineTo(K / 2, K * .04); ctx.stroke()
    },
    acacia: ctx => boughs(ctx, { twigs: feathers, count: 19, size: .32, fan: 1.2, tint: [.86, .94, .74], stretch: .72 }),
    eucalyptus: ctx => spray(ctx, { leaves: longs, twigs: 11, along: 12, size: .155, squash: [.45, .8], reach: .44, tint: [.86, .94, .74], thick: .006, twig: '#7a5b44' }),
    rainforest: ctx => spray(ctx, { leaves: islands, twigs: 11, along: 12, size: .130, squash: [.6, 1], reach: .46, tint: [.72, .88, .72] }),
    olive: ctx => spray(ctx, { leaves: greys, twigs: 12, along: 14, size: .095, squash: [.45, .8], reach: .48, tint: [.74, .82, .66], thick: .007 }),
    shrub: ctx => spray(ctx, { leaves: birches, twigs: 11, along: 13, size: .092, squash: [.55, 1], reach: .48, tint: [.68, .84, .60] }),
    sagebrush: ctx => spray(ctx, { leaves: greys, twigs: 10, along: 9, size: .11, squash: [.4, .7], angle: [.2, .7], reach: .56, tint: [1.02, 1.04, .92], thick: .009, twig: '#77695a' }),
    blossom: ctx => {
      spray(ctx, { leaves: birches, twigs: 8, along: 7, size: .09, reach: .46, tint: [.72, .86, .66] })
      spray(ctx, { leaves: petals, twigs: 11, along: 11, size: .072, squash: [.8, 1.1], reach: .48, light: [.75, 1.1], twig: 'rgba(0,0,0,0)' })
    },
  }
  const atlas = sheet(CELL * 4)
  atlas.imageSmoothingQuality = 'high'
  SPECIES.forEach(({ id }, i) => {
    seed = 100 + i * 31
    calm = id === 'blossom' ? 1 : id === 'maple' ? .62 : .74
    const ctx = sheet(DRAWN)
    draw[id](ctx)
    // Leave a clear rim, so that neighbours never show at the edge of a card.
    atlas.save(); atlas.beginPath(); atlas.rect(i % 4 * CELL + 3, (i >> 2) * CELL + 3, CELL - 6, CELL - 4); atlas.clip()
    atlas.drawImage(ctx.canvas, i % 4 * CELL, (i >> 2) * CELL, CELL, CELL)
    atlas.restore()
  })
  return atlas.canvas
}

// Scan, the mean colour the bark should have in linear light, and how much of the scan's own colour stays.
const BARKS = [['jolcham_oak_bark_01', [.125, .110, .092], .55], ['japanese_zelkova_bark', [.150, .134, .114], .6], ['palm_tree_bark', [.40, .37, .32], .75], ['pine_bark', [.150, .108, .080], .55],
  ['palm_tree_bark', [.177, .140, .100], .9], ['bark_platanus', [.27, .24, .20], .4], ['japanese_cedar_bark', [.140, .102, .078], .55], ['bark_willow', [.130, .106, .084], .7]]
async function drawBark() {
  const W = 256, H = 512, ctx = sheet(W * 8, H)
  for (const [i, [name, want, colour]] of BARKS.entries()) {
    const part = sheet(W, H)
    // One tile across the column and two up it, so both ways repeat.
    const picture = await scan(`bark_${name}.jpg`)
    for (const y of [0, H / 2]) part.drawImage(picture, 0, y, W, H / 2)
    const data = part.getImageData(0, 0, W, H)
    const muted = (k, c) => {
      const grey = data.data[k] * .33 + data.data[k + 1] * .5 + data.data[k + 2] * .17
      return grey + (data.data[k + c] - grey) * colour
    }
    const sum = [0, 0, 0], pixels = W * H
    for (let k = 0; k < pixels * 4; k += 4) for (let c = 0; c < 3; c++) sum[c] += Math.max(0, muted(k, c) / 255) ** 2.2
    const tint = want.map((mean, c) => (mean * pixels / sum[c]) ** (1 / 2.2))
    for (let k = 0; k < pixels * 4; k += 4) {
      const pixel = [0, 1, 2].map(c => muted(k, c) * tint[c])
      for (let c = 0; c < 3; c++) data.data[k + c] = Math.min(255, pixel[c])
    }
    part.putImageData(data, 0, 0)
    ctx.drawImage(part.canvas, i * W, 0)
  }
  return ctx.canvas
}

export const direction = (x, y) => {
  // The upper half of the sky, unfolded onto a square.
  const u = x * 2 - 1, v = y * 2 - 1, a = (u + v) / 2, b = (u - v) / 2
  return new THREE.Vector3(a, b, 1 - Math.abs(a) - Math.abs(b)).normalize()
}

function photographer(sprays, bark) {
  const renderer = new THREE.WebGLRenderer({ antialias: false })
  const side = FRAME * OVER
  const target = new THREE.WebGLRenderTarget(side, side, { count: 2, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  const texture = canvas => { const t = new THREE.CanvasTexture(canvas); t.flipY = false; t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t }
  const material = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide,
    uniforms: { sprays: { value: texture(sprays) }, bark: { value: texture(bark) } },
    vertexShader: `uniform mat4 modelViewMatrix, projectionMatrix; in vec3 position, normal; in vec4 look; out vec4 v_look; out vec3 v_normal; out float v_far;
      void main() { vec4 eye = modelViewMatrix * vec4(position, 1.0); v_look = look; v_normal = mat3(modelViewMatrix) * normal; v_far = eye.z; gl_Position = projectionMatrix * eye; }`,
    fragmentShader: `precision highp float; uniform sampler2D sprays, bark; in vec4 v_look; in vec3 v_normal; in float v_far;
      layout(location = 0) out vec4 colour; layout(location = 1) out vec4 shape;
      void main() {
        vec4 found = v_look.w > .5 ? texture(bark, v_look.xy) : texture(sprays, v_look.xy);
        if (v_look.w < .5 && found.a < .42) discard;
        vec3 n = normalize(v_normal);
        colour = vec4(found.rgb, 1.0);
        shape = vec4(n.xy * .5 + .5, v_look.z, clamp(1.0 + v_far * .5, 0.0, 1.0));
      }` })
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -4, 4)
  renderer.setClearColor(0, 0)
  const read = [new Uint8Array(side * side * 4), new Uint8Array(side * side * 4)]
  return ({ points, indices }, reach, put) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap(p => [p.at[0], p.at[1], p.at[2] - .5]), 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(points.flatMap(p => p.normal), 3))
    geometry.setAttribute('look', new THREE.Float32BufferAttribute(points.flatMap(p => [p.u, p.v, p.ao, p.bark ? 1 : 0]), 4))
    geometry.setIndex(indices)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.frustumCulled = false
    scene.add(mesh)
    Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach })
    camera.updateProjectionMatrix()
    for (let j = 0; j < FRAMES; j++) for (let i = 0; i < FRAMES; i++) {
      const way = direction(i / (FRAMES - 1), j / (FRAMES - 1))
      camera.position.copy(way)
      camera.up.set(0, 0, 1)
      if (way.z > .999) camera.up.set(0, 1, 0)
      camera.lookAt(0, 0, 0)
      renderer.setRenderTarget(target)
      renderer.clear()
      renderer.render(scene, camera)
      const gl = renderer.getContext()
      for (const k of [0, 1]) {
        gl.readBuffer(gl.COLOR_ATTACHMENT0 + k)
        gl.readPixels(0, 0, side, side, gl.RGBA, gl.UNSIGNED_BYTE, read[k])
      }
      for (let y = 0; y < FRAME; y++) for (let x = 0; x < FRAME; x++) {
        const sum = new Array(8).fill(0)
        let count = 0
        for (let b = 0; b < OVER; b++) for (let a = 0; a < OVER; a++) {
          const at = (((FRAME - 1 - y) * OVER + b) * side + x * OVER + a) * 4
          if (!read[0][at + 3]) continue
          count++
          for (let c = 0; c < 4; c++) { sum[c] += read[0][at + c] ** (c < 3 ? 2.2 : 1); sum[c + 4] += read[1][at + c] }
        }
        put(i * FRAME + x, j * FRAME + y, count ? sum.map((v, c) => c < 3 ? (v / count) ** (1 / 2.2) : v / count) : undefined, count / OVER ** 2)
      }
    }
    scene.remove(mesh)
    geometry.dispose()
  }
}

const base64 = async blob => new Promise(done => { const r = new FileReader(); r.onload = () => done(r.result.split(',')[1]); r.readAsDataURL(blob) })
const png = canvas => new Promise(done => canvas.toBlob(done, 'image/png')).then(base64)

window.bake = async () => {
  const sprays = await drawSprays(), bark = await drawBark()
  const files = { 'sprays.png': await png(sprays), 'bark.png': await png(bark) }
  const span = FRAME * FRAMES, wide = span * 4
  // Colour and cover, then shape, as raw bytes: a canvas would spoil colours with little cover.
  const colour = new Uint8Array(wide * wide * 4), shape = new Uint8Array(wide * wide * 4)
  const shoot = photographer(sprays, bark), meshes = [], chunks = []
  let offset = 0
  const store = array => { const start = offset; chunks.push(new Uint8Array(array.buffer, array.byteOffset, array.byteLength)); offset += array.byteLength; const pad = -offset & 3; if (pad) { chunks.push(new Uint8Array(pad)); offset += pad } return start }
  SPECIES.forEach(({ id }, k) => {
    const tree = growTree(id), full = meshTree(tree, k)
    const reach = Math.max(.52, ...full.points.map(({ at }) => Math.max(Math.hypot(at[0], at[1]), Math.abs(at[2] - .5)))) * 1.02
    const left = k % 4 * span, top = (k >> 2) * span
    shoot(full, reach, (x, y, found, cover) => {
      const at = ((top + y) * wide + left + x) * 4
      if (!found) return
      for (let c = 0; c < 3; c++) colour[at + c] = found[c]
      colour[at + 3] = cover * 255
      for (let c = 0; c < 4; c++) shape[at + c] = found[c + 4]
    })
    const plain = meshTree(tree, k, { sides: [5, 3, 3], ranks: 1, keep: .46, grow: 1.42, parts: 2 })
    const saved = [full, plain].map(mesh => { const { vertices, indices } = packMesh(mesh); return { vertices: [store(vertices), vertices.byteLength], indices: [store(indices), indices.length] } })
    meshes.push({ id, reach, full: saved[0], plain: saved[1] })
  })
  const blob = new Blob(chunks)
  return { ...files, 'trees.bin': await base64(blob), 'colour.raw': await base64(new Blob([colour])), 'shape.raw': await base64(new Blob([shape])),
    'trees.json': btoa(JSON.stringify({ frames: FRAMES, frame: FRAME, columns: 4, trees: meshes })) }
}
