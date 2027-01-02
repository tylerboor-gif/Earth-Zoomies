// What people put around their homes: cars on the drives, poles and wires along the street, mailboxes,
// bins, and shrubs under the front windows. The map knows none of it. Each street decides for itself and
// always in the same way, so a place looks the same on every visit.
import { carSolids, parkedCar, pickCar } from '../cars/parking.js'
import { isOpen } from '../facts/fences.js'
import { FENCE } from './props.js'

const clamp = (value, low, high) => Math.min(high, Math.max(low, value))
const mix2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

// The numbers of PROPS in props.js.
export const PROP = { pole: 0, transformer: 1, lampArm: 2, mailbox: 3, rollBin: 4, hoop: 5, cooler: 6, flag: 7, boards: 8, pickets: 9, wire: 10 }
const POLE = { arm: 10.35, neutral: 8.7, cable: 6.62, reach: 1.05 }
const WIRE = 18
const SPAN = 37
// The most in one tile.
const MOST = { cars: 3600, poles: 1500, small: 4200, coolers: 3000, beds: 16000, panels: 9000 }

// Cedar that has gone grey, fresh, stained, and painted. Vinyl is white, or the colour of sand.
const WOODS = [[112, 101, 89], [124, 110, 94], [99, 90, 81], [139, 108, 79], [104, 77, 57], [121, 92, 66]], VINYL = [[226, 226, 221], [222, 221, 214], [190, 178, 155]], ZINC = [128, 132, 133]

/** The lengths of a fence, each [spot, direction, prop, colour, how much higher than the ground it stands]. */
export function panelsOf({ a, b, tall, solid, dense, seed, white }) {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]), many = Math.max(1, Math.ceil(long / FENCE.panel - .2)), dir = [(b[0] - a[0]) / long, (b[1] - a[1]) / long]
  const open = isOpen({ tall, solid, dense }), low = tall < 1.45 && (white || open) , prop = open && !white ? PROP.wire : low ? PROP.pickets : PROP.boards
  const colour = prop === PROP.wire ? ZINC : white ? VINYL[seed < .88 ? seed * 577 % 1 < .5 ? 0 : 1 : 2] : WOODS[Math.floor(seed * WOODS.length)], full = prop === PROP.wire ? FENCE.wire : low ? FENCE.pickets : FENCE.boards
  // Nobody puts up a fence of 1.57 metres: they come in feet, and the scan rarely hits the very top.
  const usual = [1.07, 1.22, 1.52, 1.83, 2.13].reduce((best, one) => Math.abs(one - tall - .05) < Math.abs(best - tall - .05) ? one : best)
  return Array.from({ length: many }, (_, i) => { const s = long * (i + .5) / many, off = i % 2 * .006; return [[a[0] + dir[0] * s - dir[1] * off, a[1] + dir[1] * s + dir[0] * off], dir, prop, colour, Math.max(-.7, Math.min(.3, usual - full))] })
}

/** What each home adds while its walls are built. */
export class HomeYards {
  constructor() {
    this.drives = []
    this.homes = []
    this.beds = []
    this.coolers = []
    this.curbs = []
    // The cars along the curb that a photograph shows, { road, home: which way the curb is }, once somebody has looked.
    this.parked = undefined
    // The drives that a photograph shows, { line, half }, in metres.
    this.laid = []
    // The fences that a laser scan shows, { a, b, tall, solid, dense, seed, white }, in metres.
    this.fences = []
  }

  /**
   * A drive from the middle of a garage door. normal points away from the wall. rise tells how high a drive of ours lies above the ground.
   * seen: the photograph has the drive, and it may lead away from the door at any angle.
   */
  drive(start, normal, road, wide, seed, rise, seen = false) {
    this.drives.push({ start, normal, road, wide, seed, rise: rise || (() => .03), seen })
  }

  /** A stretch of wall with windows in it. side: not the front, where people plant less. */
  bed(from, to, normal, seed, side = false) {
    this.beds.push({ from, to, normal, seed, side })
  }

  /** Where the outdoor part of an air conditioner would stand: beside this spot on a wall. */
  cooler(at, normal, seed) {
    this.coolers.push({ at, normal, seed })
  }

  home(middle, normal, eave, seed) {
    this.homes.push({ middle, normal, eave, seed })
  }

  /** Who has no drive leaves the car on the street. */
  curb(door, road, seed) {
    this.curbs.push({ door, road, seed })
  }

  /** Shrubs under the windows: metres east and north, height, and a number of their own. */
  shrubs() {
    const found = []
    // Fronts first, so that a crowded tile loses only what stands behind the houses.
    for (const { from, to, normal, seed, side } of this.beds.filter(({ side }) => !side).concat(this.beds.filter(({ side }) => side))) {
      const long = Math.hypot(to[0] - from[0], to[1] - from[1])
      const taste = seed * 47.3 % 1
      if (taste > .86 || found.length > MOST.beds * 4) continue
      const step = taste < .4 ? 1.0 : 1.55, tall = taste < .4 ? .95 : 1.15
      for (let at = .7, k = 0; at < long - .5; at += step, k++) {
        const luck = (seed * 911 + k * .618) % 1
        if (luck > (side ? .45 : .9)) continue
        const [x, y] = mix2(from, to, at / long), out = .95 + (luck * 7 % 1) * .3
        found.push(x + normal[0] * out, y + normal[1] * out, tall * (.75 + .5 * (luck * 13 % 1)), luck)
      }
    }
    return new Float32Array(found)
  }
}

/** The drive of the photograph that begins at this garage door: { half, far: its end at the street, at(away): { spot, dir } so many metres from the door, long }. */
export function drivewayAt(laid, [x, y]) {
  let off = 5, whole, back = false
  for (const one of laid) for (const end of [0, 1]) {
    const [u, v] = end ? one.line.at(-1) : one.line[0], far = Math.hypot(u - x, v - y)
    if (far < off) [off, whole, back] = [far, one, end === 1]
  }
  const points = back ? whole.line.toReversed() : whole?.line, half = whole?.half
  if (!points) return
  const steps = points.slice(1).map(([u, v], i) => Math.hypot(u - points[i][0], v - points[i][1]))
  return {
    whole, half, far: points.at(-1), long: steps.reduce((sum, step) => sum + step, 0),
    at(away) {
      let i = 0
      while (i < steps.length - 1 && away > steps[i]) away -= steps[i++]
      const [a, b] = [points[i], points[i + 1]], dir = [0, 1].map(k => (b[k] - a[k]) / (steps[i] || 1))
      return { spot: [0, 1].map(k => a[k] + dir[k] * away), dir }
    },
    /** Whether something so wide would stand on it. */
    under: ([u, v], room) => points.slice(1).some((b, i) => { const a = points[i], t = Math.max(0, Math.min(1, ((u - a[0]) * (b[0] - a[0]) + (v - a[1]) * (b[1] - a[1])) / (steps[i] ** 2 || 1))); return Math.hypot(a[0] + (b[0] - a[0]) * t - u, a[1] + (b[1] - a[1]) * t - v) < half + room }),
  }
}

/** Whether a street turns more than a fifth of a right angle in every hundred metres. */
export function winding({ points = [], length }) {
  let turn = 0
  for (let k = 2; k < points.length; k++) {
    const [a, b, c] = [points[k - 2], points[k - 1], points[k]], bend = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0])
    turn += Math.abs(Math.atan2(Math.sin(bend), Math.cos(bend)))
  }
  return turn > .32 * Math.max(1, length / 100)
}

/**
 * Furnishes the streets of homes. put(prop, spot, dir, z, colour, seed) stands one thing there.
 * order: the edges of furnish(), city streets among them.
 */
export function furnishHomes(mesh, yards, order, { groundAt, plot, own, clear, chance, stand, block, style, bits, liftOf }) {
  const { TAKEN, BUILDING, ROAD, CROSSING = 0 } = bits, counts = { cars: 0, poles: 0, small: 0, coolers: 0 }
  const american = style.region === 'america'
  const put = (prop, [x, y], [dx, dy], z, colour = [255, 255, 255], seed = .5) => mesh.props.push(prop, x, y, z, Math.atan2(dy, dx), colour[0] * 65536 + colour[1] * 256 + colour[2], seed)
  const park = (spot, dir, luck, heightAt) => {
    const { kind, paint } = pickCar(style, luck), z = heightAt(...spot)
    mesh.cars.push(...parkedCar(kind, spot, dir, z, paint, heightAt))
    for (const { middle, reach, across, low, high } of carSolids(kind, spot, dir, z)) block(middle, dir, reach, across, low, high)
    plot.mark(...spot, TAKEN)
    counts.cars++
  }

  let panels = 0
  for (const fence of yards.fences) for (const [spot, dir, prop, colour, tall] of panelsOf(fence)) {
    if (panels++ >= MOST.panels) break
    put(prop, spot, dir, groundAt(...spot) + tall, colour)
  }

  const used = new Set()
  for (const { start, normal, road, wide, seed, rise, seen } of yards.drives) {
    if (!own(start) || road.distance < 9) continue
    const drive = seen ? drivewayAt(yards.laid, start) : undefined
    if (drive) used.add(drive.whole)
    const side = [-normal[1], normal[0]], lanes = (drive ? Math.min(wide, drive.half * 2) : wide) > 4.3 ? [-1.32, 1.32] : [0]
    lanes.forEach((off, lane) => {
      const luck = (seed * 373.7 + lane * .37) % 1
      if (luck > (lane ? .42 : .66) || counts.cars >= MOST.cars) return
      const away = 3.1 + (luck * 29 % 1) * Math.min(3, Math.max(0, road.distance - road.half - 9))
      // Room for a whole car: a street that lies askew leaves only a stub before the door.
      if (!((seen ? drive?.long : (road.at[0] - start[0]) * normal[0] + (road.at[1] - start[1]) * normal[1] - road.half) > away + 2.6)) return
      // A drive that winds or slants takes its cars with it.
      const { spot: [x0, y0], dir: out } = drive?.at(away) ?? { spot: [start[0] + normal[0] * away, start[1] + normal[1] * away], dir: normal }
      const spot = [x0 - out[1] * off, y0 + out[0] * off]
      if (plot.at(...spot) & (BUILDING | ROAD | TAKEN)) return
      // Most people drive in forwards, and stand with the tail to the street.
      const dir = luck * 71 % 1 < .8 ? out.map(value => -value) : out
      park(spot, dir, luck, (x, y) => groundAt(x, y) + rise(Math.max(0, (x - start[0]) * normal[0] + (y - start[1]) * normal[1])))
    })
    if (counts.small >= MOST.small) continue
    const toHome = [start[0] - road.at[0], start[1] - road.at[1]], size = Math.hypot(...toHome) || 1, home = toHome.map(value => value / size)
    // Where the drive meets the street.
    const shift = drive ? (drive.far[1] - road.at[1]) * home[0] - (drive.far[0] - road.at[0]) * home[1] : 0
    const kerb = (out, beside) => { const along = beside + shift; return [road.at[0] + home[0] * (road.half + out) - home[1] * along, road.at[1] + home[1] * (road.half + out) + home[0] * along] }
    const luck = seed * 631.1 % 1
    if (american && luck < .62) {
      const spot = kerb(.75, wide / 2 + 1.1)
      if (clear(...spot, .4)) {
        put(PROP.mailbox, spot, home.map(value => -value), groundAt(...spot), luck < .30 ? [36, 38, 40] : luck < .45 ? [222, 221, 214] : [58, 74, 62], luck)
        stand(spot, normal, groundAt(...spot), 1.2, .2)
        counts.small++
      }
    }
    if (american && seed * 173.9 % 1 < .12) {
      const spot = [start[0] + normal[0] * .04 + side[0] * (wide / 2 + .45), start[1] + normal[1] * .04 + side[1] * (wide / 2 + .45)]
      put(PROP.flag, spot, normal, groundAt(...spot))
      counts.small++
    }
    // The bins stand out on the street on the same day for everybody around, and else beside the garage.
    const day = chance(Math.floor(start[0] / 160), Math.floor(start[1] / 160)) < .45
    if (luck > .12) for (const [k, colour] of [[52, 58, 56], luck > .5 ? [38, 72, 122] : [46, 92, 60]].entries()) {
      const spot = day ? kerb(.8, -wide / 2 - 1.0 - k * .85) : [start[0] + normal[0] * .55 + side[0] * (wide / 2 + .75 + k * .8), start[1] + normal[1] * .55 + side[1] * (wide / 2 + .75 + k * .8)]
      if (day ? !clear(...spot, .4) : plot.at(...spot) & (BUILDING | ROAD | TAKEN) || drive?.under(spot, .3)) continue
      put(PROP.rollBin, spot, day ? home.map(value => -value) : normal, groundAt(...spot) + .02, colour, luck)
      stand(spot, normal, groundAt(...spot), 1, .32)
      counts.small++
    }
    if (american && road.distance > 13 && seed * 97.7 % 1 < .14) {
      const spot = [start[0] + normal[0] * 5.5 + side[0] * (wide / 2 + 1.2), start[1] + normal[1] * 5.5 + side[1] * (wide / 2 + 1.2)]
      if (clear(...spot, .5)) {
        put(PROP.hoop, spot, side.map(value => -value), groundAt(...spot))
        stand(spot, normal, groundAt(...spot), 3.4, .15)
        counts.small++
      }
    }
  }

  // Drives past a house, without a garage door of ours at their end.
  for (const whole of yards.laid) {
    const [x, y] = whole.line[0], luck = chance(x * 3 + 7, y)
    if (used.has(whole) || !own([x, y]) || luck > .55 || counts.cars >= MOST.cars) continue
    const drive = drivewayAt([whole], [x, y]), away = 4.5 + (luck * 29 % 1) * 5
    if (drive.long < away + 3) continue
    const { spot, dir } = drive.at(away)
    if (!(plot.at(...spot) & (BUILDING | ROAD | TAKEN))) park(spot, luck * 71 % 1 < .8 ? dir.map(value => -value) : dir, luck, (u, v) => groundAt(u, v) + .125)
  }

  // Nearly every American home is cooled, few in Europe are.
  if (american) for (const { at, normal, seed } of yards.coolers) {
    const spot = [at[0] + normal[0] * .72, at[1] + normal[1] * .72]
    if (seed * 139.3 % 1 > .85 || counts.coolers >= MOST.coolers || !own(spot) || plot.at(...spot) & (BUILDING | ROAD | TAKEN)) continue
    put(PROP.cooler, spot, normal, groundAt(...spot))
    stand(spot, normal, groundAt(...spot), .85, .42)
    counts.coolers++
  }

  const wire = (a, b, sag, wide) => {
    const pieces = 6, flat = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], size = Math.hypot(...flat) || 1
    let last
    for (let k = 0; k <= pieces; k++) {
      const t = k / pieces, p = [a[0] + flat[0] * t, a[1] + flat[1] * t, a[2] + flat[2] * t - sag * 4 * t * (1 - t)]
      const way = [flat[0] / size, flat[1] / size, clamp((flat[2] - sag * 4 * (1 - 2 * t)) / size, -1, 1)]
      const row = [-1, 1].map(edge => mesh.vertex(p, edge, wide, 0, 0, [30, 30, 32], way, WIRE))
      if (last) mesh.indices.push(last[0], last[1], row[1], last[0], row[1], row[0])
      last = row
    }
  }
  const near = new Map(), CELL = 40
  for (const home of yards.homes) {
    const key = `${Math.floor(home.middle[0] / CELL)}/${Math.floor(home.middle[1] / CELL)}`
    if (!near.has(key)) near.set(key, [])
    near.get(key).push(home)
  }
  // A street without a home on it, or one in the middle of a downtown, gets nothing of all this.
  const homely = edge => {
    if (mesh.downtown || edge.city || edge.line.bridge) return false
    for (let s = 0; s <= edge.length; s += CELL) {
      const { p } = edge.at(s)
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (near.has(`${Math.floor(p[0] / CELL) + i}/${Math.floor(p[1] / CELL) + j}`)) return true
    }
    return false
  }
  const streets = order.filter(edge => edge.cls !== 'service' && homely(edge))
  // Where the kerbs could take more cars than there may be, every street gives up the same share.
  const alone = edge => edge.half >= 2.9 && edge.length >= 40
  const free = streets.reduce((sum, edge) => sum + (alone(edge) ? Math.max(0, edge.clear - 18) / 3.3 : 0), 0)
  // Homes with drives leave few cars on the street.
  const kerbside = yards.parked ? 0 : Math.min(.14, (MOST.cars - counts.cars) / Math.max(1, free))
  const wired = new Set()
  for (const edge of streets) {
    // Cars at the kerb, a few on every block.
    if (kerbside && alone(edge)) for (const sign of [1, -1]) for (let s = edge.start + 9; s < edge.stop - 9 && counts.cars < MOST.cars; s += 6.6) {
      const luck = chance(s + sign * 3, edge.points[0][0] + edge.points[0][1])
      if (luck > kerbside) continue
      const { p, normal } = edge.at(s + luck / kerbside * 2.4 - 1.2), off = (edge.half - 1.02) * sign, spot = [p[0] + normal[0] * off, p[1] + normal[1] * off]
      if (!own(spot) || plot.at(...spot) & (BUILDING | TAKEN)) continue
      const forward = (sign < 0) !== style.left ? 1 : -1
      // The share at the kerb changes once the drives are known. The car that stands here must not.
      park(spot, [normal[1] * forward, -normal[0] * forward], luck * 1009 % 1, liftOf)
    }
    if (!american || edge.length < 45 || counts.poles >= MOST.poles) continue
    // Wires hang over the streets of older suburbs. Newer ones have them in the ground.
    if (chance(edge.line.width * 13, Math.round(edge.points[0][0] / 400) * 31 + Math.round(edge.points[0][1] / 400)) > .72) continue
    // Streets that wind or end in a turning circle were laid out when wires went into the ground.
    if (winding(edge) || [edge.from, edge.to].some(node => node?.arms?.length === 1)) continue
    edge.poles = true
    let before
    const count = Math.max(1, Math.round((edge.length - 16) / SPAN)), side = -1
    for (let k = 0; k <= count; k++) {
      let found
      for (const shift of [0, 3, -3, 6, -6]) {
        const s = clamp(8 + (edge.length - 16) * k / count + shift, 6, edge.length - 6), { p, normal } = edge.at(s)
        const spot = [p[0] + normal[0] * (edge.half + .95) * side, p[1] + normal[1] * (edge.half + .95) * side]
        if (!own(spot) || !clear(...spot, .5)) continue
        found = { spot, normal, z: groundAt(...spot), s }
        break
      }
      if (!found) {
        before = undefined
        continue
      }
      const { spot, normal, z } = found, luck = chance(spot[0] * 3, spot[1]), out = normal.map(value => -value * side)
      put(luck < .34 ? PROP.transformer : PROP.pole, spot, out, z, [255, 255, 255], luck)
      stand(spot, normal, z, 10.9, .22)
      plot.mark(...spot, TAKEN)
      counts.poles++
      if (k % 2 === 0) put(PROP.lampArm, spot, out, z)
      const at = (pole, off, up) => [pole.spot[0] + pole.out[0] * off, pole.spot[1] + pole.out[1] * off, pole.z + up]
      const here = { spot, out, z }
      if (before) {
        const sag = Math.hypot(before.spot[0] - spot[0], before.spot[1] - spot[1]) * .016
        for (const off of [-POLE.reach, .35, POLE.reach]) wire(at(before, off, POLE.arm), at(here, off, POLE.arm), sag, .010)
        wire(at(before, .16, POLE.neutral), at(here, .16, POLE.neutral), sag * 1.1, .014)
        wire(at(before, .2, POLE.cable), at(here, .2, POLE.cable), sag * .8, .028)
        wire(at(before, .2, POLE.cable - .5), at(here, .2, POLE.cable - .5), sag * .9, .020)
      }
      before = here
      // A line to each of the nearest homes.
      const homes = []
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const home of near.get(`${Math.floor(spot[0] / CELL) + i}/${Math.floor(spot[1] / CELL) + j}`) ?? []) {
        const gap = Math.hypot(home.middle[0] - spot[0], home.middle[1] - spot[1])
        if (gap < 34 && !wired.has(home)) homes.push([gap, home])
      }
      homes.sort((a, b) => a[0] - b[0])
      for (const [gap, home] of homes.slice(0, 3)) {
        wired.add(home)
        wire(at(here, .1, POLE.neutral - .2), [...home.middle, home.eave - .15], gap * .03, .012)
      }
    }
  }
  // A car at the kerb, where no other one stands yet. home: which way the kerb is from the middle of the street.
  const leave = (road, home, luck, gap) => {
    if (counts.cars >= MOST.cars || road.half < 3) return
    const along = [-home[1], home[0]], spot = [road.at[0] + home[0] * (road.half - 1.02), road.at[1] + home[1] * (road.half - 1.02)]
    if (!own(spot) || plot.at(...spot) & (BUILDING | CROSSING)) return
    for (let k = -gap; k <= gap; k++) if (plot.at(spot[0] + along[0] * k, spot[1] + along[1] * k) & TAKEN) return
    park(spot, along.map(value => style.left ? -value : value), luck, liftOf)
  }
  if (yards.parked) for (const { road, home } of yards.parked) leave(road, home, chance(Math.round(road.at[0]), Math.round(road.at[1])), 4)
  // Homes without a drive leave theirs there as well.
  else for (const { door, road, seed } of yards.curbs) {
    const luck = seed * 523.9 % 1, away = [door[0] - road.at[0], door[1] - road.at[1]], size = Math.hypot(...away) || 1
    if (luck <= .8) leave(road, away.map(value => value / size), luck * 1009 % 1, 5)
  }
  return counts
}
