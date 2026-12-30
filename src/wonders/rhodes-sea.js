import { HARBOR, STOA, islandHeight, rhodesSwell } from './rhodes-layout.js'
import { createPharosSea, swellHeight } from './pharos-sea.js'

// The Aegean in the morning: the sea of the Lighthouse in summer colours, deep blue outside, turquoise over
// the sand by the shore, and nearly still behind the moles.

const { mole, arm, quay } = HARBOR
const away = (x, z, x0, x1, z0, z1) => { const a = Math.max(x0 - x, x - x1), b = Math.max(z0 - z, z - z1); return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(0, Math.max(a, b)) }
/** Height of the bed, with the built edges sloping off steeply under water. */
function bed(x, z) {
  const a = Math.abs(x), d = Math.min(away(a, z, mole.from, mole.to, mole.back, mole.front), away(a, z, arm.from, arm.to, arm.back, arm.front), away(x, z, -quay.half, quay.half, quay.back, quay.front))
  // the island's bed steps at the ends of the moles; averaged, the shoals fade out into the deep
  let y = islandHeight(x, z); if (y < -1.5) { let sum = 0; for (const o of [-48, -32, -16, 0, 16, 32, 48]) sum += Math.min(-1, islandHeight(x + o, z)); y = Math.min(-1.5, sum / 7) }
  return Math.max(y, 1 - d * (d > 0 ? 1.5 : .75))
}
export const ride = (x, z, t) => swellHeight(x, z, t) * rhodesSwell(x, z) / Math.max(.17, 1 - .8 * calm(z))
const calm = z => { const t = Math.max(0, Math.min(1, (z - 10) / 140)); return t * t * (3 - 2 * t) }

export function createRhodesSea({ low, sky, sun }) {
  const sea = createPharosSea({
    low, sky, sun, depth: 1, glint: .8,
    site: { map: { x: -820, z: -420, w: 1640, d: 700 }, terrain: islandHeight, height: bed, open: rhodesSwell, front: { z: STOA.z0, left: 0, right: 1, top: 1, from: 1, to: 0 } },
  })
  const m = sea.mesh.material, swap = (from, to) => { if (!m.fragmentShader.includes(from)) throw new Error('The sea shader has changed: ' + from); m.fragmentShader = m.fragmentShader.replace(from, to) }
  // clear water over pale sand
  swap('vec3 body = mix(deepC, shoal, smoothstep(-8., -.5, bed));', `
    float clear_ = smoothstep(-12.5, -1.2, bed), weed = smoothstep(.50, .68, sFbm(vRest * .034 + 4.)) * smoothstep(-1.5, -4., bed);
    vec3 body = mix(vec3(.0045, .034, .078), vec3(.012, .150, .185), smoothstep(0., .55, clear_)); body = mix(body, vec3(.10, .34, .32), smoothstep(.45, 1., clear_));
    body *= 1. - weed * .5;
    // light that the ripples gather on the sand
    if (bed > -7. && dist < 160.) { vec2 q = vRest * .42; float a = sNoise(q + t * .5), b = sNoise(q * 1.7 - t * .6 + 7.); body *= 1. + (pow(1. - abs(a - b), 9.) - .28) * .75 * smoothstep(-7., -2., bed) * (1. - smoothstep(60., 160., dist)); }`)
  // no hard white line where the sea meets stone: only a thin broken wash
  swap('edge = smoothstep(-1.5, .4, bed + move.y * .5);', 'edge = smoothstep(-.7, .5, bed + move.y * .8 + sin(t * .8 + lace * 9.) * .35) * .55;')
  swap('float surf = shoreN * smoothstep(.62, .96, roll) * (.35 + .65 * open)', 'float surf = shoreN * smoothstep(.70, .98, roll) * (.06 + .9 * open)')
  return sea
}
