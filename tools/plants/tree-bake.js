// Runs in a browser page that bake_trees.mjs opens: draws the leaf sprays and bark from the
// scans, then photographs every tree from all sides for the distance.
import * as THREE from 'three'
import { SPECIES } from '../../src/plants/species.js'
import { growTree, meshTree, packMesh } from './tree-shapes.js'

const CELL = 768, DRAWN = 1536, FRAME = 128, FRAMES = 6, OVER = 4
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

/**
 * A bough: a stalk from the bottom of the cell, branches from the stalk, twigs from the branches and leaves
 * along the twigs. A cell is two to four metres of tree, so `size`, the length of a leaf in cells, is small.
 */
function spray(ctx, { leaves, stem = [.34, .62], branches = 10, twigs = 7, along = 6, size = .05, squash = [.45, 1], angle = [.5, 1.2], reach = .46, side: reachOut = .15, tint, twig = '#5b4a34', thick = .008, light = [.62, 1.12], top = .93 }) {
  const K = DRAWN, foot = [.5, .985], lines = [], placed = []
  const line = (from, turn, long, wide, depth) => { const made = { from, turn, long, wide, depth, to: [from[0] + Math.sin(turn) * long, from[1] - Math.cos(turn) * long] }; lines.push(made); return made }
  const at = ({ from, to }, t) => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]
  const main = [line(foot, 0, top - .015, 1.3, .5)]
  for (let i = 0; i < branches; i++) {
    const t = (i + .5) / branches, side = i % 2 ? 1 : -1
    main.push(line([.5 + Math.sin(t * 3) * .01, foot[1] - t * top * .66], side * range(...angle) * (1 - t * .55), reach * (1 - Math.abs(t - .38) * .75) * range(.85, 1.1), .75, .5))
  }
  for (const branch of main) {
    const stalk = branch === main[0], count = stalk ? twigs + 2 : twigs
    for (let j = 0; j <= count; j++) {
      const last = j === count, t = last ? .93 : (stalk ? stem[0] : .16) + (stalk ? stem[1] : .78) * j / count
      line(at(branch, t), branch.turn + (last ? 0 : (j % 2 ? 1 : -1) * range(.45, 1.05)), reachOut * range(.7, 1.15) * (1 - t * .35), .34, random())
    }
  }
  ctx.lineCap = 'round'
  ctx.strokeStyle = twig
  for (const made of lines) {
    ctx.lineWidth = K * thick * made.wide
    ctx.beginPath(); ctx.moveTo(made.from[0] * K, made.from[1] * K); ctx.lineTo(made.to[0] * K, made.to[1] * K); ctx.stroke()
    if (made.wide > .5) continue
    for (let j = 0; j <= along; j++) {
      const [x, y] = at(made, .12 + .88 * j / along)
      placed.push({ x, y, turn: made.turn + (j === along ? 0 : (j % 2 ? 1 : -1) * range(.35, 1.25)), depth: made.depth * .55 + random() * .45 })
    }
  }
  // Leaves at the back are darker, so that those in front stand out from them.
  placed.sort((a, b) => a.depth - b.depth)
  for (const { x, y, turn, depth } of placed) {
    const leaf = shade(leaves[Math.floor(random() * leaves.length)], light[0] + (light[1] - light[0]) * depth + range(-.12, .12), tint)
    const s = size * range(.72, 1.15) * K, w = s * leaf.width / leaf.height * range(...squash), h = s * range(.7, 1)
    // Whatever would cross the rim of the cell is left out, or it would show a straight cut.
    const [tipX, tipY] = [x + Math.sin(turn) * h / K, y - Math.cos(turn) * h / K]
    if (Math.min(tipX, 1 - tipX, tipY, 1 - tipY) < .012) continue
    ctx.save()
    ctx.translate(x * K, y * K)
    ctx.rotate(turn)
    ctx.transform(1, range(-.25, .25), 0, 1, 0, 0)
    ctx.drawImage(leaf, -w / 2, -h, w, h)
    ctx.restore()
  }
}

// What a sunlit leaf of each kind sends back, red, green and blue in linear light. Scans were lit differently, so
// each kind is multiplied until its leaves have this mean. Twigs, much redder than any leaf, sit in their shade.
const LEAVES = {
  oak: [.033, .047, .021],
  maple: [.037, .054, .023],
  linden: [.033, .050, .023],
  locust: [.050, .066, .028],
  birch: [.047, .061, .029],
  pine: [.030, .040, .024],
  spruce: [.024, .039, .021],
  cypress: [.023, .032, .018],
  palm: [.044, .062, .019],
  acacia: [.043, .050, .025],
  eucalyptus: [.038, .054, .032],
  rainforest: [.023, .041, .017],
  olive: [.043, .057, .036],
  shrub: [.036, .052, .024],
  sagebrush: [.090, .096, .062],
  blossom: [.23, .10, .13],
}
const TWIG = .17
function tone(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  SPECIES.forEach(({ id }, index) => {
    const x = index % 4 * CELL, y = (index >> 2) * CELL, picture = ctx.getImageData(x, y, CELL, CELL), { data } = picture, sum = [0, 0, 0]
    // How much a pixel is leaf and not twig. Petals count as leaves too.
    const leafAt = i => {
      const r = Math.max(data[i], 1), g = data[i + 1], b = data[i + 2]
      return Math.max(0, Math.min(1, id === 'blossom' ? (Math.max(r, g, b) / Math.max(1, Math.min(r, g, b)) - 1.35) / .15 : Math.max(g / r - .86, b / r - .78) / .08))
    }
    let count = 0
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 127) {
      const leaf = leafAt(i)
      count += leaf
      for (let c = 0; c < 3; c++) sum[c] += leaf * (data[i + c] / 255) ** 2.2
    }
    const gain = LEAVES[id].map((want, c) => want / (sum[c] / count))
    for (let i = 0; i < data.length; i += 4) {
      const leaf = leafAt(i)
      for (let c = 0; c < 3; c++) data[i + c] = Math.min(255, data[i + c] * (leaf * (gain[c] - TWIG) + TWIG) ** (1 / 2.2))
    }
    ctx.putImageData(picture, x, y)
  })
  return canvas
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
  const TWIG_OF = { branches: 5, twigs: 2, along: 1, reach: .34, side: .13, angle: [.6, 1.15], stem: [.45, .5], thick: .009, light: [.55, 1.2] }
  const draw = {
    // The five kinds with a scanned tree under them show one twig in a cell, half a metre long, and not a whole bough.
    oak: ctx => spray(ctx, { leaves: oaks, ...TWIG_OF, size: .30, squash: [.5, .85], tint: [.70, .84, .66] }),
    maple: ctx => spray(ctx, { leaves: maples, ...TWIG_OF, size: .30, squash: [.7, 1.05], tint: [.72, .78, .62] }),
    linden: ctx => spray(ctx, { leaves: hearts, ...TWIG_OF, twigs: 3, size: .24, squash: [.65, 1], tint: [.58, .76, .62] }),
    locust: ctx => spray(ctx, { leaves: feathers, ...TWIG_OF, twigs: 1, along: 1, size: .52, squash: [.8, 1.05], light: [.6, 1.2], tint: [1.02, 1.12, .84] }),
    birch: ctx => spray(ctx, { leaves: birches, ...TWIG_OF, twigs: 3, size: .20, squash: [.6, 1], tint: [.80, .86, .66] }),
    pine: ctx => spray(ctx, { leaves: pines, size: .12, branches: 9, twigs: 5, along: 2, squash: [.95, 1.2], light: [.8, 1.35], tint: [1.02, 1.22, .92] }),
    spruce: ctx => spray(ctx, { leaves: firs, size: .19, along: 1, twigs: 4, branches: 10, squash: [.85, 1.1], angle: [.8, 1.15], light: [.5, 1.45], tint: [1.05, 1.2, 1.0] }),
    cypress: ctx => spray(ctx, { leaves: firs, size: .125, along: 4, branches: 14, squash: [1.2, 1.5], angle: [.25, .55], reach: .36, side: .12, light: [.7, 1.3], tint: [1.05, 1.22, .85] }),
    palm: ctx => {
      const K = DRAWN
      for (let i = 0; i < 46; i++) for (const side of [-1, 1]) {
        const t = i / 46, y = .985 - t * .94, long_ = .47 * Math.min(1, .42 + t * 3.2) * (t > .62 ? 1 - (t - .62) * 1.7 : 1) * range(.9, 1.05)
        const leaf = shade(islands[i % 2], range(.72, 1.22), [.92, 1.02, .78]), a = side * (1.18 - t * .55 + range(-.07, .07))
        ctx.save(); ctx.translate(K / 2, y * K); ctx.rotate(a); ctx.drawImage(leaf, leaf.width * .32, leaf.height * .25, leaf.width * .34, leaf.height * .5, -K * .0075, -long_ * K, K * .015, long_ * K); ctx.restore()
      }
      ctx.strokeStyle = '#8f8f4a'; ctx.lineWidth = K * .012; ctx.beginPath(); ctx.moveTo(K / 2, K); ctx.lineTo(K / 2, K * .04); ctx.stroke()
    },
    acacia: ctx => spray(ctx, { leaves: feathers, size: .11, twigs: 6, along: 3, squash: [.6, .8], angle: [.7, 1.35], light: [.7, 1.15], tint: [.86, .94, .74] }),
    eucalyptus: ctx => spray(ctx, { leaves: longs, size: .066, along: 7, squash: [.5, .85], reach: .44, tint: [.86, .94, .74], thick: .005, twig: '#7a5b44' }),
    rainforest: ctx => spray(ctx, { leaves: islands, size: .058, squash: [.6, 1], tint: [.72, .88, .72] }),
    olive: ctx => spray(ctx, { leaves: greys, size: .048, along: 8, squash: [.5, .85], reach: .48, tint: [.74, .82, .66], thick: .006 }),
    shrub: ctx => spray(ctx, { leaves: birches, size: .058, squash: [.55, 1], reach: .48, tint: [.68, .84, .60] }),
    sagebrush: ctx => spray(ctx, { leaves: greys, size: .068, squash: [.45, .75], angle: [.2, .7], reach: .52, tint: [1.02, 1.04, .92], thick: .007, twig: '#77695a' }),
    blossom: ctx => {
      spray(ctx, { leaves: birches, size: .05, along: 3, tint: [.72, .86, .66] })
      spray(ctx, { leaves: petals, along: 6, size: .036, squash: [.8, 1.1], light: [.75, 1.1], twig: 'rgba(0,0,0,0)' })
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
  // Clear pixels are black, so smaller copies must count colour by its cover, or every leaf gets a dark rim.
  const texture = canvas => { const t = new THREE.CanvasTexture(canvas); t.flipY = false; t.premultiplyAlpha = true; t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t }
  const material = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide,
    uniforms: { sprays: { value: texture(sprays) }, bark: { value: texture(bark) } },
    vertexShader: `uniform mat4 modelViewMatrix, projectionMatrix; in vec3 position, normal; in vec4 look; out vec4 v_look; out vec3 v_normal; out float v_far;
      void main() { vec4 eye = modelViewMatrix * vec4(position, 1.0); v_look = look; v_normal = mat3(modelViewMatrix) * normal; v_far = eye.z; gl_Position = projectionMatrix * eye; }`,
    fragmentShader: `precision highp float; uniform sampler2D sprays, bark; in vec4 v_look; in vec3 v_normal; in float v_far;
      layout(location = 0) out vec4 colour; layout(location = 1) out vec4 shape;
      void main() {
        vec4 found = v_look.w > .5 ? texture(bark, v_look.xy) : texture(sprays, v_look.xy);
        if (v_look.w < .5 && found.a < .42) discard;
        found.rgb /= found.a;
        vec3 n = normalize(v_normal);
        // The pictures are lit as leaves are, which is too bright for bark.
        colour = vec4(v_look.w > .5 ? found.rgb * .66 : found.rgb, 1.0);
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

/** A model made by scan_trees.py, in the form that meshTree gives: 17 numbers for each point. */
async function scanned(id, detail) {
  const [points, indices] = await Promise.all(['points', 'indices'].map(async part => (await fetch(`/plant-scans/tree_${id}_${detail}.${part}`)).arrayBuffer()))
  const p = new Float32Array(points), found = []
  for (let i = 0; i < p.length; i += 17) {
    const at = (from, to) => Array.from(p.subarray(i + from, i + to))
    found.push({ at: at(0, 3), normal: at(3, 6), ao: p[i + 6], u: p[i + 7], v: p[i + 8], bark: p[i + 9] > .5, sway: p[i + 10], edges: [at(11, 14), at(14, 17)] })
  }
  return { points: found, indices: Array.from(new Uint32Array(indices)) }
}

window.bake = async (scans = []) => {
  const sprays = tone(await drawSprays()), bark = await drawBark()
  const files = { 'sprays.png': await png(sprays), 'bark.png': await png(bark) }
  const span = FRAME * FRAMES, wide = span * 4
  // Colour and cover, then shape, as raw bytes: a canvas would spoil colours with little cover.
  const colour = new Uint8Array(wide * wide * 4), shape = new Uint8Array(wide * wide * 4)
  const shoot = photographer(sprays, bark), meshes = [], chunks = []
  let offset = 0
  const store = array => { const start = offset; chunks.push(new Uint8Array(array.buffer, array.byteOffset, array.byteLength)); offset += array.byteLength; const pad = -offset & 3; if (pad) { chunks.push(new Uint8Array(pad)); offset += pad } return start }
  for (const [k, { id }] of SPECIES.entries()) {
    const whole = scans.includes(id), tree = growTree(id), full = whole ? await scanned(id, 'full') : meshTree(tree, k, { keep: .84 })
    const reach = full.points.reduce((most, { at }) => Math.max(most, Math.hypot(at[0], at[1]), Math.abs(at[2] - .5)), .52) * 1.02
    const left = k % 4 * span, top = (k >> 2) * span
    shoot(full, reach, (x, y, found, cover) => {
      const at = ((top + y) * wide + left + x) * 4
      if (!found) return
      for (let c = 0; c < 3; c++) colour[at + c] = found[c]
      colour[at + 3] = cover * 255
      for (let c = 0; c < 4; c++) shape[at + c] = found[c + 4]
    })
    const plain = whole ? await scanned(id, 'plain') : meshTree(tree, k, { sides: [5, 3, 3], ranks: 1, keep: .38, grow: 1.46, parts: 2 })
    const saved = [full, plain].map(mesh => { const { vertices, indices } = packMesh(mesh); return { vertices: [store(vertices), vertices.byteLength], indices: [store(indices), indices.length] } })
    meshes.push({ id, reach, full: saved[0], plain: saved[1] })
  }
  const blob = new Blob(chunks)
  return { ...files, 'trees.bin': await base64(blob), 'colour.raw': await base64(new Blob([colour])), 'shape.raw': await base64(new Blob([shape])),
    'trees.json': btoa(JSON.stringify({ frames: FRAMES, frame: FRAME, columns: 4, trees: meshes })) }
}
