// Real hills around a wonder, baked by tools/wonders/bake_land.py: a net of heights, a photo of the
// ground with its sunlight taken out, and a picture of how the ground leans and what the light reaches.

/** Height of the land at a point, smooth between the net's knots. Runs without a page. */
export function landHeight(land) {
  const { x: x0, z: z0, step, across, down } = land
  const bytes = Uint8Array.from(atob(land.heights), c => c.charCodeAt(0)), steps = new Int16Array(bytes.buffer), knots = new Float32Array(across * down)
  for (let k = 0; k < down; k++) for (let i = 0, y = 0; i < across; i++) knots[k * across + i] = (y += steps[k * across + i]) / 10
  const knot = (i, k) => knots[Math.max(0, Math.min(down - 1, k)) * across + Math.max(0, Math.min(across - 1, i))]
  const curve = (a, b, c, d, t) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
  return (x, z) => {
    const u = Math.max(0, Math.min(across - 1.001, (x - x0) / step)), v = Math.max(0, Math.min(down - 1.001, (z - z0) / step)), i = Math.floor(u), k = Math.floor(v), s = u - i, t = v - k
    const row = j => curve(knot(i - 1, k + j), knot(i, k + j), knot(i + 1, k + j), knot(i + 2, k + j), s)
    return curve(row(-1), row(0), row(1), row(2), t)
  }
}
