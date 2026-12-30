// Solid boxes a pilot can stand on, bump into and get pushed out of: upright, turned by yaw,
// with a flat top. Positions are local metres: +x east, +y up, +z south.

const inX = (o, x, z) => (x - o.x) * o.c - (z - o.z) * o.s
const inZ = (o, x, z) => (x - o.x) * o.s + (z - o.z) * o.c

export class Solids {
  /** later: called once, before the first question, to add solids that are slow to work out. */
  constructor({ cell = 32, later = null } = {}) { this.list = []; this.cell = cell; this.later = later; this.grid = null }

  add(x, z, halfX, halfZ, bottom, top, yaw = 0) { this.list.push({ x, z, halfX, halfZ, bottom, top, c: Math.cos(yaw), s: Math.sin(yaw) }) }

  /** A round column or tower. */
  drum(x, z, r, bottom, top) {
    this.add(x, z, r * .92, r * .4, bottom, top); this.add(x, z, r * .4, r * .92, bottom, top); this.add(x, z, r * .68, r * .68, bottom, top)
  }

  near(x, z) {
    const { cell } = this
    if (!this.grid) {
      this.later?.()
      this.grid = new Map()
      for (const o of this.list) {
        const ex = Math.abs(o.c) * o.halfX + Math.abs(o.s) * o.halfZ, ez = Math.abs(o.s) * o.halfX + Math.abs(o.c) * o.halfZ
        for (let i = Math.floor((o.x - ex - 1) / cell); i <= Math.floor((o.x + ex + 1) / cell); i++)
          for (let k = Math.floor((o.z - ez - 1) / cell); k <= Math.floor((o.z + ez + 1) / cell); k++) {
            const key = i * 4096 + k
            this.grid.has(key) ? this.grid.get(key).push(o) : this.grid.set(key, [o])
          }
      }
    }
    return this.grid.get(Math.floor(x / cell) * 4096 + Math.floor(z / cell)) ?? []
  }

  /** The highest top between floor and reach at a point, or floor itself. */
  top(x, z, floor, reach) {
    for (const o of this.near(x, z)) if (o.top > floor && o.top <= reach && Math.abs(inX(o, x, z)) <= o.halfX && Math.abs(inZ(o, x, z)) <= o.halfZ) floor = o.top
    return floor
  }

  /** The first wall met on the way from a to b, as the flight model wants it. */
  trace(a, b) {
    const { cell } = this, seen = new Set()
    const reach = Math.hypot(b.x - a.x, b.z - a.z), stops = Math.max(1, Math.ceil(reach / (cell * .5)))
    let hit
    for (let i = 0; i <= stops; i++) for (const o of this.near(a.x + (b.x - a.x) * i / stops, a.z + (b.z - a.z) * i / stops)) {
      if (seen.has(o)) continue
      seen.add(o)
      const ax = inX(o, a.x, a.z), az = inZ(o, a.x, a.z), dx = inX(o, b.x, b.z) - ax, dz = inZ(o, b.x, b.z) - az
      let enter = -Infinity, leave = Infinity, side = 0
      for (const [p, d, h, axis] of [[ax, dx, o.halfX, 1], [az, dz, o.halfZ, 2]]) {
        if (Math.abs(d) < 1e-9) { if (Math.abs(p) > h) leave = -Infinity; continue }
        const near = ((d > 0 ? -h : h) - p) / d, far = ((d > 0 ? h : -h) - p) / d
        if (near > enter) { enter = near; side = d > 0 ? -axis : axis }
        leave = Math.min(leave, far)
      }
      if (enter > leave || enter < -1e-6 || enter > 1 || (hit && hit.fraction <= enter)) continue
      const y = a.y + (b.y - a.y) * enter
      if (y >= o.top - .3 || y + 1.5 < o.bottom) continue
      const nx = Math.abs(side) === 1 ? Math.sign(side) : 0, nz = Math.abs(side) === 2 ? Math.sign(side) : 0
      hit = { fraction: Math.max(0, enter), normalEast: nx * o.c + nz * o.s, normalNorth: nx * o.s - nz * o.c }
    }
    return hit
  }

  /**
   * Where to put a pilot who is inside a solid: { x, y, z } and the wall's direction, or undefined when free.
   * floor(x, z, y) is the ground under them, terrain(x, z) the bare ground.
   */
  resolve({ x, y, z }, floor, terrain) {
    const holds = (o, px, pz) => Math.abs(inX(o, px, pz)) < o.halfX && Math.abs(inZ(o, px, pz)) < o.halfZ && y < o.top - .3 && y + 1.5 > o.bottom
    const inside = this.near(x, z).filter(o => holds(o, x, z))
    if (!inside.length) return undefined
    // Rising into a ceiling: stay just below it.
    const ceiling = Math.min(...inside.map(o => o.bottom))
    if (y + 1.5 - ceiling < 3 && ceiling - 1.6 > floor(x, z, y)) return { x, y: ceiling - 1.6, z }
    const ways = inside.flatMap(o => {
      const u = inX(o, x, z), v = inZ(o, x, z)
      return [[1, 0, o.halfX - u], [-1, 0, o.halfX + u], [0, 1, o.halfZ - v], [0, -1, o.halfZ + v]].map(([nx, nz, gap]) => {
        const wx = nx * o.c + nz * o.s, wz = -nx * o.s + nz * o.c, distance = gap + .45
        return { x: x + wx * distance, y, z: z + wz * distance, distance, normalEast: wx, normalNorth: -wz }
      })
    }).sort((a, b) => a.distance - b.distance)
    const way = ways.find(p => !this.near(p.x, p.z).some(o => holds(o, p.x, p.z)) && terrain(p.x, p.z) <= Math.max(0, y) + .4)
    if (way) return way
    return { x, y: Math.max(...inside.map(o => o.top)) + .2, z }
  }
}
