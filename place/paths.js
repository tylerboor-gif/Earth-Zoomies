// Sidewalks as slabs of their own, along the lines that place/yards.js finds in the photograph.
import { Skin } from './skin.js'

// Metres. A slab is as long as the ones that src/city/street-shaders.js draws, and a walk lies a little over the drives that it crosses.
const HALF = .72, STEP = 1.2, LIFT = .135, DRIVE = .105, CALM = 7, GAP = 5

/** A line without the steps of the pixels it was found in, with a point every STEP. */
function smoothed(points, whole = false) {
  const calm = points.map((_, i) => {
    const reach = Math.min(CALM, i, points.length - 1 - i), some = points.slice(i - reach, i + reach + 1)
    return [0, 1].map(k => some.reduce((sum, point) => sum + point[k], 0) / some.length)
  })
  const line = [calm[0]]
  let left = STEP
  for (let i = 1; i < calm.length; i++) {
    let [x, y] = calm[i - 1]
    const [u, v] = calm[i]
    let long = Math.hypot(u - x, v - y)
    while (long >= left) {
      x += (u - x) * left / long
      y += (v - y) * left / long
      line.push([x, y])
      long -= left
      left = STEP
    }
    left -= long
  }
  // Drives and patios are as long as they are.
  if (whole && left < STEP - .05) line.push(calm.at(-1))
  return line
}

/** Walks that end where another begins, such as at the seam of two parts of the photograph, become one. */
function joined(lines) {
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), left = lines.map(line => line.slice()), done = []
  while (left.length) {
    let line = left.pop()
    for (let again = true; again;) {
      again = false
      for (let i = 0; i < left.length; i++) {
        const other = left[i], ways = [[line, other], [other, line], [line, other.slice().reverse()], [line.slice().reverse(), other]]
        const fit = ways.find(([a, b]) => {
          const p = a.at(-1), q = b[0], gap = far(p, q)
          if (gap > GAP) return false
          // It has to go on the same way.
          const s = a.at(-Math.min(6, a.length)), t = b[Math.min(5, b.length - 1)], one = far(s, p) || 1, two = far(q, t) || 1
          return ((p[0] - s[0]) * (t[0] - q[0]) + (p[1] - s[1]) * (t[1] - q[1])) / one / two > .8
        })
        if (!fit) continue
        line = [...fit[0], ...fit[1]]
        left.splice(i, 1)
        again = true
        break
      }
    }
    done.push(line)
  }
  return done
}

/** The height of the ground as it is drawn: heights on a grid as in tiles.js, and metres from the middle of the tile. */
export const groundAt = (grid, size, wide, deep) => (x, y) => {
  const cells = size - 2, u = Math.max(0, Math.min(size - 1.001, (x / wide + .5) * cells + .5)), v = Math.max(0, Math.min(size - 1.001, (.5 - y / deep) * cells + .5)), i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j
  const [nw, ne, sw, se] = [0, 1, size, size + 1].map(step => grid[j * size + i + step])
  // As the ground is folded, see waterOf().
  return fy > fx ? nw + (sw - nw) * fy + (se - sw) * fx : nw + (ne - nw) * fx + (se - ne) * fy
}

/** walks: { points, half, pale } with points across and down the tile from 0 to 1. grid: heights as in tiles.js. */
export function pathsOf(walks, grid, size, wide, deep) {
  const skin = new Skin(4096), heightAt = groundAt(grid, size, wide, deep)
  const inMetres = ({ points }) => points.map(([u, v]) => [(u - .5) * wide, (.5 - v) * deep])
  const all = [...joined(walks.filter(({ half }) => !half).map(inMetres)).map(line => ({ line: smoothed(line), half: HALF })), ...walks.filter(({ half }) => half).map(walk => ({ line: smoothed(inMetres(walk), true), half: walk.half, pale: walk.pale, grey: walk.grey }))]
  all.forEach(({ line, half, pale, grey = 92 }, index) => {
    // A drive is of concrete or of tarmac, as the photograph has it.
    const seed = index * .618 % 1, tarmac = pale === false, lift = pale === undefined ? LIFT : DRIVE
    if (line.length < 2) return
    const sides = line.map(([x, y], i) => {
      const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]], long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, p = -(b[1] - a[1]) / long * half, q = (b[0] - a[0]) / long * half
      return [1, -1].map(side => [x + p * side, y + q * side, heightAt(x + p * side, y + q * side) + lift])
    })
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [sides[i - 1], sides[i]]
      skin.face('Paving', [a[1], b[1], b[0], a[0]], [0, 0, 1], [[half, (i - 1) * STEP], [half, i * STEP], [-half, i * STEP], [-half, (i - 1) * STEP]], tarmac ? [grey, grey, grey] : pale ? [168, 164, 154] : [178, 174, 165], tarmac ? 32 : 36, [half > 1 && pale === undefined ? half / Math.round(half / .7) / 2 : half, seed])
    }
  })
  return skin.finish()
}
