// The build of every tree in the game, in units of its own height: the foot is at 0, the top at 1.
// A crown is a heap of leafy clumps on limbs, never one smooth ball. Each kind gives a skeleton,
// and the skeleton gives the full mesh, a plain one for further away, and the picture for the distance.
import { SPECIES } from '../../src/plants/species.js'

const TAU = Math.PI * 2
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
const mix = (a, b, t) => a + (b - a) * t
function randomFrom(seed) {
  let s = seed * 7919 + 13
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
}

/**
 * base: height of the lowest leaves. top: how the crown narrows, as half width at heights from its base to
 * its top (0 to 1). clumps, swell: how many heaps of leaves and how big. card: size of a leaf spray.
 * droop: how much sprays hang. trunk: radius at the foot. fork: where the limbs begin. bark: column of the bark picture.
 */
const BUILD = {
  oak: { base: .25, profile: [.55, .92, 1, .98, .84, .56, .14], clumps: 34, swell: .150, card: .074, sprays: 44, droop: .1, trunk: .030, fork: .20, bark: 0 },
  maple: { base: .23, profile: [.60, .96, 1, .93, .76, .50, .13], clumps: 34, swell: .130, card: .068, sprays: 44, droop: .15, trunk: .023, fork: .20, bark: 1 },
  linden: { base: .22, profile: [.66, .97, 1, .90, .70, .43, .10], clumps: 34, swell: .118, card: .064, sprays: 44, droop: .35, trunk: .021, fork: .2, bark: 1 },
  locust: { base: .28, profile: [.40, .76, .95, 1, .90, .66, .20], clumps: 30, swell: .115, card: .080, sprays: 38, droop: .3, trunk: .018, fork: .26, bark: 0, airy: true },
  birch: { base: .25, profile: [.62, .95, 1, .84, .62, .36, .07], clumps: 30, swell: .078, card: .068, sprays: 21, droop: .7, trunk: .012, fork: .9, bark: 2, airy: true },
  pine: { base: .48, profile: [.42, .80, 1, .80, .84, .52, .14], clumps: 23, swell: .080, card: .068, sprays: 24, droop: -.25, trunk: .0145, fork: .95, bark: 3, flat: .46, radial: true, stubs: true },
  spruce: { base: .13, bough: true, trunk: .0125, bark: 3 },
  cypress: { base: .02, profile: [.72, .95, 1, .95, .80, .52, .06], clumps: 40, swell: .058, card: .078, sprays: 14, droop: -1.6, trunk: .016, fork: .95, bark: 6 },
  palm: { base: .78, frond: true, trunk: .0135, bark: 4 },
  acacia: { base: .66, profile: [.42, .78, .97, 1, .92, .70, .34], clumps: 34, swell: .150, card: .150, sprays: 17, droop: 0, trunk: .030, fork: .24, bark: 7, flat: .42 },
  eucalyptus: { base: .36, profile: [.50, .80, 1, .95, .88, .62, .24], clumps: 21, swell: .112, card: .092, sprays: 26, droop: .9, trunk: .0155, fork: .34, bark: 5, airy: true, wander: 1.6 },
  rainforest: { base: .52, profile: [.50, .85, 1, 1, .88, .62, .22], clumps: 34, swell: .112, card: .078, sprays: 26, droop: .2, trunk: .0175, fork: .52, bark: 2, flat: .8 },
  olive: { base: .20, profile: [.70, 1, 1, .94, .80, .54, .18], clumps: 26, swell: .165, card: .125, sprays: 23, droop: .1, trunk: .046, fork: .15, bark: 7, wander: 2 },
  shrub: { base: .02, profile: [.86, 1, 1, .92, .78, .54, .20], clumps: 24, swell: .22, card: .165, sprays: 24, droop: 0, trunk: .014, fork: .02, bark: 7, stems: 6 },
  sagebrush: { base: .03, profile: [.55, .85, 1, .98, .84, .62, .24], clumps: 20, swell: .25, card: .27, sprays: 13, droop: -.5, trunk: .022, fork: .03, bark: 7, stems: 6 },
  blossom: { base: .24, profile: [.46, .80, .97, 1, .92, .66, .22], clumps: 28, swell: .145, card: .118, sprays: 22, droop: .1, trunk: .021, fork: .12, bark: 1, stems: 3 },
}

const profileAt = (profile, t) => {
  const x = Math.max(0, Math.min(.9999, t)) * (profile.length - 1), i = Math.floor(x)
  return mix(profile[i], profile[i + 1], x - i)
}

/** A bent path from one point to another that leaves in the direction `start`. */
function bow(from, start, to, parts, wobble, random) {
  const reach = Math.hypot(...add(to, from, -1)), middle = add(from, start, reach * .5), path = []
  for (let i = 0; i <= parts; i++) {
    const t = i / parts, point = [0, 1, 2].map(k => from[k] * (1 - t) ** 2 + 2 * middle[k] * t * (1 - t) + to[k] * t * t)
    if (i && i < parts) for (let k = 0; k < 3; k++) point[k] += (random() - .5) * wobble * reach
    path.push(point)
  }
  return path
}

/** Limbs are { path, from, to, rank }, sprays are { at, axis, normal, size, heart, wide }. */
export function growTree(id, variant = 1) {
  const build = BUILD[id], spread = SPECIES.find(kind => kind.id === id).spread / 2, random = randomFrom(variant * 101 + id.length * 17 + id.charCodeAt(0))
  const limbs = [], sprays = [], wander = build.wander ?? 1
  if (build.frond) return growPalm(build, spread, random)
  if (build.bough) return growSpruce(build, spread, random)
  // The trunk, or several stems from one foot.
  const stems = build.stems ?? 1, tops = []
  const crownMiddle = [0, 0, mix(build.base, 1, .45)]
  for (let s = 0; s < stems; s++) {
    const turn = s / stems * TAU + random(), out = stems > 1 ? spread * .45 : .02 * wander
    const height = stems > 1 ? .62 : build.fork > .8 ? .95 : mix(build.base, 1, .62)
    const top = [Math.cos(turn) * out, Math.sin(turn) * out, height]
    const path = bow([Math.cos(turn) * build.trunk * (stems > 1 ? 1 : 0), Math.sin(turn) * build.trunk * (stems > 1 ? 1 : 0), -.03],
      unit([Math.cos(turn) * (stems > 1 ? .4 : 0), Math.sin(turn) * (stems > 1 ? .4 : 0), 1]), top, 7, .035 * wander, random)
    const radius = build.trunk * (stems > 1 ? .62 : 1)
    limbs.push({ path, from: radius, to: radius * (build.fork > .8 ? .16 : .30), rank: 0 })
    tops.push(path)
  }
  const along = (path, height) => {
    let i = path.findIndex(point => point[2] >= height)
    if (i < 1) i = i < 0 ? path.length - 1 : 1
    const a = path[i - 1], b = path[i], t = Math.max(0, Math.min(1, (height - a[2]) / ((b[2] - a[2]) || 1)))
    return { at: [0, 1, 2].map(k => mix(a[k], b[k], t)), t: (i - 1 + t) / (path.length - 1) }
  }
  for (let c = 0; c < build.clumps; c++) {
    // Spread the clumps through the crown, most of them near its outside.
    const t = (c + .5) / build.clumps, level = Math.min(.97, t ** .9), z = mix(build.base + build.swell * .55, 1 - build.swell * .55, level)
    const rim = profileAt(build.profile, (z - build.base) / (1 - build.base)) * spread
    const turn = c * 2.39996 + random() * .7, inside = c % 4 === 3 ? .30 : .78 + random() * .28
    const swell = build.swell * (.62 + random() * .50) * Math.min(1, .72 + rim / spread * .35), flat = build.flat ?? .86
    const reach = Math.max(0, rim - swell * .72) * inside
    const heart = [Math.cos(turn) * reach, Math.sin(turn) * reach, z + (random() - .5) * build.swell * .9]
    const stem = tops[c % stems], rise = build.fork > .8 ? heart[2] - reach * .35 : mix(build.fork, Math.max(build.fork, heart[2] - reach * .55 - swell * .4), .75)
    const { at: from, t: up } = along(stem, Math.max(build.fork > .8 ? build.base * .9 : build.fork, rise))
    const thick = limbs[c % stems].from * mix(1, limbs[c % stems].to / limbs[c % stems].from, up) * mix(.56, .36, up)
    const way = unit([Math.cos(turn), Math.sin(turn), build.fork > .8 ? .35 : .9])
    const path = bow(from, way, heart, 4, .09 * wander, random)
    limbs.push({ path, from: thick, to: thick * .32, rank: 1 })
    for (let i = 0; i < 2; i++) {
      const a = random() * TAU, h = random() * 1.5 - .5, w = Math.sqrt(Math.max(0, 1 - h * h * .8))
      const end = add(heart, [Math.cos(a) * w * swell * .8, Math.sin(a) * w * swell * .8, h * swell * .7 * flat])
      limbs.push({ path: bow(path[3 - i % 2], unit(add(way, [0, 0, .3])), end, 2, .1 * wander, random), from: thick * .32, to: thick * .1, rank: 2 })
    }
    for (let i = 0; i < build.sprays; i++) {
      const h = 1 - (i + .5) / build.sprays * 1.82, w = Math.sqrt(1 - h * h), a = i * 2.39996 + c + random() * .6
      const out = [Math.cos(a) * w, Math.sin(a) * w, h], depth = .58 + .47 * Math.sqrt(random())
      const at = add(heart, [out[0] * swell * depth, out[1] * swell * depth, out[2] * swell * depth * flat])
      const loose = [random() - .5, random() - .5, random() - .5]
      let normal, axis
      if (build.radial) {
        axis = unit([out[0] + loose[0] * .8, out[1] + loose[1] * .8, out[2] * .7 + .45 + loose[2] * .5])
        normal = unit(cross(axis, unit(loose)))
      } else {
        normal = unit([out[0] * .55 + loose[0] * 1.5, out[1] * .55 + loose[1] * 1.5, out[2] * .5 + .38 + loose[2] * 1.2])
        const lean = unit([out[0] + loose[1], out[1] + loose[2], out[2] * .4 - build.droop + loose[0] * .4])
        axis = unit(add(lean, normal, -dot(lean, normal)))
      }
      const size = build.card * (.78 + random() * .48)
      sprays.push({ at, axis, normal, size, wide: 1, heart, out, flip: random() > .5 })
    }
  }
  if (build.stubs) for (let i = 0; i < 7; i++) {
    const { at } = along(tops[0], .22 + i * .035), a = i * 2.4, l = .03 + random() * .04
    limbs.push({ path: [at, add(at, [Math.cos(a) * l, Math.sin(a) * l, -l * .1]), add(at, [Math.cos(a) * l * 1.6, Math.sin(a) * l * 1.6, -l * .4])], from: .003, to: .001, rank: 2 })
  }
  return { limbs, sprays, build, middle: crownMiddle }
}

function growSpruce(build, spread, random) {
  const limbs = [{ path: Array.from({ length: 8 }, (_, i) => [0, 0, -.03 + i / 7 * 1.02]), from: build.trunk, to: .0012, rank: 0 }], sprays = []
  const whorls = 32
  for (let w = 0; w < whorls; w++) {
    const t = w / (whorls - 1), z = build.base + (.965 - build.base) * t ** .94
    const boughs = t > .9 ? 4 : t > .6 ? 6 : 8, reach = spread * (1 - t) ** .86 + .014
    for (let i = 0; i < boughs; i++) {
      const a = w * 2.4 + (i + random() * .55) / boughs * TAU, length = reach * (.76 + random() * .42)
      const fall = mix(-.55, .55, Math.min(1, t * 1.15)) + (random() - .5) * .22
      const way = unit([Math.cos(a), Math.sin(a), fall]), at = [0, 0, z]
      const roll = (random() - .5) * .9, across = [-Math.sin(a), Math.cos(a), 0], up = unit(cross(way, across))
      const normal = unit([0, 1, 2].map(k => up[k] * Math.cos(roll) * (up[2] < 0 ? -1 : 1) + across[k] * Math.sin(roll)))
      // A bough is two sprays, one behind the other, and its tip lifts again.
      const card = length * .66
      sprays.push({ at: add(at, way, length * .34), axis: way, normal, size: card * .5, wide: 1.05, heart: [0, 0, z - .05], out: unit([way[0], way[1], .3]), flip: random() > .5 })
      const lift = unit(add(way, [0, 0, .32]))
      sprays.push({ at: add(at, way, length * .74), axis: lift, normal: unit(add(normal, lift, -dot(normal, lift))), size: card * .44, wide: 1.15, heart: [0, 0, z - .05], out: unit([way[0], way[1], .4]), flip: random() > .5 })
      sprays.push({ at: add(at, way, length * (.40 + .25 * (i % 2))), axis: unit(add(way, [0, 0, -.75])), normal: unit(add(across, up, i % 3 * .4)), size: card * .44, wide: 1.1, heart: [0, 0, z - .05], out: unit([way[0], way[1], 0]), flip: random() > .5 })
    }
  }
  sprays.push({ at: [0, 0, .965], axis: [0, 0, 1], normal: [1, 0, 0], size: .034, wide: .8, heart: [0, 0, .9], out: [1, 0, .3] }, { at: [0, 0, .965], axis: [0, 0, 1], normal: [0, 1, 0], size: .034, wide: .8, heart: [0, 0, .9], out: [0, 1, .3] })
  return { limbs, sprays, build, middle: [0, 0, .45] }
}

function growPalm(build, spread, random) {
  const top = [.045, .02, .80]
  const limbs = [{ path: bow([0, 0, -.03], [.1, 0, 1], top, 8, .004, random), from: build.trunk * 1.25, to: build.trunk * .8, rank: 0 }], sprays = []
  const fronds = 30
  for (let i = 0; i < fronds; i++) {
    const t = i / fronds, a = i * 2.39996, rise = mix(1.25, -.75, t ** .8), length = spread * (1.12 - .16 * Math.abs(t - .4)) * (.9 + random() * .2)
    const strip = []
    let at = add(top, [0, 0, .01]), pitch = rise
    for (let k = 0; k <= 5; k++) {
      const way = [Math.cos(a) * Math.cos(pitch), Math.sin(a) * Math.cos(pitch), Math.sin(pitch)]
      strip.push({ at, way })
      at = add(at, way, length * 1.12 / 5)
      pitch -= .30 + t * .06
    }
    sprays.push({ strip, across: [-Math.sin(a), Math.cos(a), 0], size: length * .19, heart: add(top, [0, 0, -.05]), old: t > .88 })
  }
  return { limbs, sprays, build, middle: top }
}

/** Twigs fill a cell of the leaf picture. Shade tells how deep in the crown a point lies. */
export function meshTree(tree, cell, { sides = [8, 5, 3], ranks = 2, keep = 1, grow = 1, parts = 1 } = {}) {
  const points = [], indices = []
  const { limbs, sprays, build, middle } = tree
  const open = opennessOf(tree)
  const vertex = (at, normal, ao, u, v, bark, sway, edges) => points.push({ at, normal, ao, u, v, bark, sway, edges }) - 1
  for (const { path, from, to, rank } of limbs) {
    if (rank > ranks || rank === 2 && ranks < 2) continue
    const line = parts > 1 && path.length > 3 ? path.filter((_, i) => i % parts === 0 || i === path.length - 1) : path
    const n = sides[rank]
    let run = 0, last
    line.forEach((at, i) => {
      const t = i / (line.length - 1), way = unit(add(line[Math.min(line.length - 1, i + 1)], line[Math.max(0, i - 1)], -1))
      const side = unit(cross(way, Math.abs(way[0]) < .8 ? [1, 0, 0] : [0, 1, 0])), other = cross(way, side)
      // Trunks flare at the foot.
      const flare = rank === 0 && i === 0 && !build.stems ? 1.42 : 1, radius = mix(from, to, t ** .8) * flare
      if (i) run += Math.hypot(...add(at, line[i - 1], -1))
      const ring = points.length
      for (let k = 0; k <= n; k++) {
        const a = k / n * TAU, out = [0, 1, 2].map(j => side[j] * Math.cos(a) + other[j] * Math.sin(a))
        vertex(add(at, out, radius), out, Math.max(.22, open(add(at, out, radius + .01))), (build.bark + .02 + .96 * (k / n)) / 8, run / (rank ? .16 : .22), true, at[2] * .3)
      }
      if (i) for (let k = 0; k < n; k++) indices.push(last + k, last + k + 1, ring + k, ring + k, last + k + 1, ring + k + 1)
      last = ring
    })
  }
  const column = cell % 4, row = Math.floor(cell / 4), inset = .004
  const uv = (u, v) => [(column + inset + u * (1 - 2 * inset)) / 4, (row + inset + v * (1 - 2 * inset)) / 4]
  sprays.forEach((spray, index) => {
    if (spray.strip) {
      // A frond: two half blades that fold down from the rib.
      const { strip, across, size, heart, old } = spray, line = parts > 1 ? strip.filter((_, i) => i % 2 === 1 || i === 0) : strip
      if (keep < .6 && index % 3 === 1) return
      for (const side of [-1, 1]) line.forEach(({ at, way }, i) => {
        const t = i / (line.length - 1), up = unit(cross(across, way)), lift = up[2] < 0 ? -1 : 1
        const rim = add(add(at, across, side * size * grow), up, -size * .55 * lift), normal = unit(add(up.map(x => x * lift), across, side * .45))
        const ao = old ? .4 : Math.max(.3, open(at))
        const a = vertex(at, normal, ao, ...uv(.5, 1 - t), false, .4 + t * .6), b = vertex(rim, normal, ao, ...uv(.5 + side * .5, 1 - t), false, .4 + t)
        if (i) indices.push(a - 2, b - 2, a, a, b - 2, b)
      })
      return
    }
    if (keep < 1 && index * .61803 % 1 > keep) return
    const { at, axis, normal, size, wide, heart, out, flip } = spray, across = cross(axis, normal), s = size * grow
    // Light wraps around the clump and the whole crown, and a little of each spray's own slant remains.
    const fromHeart = unit(add(at, heart, -1)), fromMiddle = unit(add(at, middle, -1)), own = dot(normal, fromHeart) < 0 ? normal.map(x => -x) : normal
    const lean = unit([0, 1, 2].map(k => fromHeart[k] * .62 + fromMiddle[k] * .42 + own[k] * .40 + out[k] * .2 + (k === 2 ? .16 : 0)))
    const start = points.length
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const corner = add(add(at, axis, y * s), across, x * s * wide), u = (flip ? -x : x) * .5 + .5
      const round = unit(add(lean, unit(add(corner, heart, -1)), .5))
      vertex(corner, round, open(add(corner, lean, size * .3)), ...uv(u, .5 - y * .5), false, .35 + corner[2] * .65 + (y > 0 ? .25 : 0), [axis.map(k => k * y * s), across.map(k => k * x * s * wide)])
    }
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  })
  return { points, indices }
}

/** How much of the sky still reaches a point through the leaves. */
function opennessOf({ sprays, build }) {
  const size = 26, low = [-1, -1, -.05], step = 2 / size, leaf = new Float32Array(size ** 3)
  const cellOf = p => {
    const [x, y, z] = p.map((value, k) => Math.floor((value - low[k]) / step))
    return x < 0 || y < 0 || z < 0 || x >= size || y >= size || z >= size ? -1 : (z * size + y) * size + x
  }
  for (const spray of sprays) for (const at of spray.strip ? spray.strip.map(part => part.at) : [spray.at]) {
    const cell = cellOf(at)
    if (cell >= 0) leaf[cell] += spray.size * spray.size * (spray.strip ? 1.5 : 4) / step ** 2
  }
  const rays = []
  for (let i = 0; i < 26; i++) {
    const h = 1 - (i + .5) / 26 * 1.35, w = Math.sqrt(1 - h * h), a = i * 2.39996
    rays.push({ way: [Math.cos(a) * w, Math.sin(a) * w, h], weight: .35 + Math.max(0, h) })
  }
  const total = rays.reduce((sum, { weight }) => sum + weight, 0), thick = build.airy ? .34 : .46
  return from => {
    let light = 0
    for (const { way, weight } of rays) {
      let through = 0
      for (let d = step * .7; d < .7; d += step * .8) {
        const cell = cellOf(add(from, way, d))
        if (cell < 0) break
        through += leaf[cell]
      }
      light += weight * Math.exp(-through * thick)
    }
    return light / total
  }
}

/** 24 bytes for each corner: place (x, y, z and sway), normal and openness, where to read the picture, and for sprays the two ways from the middle to this corner. */
export function packMesh({ points, indices }) {
  const bytes = new ArrayBuffer(points.length * 24), view = new DataView(bytes)
  const short = value => Math.max(-32767, Math.min(32767, Math.round(value * 32767)))
  points.forEach(({ at, normal, ao, u, v, bark, sway, edges }, i) => {
    const o = i * 24
    at.forEach((value, k) => view.setInt16(o + k * 2, short(value / 1.6), true))
    // Bark is marked by a negative sway.
    view.setInt16(o + 6, short(bark ? -.02 - sway * .5 : .02 + Math.min(.97, sway * .7)), true)
    normal.forEach((value, k) => view.setInt8(o + 8 + k, Math.round(value * 127)))
    view.setInt8(o + 11, Math.round(Math.max(0, Math.min(1, ao)) * 127))
    // Bark repeats up the trunk, so it counts in eighths of a tile up to sixteen tiles.
    view.setUint16(o + 12, Math.round(u * 65535), true)
    view.setUint16(o + 14, Math.round((bark ? Math.min(1, v / 16) : v) * 65535), true)
    // Square roots, so that a card of a hand's width is as exact as one of two metres.
    edges?.forEach((edge, j) => edge.forEach((value, k) => view.setInt8(o + 16 + j * 4 + k, Math.round(Math.sign(value) * Math.sqrt(Math.min(1, Math.abs(value) * 2)) * 127))))
  })
  return { vertices: new Uint8Array(bytes), indices: new Uint16Array(indices) }
}
