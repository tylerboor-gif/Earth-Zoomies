// The pools that src/facts/pools.js finds in the photograph, in their own shapes.
import { groundAt } from './paths.js'
import { Skin } from './skin.js'

// Metres. A round one stands on the lawn: how high its wall is, and that of a small one for children, how far under the rim the water. A dug one: its stone rim, and how far that lies over the lawn and the water under it.
const WALL = 1.25, CHILD = .7, GAP = .13, RIM = .13, STONE = .38, OVER = .1, DEEP = .05, FOOT = .45
const SHELLS = [[206, 212, 216], [188, 199, 210], [214, 207, 192], [150, 160, 170]], STONES = [[206, 199, 185], [186, 182, 176], [196, 178, 160]]
// What the material of water reads: hardly a wave, and a pool.
const WATER = [26, 255, 0]

/** pools: [{ u, v, round, ring }] across and down the tile, see findPools(). grid: its ground, as in drape(). */
export function poolsOf(pools, grid, size, wide, deep) {
  const skin = new Skin(4096), heightAt = groundAt(grid, size, wide, deep)
  for (const { u, v, round, ring } of pools) {
    const x = (u - .5) * wide, y = (.5 - v) * deep, many = ring.length, luck = Math.abs(Math.sin(x * 12.9 + y * 78.2) * 437.5) % 1
    const way = k => { const angle = k / many * 2 * Math.PI; return [Math.cos(angle), Math.sin(angle)] }
    const at = (k, more) => { const [c, s] = way(k % many), far = ring[k % many] + more; return [x + c * far, y + s * far] }
    const ground = Array.from({ length: many }, (_, k) => heightAt(...at(k, STONE))), high = Math.max(heightAt(x, y), ...ground), low = Math.min(...ground) - FOOT
    const top = high + (round ? ring[0] < 2.2 ? CHILD : WALL : OVER), level = top - (round ? GAP : DEEP), colour = round ? SHELLS[Math.floor(luck * SHELLS.length)] : STONES[Math.floor(luck * STONES.length)], [inner, outer] = round ? [-RIM / 2, RIM / 2] : [0, STONE]
    const flat = points => points.map(([p, q]) => [p, q])
    for (let k = 0; k < many; k++) {
      const turn = (k + .5) / many * 2 * Math.PI, n = [Math.cos(turn), Math.sin(turn), 0], put = (k, more, z) => [...at(k, more), z], around = [0, 1].map(i => (k + i) / many * Math.PI * 2 * ring[k])
      const upright = (slot, more, from, to, out, paint) => skin.face(slot, [put(k, more, from), put(k + 1, more, from), put(k + 1, more, to), put(k, more, to)], n.map(value => value * out), [[around[0], from - low], [around[1], from - low], [around[1], to - low], [around[0], to - low]], paint)
      const water = [[x, y, level], put(k, 0, level), put(k + 1, 0, level)], rim = [put(k, inner, top), put(k, outer, top), put(k + 1, outer, top), put(k + 1, inner, top)]
      skin.face('Water', water, [0, 0, 1], flat(water), WATER, 255)
      skin.face(round ? 'Trim' : 'Concrete', rim, [0, 0, 1], flat(rim), round ? [232, 232, 228] : colour)
      upright(round ? 'Trim' : 'Concrete', inner, level, top, -1, round ? [120, 170, 190] : colour)
      upright(round ? 'Metal' : 'Concrete', round ? 0 : outer, low, top, 1, colour)
      if (!round) continue
      upright('Trim', outer, top - .07, top, 1, [232, 232, 228])
      // Every second edge has a post.
      if (k % 2) continue
      const [c, s] = way(k), side = [-s * .05, c * .05], far = ring[k] + .05, foot = [-1, 1].map(i => [x + c * far + side[0] * i, y + s * far + side[1] * i])
      skin.face('Trim', [[...foot[0], low], [...foot[1], low], [...foot[1], top], [...foot[0], top]], [c, s, 0], [[0, 0], [.1, 0], [.1, top - low], [0, top - low]], [232, 232, 228])
    }
  }
  return skin.finish()
}

/** The photographed water around a pool's own, which would lie on the lawn like a puddle, takes the colour of what comes after it. Pixels are blue, green, red. */
export function dryRims({ size, pixels }, pools, wide) {
  const metre = size / wide, wet = at => pixels[at] > pixels[at + 2] * 1.06 && pixels[at + 1] > pixels[at + 2] * 1.02
  for (const { u, v, ring } of pools) {
    const x = u * size, y = v * size, far = Math.ceil((Math.max(...ring) + 2.5) * metre), changes = []
    for (let j = Math.max(0, Math.floor(y) - far); j <= Math.min(size - 1, Math.floor(y) + far); j++) for (let i = Math.max(0, Math.floor(x) - far); i <= Math.min(size - 1, Math.floor(x) + far); i++) {
      const dx = i + .5 - x, dy = j + .5 - y, away = Math.hypot(dx, dy), at = (j * size + i) * 4
      if (!wet(at) || away < (ring[Math.round((Math.atan2(-dy, dx) / (2 * Math.PI) + 1) * ring.length) % ring.length] - .5) * metre) continue
      for (let more = 1; more < 4 * metre; more++) {
        const p = Math.floor(x + dx * (1 + more / away)), q = Math.floor(y + dy * (1 + more / away)), dry = (q * size + p) * 4
        if (p < 0 || q < 0 || p >= size || q >= size) break
        if (!wet(dry)) { changes.push(at, pixels[dry], pixels[dry + 1], pixels[dry + 2]); break }
      }
    }
    for (let k = 0; k < changes.length; k += 4) for (let c = 0; c < 3; c++) pixels[changes[k] + c] = changes[k + 1 + c]
  }
}
