import { ASPHALT, CAST, FRONT, GLASS, LAMP, LIMESTONE, RAILING, SLATE, STEEL } from './solid.js'
import { CONCRETE, PALE, STONE, standard } from './banks.js'

// Chicago's bridges are bascules: two leaves that meet in midstream and tip up from pits in the banks. Lengths,
// widths and heights are those of the real ones, from chicagoloopbridges.com, and the decks were measured by the laser scan.
const RED = [84, 55, 48], GREY = [116, 120, 118], IRON = [50, 53, 52]
const KINDS = {
  // How far the truss stands over the deck at the bank and in midstream, and how far it hangs under it.
  pony: { over: [4.4, 1.5], beneath: [2.6, 1.2], panel: 4.6 },
  rail: { over: [1.35, 1.15], beneath: [4.0, 1.5], panel: 4.6 },
  deck: { over: [0, 0], beneath: [5.0, 1.7], panel: 5.2 },
  double: { over: [7.4, 7.4], beneath: [2.2, 1.3], panel: 5.4 },
  box: { over: [0, 0], beneath: [4.4, 1.6], panel: 9 },
}

function truss(mesh, line, kind, clear, colour, walls) {
  const { over, beneath, panel } = kind, { length, at, deck } = line, count = Math.round(length / panel / 2) * 2, step = length / count
  // Deep over the piers, slender in midstream.
  const depth = s => Math.abs(s / length * 2 - 1) ** 1.7
  const high = s => deck(s) + over[1] + (over[0] - over[1]) * depth(s), low = s => Math.max(deck(s) - .35 - beneath[1] - (beneath[0] - beneath[1]) * depth(s), clear - depth(s) * 1.6)
  const through = over[1] > 0
  for (const side of [-1, 1]) {
    const point = (s, z) => at(s, side, z)
    const rivets = tall => { mesh.settings = [0, Math.round(tall * 50)] }
    for (let k = 0; k < count; k++) {
      const s0 = k * step, s1 = s0 + step, up = through ? high : s => deck(s) - .3
      rivets(.52)
      mesh.beam(point(s0, low(s0)), point(s1, low(s1)), .5, .52, STEEL, colour)
      mesh.beam(point(s0, up(s0)), point(s1, up(s1)), .5, .52, STEEL, colour)
      rivets(.3)
      mesh.beam(point(s1, low(s1)), point(s1, up(s1)), .34, .3, STEEL, colour)
      const rising = k < count / 2
      mesh.beam(point(s0, rising ? up(s0) : low(s0)), point(s1, rising ? low(s1) : up(s1)), .3, .3, STEEL, colour)
      if (over[1] > 5) {
        mesh.beam(point(s0, rising ? low(s0) : up(s0)), point(s1, rising ? up(s1) : low(s1)), .22, .22, STEEL, colour)
      }
      // Plates where the bars meet.
      mesh.close(() => {
        for (const z of [low(s1), up(s1)]) mesh.box(point(s1, z), line.dir, .55, .28, z - .42, z + .42, STEEL, colour)
      })
      if (through) mesh.close(() => mesh.beam(point(s0, deck(s0) - .1), point(s1, deck(s1) - .1), .36, .7, STEEL, colour))
    }
    if (through && over[0] < 5) walls.add(point(0, 0), point(length, 0), deck(length / 2) - 1.5, deck(length / 2) + 1.2)
    mesh.settings = [0, 0]
  }
  // Floor beams from truss to truss, and the long stringers on them.
  mesh.under(.45, 0, () => {
    for (let k = 0; k <= count; k++) {
      const s = k * step, z = deck(s) - .9, a = at(s, -1, z), b = at(s, 1, z)
      mesh.settings = [0, 50]
      mesh.beam(a, b, .35, 1.0, STEEL, colour)
      if (k % 2 && kind !== KINDS.box) mesh.beam(at(s, -1, low(s)), at(s, 1, low(s)), .24, .24, STEEL, colour)
    }
    mesh.settings = [0, 0]
    for (const across of [-.72, -.43, -.14, .14, .43, .72]) for (let k = 0; k < 4; k++) mesh.beam(at(length * k / 4, across, deck(length * k / 4) - .55), at(length * (k + 1) / 4, across, deck(length * (k + 1) / 4) - .55), .25, .5, STEEL, colour)
  })
}

/** Columbus Drive has no truss, but deep steel boxes with a smooth curve to them. */
function boxes(mesh, line, kind, colour) {
  const { length, at, deck } = line, [bank, middle] = kind.beneath, low = s => deck(s) - middle - (bank - middle) * Math.abs(s / length * 2 - 1) ** 1.8, steps = 16
  for (const across of [-.86, -.3, .3, .86]) for (let k = 0; k < steps; k++) {
    const s0 = length * k / steps, s1 = length * (k + 1) / steps, wide = .07
    mesh.under(.7, 0, () => {
      for (const side of [-1, 1]) mesh.face([at(s0, across + wide * side, low(s0)), at(s1, across + wide * side, low(s1)), at(s1, across + wide * side, deck(s1) - .4), at(s0, across + wide * side, deck(s0) - .4)], [line.normal[0] * side, line.normal[1] * side, 0], STEEL, colour)
      mesh.face([at(s0, across - wide, low(s0)), at(s0, across + wide, low(s0)), at(s1, across + wide, low(s1)), at(s1, across - wide, low(s1))], [0, 0, -1], STEEL, colour)
    })
  }
}

/** The iron railing of a bridge, with posts and a heavy hand rail. */
function railing(mesh, line, side, colour, walls) {
  const { length, at, deck } = line, steps = Math.round(length / 4.6)
  for (let k = 0; k < steps; k++) {
    const s0 = length * k / steps, s1 = length * (k + 1) / steps, a = at(s0, side, 0), b = at(s1, side, 0), za = deck(s0), zb = deck(s1)
    mesh.beam([a[0], a[1], za + 1.18], [b[0], b[1], zb + 1.18], .16, .12, STEEL, colour)
    mesh.beam([a[0], a[1], za + .16], [b[0], b[1], zb + .16], .1, .1, STEEL, colour)
    mesh.settings = [14, 16]
    mesh.wall(a, b, [za + .16, zb + .16], [za + 1.14, zb + 1.14], line.normal, RAILING, colour, s0)
    mesh.settings = [0, 0]
    mesh.box(a, line.dir, .1, .1, za, za + 1.28, STEEL, colour)
  }
  walls.add(at(0, side, 0), at(length, side, 0), deck(length / 2) - 1.2, deck(length / 2) + 1.15)
}

/** A bridge tender's house: stone from the quay up, a room with windows all around, and a steep roof. */
function house(mesh, [x, y], dir, { half, foot, street, tall, roof, carved }, walls) {
  const eave = street + tall, room = eave - 3.4
  mesh.box([x, y], dir, half + .18, half + .18, foot, street + 1.0, LIMESTONE, STONE)
  mesh.box([x, y], dir, half - .12, half - .12, street + 1, eave, LIMESTONE, PALE, { cap: false })
  mesh.box([x, y], dir, half + .12, half + .12, room - .35, room, LIMESTONE, STONE)
  mesh.box([x, y], dir, half + .42, half + .42, eave, eave + .45, LIMESTONE, STONE, { floor: true })
  mesh.box([x, y], dir, half + .24, half + .24, eave - .35, eave, LIMESTONE, PALE)
  const at = (i, j, z) => [x + dir[0] * i - dir[1] * j, y + dir[1] * i + dir[0] * j, z]
  // Corner piers, windows and doors on each side.
  for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const out = [dir[0] * i - dir[1] * j, dir[1] * i + dir[0] * j], side = [-out[1], out[0]], face = half - .1
    const p = (across, z) => [x + out[0] * face + side[0] * across, y + out[1] * face + side[1] * across, z]
    for (const sign of [-1, 1]) mesh.box([x + out[0] * (half - .1) + side[0] * sign * (half - .4), y + out[1] * (half - .1) + side[1] * sign * (half - .4)], side, .34, .2, street + 1, eave - .35, LIMESTONE, STONE, { cap: false })
    const pane = (across, wide, low, high) => {
      mesh.settings = [Math.round(wide * 20), Math.round((high - low) * 20)]
      mesh.wall(p(across - wide, low), p(across + wide, low), low, high, out, GLASS, [60, 74, 76], 0, low)
      mesh.settings = [0, 0]
      mesh.beam(p(across - wide - .15, low - .06), p(across + wide + .15, low - .06), .22, .14, LIMESTONE, PALE)
    }
    pane(0, half - 1.05, room + .45, eave - .7)
    if (tall > 6.5) for (const sign of [-1, 1]) pane(sign * (half - 1.4) * .5, .34, street + 2.0, Math.max(street + 3.4, room - 1.0))
    // Reliefs on the houses of Michigan Avenue: figures in high relief on a plain panel.
    if (carved && j === carved) mesh.close(() => {
      const base = street + 1.3
      mesh.box([x + out[0] * (half + .1), y + out[1] * (half + .1)], side, half - .95, .16, base, room - .7, LIMESTONE, STONE)
      for (let k = 0; k < 7; k++) {
        const across = (k - 3) * (half - 1.3) / 3, rise = 1.5 + 1.1 * Math.cos((k - 3) * .55) + (k % 2) * .3
        const spot = [x + out[0] * (half + .32) + side[0] * across, y + out[1] * (half + .32) + side[1] * across]
        mesh.turned(spot, [[.2, base], [.26, base + rise * .4], [.3, base + rise * .74], [.1, base + rise * .84], [.15, base + rise * .92], [.02, base + rise]], 6, LIMESTONE, PALE)
      }
    })
  }
  // A mansard with a flat top, and a finial.
  const ring = (r, z) => [[-r, -r], [r, -r], [r, r], [-r, r]].map(([i, j]) => at(i, j, z)), low = ring(half + .2, eave + .45), high = ring(half * .42, eave + .45 + roof)
  low.forEach((p, i) => mesh.face([p, low[(i + 1) % 4], high[(i + 1) % 4], high[i]], [(p[0] + low[(i + 1) % 4][0]) / 2 - x, (p[1] + low[(i + 1) % 4][1]) / 2 - y, .6], SLATE, [74, 84, 82]))
  mesh.box([x, y], dir, half * .48, half * .48, eave + .4 + roof, eave + .62 + roof, STEEL, [84, 104, 96])
  mesh.turned([x, y], [[.12, eave + .6 + roof], [.2, eave + .9 + roof], [.04, eave + 1.1 + roof], [.03, eave + 2.3 + roof]], 6, STEEL, [84, 104, 96])
  walls.box([x, y], dir, half, half, foot, eave + roof)
}

export function buildBridges(mesh, front, walls) {
  for (const [name, { a, b, wide, type, houses, under, heights }] of Object.entries(front.bridges)) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]), dir = [(b[0] - a[0]) / length, (b[1] - a[1]) / length], normal = [-dir[1], dir[0]], kind = KINDS[type]
    const deck = s => {
      const t = Math.max(0, Math.min(1, s / length)) * (heights.length - 1), i = Math.min(heights.length - 2, Math.floor(t))
      return heights[i] + (heights[i + 1] - heights[i]) * (t - i)
    }
    const line = { length, dir, normal, deck, at: (s, side, z) => [a[0] + dir[0] * s + normal[0] * wide / 2 * side, a[1] + dir[1] * s + normal[1] * wide / 2 * side, z] }
    const colour = type === 'box' ? GREY : RED
    // The underside of the roadway.
    const spans = 12
    mesh.under(.38, 0, () => {
      for (let k = 0; k < spans; k++) {
        const s0 = length * k / spans, s1 = length * (k + 1) / spans
        mesh.face([line.at(s0, -1, deck(s0) - .32), line.at(s0, 1, deck(s0) - .32), line.at(s1, 1, deck(s1) - .32), line.at(s1, -1, deck(s1) - .32)], [0, 0, -1], STEEL, colour.map(value => value * .8))
      }
    })
    for (const side of [-1, 1]) {
      for (let k = 0; k < spans; k++) {
        const s0 = length * k / spans, s1 = length * (k + 1) / spans
        mesh.face([line.at(s0, side, deck(s0) - .75), line.at(s1, side, deck(s1) - .75), line.at(s1, side, deck(s1) + .16), line.at(s0, side, deck(s0) + .16)], [normal[0] * side, normal[1] * side, 0], STEEL, colour)
      }
      if (type === 'deck' || type === 'box' || type === 'double') railing(mesh, line, side * .985, type === 'box' ? GREY : IRON, walls)
    }
    if (type === 'box') boxes(mesh, line, kind, colour)
    else truss(mesh, line, kind, front.water + under, colour, walls)
    // DuSable and Lake Shore Drive carry a second road under the first.
    if (type === 'deck') mesh.under(.45, .05, () => {
      for (const [z, facing] of [[-5.1, 1], [-5.4, -1]]) for (let k = 0; k < spans; k++) {
        const s0 = length * k / spans, s1 = length * (k + 1) / spans, floor = s => Math.max(deck(s) + z, front.water + under - .2)
        if (name === 'michigan' || name === 'lakeshore') mesh.face([line.at(s0, -.97, floor(s0)), line.at(s0, .97, floor(s0)), line.at(s1, .97, floor(s1)), line.at(s1, -.97, floor(s1))], [0, 0, facing], facing > 0 ? ASPHALT : STEEL, facing > 0 ? [92, 90, 86] : RED)
      }
    })
    // Piers that carry the leaves, with the pit behind them.
    for (const end of [0, 1]) {
      const s = end ? length - 4.5 : 4.5, z = deck(s) - (type === 'deck' ? 5.6 : 3.4), p = line.at(s, 0, 0)
      mesh.settings = [Math.round((front.water - 170) * 10), 0]
      mesh.box(p, dir, 3.2, wide / 2 + 1.4, front.water - 2, Math.max(front.water + 1.6, z - 1.2), CAST, CONCRETE)
      mesh.settings = [0, 0]
      walls.box(p, dir, 3.2, wide / 2 + 1.4, front.water - 2, front.water + 2)
    }
    const grand = name === 'michigan' ? 'michigan' : name === 'lakeshore' ? 'deco' : name === 'lasalle' ? 'tall' : 'plain'
    const size = { michigan: { half: 3.9, tall: 10.2, roof: 3.6 }, deco: { half: 4.2, tall: 11, roof: 2.6 }, tall: { half: 3.0, tall: 9.2, roof: 3.8 }, plain: { half: 2.5, tall: 6.0, roof: 2.4 } }[grand]
    for (const corner of houses) {
      // Which end is north, and which side is west.
      const north = corner[0] === 'n' === a[1] >= b[1], s = name === 'lake' ? corner[1] === 'w' === a[0] < b[0] ? 3 : length - 3 : north ? 2 : length - 2
      const west = normal[0] < 0 ? 1 : -1, side = name === 'lake' ? corner[0] === 'n' === normal[1] > 0 ? 1 : -1 : corner[1] === 'w' ? west : -west
      const spot = line.at(s, side, 0), out = wide / 2 + size.half + .35, at = [a[0] + dir[0] * s + normal[0] * out * side, a[1] + dir[1] * s + normal[1] * out * side]
      if (type === 'box') {
        // Columbus Drive's house is a plain glazed cabin.
        mesh.box(at, dir, 2.6, 2.6, front.water - 1, deck(s) + 1, CAST, CONCRETE)
        mesh.settings = [Math.round(1.3 * 20), Math.round(3 * 40)]
        mesh.box(at, dir, 2.5, 2.5, deck(s) + 1, deck(s) + 4, GLASS, [70, 84, 88], { cap: false })
        mesh.settings = [0, 0]
        mesh.box(at, dir, 3, 3, deck(s) + 4, deck(s) + 4.4, CAST, PALE, { floor: true })
        walls.box(at, dir, 2.6, 2.6, front.water, deck(s) + 4.4)
      } else house(mesh, at, dir, { ...size, foot: front.water - 1.5, street: deck(s), carved: grand === 'michigan' ? side : 0 }, walls)
    }
    // Flags on the bridges and lamps at their ends.
    if (type !== 'double') for (const s of [length * .27, length * .73]) for (const side of [-.94, .94]) standard(mesh, line.at(s, side, deck(s)), walls)
  }
}
