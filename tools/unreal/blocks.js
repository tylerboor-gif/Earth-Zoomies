// Laid stones for engines that can draw them properly: whole blocks with worn edges and broken corners, in real triangles.

const hash = (x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
function noise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let u = x - i, v = y - j, w = z - k; u *= u * (3 - 2 * u); v *= v * (3 - 2 * v); w *= w * (3 - 2 * w)
  let sum = 0; for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) sum += hash(i + a, j + b, k + c) * (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w)
  return sum
}

/** Cuts along one side: close together where the edge is worn, wider in the middle. */
function cuts(length, wear) {
  const half = length / 2, edge = [0, .35, .8, 1.5, 2.6].map(k => k * wear).filter(d => d < half * .7), inner = half - edge.at(-1), n = Math.min(9, Math.max(1, Math.round(inner * 2 / .17))), at = edge.map(d => d - half)
  for (let i = 1; i < n; i++) at.push(-inner + i * inner * 2 / n)
  return at.concat(edge.map(d => half - d).reverse())
}

/** Flat breaks across corners and edges, as planes: whatever sticks out past one is pushed back onto it. */
function breaks([w, h, d], amount, seed) {
  const list = []; let k = seed * 101; const r = () => hash(k++, 17, seed)
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
    const sides = Math.abs(x) + Math.abs(y) + Math.abs(z); if (sides < 2) continue
    const depth = sides === 3 ? r() ** 1.7 * 1.5 : r() ** 2.2 * .62; if (depth * amount < .025) continue
    const n = [x * (.35 + r()), y * (.35 + r()), z * (.35 + r())], l = Math.hypot(...n), m = n.map(v => v / l), corner = [x * w / 2, y * h / 2, z * d / 2]
    list.push([m, m[0] * corner[0] + m[1] * corner[1] + m[2] * corner[2] - Math.min(depth * amount, Math.min(w, h, d) * .75) * .62])
  }
  return list
}

/** One block of w x h x d metres around its middle. wear: metres that edges are rounded by; broken: how much is split off corners and edges, 0 to 1. */
export function sculptBlock([w, h, d], wear, seed, broken = 0) {
  const size = [w, h, d], most = Math.min(w, h, d) * .42, o = seed * 17.3, r = Math.min(wear, most / 2), lines = size.map(l => cuts(l, r)), position = [], index = [], where = new Map(), planes = broken ? breaks(size, broken, seed) : []
  const place = p => {
    const key = p.map(v => Math.round(v * 5e3)).join(); let at = where.get(key); if (at !== undefined) return at
    const n = noise(p[0] * 2.3 + o, p[1] * 2.3, p[2] * 2.3 + o), big = noise(p[0] * 1.3 - o, p[1] * 1.3 + o, p[2] * 1.3), fine = noise(p[0] * 9 + o, p[1] * 9, p[2] * 9)
    const R = Math.min(most, r * (.35 + 1.1 * n + .7 * fine) + Math.max(0, big - .62) * r * 13), inner = p.map((v, i) => Math.max(-size[i] / 2 + R, Math.min(size[i] / 2 - R, v))), away = p.map((v, i) => v - inner[i]), l = Math.hypot(...away) || 1
    const dent = -r * (.55 * Math.abs(noise(p[0] * 1.9, p[1] * 1.9 + o, p[2] * 1.9) - .5) + .35 * noise(p[0] * 5, p[1] * 5 - o, p[2] * 5) + .25 * fine)
    const q = inner.map((v, i) => v + away[i] / l * (R + dent - broken * .10 * Math.max(0, noise(p[0] * 1.6 + o, p[1] * 1.6 + o, p[2] * 1.6) - .35)))
    for (const [m, c] of planes) { const over = q[0] * m[0] + q[1] * m[1] + q[2] * m[2] - c - (noise(q[0] * 3 + o, q[1] * 3, q[2] * 3 - o) - .5) * .07; if (over > 0) for (let i = 0; i < 3; i++) q[i] -= m[i] * over }
    at = position.length / 3; position.push(...q); where.set(key, at); return at
  }
  for (let axis = 0; axis < 3; axis++) for (const side of [-1, 1]) {
    const u = (axis + 1) % 3, v = (axis + 2) % 3, corner = (a, b) => { const p = [0, 0, 0]; p[axis] = side * size[axis] / 2; p[u] = lines[u][a]; p[v] = lines[v][b]; return place(p) }
    for (let a = 0; a < lines[u].length - 1; a++) for (let b = 0; b < lines[v].length - 1; b++) {
      const q = [corner(a, b), corner(a + 1, b), corner(a + 1, b + 1), corner(a, b + 1)]; if (side < 0) q.reverse()
      if ((a + b) % 2) index.push(q[0], q[1], q[2], q[0], q[2], q[3]); else index.push(q[0], q[1], q[3], q[1], q[2], q[3])
    }
  }
  return { position: new Float32Array(position), index: new Uint32Array(index) }
}

/** Sorts sizes into at most k kinds that look alike: [{ size, members }]. */
export function kindsOf(sizes, k) {
  const logs = sizes.map(s => s.map(v => Math.log(v))), n = Math.min(k, sizes.length); let centres = [logs[0]]
  const far = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 * .5, best = logs.map(l => far(l, centres[0]))
  while (centres.length < n) { let at = 0; best.forEach((b, i) => { if (b > best[at]) at = i }); if (best[at] < 1e-4) break; centres.push(logs[at]); logs.forEach((l, i) => { best[i] = Math.min(best[i], far(l, logs[at])) }) }
  let of = []
  for (let round = 0; round < 12; round++) {
    of = logs.map(l => { let at = 0, low = Infinity; centres.forEach((c, i) => { const q = far(l, c); if (q < low) { low = q; at = i } }); return at })
    centres = centres.map((c, i) => { const mine = logs.filter((_, j) => of[j] === i); return mine.length ? c.map((_, a) => mine.reduce((s, l) => s + l[a], 0) / mine.length) : c })
  }
  return centres.map((c, i) => ({ size: c.map(Math.exp), members: of.flatMap((q, j) => q === i ? [j] : []) })).filter(c => c.members.length)
}
