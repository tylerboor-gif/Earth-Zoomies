// Shapes for a riverfront: quads, boxes, beams and round things, each made of a real material.
// Corner: place 12 bytes, metres across the surface 8, normal and material 4, colour and openness 4, two settings, lamplight and a seed 4.
export const STRIDE = 32
export const CAST = 0, ASHLAR = 1, SLABS = 2, PAVERS = 3, ASPHALT = 4, STEEL = 5, TURF = 6, BOARDS = 7, GLASS = 8, LAMP = 9, LIMESTONE = 10, PAINT = 11, LEAVES = 12, RAILING = 13, SLATE = 14, BRICK = 15, FRONT = 16, BALUSTERS = 17
const BLOCK = 72

const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = a => {
  const size = Math.hypot(...a) || 1
  return a.map(value => value / size)
}

export class Solid {
  constructor() {
    this.room = 1 << 16
    this.count = 0
    this.floats = new Float32Array(this.room * STRIDE / 4)
    this.bytes = new Uint8Array(this.floats.buffer)
    this.far = []
    this.near = []
    this.indices = this.far
    // How much sky a surface sees, and how much lamplight falls on it.
    this.open = 1
    this.lit = 0
    this.settings = [0, 0]
    // Parked cars, drawn by src/cars.
    this.cars = []
  }

  /** What `build` adds is drawn only from nearby. */
  close(build) {
    const before = this.indices
    this.indices = this.near
    build()
    this.indices = before
  }

  /** Everything that `build` adds sees less sky, or has lamps over it. */
  under(open, lit, build) {
    const before = [this.open, this.lit]
    this.open = open
    this.lit = lit
    build()
    ;[this.open, this.lit] = before
  }

  corner(p, u, v, n, material, colour) {
    if (this.count === this.room) {
      this.room *= 2
      const floats = new Float32Array(this.room * STRIDE / 4)
      floats.set(this.floats)
      this.floats = floats
      this.bytes = new Uint8Array(floats.buffer)
    }
    const at = this.count * STRIDE / 4, { floats, bytes } = this, b = at * 4 + 20
    floats[at] = p[0]
    floats[at + 1] = p[1]
    floats[at + 2] = p[2]
    floats[at + 3] = u
    floats[at + 4] = v
    for (let i = 0; i < 3; i++) bytes[b + i] = Math.round(n[i] * 127) + 128
    bytes[b + 3] = material
    bytes[b + 4] = colour[0]
    bytes[b + 5] = colour[1]
    bytes[b + 6] = colour[2]
    bytes[b + 7] = Math.round(this.open * 255)
    bytes[b + 8] = this.settings[0]
    bytes[b + 9] = this.settings[1]
    bytes[b + 10] = Math.round(this.lit * 255)
    return this.count++
  }

  /** A flat shape. out: roughly the way it faces. Coordinates run level along it and up it unless given. */
  face(points, out, material, colour, coordinates) {
    let n = [0, 0, 0]
    for (let i = 2; i < points.length; i++) {
      const c = cross(minus(points[i - 1], points[0]), minus(points[i], points[0]))
      n = n.map((value, k) => value + c[k])
    }
    n = unit(n)
    if (dot(n, out) < 0) n = n.map(value => -value)
    const flat = Math.hypot(n[0], n[1]), along = flat > .3 ? [-n[1] / flat, n[0] / flat, 0] : [1, 0, 0], up = cross(n, along)
    const start = this.count
    points.forEach((p, i) => {
      const [u, v] = coordinates?.[i] ?? [dot(p, along), dot(p, up)]
      this.corner(p, u, v, n, material, colour)
    })
    for (let i = 2; i < points.length; i++) this.indices.push(start, start + i - 1, start + i)
    return start
  }

  /** An upright wall from a to b. low and high: one height, or one for each end. */
  wall(a, b, low, high, out, material, colour, from = 0, foot = 0) {
    const [lowA, lowB] = low.length ? low : [low, low], [highA, highB] = high.length ? high : [high, high], wide = Math.hypot(b[0] - a[0], b[1] - a[1])
    this.face([[a[0], a[1], lowA], [b[0], b[1], lowB], [b[0], b[1], highB], [a[0], a[1], highA]], [out[0], out[1], 0], material, colour,
      [[from, lowA - foot], [from + wide, lowB - foot], [from + wide, highB - foot], [from, highA - foot]])
  }

  /** An upright box around [x, y], `along` and `across` half as long and wide, facing dir. Its foot is open. */
  box([x, y], dir, along, across, low, high, material, colour, { cap = true, floor = false } = {}) {
    const [dx, dy] = dir, at = (i, j) => [x + dx * along * i - dy * across * j, y + dy * along * i + dx * across * j]
    const ring = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], out = [[dy, -dx], [dx, dy], [-dy, dx], [-dx, -dy]]
    ring.forEach((p, i) => this.wall(p, ring[(i + 1) % 4], low, high, out[i], material, colour))
    if (cap) this.face(ring.map(p => [...p, high]), [0, 0, 1], material, colour)
    if (floor) this.face(ring.map(p => [...p, low]), [0, 0, -1], material, colour)
  }

  /** A bar from a to b in space, `wide` across and `tall` upright. */
  beam(a, b, wide, tall, material, colour, ends = false) {
    const way = unit(minus(b, a)), side = Math.hypot(way[0], way[1]) > .02 ? unit([way[1], -way[0], 0]) : [1, 0, 0], up = cross(side, way), long = Math.hypot(...minus(b, a))
    const at = (p, i, j) => p.map((value, k) => value + side[k] * wide / 2 * i + up[k] * tall / 2 * j)
    for (const [i, j, k, l, out] of [[1, -1, 1, 1, side], [-1, 1, -1, -1, side.map(v => -v)], [1, 1, -1, 1, up], [-1, -1, 1, -1, up.map(v => -v)]]) {
      const deep = k === i ? tall : wide
      this.face([at(a, i, j), at(b, i, j), at(b, k, l), at(a, k, l)], out, material, colour, [[0, 0], [long, 0], [long, deep], [0, deep]])
    }
    if (ends) for (const [p, out] of [[a, way.map(v => -v)], [b, way]]) this.face([at(p, -1, -1), at(p, 1, -1), at(p, 1, 1), at(p, -1, 1)], out, material, colour)
  }

  /** Rings of [radius, height] around a spot, smooth all around. */
  turned([x, y], profile, sides, material, colour) {
    let round = 0
    for (let i = 1; i < profile.length; i++) {
      const [r0, z0] = profile[i - 1], [r1, z1] = profile[i], size = Math.hypot(r1 - r0, z1 - z0) || 1, lean = (r0 - r1) / size, out = (z1 - z0) / size
      const start = this.count, long = Math.max(r0, r1) * 2 * Math.PI
      for (let k = 0; k <= sides; k++) {
        const angle = k / sides * 2 * Math.PI, c = Math.cos(angle), s = Math.sin(angle), n = [c * out, s * out, lean]
        this.corner([x + c * r0, y + s * r0, z0], k / sides * long, round, n, material, colour)
        this.corner([x + c * r1, y + s * r1, z1], k / sides * long, round + size, n, material, colour)
      }
      for (let k = 0; k < sides; k++) this.indices.push(start + k * 2, start + k * 2 + 2, start + k * 2 + 3, start + k * 2, start + k * 2 + 3, start + k * 2 + 1)
      round += size
    }
  }

  /** Triangles sorted into blocks, first what is always drawn, then what is drawn from nearby. */
  finish() {
    const { floats } = this, size = STRIDE / 4, blocks = [], sorted = new Uint32Array(this.far.length + this.near.length)
    let start = 0, top = -Infinity
    for (const list of [this.far, this.near]) {
      const cells = new Map()
      for (let i = 0; i < list.length; i += 3) {
        const at = list[i] * size, key = `${Math.floor(floats[at] / BLOCK)}/${Math.floor(floats[at + 1] / BLOCK)}`
        if (!cells.has(key)) cells.set(key, [])
        cells.get(key).push(list[i], list[i + 1], list[i + 2])
      }
      for (const indices of cells.values()) {
        const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]
        for (const index of indices) for (let k = 0; k < 3; k++) {
          const value = floats[index * size + k]
          if (value < low[k]) low[k] = value
          if (value > high[k]) high[k] = value
        }
        blocks.push({ start, count: indices.length, near: list === this.near, low, high })
        sorted.set(indices, start)
        start += indices.length
        top = Math.max(top, high[2])
      }
    }
    return { vertices: floats.slice(0, this.count * size), indices: sorted, blocks, top }
  }
}
