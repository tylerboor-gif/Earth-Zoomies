import { storeyOf } from '../src/city/storeys.js'
import { RENDER, RENDERED } from '../src/city/alpine.js'
import { BRICKS } from '../src/facts/style.js'
// Where windows, doors and vents sit in a wall, and how each is built. The browser game works this out for every
// pixel in homes-shaders.js. The numbers here are the same, so a home has the same windows in both.
const EUROPEAN = 0, RANCH = 1, COLONIAL = 2, SPLIT = 3, CRAFTSMAN = 4, MODERN = 5, BRITISH = 6, SPANISH = 7
const fract = value => value - Math.floor(value)
export const noise = (x, y) => fract(52.9829189 * fract(x * .06711056 + y * .00583715))
const rgb = (...values) => values.map(value => Math.round(Math.max(0, Math.min(1, value)) * 255))
const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t)

const doorPaint = (seed, era) => {
  const hue = fract(seed * 37)
  if (era === MODERN) return hue < .5 ? rgb(.40, .26, .16) : hue < .8 ? rgb(.13, .14, .15) : rgb(.70, .45, .16)
  if (era === CRAFTSMAN) return hue < .7 ? rgb(.42, .26, .15) : rgb(.20, .30, .27)
  return hue < .22 ? rgb(.45, .11, .09) : hue < .40 ? rgb(.12, .20, .31) : hue < .54 ? rgb(.14, .26, .19) : hue < .72 ? rgb(.40, .25, .15) : hue < .86 ? rgb(.84, .83, .79) : rgb(.27, .26, .26)
}

/** Openings and trim of one stretch of a home's wall. x runs along the wall, y up from the floor. */
export function homeWall({ kind, flag: bits, seed, colour, width, top, n, family }) {
  if (kind === 5) return homeWall({ kind: 1, flag: bits & 248 | (bits & 7 || 3), seed, colour, width, top, n, family })
  // Brick below and boards above, see facts/style.js.
  const below = kind === 1 && family > 1 && bits >> 5 !== BRITISH ? BRICKS[family - 2] ?? RENDER[family - 2 - RENDERED] : undefined, rendered = family >= RENDERED + 2, under = rendered ? 'Stucco' : 'Brick'
  const flag = bits & 7, era = bits >> 5, american = era >= 1 && era <= 5, base = colour.map(value => value / 255)
  const trim = rendered ? rgb(...base.map(value => value * .8)) : era === MODERN ? fract(seed * 41) >= .55 ? rgb(.90, .89, .86) : rgb(.13, .13, .14)
    : era === CRAFTSMAN ? fract(seed * 41) >= .72 ? rgb(.36, .28, .22) : rgb(.90, .87, .78)
      : kind === 1 ? rgb(...mix(base.map(value => value * 1.12 + .06), [.92, .91, .88], .82)) : rgb(.90, .88, .83)
  const storey = storeyOf(top)
  const wall = { openings: [], boards: [], trim, storey }
  if (flag === 4) {
    wall.slot = kind === 2 || american && fract(seed * 67) < .35 ? 'Brick' : 'Foundation'
    if (below) return { ...wall, slot: under, colour: below.map(value => Math.round(value * .92)) }
    wall.colour = kind === 2 ? colour.map(value => Math.round(value * .92)) : wall.slot === 'Brick' ? rgb(.50, .33, .26) : rgb(.56, .55, .52)
    return wall
  }
  wall.slot = kind === 2 ? 'Brick' : kind === 3 ? 'Stucco' : era === MODERN && fract(seed * 19) < .55 ? 'Battens' : 'Siding'
  // Split levels often have brick below, and craftsman homes a skirt of stone.
  const skirt = kind !== 1 ? 0 : below ? top > 3.9 ? storey : 0 : era === SPLIT && fract(seed * 19) < .5 && top > 4 ? storey : era === CRAFTSMAN && fract(seed * 19) < .3 ? .86 : 0
  if (skirt && below) wall.skirt = { high: skirt, slot: under, colour: below }
  else if (skirt) wall.skirt = { high: skirt, slot: era === SPLIT ? 'Brick' : 'Stone', colour: era === SPLIT ? rgb(.46, .36, .315) : rgb(.55, .51, .45) }
  const board = (x0, x1, y0, y1, out, colour = trim, slot = 'Trim') => wall.boards.push({ x0, x1, y0, y1, out, colour, slot })
  if (kind === 1) {
    if (top > storey * 1.6 && storey > 2.35 && (era >= SPLIT || fract(seed * 151) < .4) && skirt < storey - .1) board(0, width, storey - .17, storey + .05, .035)
    if (skirt) board(0, width, skirt - .06, skirt + .06, .04)
    if (!(bits & 8)) board(0, .10, 0, top, .02)
    if (!(bits & 16)) board(width - .10, width, 0, top, .02)
    if (era !== EUROPEAN) board(0, width, top - (era === COLONIAL || era === CRAFTSMAN ? .24 : .15), top, .02)
  }
  if (flag === 2) {
    const span = Math.min(width * .84, 4.9), pick = fract(seed * 5)
    const paint = era === MODERN ? pick >= .6 ? rgb(.46, .31, .20) : rgb(.18, .18, .19) : era === CRAFTSMAN ? pick >= .4 ? rgb(.80, .77, .70) : rgb(.45, .32, .22)
      : pick < .66 ? rgb(.87, .86, .82) : pick < .85 ? rgb(.74, .68, .58) : rgb(...mix(base, [.8, .8, .8], .3))
    const across = era === MODERN ? 1 : era === CRAFTSMAN ? span > 3.6 ? 6 : 3 : pick < .45 ? span > 3.6 ? 8 : 4 : span > 3.6 ? 4 : 2
    wall.openings.push({ type: 'garage', x: width / 2, y: 1.065, hx: span / 2, hy: 1.065, depth: .11, casing: .11, colour: paint, across, flat: era === MODERN,
      lights: era === MODERN ? pick < .6 : era === CRAFTSMAN || fract(seed * 17) > .35 })
  }
  if (flag === 1) {
    const flanked = (era === COLONIAL || era === MODERN) && width > 2.2
    wall.openings.push({ type: 'door', x: width / 2, y: 1.04, hx: .46 + (flanked ? .40 : 0), hy: 1.04, depth: .09, casing: .115, colour: doorPaint(seed, era), era, flanked, head: era === COLONIAL || era === CRAFTSMAN })
  }
  if (flag === 3) return wall

  const wallId = noise(Math.floor(n[0] * 9 + n[1] * 23) + seed * 71, Math.floor(width * 3) + seed * 71)
  const room = [2.9, 3.5, 2.5, 3.2, 3.3, 3.9][era] ?? 2.9, count = Math.max(1, Math.floor(width / room + .30)), wide = width / count
  const terrace = era === BRITISH && family === 1
  for (let level = 0; level < Math.ceil(top / storey); level++) {
    if ((level + 1) * storey > top + .5 || flag && !level) continue
    for (let slot = 0; slot < count; slot++) {
      const id = noise(slot + n[0] * 9 + seed * 71, level + seed * 71)
      const pane = homeWindow({ era, id, wide, level, seed, terrace, trim })
      if (kind === 2) {
        if (pane.casing) pane.casing = .055
        pane.depth = Math.max(pane.depth, .09)
      }
      pane.hx = Math.min(pane.hx, wide / 2 - (width < 1.3 ? .15 : .30))
      const blind = wallId < .30 && flag === 0 && slot > 0 && count < 4 && era !== COLONIAL
      if (pane.hx <= .20 || !(era === COLONIAL ? id > .03 : id > .08) || blind) continue
      const dressed = fract(seed * 23), hue = fract(seed * 3)
      const shutters = (era === COLONIAL && dressed > .25 || era === RANCH && dressed > .4 || era === SPLIT && dressed > .25 || era === EUROPEAN && dressed > .6) && pane.units < 2.5 && pane.hx < .6 && wide > pane.hx * 4 + .2
      wall.openings.push({ type: 'window', ...pane, x: (slot + .5) * wide, y: level * storey + (level ? Math.min(pane.head, top - level * storey - .25) : pane.head) - pane.hy, id: fract(id * 13 + slot * .37 + level * .61),
        dress: terrace && kind === 2 ? 'lintel' : kind === 2 ? 'soldier' : kind === 3 ? era === SPANISH ? 'surround' : 'sill' : undefined,
        shutters: shutters ? hue < .4 ? rgb(.10, .11, .11) : hue < .6 ? rgb(.12, .20, .16) : hue < .85 ? rgb(.15, .19, .25) : rgb(.27, .13, .115) : undefined })
    }
  }
  return wall
}

/** One window of a home: half sizes, panes, casing and how deep the glass lies. */
function homeWindow({ era, id, wide, level, seed, terrace, trim }) {
  const w = { hx: .46, hy: .72, units: 1, upper: [1, 1], lower: [1, 1], hung: true, casing: .09, depth: .06, colour: trim, sash: rgb(.92, .91, .88), head: 2.10 }
  const pick = fract(seed * 53)
  if (terrace) return { ...w, hx: .52, hy: .86, upper: [2, 1], lower: [2, 1], casing: 0, depth: .11, head: 2.25 }
  if (era === RANCH) {
    Object.assign(w, { hx: .48, hy: .62 })
    if (!level && id > .70 && wide > 3) Object.assign(w, { hx: 1.15, hy: .72, units: 3, hung: false })
    else if (id < .22) Object.assign(w, { hx: .80, hy: .42, units: 2, hung: false })
    else w.upper = w.lower = pick < .5 ? [1, 2] : [3, 2]
  } else if (era === COLONIAL) Object.assign(w, { hx: .46, hy: .78, upper: [3, 2], lower: [3, 2], casing: .10 })
  else if (era === SPLIT) {
    Object.assign(w, { hx: .52, hy: .68 })
    if (id > .55 && wide > 2.7) Object.assign(w, { hx: .98, units: 2 })
    if (pick < .4) w.upper = [2, 2]
  } else if (era === CRAFTSMAN) {
    Object.assign(w, { hx: .48, hy: .76, upper: [3, 1], casing: .125 })
    if (id > .40 && wide > 2.8) Object.assign(w, { hx: 1.02, units: 2 })
  } else if (era === MODERN) {
    const [hx, hy] = id > .5 && wide > 3 ? [1.25, .86] : id > .25 ? [.42, .86] : [1, .34]
    Object.assign(w, { hx, hy, units: hx > .9 ? 2 : 1, hung: false, casing: .045, depth: .09, sash: rgb(.12, .12, .13), head: 2.28 })
  } else if (era === BRITISH) Object.assign(w, { hx: id > .35 ? .86 : .50, hy: .60, units: id > .35 ? 2 : 1, hung: false, upper: [1, pick < .5 ? 1 : 3], casing: 0, depth: .11 })
  else if (era === SPANISH) {
    const hx = id > .55 && wide > 2.8 ? .92 : .56
    Object.assign(w, { hx, hy: .62, units: hx > .8 ? 2 : 1, hung: false, casing: 0, depth: .13, sash: pick >= .6 ? rgb(.30, .23, .18) : rgb(.88, .86, .80) })
  } else Object.assign(w, { hx: .52, hy: .70, units: 2, hung: false, upper: [1, pick < .5 ? 1 : 3], casing: 0, depth: .16, sash: fract(seed * 29) >= .72 ? rgb(.42, .30, .20) : rgb(.90, .89, .86) })
  return w
}

/** A gable carries a vent or a small window. */
export function gableDress({ kind, flag: bits, seed, colour, width, top, n, family }) {
  const wall = homeWall({ kind, flag: 3 | bits & 224, seed, colour, width: 0, top, n, family }), era = bits >> 5
  const look = { slot: kind === 12 ? 'Stone' : kind === 4 ? 'Barn' : era === CRAFTSMAN && kind === 1 ? 'Shakes' : fract(seed * 19) < .2 && kind === 1 ? 'Battens' : wall.slot, trim: wall.trim }
  if (width < 5 || bits & 8 || kind > 3 && kind !== 5) return look
  const y = top + Math.max(.55, width * .085)
  if (era >= 1 && era < MODERN) look.vent = { x: width / 2, y, round: era === COLONIAL }
  else if (era !== MODERN && width > 6) look.window = { type: 'window', ...homeWindow({ era, id: .5, wide: 9, level: 1, seed, trim: wall.trim }), hx: .45, hy: .52, units: 1, x: width / 2, y: y + .15, id: .5 }
  return look
}

/** A barn has sliding doors with a brace across. A church has tall windows. */
export function otherWall({ kind, flag: bits, seed, colour, width, top }) {
  const flag = bits & 7, wall = { openings: [], boards: [], trim: rgb(.86, .84, .79), storey: top, slot: 'Barn' }
  if (kind === 4) {
    if (flag === 4) return { ...wall, slot: 'Stone', colour: rgb(.56, .53, .48) }
    const span = Math.min(3.6, width * .55), tall = Math.min(3.5, top * .85)
    if (flag === 1) wall.openings.push({ type: 'barn', x: width / 2, y: tall / 2, hx: span / 2, hy: tall / 2, colour: colour.map(value => Math.round(value * .84)) })
    return wall
  }
  const [r, g, b] = colour.map(value => value / 255), bricks = r - b > .16, wood = !bricks && Math.min(r, b) > .74
  wall.slot = bricks ? 'Brick' : wood ? 'Siding' : 'Stone'
  wall.trim = wood || bricks ? rgb(.91, .90, .86) : rgb(r * 1.14, g * 1.14, b * 1.14)
  // The high walls of a cathedral carry higher and wider windows, further apart, and a tower has them one above the other.
  const high = Math.max(0, Math.min(1, (top - 10) / 16)), count = Math.max(1, Math.floor(width / (3.4 + 2.8 * high))), wide = width / count, depth = wood ? .10 : .24 + .2 * high
  if (flag === 1 && width > 3) wall.openings.push({ type: 'door', plain: true, x: width / 2, y: 1.5, hx: 1, hy: 1.5, depth, casing: .22, colour: wood ? rgb(.86, .85, .81) : rgb(.36, .20, .13) })
  if (wide < 1.9 || top < 2.4) return wall
  const tiers = top < 20 ? 1 : Math.round(top / 17), tier = top / tiers, half = .48 + .62 * high, pane = .5 + .4 * high
  const tall = Math.max(1.2, Math.min(5 + 6 * high, tier * .52)), low = Math.max(1.1, tier * (tiers > 1 ? .28 : .20))
  for (let level = 0; level < tiers; level++) for (let slot = 0; slot < count; slot++) {
    const x = (slot + .5) * wide
    if (flag === 1 && !level && Math.abs(x - width / 2) < 1.52 + half) continue
    wall.openings.push({ type: 'window', stained: true, x, y: level * tier + low + tall / 2, hx: half, hy: tall / 2, units: 1, upper: [3, Math.round(tall / pane)], lower: [1, 1], hung: false, casing: .14 + .12 * high, depth, colour: wall.trim, sash: rgb(.13, .13, .13), id: .5 })
  }
  return wall
}
