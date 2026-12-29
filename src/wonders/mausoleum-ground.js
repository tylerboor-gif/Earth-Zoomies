import * as THREE from 'three'
import HALICARNASSUS from './land/halicarnassus.js'
import { gizaNoise as noise } from './giza-layout.js'
import { COURT, cityWall, mausoleumTerrain as T, town, wildShare } from './mausoleum-layout.js'
import { TOWN, laneGap, laneTurn, townEdge, townSpot } from './mausoleum-town.js'

// The ground of Halicarnassus: hills with the photo of a real coast on them, the terraces of the town with
// their streets, lanes and holding walls, and the long city wall. One material draws all of it.

const { smoothstep } = THREE.MathUtils
export const EARTH = 0, PAVED = 1, WALL = 2, YARD = 3
const span = (a, b, step) => { const out = []; for (let v = a; v < b; v += step) out.push(v); out.push(b); return out }

function mesh(material, name, shadow, data) {
  const g = new THREE.BufferGeometry(); for (const [key, [array, items]] of Object.entries(data)) if (key !== 'index') g.setAttribute(key, new THREE.BufferAttribute(array, items))
  if (data.index) g.setIndex(data.index); if (!data.normal) g.computeVertexNormals(); g.computeBoundingSphere()
  const m = new THREE.Mesh(g, material); m.name = name; m.castShadow = shadow; m.receiveShadow = true; return m
}

/** A net of open ground. It sinks out of sight where the town's own ground lies on top. */
function land(material, xs, zs, name, shadow = true) {
  xs = [xs[0], ...xs, xs.at(-1)]; zs = [zs[0], ...zs, zs.at(-1)]              // a skirt closes the cracks between coarse and fine
  const w = xs.length, position = new Float32Array(w * zs.length * 3), color = new Float32Array(w * zs.length * 3), kind = new Float32Array(w * zs.length * 2), index = [], normal = new Float32Array(w * zs.length * 3), heights = new Float32Array(w * zs.length)
  zs.forEach((z, row) => xs.forEach((x, col) => { heights[row * w + col] = T(x, z) }))
  const under = (x, z) => Math.abs(x) < COURT.halfX - .5 && Math.abs(z) < COURT.halfZ - .5
  zs.forEach((z, row) => xs.forEach((x, col) => {
    const i = row * w + col, y = heights[i], l = Math.max(1, col - 1), r = Math.min(w - 2, col + 1), b = Math.max(1, row - 1), f = Math.min(zs.length - 2, row + 1)
    const dx = (heights[row * w + r] - heights[row * w + l]) / Math.max(1, xs[r] - xs[l]), dz = (heights[f * w + col] - heights[b * w + col]) / Math.max(1, zs[f] - zs[b]), slope = Math.hypot(dx, dz), size = Math.hypot(slope, 1), rim = !row || !col || row === zs.length - 1 || col === w - 1
    const in_ = Math.abs(x) < 800 && z > -400 ? town.inside(x, z) : -20
    position.set([x, y - (rim ? 14 : 0) - 3 * smoothstep(in_, -5, 1), z], i * 3); normal.set([-dx / size, 1 / size, -dz / size], i * 3)
    const bare = Math.min(1, .08 + smoothstep(slope, .5, 1.1) + (1 - smoothstep(y, 1, 4)) * .8)
    color.set([1, bare, Math.max(0, 1 - bare * 1.2) * (.35 + .6 * noise(x / 70, z / 70))], i * 3); kind.set([EARTH, wildShare(x, z)], i * 2)
    if (row && col) { const a = i - w - 1; if (under(xs[col - 1], zs[row - 1]) && under(x, z)) return; if (Math.max(heights[a], heights[i - 1], heights[i - w], y) > -6) index.push(a, i - 1, i - w, i - 1, i, i - w) }
  }))
  return mesh(material, name, shadow, { position: [position, 3], normal: [normal, 3], color: [color, 3], kind: [kind, 2], index })
}

/** Flat pieces of ground and wall, each with its own kind of surface. */
class Pieces {
  constructor() { this.position = []; this.kind = []; this.color = [] }
  quad(a, b, c, d, kind) { for (const p of [a, b, c, a, c, d]) { this.position.push(...p); this.kind.push(kind, 0); this.color.push(1, .1, .25) } }
  /** A straight box: middle, half sizes, turned by yaw; no underside. */
  box(x, y, z, hx, hy, hz, yaw, kind = WALL) {
    const c = Math.cos(yaw), s = Math.sin(yaw), p = (u, v, w) => [x + u * hx * c + w * hz * s, y + v * hy, z - u * hx * s + w * hz * c]
    this.quad(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), kind); this.quad(p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1), kind)
    this.quad(p(1, -1, 1), p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), kind); this.quad(p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), kind); this.quad(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1), kind)
  }
  mesh(material, name) { const f = a => new Float32Array(a); return mesh(material, name, true, { position: [f(this.position), 3], color: [f(this.color), 3], kind: [f(this.kind), 2] }) }
}

function terraces(p) {
  const { first, band, bands, street, lane, from, to } = TOWN
  for (let k = 0; k <= bands; k++) {
    const q0 = first + k * band, turn = laneTurn(k), below = laneTurn(k - 1)
    // rows from the foot of the holding wall over its parapet and the street to the end of the plots
    for (let n = 0; n < Math.round((to - from) / turn); n++) {
      const a0 = from + n * turn, g = lane / q0, inner = turn - 2 * g, cuts = Math.max(1, Math.round(inner * q0 / 9)), stops = [a0 - g, a0 + g, ...Array.from({ length: cuts }, (_, i) => a0 + g + inner * (i + 1) / cuts)]
      if (townEdge(a0) + 40 < q0 || q0 > 900) continue
      for (let i = 0; i < stops.length - 1; i++) {
        const a = stops[i], b = stops[i + 1], isLane = !i, mid = (a + b) / 2; if (Math.max(town.inside(...townSpot(q0 + 3, mid)), town.inside(...townSpot(q0 + 15, mid)), town.inside(...townSpot(q0 + 27, mid)), town.inside(...townSpot(q0 + 3, a)), town.inside(...townSpot(q0 + 27, b))) < -9) continue
        const on = (q, angle, lift = 0, y) => { const [x, z] = townSpot(q, angle); return [x, (y ?? T(x, z)) + lift, z] }
        const held = town.inside(...townSpot(q0 + 2, mid)) > 3 && town.inside(...townSpot(q0 - 3, mid)) > 3, gate = laneGap(k - 1, q0, mid) < lane + .1 && k > 0
        if (k && k < bands && held && !gate) {                                     // the wall that holds this street up
          const foot = q => [on(q0 - 1.2, a), on(q0 - 1.2, b)], [fa, fb] = foot(), rise = .85, ya = town.level(k, a) + rise, yb = town.level(k, b) + rise
          const A = on(q0 - .42, a, 0, fa[1] - .4), B = on(q0 - .42, b, 0, fb[1] - .4), At = on(q0 - .42, a, 0, ya), Bt = on(q0 - .42, b, 0, yb), Ai = on(q0, a, 0, ya), Bi = on(q0, b, 0, yb), Af = on(q0, a, 0, ya - rise - .3), Bf = on(q0, b, 0, yb - rise - .3)
          p.quad(A, B, Bt, At, WALL); p.quad(At, Bt, Bi, Ai, WALL); p.quad(Bf, Af, Ai, Bi, WALL)
        }
        const rows = isLane ? [0, 6, 12, 18, 24, band - .5] : [0, street, 17, band - .5]
        for (let j = 0; j < rows.length - 1; j++) p.quad(on(q0 + rows[j], a), on(q0 + rows[j], b), on(q0 + rows[j + 1], b), on(q0 + rows[j + 1], a), isLane || !j ? (held ? PAVED : EARTH) : YARD)
        // the lane climbs beside the plots: close its sides, and the step at a band's end where no wall stands
        p.quad(on(q0 + band - .5, a), on(q0 + band - .5, b), on(q0 + band, b), on(q0 + band, a), isLane ? PAVED : WALL)
        if (isLane && held) for (const s of [-1, 1]) { const e = a0 + s * (g + .12 / q0), h = a0 + s * g * .999, L = [on(q0, e, -.3), on(q0 + band - .5, e, -.3), on(q0 + band - .5, h, .35), on(q0, h, .35)]; s < 0 ? p.quad(L[1], L[0], L[3], L[2], WALL) : p.quad(L[0], L[1], L[2], L[3], WALL) }
      }
    }
  }
}

/** The city wall in one piece, with a walk behind battlements and square towers. */
function longWall(p, lamps) {
  const path = cityWall(), top = path.map((_, i) => { let y = 0, n = 0; for (let j = i - 2; j <= i + 2; j++) if (path[j]) { y += path[j].y; n++ } return Math.max(y / n, path[i].y - 1.5) + 7.2 })
  const out = path.map((_, i) => { const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.z - a.z) / l, -(b.x - a.x) / l] })
  const at = (i, side, y) => [path[i].x + out[i][0] * side, y, path[i].z + out[i][1] * side]
  for (let i = 0; i < path.length; i++) {
    const j = i + 1, q = path[i]
    if (j < path.length && Math.hypot(path[j].x - q.x, path[j].z - q.z) < 14) {
      const f = [i, j].map(n => Math.min(path[i].y, path[j].y, T(at(n, 2.4, 0)[0], at(n, 2.4, 0)[2]), T(at(n, -2.4, 0)[0], at(n, -2.4, 0)[2])) - 2)
      // outer face with its parapet, the walk, and the inner face
      for (const [s, lo, hi] of [[1, 0, 1.1], [-1, 0, 0]]) { const A = at(i, s * 1.75, f[0]), B = at(j, s * 1.75, f[1]), C = at(j, s * 1.55, top[j] + hi), D = at(i, s * 1.55, top[i] + hi); s > 0 ? p.quad(B, A, D, C, WALL) : p.quad(A, B, C, D, WALL) }
      p.quad(at(i, -1.55, top[i]), at(j, -1.55, top[j]), at(j, 1, top[j]), at(i, 1, top[i]), PAVED); p.quad(at(i, 1, top[i]), at(j, 1, top[j]), at(j, 1, top[j] + 1.1), at(i, 1, top[i] + 1.1), WALL); p.quad(at(i, 1, top[i] + 1.1), at(j, 1, top[j] + 1.1), at(j, 1.55, top[j] + 1.1), at(i, 1.55, top[i] + 1.1), WALL)
      const length = Math.hypot(path[j].x - q.x, path[j].z - q.z), n = Math.round(length / 2.2), yaw = Math.atan2(out[i][0], out[i][1])
      for (let m = 0; m < n; m++) { const t = (m + .5) / n, y = top[i] + (top[j] - top[i]) * t; p.box(q.x + (path[j].x - q.x) * t + out[i][0] * 1.28, y + 1.6, q.z + (path[j].z - q.z) * t + out[i][1] * 1.28, .62, .55, .28, yaw) }
    }
    if (q.tower) {
      const yaw = Math.atan2(out[i][0], out[i][1]), y = top[i] + 6, low = q.y - 5
      p.box(q.x, (y + low) / 2, q.z, 4.6, (y - low) / 2, 4.6, yaw); p.box(q.x, y + .25, q.z, 5, .25, 5, yaw)
      const c = Math.cos(yaw), s = Math.sin(yaw); for (let m = 0; m < 5; m++) for (const [u, v] of [[-4 + m * 2, 4.7], [-4 + m * 2, -4.7], [4.7, -4 + m * 2], [-4.7, -4 + m * 2]]) p.box(q.x + u * c + v * s, y + 1.2, q.z - u * s + v * c, .62, .75, .62, yaw)
      lamps.push([q.x + out[i][0] * 5.2, y - 2.4, q.z + out[i][1] * 5.2, 5, .25], [q.x - out[i][0] * 5.2, y - 4, q.z - out[i][1] * 5.2, 4.4, .3])
    }
  }
}

export function createGround(group, mats, lamps, { low = false } = {}) {
  const k = low ? 1.7 : 1, pieces = new Pieces(), parts = [
    land(mats.slope, span(-760, 780, 8 * k), span(-470, 700, 8 * k), 'City slopes'),
    land(mats.slope, span(-2800, -760, 24 * k), span(-2800, 1500, 24 * k), 'Western hills', false), land(mats.slope, span(780, 2800, 24 * k), span(-2800, 1500, 24 * k), 'Eastern hills', false), land(mats.slope, span(-760, 780, 20 * k), span(-2800, -470, 20 * k), 'Northern hills', false),
  ]
  terraces(pieces); longWall(pieces, lamps); parts.push(pieces.mesh(mats.slope, 'Town terraces')); group.add(...parts)
}

/** Turns a stone material with two grounds into this one. photo, form: the pictures from tools/wonders/bake_land.py. */
export function landMaterial(material, { photo, form, rock, masonry, paving, tint = [.27, .235, .165] }) {
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey(), { x, z, width, depth } = HALICARNASSUS
  material.customProgramCacheKey = () => `${key}|land`
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer)
    Object.assign(shader.uniforms, { lRock: { value: rock.map }, lPhoto: { value: photo }, lForm: { value: form }, lWall: { value: masonry.map }, lWallN: { value: masonry.normalMap }, lPave: { value: paving.map }, lBox: { value: new THREE.Vector4(x, z, 1 / width, 1 / depth) }, lTint: { value: new THREE.Color().setRGB(...tint) } })
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 kind; varying vec2 lKind;').replace('#include <begin_vertex>', '#include <begin_vertex>\nlKind = kind;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 lKind; uniform sampler2D lRock, lPhoto, lForm, lWall, lWallN, lPave; uniform vec4 lBox; uniform vec3 lTint; vec3 lShape; vec3 lBush = vec3(0.); float bRing = 0.;
        // low round bushes, drawn on the ground: which way the nearest one leans here (xy) and how much of it is seen (z)
        float bHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        vec3 bushes(vec2 p, float dense) {
          vec2 q = p - .5, c = floor(q); vec3 best = vec3(0.); float ring = 0.;
          for (int i = 0; i < 4; i++) { vec2 g = c + vec2(float(i & 1), float(i >> 1)); float h = bHash(g); if (h > dense) continue; vec2 o = p - g - .5 + (vec2(bHash(g + 17.3), bHash(g + 41.7)) - .5) * .4; float r = .2 + .26 * bHash(g + 73.1); float d = length(o) / r; d += .16 * sin(atan(o.y, o.x) * 5. + h * 40.); if (d < 1.) best = vec3(o / r, smoothstep(1., .82, d)); else ring = max(ring, smoothstep(1.7, 1., d)); }
          bRing = max(bRing, ring); return best;
        }`)
      .replace('diffuseColor.rgb *= alb;', `
        vec2 lUv = (sPos.xz - lBox.xy) * lBox.zw; lShape = texture2D(lForm, lUv).xyz;
        if (lKind.x < .5) {
          vec3 seen = texture2D(lPhoto, lUv).rgb, around = textureLod(lPhoto, lUv, 5.).rgb;
          // scrub and rock stand out more from the bare earth than they do from an aircraft
          seen = seen * lTint * clamp(pow(dot(seen, vec3(.33)) / max(dot(around, vec3(.33)), .01), 1.3), .25, 2.2);
          // rock and earth at the size of a house, then bushes, where the photo has dark ground
          float shade_ = dot(texture2D(lPhoto, lUv).rgb, vec3(.33)) / max(dot(around, vec3(.33)), .01), seenFrom = lKind.y * (1. - smoothstep(450., 1000., gFar));
          float broad = dot(sTri(lRock, sPos / 46.).rgb, vec3(.33)); seen *= mix(1., clamp(broad * 6.4, .45, 1.9), .75 * seenFrom);
          float dense = clamp(1.5 - shade_ * .85 + (mid - .5) * 1.1, .16, .9);
          vec3 low = bushes(sPos.xz / 3.4, dense), tall = bushes(sPos.xz / 7.3 + 9.2, dense - .3); lBush = tall.z > .1 ? tall : low; lBush.z *= seenFrom;
          vec3 leaf = mix(vec3(.016, .024, .010), vec3(.046, .054, .024), sHash(floor(sPos.xz / 3.4))) * (.55 + .7 * (1. - dot(lBush.xy, lBush.xy)));
          // close by, the scanned earth gives the photo its grain
          float grain = dot(alb, vec3(.33)) / .16; alb = mix(seen, mix(alb * diffuse, seen, .6) * mix(1., clamp(grain, .5, 1.7), .7), 1. - smoothstep(40., 260., gFar)); diffuseColor.rgb = mix(alb * (1. - .45 * bRing * seenFrom), leaf, lBush.z * .95);
        } else if (lKind.x > 1.5 && lKind.x < 2.5) {
          vec3 w = sTri(lWall, sPos / 5.2).rgb; w = mix(vec3(dot(w, vec3(.33))), w, .55); diffuseColor.rgb = w * (.17 + .27 * big) * vec3(1.02, .94, .80) * mix(vec3(1.), vec3(.55, .6, .45), smoothstep(.45, .8, mid) * .5);
        } else {
          vec3 w = sTri(lPave, sPos / (lKind.x < 1.5 ? 3.6 : 6.)).rgb; vec2 slab = sPos.xz / vec2(1.5, 1.1); slab.x += .5 * floor(mod(slab.y, 2.)); vec2 e = abs(fract(slab) - .5); float gap = smoothstep(.44, .49, max(e.x, e.y)) * (1. - smoothstep(20., 70., gFar)), own = sHash(floor(slab));
          diffuseColor.rgb = lKind.x < 1.5 ? mix(vec3(dot(w, vec3(.33))), w, .5) * (.62 + .3 * own * (1. - smoothstep(40., 120., gFar)) + .3 * mid) * (1. - .55 * gap) * vec3(.62, .58, .51) : mix(w * vec3(.46, .39, .30), alb * diffuse, .35 + .4 * smoothstep(.4, .7, mid));
        }`)
      .replace('normal = normalize((viewMatrix * vec4(gNormal, 0.)).xyz);', `
        if (lKind.x < .5) { vec2 lean = (lShape.xy * 2. - 1.) * lKind.y; vec3 real = vec3(lean.x, sqrt(max(.02, 1. - dot(lean, lean))), lean.y); gNormal = normalize(mix(gN, real, lKind.y) + (gNormal - gN) * (1. - .6 * lKind.y) + vec3(lBush.x, 0., lBush.y) * lBush.z * 1.1); }
        else if (lKind.x > 1.5 && lKind.x < 2.5) gNormal = sTriN(lWallN, sPos / 5.2, gN, 1.);
        normal = normalize((viewMatrix * vec4(gNormal, 0.)).xyz);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        if (lKind.x < .5) reflectedLight.directDiffuse *= mix(1., smoothstep(.1, .8, lShape.z), lKind.y);`)
  }
  return material
}
