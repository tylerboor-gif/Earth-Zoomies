// What stands on flat roofs, and what they are covered with. The browser game has a plant room and here and there a water tank. From the
// air a city is mostly roofs, so here each gets what its kind of building has: rows of cooling units, ducts, stair heads, skylights,
// chimneys, solar panels, decks. Everything follows from the building's kind, size, height and seed, so it works anywhere.

const NONE = new Set(['house', 'garage', 'shed', 'barn', 'canopy', 'kiosk', 'greenhouse', 'silo', 'monument', 'arcade', 'church', 'parking'])
const OLD = new Set([0, 1, 2, 8, 9, 10, 12])
const STEEL = [168, 172, 172], PALE = [198, 200, 196], DARK = [46, 48, 50], WHITE = [212, 212, 206]
const inside = (ring, x, y) => {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j]
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) hit = !hit
  }
  return hit
}
export const areaOf = ring => ring.reduce((sum, [x, y], i) => { const [p, q] = ring[(i + 1) % ring.length]; return sum + x * q - p * y }, 0) / 2

/** Covering: 0 gravel, 1 white sheet, 2 black felt, 3 pale concrete slabs. Colour as the sky shows it. */
function coverOf(building, family) {
  const roll = building.seed * 83.7 % 1, old = OLD.has(family) && building.height < 45
  const kind = old ? roll < .48 ? 2 : roll < .74 ? 1 : 0 : roll < .42 ? 0 : roll < .74 ? 1 : roll < .88 ? 2 : 3
  const tone = building.seed * 191.3 % 1, between = (a, b) => a.map((value, i) => value + (b[i] - value) * tone)
  return { kind, colour: [between([134, 128, 117], [168, 160, 145]), between([196, 196, 190], [222, 221, 214]), between([70, 69, 68], [104, 101, 97]), between([158, 153, 143], [186, 181, 170])][kind] }
}

/** The byte that tells the roof's material its covering, and how far the aerial photo is to be believed: the tops of tall
 *  buildings lean away in it. */
export function coverByte(building, family) {
  const { kind, colour } = coverOf(building, family), trust = Math.max(0, Math.min(1, (70 - building.height) / 45))
  return { colour, extra: kind * 64 + Math.round(trust * 63) }
}

/** level: 0 what shows for miles, 1 what shows across a few blocks, 2 everything. standing: what already stands there, as [x, y, reach]. */
export function furnish(skin, building, { rings, top, tall: height, family, wall, standing, covered, level }) {
  const { seed, kind } = building, [ring] = rings, area = rings.reduce((sum, one) => sum + areaOf(one), 0)
  if (NONE.has(kind) || building.domed || area < 45 || height < 3.2) return
  const old = OLD.has(family), tall = height > 60
  let n = 0
  const roll = () => { n++; const value = Math.sin(seed * 9176.3 + top * 3.7 + n * 78.233) * 43758.5453; return value - Math.floor(value) }
  // The longest side says which way everything stands.
  let long = 0, dir = [1, 0]
  ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length], size = Math.hypot(b[0] - a[0], b[1] - a[1]); if (size > long) { long = size; dir = [(b[0] - a[0]) / size, (b[1] - a[1]) / size] } })
  const [cx, cy] = [0, 1].map(k => ring.reduce((sum, point) => sum + point[k], 0) / ring.length), across = [-dir[1], dir[0]], at = (u, v) => [cx + dir[0] * u + across[0] * v, cy + dir[1] * u + across[1] * v]
  const us = ring.map(([x, y]) => (x - cx) * dir[0] + (y - cy) * dir[1]), vs = ring.map(([x, y]) => (x - cx) * across[0] + (y - cy) * across[1])
  const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)], taken = []
  const on = (x, y) => inside(ring, x, y) && !rings.slice(1).some(hole => inside(hole, x, y)) && !covered(x, y)
  /** Whether a piece fits with room around it. */
  const free = (u, v, i, j, room = .5) => {
    if (taken.some(([p, q, a, b]) => Math.abs(p - u) < a + i + room && Math.abs(q - v) < b + j + room)) return false
    for (const [s, t] of [[1, 1], [1, -1], [-1, -1], [-1, 1], [0, 1], [0, -1], [1, 0], [-1, 0]]) if (!on(...at(u + (i + room) * s, v + (j + room) * t))) return false
    const [x, y] = at(u, v)
    return !standing.some(([p, q, reach]) => Math.hypot(p - x, q - y) < reach + Math.hypot(i, j) * .8)
  }
  const face = (slot, points, normal, colour, uvs) => skin.face(slot, points, normal, uvs, colour)
  const box = (slot, u, v, i, j, z0, z1, colour, lid = colour) => {
    const c = [[u - i, v - j], [u + i, v - j], [u + i, v + j], [u - i, v + j]].map(([p, q]) => at(p, q))
    c.forEach((a, k) => {
      const b = c[(k + 1) % 4], wide = k % 2 ? 2 * j : 2 * i, way = k % 2 ? dir : across, turn = k % 3 ? 1 : -1
      face(slot, [[...a, z0], [...b, z0], [...b, z1], [...a, z1]], [way[0] * turn, way[1] * turn, 0], colour, [[0, 0], [wide, 0], [wide, z1 - z0], [0, z1 - z0]])
    })
    face(slot, c.map(point => [...point, z1]), [0, 0, 1], lid, [[0, 0], [2 * i, 0], [2 * i, 2 * j], [0, 2 * j]])
  }
  const drum = (slot, u, v, radius, z0, z1, colour, lid, sides = 10) => {
    if (level < 2) sides = Math.min(sides, 6)
    const rim = Array.from({ length: sides }, (_, k) => { const angle = k / sides * 2 * Math.PI; return [u + Math.cos(angle) * radius, v + Math.sin(angle) * radius, angle] })
    if (z1 - z0 > .02) rim.forEach(([p, q, angle], k) => {
      const [r, s] = rim[(k + 1) % sides], half = angle + Math.PI / sides, [a, b] = [at(p, q), at(r, s)]
      face(slot, [[...a, z0], [...b, z0], [...b, z1], [...a, z1]], [dir[0] * Math.cos(half) + across[0] * Math.sin(half), dir[1] * Math.cos(half) + across[1] * Math.sin(half), 0], colour, [[0, 0], [.5, 0], [.5, z1 - z0], [0, z1 - z0]])
    })
    face(slot, rim.map(([p, q]) => [...at(p, q), z1]), [0, 0, 1], lid, rim.map(([p, q]) => [p, q]))
  }
  const take = (u, v, i, j) => taken.push([u, v, i, j])

  // A cooling unit on its curb, with a dark fan on top and slats at one end.
  const unit = (u, v, i, j, tallness) => {
    take(u, v, i, j)
    if (!level) return box('Metal', u, v, i, j, top, top + tallness + .3, STEEL)
    const colour = [PALE, STEEL, [178, 176, 164]][Math.floor(roll() * 3)]
    if (level > 1) box('Concrete', u, v, i - .1, j - .1, top, top + .3, [120, 118, 112])
    box('Metal', u, v, i, j, top + .3, top + .3 + tallness, colour)
    const fans = Math.max(1, Math.round(i / j)), size = Math.min(i / fans, j) * .72
    for (let k = 0; k < fans; k++) drum('Metal', u - i + (k + .5) * 2 * i / fans, v, size, top + .3 + tallness + (level > 1 ? 0 : .02), top + .3 + tallness + (level > 1 ? .12 : .03), DARK, DARK)
    if (level > 1) for (let k = 0; k < 5; k++) box('Trim', u, v - j - .015, i * .82, .015, top + .5 + k * (tallness - .45) / 5, top + .5 + (k + .55) * (tallness - .45) / 5, [80, 82, 84])
  }
  /** Units in a row, and the duct that joins them. */
  const row = (count, i, j, tallness) => {
    for (let go = 0; go < 14; go++) {
      const along = count * (2 * i + 1.1) - 1.1, u = u0 + along / 2 + 1 + roll() * Math.max(0, u1 - u0 - along - 2), v = v0 + j + 1.4 + roll() * Math.max(0, v1 - v0 - 2 * j - 2.8)
      if (!free(u, v, along / 2, j, .8)) continue
      for (let k = 0; k < count; k++) unit(u - along / 2 + i + k * (2 * i + 1.1), v, i, j, tallness)
      for (const way of roll() < .5 ? [1, -1] : [-1, 1]) if (level && count > 1 && free(u, v + way * (j + 1.1), along / 2, .4, .1)) {
        const q = v + way * (j + 1.1)
        take(u, q, along / 2, .4)
        box('Metal', u, q, along / 2, .38, top + .45, top + 1.15, [186, 189, 188])
        for (let k = 0; k < count; k++) box('Metal', u - along / 2 + i + k * (2 * i + 1.1), v + way * (j + .38), .3, .4, top + .5, top + 1.05, [186, 189, 188])
        break
      }
      return true
    }
    if (count > 1) return row(count >> 1, i, j, tallness)
    return false
  }
  const place = (i, j, room, draw, tries = 10) => {
    for (let go = 0; go < tries; go++) {
      const u = u0 + i + roll() * Math.max(0, u1 - u0 - 2 * i), v = v0 + j + roll() * Math.max(0, v1 - v0 - 2 * j)
      if (!free(u, v, i, j, room)) continue
      take(u, v, i, j)
      draw(u, v)
      return true
    }
  }
  const dull = wall.map(value => value * .84)
  // The head of the stairs, with its door and a lid that stands over.
  const stairs = () => place(1.6, 2.3, .5, (u, v) => {
    const brick = old && wall[0] - wall[2] > 34
    box(brick ? 'Brick' : 'Stucco', u, v, 1.6, 2.3, top, top + 2.7, dull)
    box('Metal', u, v, 1.75, 2.45, top + 2.7, top + 2.84, [120, 122, 122])
    // From below one sees the lid's underside.
    if (level) face('Metal', [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([s, t]) => [...at(u + 1.75 * s, v + 2.45 * t), top + 2.7]), [0, 0, -1], [120, 122, 122], [[0, 0], [0, 4.9], [3.5, 4.9], [3.5, 0]])
    if (level) box('Door', u, v - 2.33, .48, .03, top + .12, top + 2.15, [92, 60, 48])
  })
  const chimney = () => place(.75, .4, .1, (u, v) => {
    const high = 1.3 + roll() * .9
    box('Brick', u, v, .75, .4, top, top + high, wall[0] - wall[2] > 30 ? dull : [142, 88, 70])
    if (level > 1) for (const way of [-.36, .36]) drum('RoofTile', u + way, v, .13, top + high, top + high + .35, [168, 98, 72], DARK, 8)
  })
  const skylight = () => place(1.1, 1.7, .4, (u, v) => {
    box('Metal', u, v, 1.1, 1.7, top, top + .45, [140, 142, 140])
    const ridge = [at(u, v - 1.6), at(u, v + 1.6)], low = way => [at(u + way, v - 1.6), at(u + way, v + 1.6)]
    for (const way of [-1, 1]) {
      const [a, b] = low(way), n = [dir[0] * way * .6, dir[1] * way * .6, .8]
      skin.face('Glass', [[...a, top + .45], [...b, top + .45], [...ridge[1], top + 1.1], [...ridge[0], top + 1.1]], n, [[-1.6, -.6], [1.6, -.6], [1.6, .6], [-1.6, .6]], [60, 128, 48], 3)
    }
  })
  // Louvres around the machines, as offices hide them.
  const screened = (i, j, tallness) => place(i, j, 1.6, (u, v) => {
    const colour = roll() < .5 ? [150, 153, 153] : dull
    for (const [p, q, a, b] of [[u, v - j, i, .08], [u, v + j, i, .08], [u - i, v, .08, j], [u + i, v, .08, j]]) {
      box('Metal', p, q, a, b, top, top + tallness, colour)
      if (level > 1) for (let z = .3; z < tallness - .1; z += .34) box('Metal', p, q, a + .05, b + .05, top + z, top + z + .1, colour.map(value => value * .8))
    }
    const count = Math.max(1, Math.floor((2 * i - 1) / 4.6))
    for (let k = 0; k < count; k++) {
      const p = u - i + (k + .5) * 2 * i / count, r = Math.min(i / count, j) * .62
      box('Metal', p, v, i / count * .82, Math.min(j * .75, 2.6), top, top + tallness * .74, PALE)
      drum('Metal', p, v, Math.min(r, 2), top + tallness * .74, top + tallness * .9, [150, 153, 153], DARK, 12)
    }
  })
  const deck = () => place(Math.min(5, (u1 - u0) * .28), Math.min(3.4, (v1 - v0) * .28), .7, (u, v) => {
    const i = Math.min(5, (u1 - u0) * .28), j = Math.min(3.4, (v1 - v0) * .28)
    box('Barn', u, v, i, j, top, top + .16, [158, 122, 88])
    for (const [p, q, a, b] of [[u, v + j - .35, i, .35], [u - i + .35, v, .35, j - .7]]) {
      box('Barn', p, q, a, b, top + .16, top + .72, [112, 84, 62])
      box('Soil', p, q, a - .08, b - .08, top + .7, top + 1.05, [74, 104, 48])
    }
    if (level > 1) for (let k = 0; k < 2; k++) {
      const p = u + (k - .4) * i * .8, q = v - j * .25
      drum('Barn', p, q, .5, top + .82, top + .88, [120, 92, 68], [150, 116, 84])
      box('Metal', p, q, .04, .04, top + .16, top + 2.4, DARK)
      drum('Trim', p, q, 1.25, top + 2.3, top + 2.36, WHITE, k ? [188, 72, 58] : [222, 214, 196], 8)
    }
  })
  // Sedum in patches, as new buildings have it.
  const green = () => place((u1 - u0) * .3, (v1 - v0) * .22, .8, (u, v) => {
    box('Soil', u, v, (u1 - u0) * .3, (v1 - v0) * .22, top, top + .18, [104, 124, 62])
  }, 6)
  const solar = () => {
    const i = Math.min((u1 - u0) * .32, 16), j = Math.min((v1 - v0) * .3, 10)
    return i > 3 && j > 1.6 && place(i, j, 1, (u, v) => {
      for (let q = v - j + .8; q < v + j - .6; q += 1.75) {
        const [a, b, c, d] = [at(u - i, q - .7), at(u + i, q - .7), at(u + i, q + .7), at(u - i, q + .7)], up = across[1] > 0 ? 1 : -1, [low, high] = up > 0 ? [.25, .65] : [.65, .25]
        skin.face('Tile', [[...a, top + low], [...b, top + low], [...c, top + high], [...d, top + high]], [-across[0] * .27 * up, -across[1] * .27 * up, .96], [[0, 0], [2 * i, 0], [2 * i, 1.4], [0, 1.4]], [30, 38, 58])
        if (level > 1) for (let p = -i; p <= i; p += 1.7) box('Metal', u + p, q, .025, .7, top + .1, top + .47, STEEL)
      }
    }, 6)
  }

  const homes = ['apartments', 'rowhouse'].includes(kind) || [0, 7, 8, 9, 10].includes(family)
  const choice = roll()
  if (kind === 'warehouse' || kind === 'pavilion' || !old && height < 14) {
    // Big flat sheds and shops: units in rows, small skylights in a grid, sometimes solar panels.
    if (choice < .22) solar()
    const rows = Math.min(6, 1 + Math.floor(area / 900))
    for (let k = 0; k < rows; k++) row(1 + Math.floor(roll() * 4), 1.5, .95, 1.25)
    if (choice > .6 && area > 700) for (let k = 0; k < Math.min(level ? 14 : 0, area / 200); k++) skylight()
  } else if (tall || height > 34 && !homes) {
    if (area > 500) screened(Math.min((u1 - u0) * .22, 9), Math.min((v1 - v0) * .16, 4.5), 3.2 + roll() * 1.6)
    row(2 + Math.floor(roll() * 3), 2.1, 1.35, 1.9)
    if (area > 900) row(3, 2.1, 1.35, 1.9)
    stairs()
    if (choice < .16) green()
    if (height > 130 && area > 500) place(.4, .4, 1, (u, v) => {
      const high = 9 + roll() * 16
      drum('Metal', u, v, .28, top, top + high * .6, [176, 178, 178], DARK, 6)
      drum('Metal', u, v, .12, top + high * .6, top + high, [190, 70, 56], DARK, 5)
    })
  } else {
    stairs()
    if (area > 700) stairs()
    if (choice < (homes ? .26 : .14)) deck()
    else if (choice > .9) green()
    else if (choice > .8) solar()
    if (homes && old) for (let k = 0; k < Math.min(4, 1 + area / 180); k++) chimney()
    row(1 + Math.floor(roll() * Math.min(5, 1 + area / 160)), homes ? .75 : 1.3, homes ? .5 : .85, homes ? .85 : 1.2)
    if (area > 420) row(2 + Math.floor(roll() * 3), 1.3, .85, 1.2)
    if (old && level && roll() < .55) for (let k = 0; k < 1 + area / 400; k++) skylight()
  }
  // Pipes, hatches and the like show only from close by.
  if (level > 1) for (let k = 0; k < Math.min(12, 2 + area / 70); k++) place(.12, .12, .15, (u, v) => {
    const high = .4 + roll() * .8
    drum('Metal', u, v, .07 + roll() * .08, top, top + high, STEEL, DARK, 6)
  }, 3)
}

/** The inner side of the parapet, or the sky would show through it from above. */
export function parapet(skin, rings, top, rim, inset, colour) {
  // Holes run the other way round, so the roof always lies to the left.
  for (const ring of rings) {
    const count = ring.length
    const normal = i => { const a = ring[(i + count) % count], b = ring[(i + 1) % count], size = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / size, (b[0] - a[0]) / size] }
    const inner = ring.map((p, i) => {
      const a = normal(i - 1), b = normal(i), x = a[0] + b[0], y = a[1] + b[1], along = Math.max(.5, (x * b[0] + y * b[1]))
      return [p[0] + x / along * inset, p[1] + y / along * inset]
    })
    ring.forEach((_, i) => {
      const a = inner[i], b = inner[(i + 1) % count], long = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (long > .2) skin.face('Stucco', [[...a, top], [...b, top], [...b, rim], [...a, rim]], [...normal(i), 0], [[0, 0], [long, 0], [long, rim - top], [0, rim - top]], colour)
    })
  }
}
