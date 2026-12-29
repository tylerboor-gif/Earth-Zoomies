import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { randomFrom } from './masonry.js'

// Town houses of Halicarnassus. Each fills its plot from wall to wall, so that a row of them makes a street,
// and turns inwards to a paved court with a porch. Local metres: the street is at +z, the hill at -z.

export const PLOT = Object.freeze({ wide: 15.4, deep: 23 })
const W = PLOT.wide / 2, D = PLOT.deep / 2, STOREY = 3.2

/** near: every shutter and beam; far: walls, roofs and windows only. */
export function townHouse(seed) {
  const r = randomFrom(seed * 131 + 7), near = { wall: [], tile: [], trim: [], wood: [], pane: [] }, solids = []
  const box = (list, w, h, d, x, y, z, turn = 0, more = null) => { const g = new THREE.BoxGeometry(w, h, d); if (more) more(g); if (turn) g.rotateY(turn); g.translate(x, y + h / 2, z); list.push(g) }
  const far = { wall: [], tile: [], pane: [] }, both = (part, ...a) => { box(near[part], ...a); box(far[part], ...a) }

  /** A pitched roof over a wing. ridge 'x' or 'z'; one slope only when `lean` names the low side. */
  const roof = (x, z, w, d, y, ridge, lean = 0) => {
    const eave = .55, long = ridge === 'x' ? w : d, across = (ridge === 'x' ? d : w) + eave * 2, rise = across * (lean ? .24 : .20), v = []
    const put = (u, q, h) => (ridge === 'x' ? [x + u, y + h, z + q] : [x + q, y + h, z - u])
    const a = long / 2 + .04, b = across / 2, quad = (...p) => { for (const i of [0, 1, 2, 0, 2, 3]) v.push(...p[i]) }
    if (lean) {
      const lo = b * lean, hi = -b * lean, [l, m] = [[-a, a], [a, -a]][lean > 0 ? 0 : 1]
      quad(put(l, lo, 0), put(m, lo, 0), put(m, hi, rise), put(l, hi, rise)); quad(put(l, lo, -.25), put(m, lo, -.25), put(m, lo, 0), put(l, lo, 0)); quad(put(m, hi, -.25), put(l, hi, -.25), put(l, hi, rise), put(m, hi, rise))
    } else {
      quad(put(-a, b, 0), put(a, b, 0), put(a, 0, rise), put(-a, 0, rise)); quad(put(a, -b, 0), put(-a, -b, 0), put(-a, 0, rise), put(a, 0, rise))
      quad(put(-a, b, -.25), put(a, b, -.25), put(a, b, 0), put(-a, b, 0)); quad(put(a, -b, -.25), put(-a, -b, -.25), put(-a, -b, 0), put(a, -b, 0))
    }
    // the gable ends, as wide as the wall below
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); near.tile.push(g); far.tile.push(g.clone())
    const e = [], i = b - eave, top = rise * (lean ? 1 : (b - eave * .2) / b); for (const s of [-1, 1]) { const p = lean ? [put(s * long / 2, i * lean, -.1), put(s * long / 2, -i * lean, -.1), put(s * long / 2, -i * lean, rise * .93)] : [put(s * long / 2, i, -.1), put(s * long / 2, -i, -.1), put(s * long / 2, 0, top - .12)]; e.push(...p[0], ...p[1], ...p[2], ...p[0], ...p[2], ...p[1]) }
    const ends = new THREE.BufferGeometry(); ends.setAttribute('position', new THREE.Float32BufferAttribute(e, 3)); ends.computeVertexNormals(); near.wall.push(ends); far.wall.push(ends.clone())
    // a line of ridge tiles
    if (!lean) box(near.tile, ridge === 'x' ? long : .34, .2, ridge === 'x' ? .34 : long, x, y + rise - .06, z)
  }
  /** Low wall around a flat roof, with a coping. */
  const terrace = (x, z, w, d, y) => {
    for (const s of [-1, 1]) { both('wall', w, .95, .28, x, y, z + s * (d / 2 - .14)); both('wall', .28, .95, d - .56, x + s * (w / 2 - .14), y, z); box(near.trim, w + .1, .1, .42, x, y + .95, z + s * (d / 2 - .14)); box(near.trim, .42, .1, d - .3, x + s * (w / 2 - .14), y + .95, z) }
    // an awning on poles, or jars and a bench
    if (r() < .6) { const u = x + (r() - .5) * (w - 4), q = z + (r() - .5) * Math.max(0, d - 4.4); box(near.trim, 2.9, .07, 2.6, u, y + 2.15, q); for (const s of [-1, 1]) for (const e of [-1, 1]) box(near.wood, .09, 2.15, .09, u + s * 1.35, y, q + e * 1.2) }
  }
  let number = 0
  /** Openings along one wall: middle x, z, facing nx, nz, length, floor, how many metres apart. */
  const openings = (x, z, nx, nz, length, y, { every = 2.9, door = -1, tall = 1.45, share = .85, shutters = .6 } = {}) => {
    const n = Math.max(1, Math.floor((length - 1) / every)), turn = Math.atan2(nx, nz)
    for (let i = 0; i < n; i++) {
      const isDoor = i === door; if (!isDoor && r() > share) continue
      const u = ((i + .5) / n - .5) * (length - .8), px = x + nz * u, pz = z - nx * u, w = isDoor ? 1.35 : .8 + r() * .25, h = isDoor ? 2.45 : tall, foot = isDoor ? y : y + 1.05, id = (number++ * .618034 + seed * .37) % 1
      const pane = () => { const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv, cell = new Float32Array(uv.count * 4); for (let c = 0; c < uv.count; c++) cell.set([uv.getX(c) * 2 - 1, uv.getY(c) * 2 - 1, id, .7], c * 4); g.setAttribute('cell', new THREE.BufferAttribute(cell, 4)); g.rotateY(turn).translate(px + nx * .04, foot + h / 2, pz + nz * .04); return g }
      near.pane.push(pane()); far.pane.push(pane())
      box(near.trim, w + .56, .24, .24, px + nx * .1, foot + h, pz + nz * .1, turn)
      if (isDoor) { box(near.trim, w + .9, .22, .7, px + nx * .3, y - .06, pz + nz * .3, turn); for (const s of [-1, 1]) box(near.trim, .24, h, .2, px + nx * .08 + nz * s * (w / 2 + .12), y, pz + nz * .08 - nx * s * (w / 2 + .12), turn) }
      else { box(near.trim, w + .4, .13, .3, px + nx * .1, foot - .13, pz + nz * .1, turn); if (r() < shutters) for (const s of [-1, 1]) box(near.wood, .46, h, .07, px + nx * .08 + nz * s * (w / 2 + .24), foot, pz + nz * .08 - nx * s * (w / 2 + .24), turn) }
    }
  }
  const wing = (x, z, w, d, storeys, cover, ridge, lean) => {
    const h = storeys * STOREY + .3; both('wall', w, h + 2.6, d, x, -2.6, z); solids.push({ x, z, w, d, h: h + (cover === 'flat' ? .8 : 1.2) })
    if (cover === 'flat') terrace(x, z, w, d, h); else roof(x, z, w, d, h, ridge, lean)
    return h
  }
  // ---- the front along the street, one side towards the court, and often a taller house at the back
  const side = r() < .5 ? -1 : 1, front = 6 + r() * 1.4, tallFront = r() < .55 ? 2 : 1, back = 5.6 + r() * 1.2, tallBack = r() < .62 ? 2 : r() < .5 ? 3 : 1, sideW = 4.6 + r() * 1.2, flatFront = r() < .28, flatSide = r() < .5, mid = PLOT.deep - front - back
  const fz = D - front / 2, bz = -D + back / 2, sx = side * (W - sideW / 2), sz = -D + back + mid / 2, court = { x: -side * sideW / 2, z: sz, w: PLOT.wide - sideW, d: mid }
  wing(0, fz, PLOT.wide - .02, front, tallFront, flatFront ? 'flat' : 'tiles', 'x'); wing(0, bz, PLOT.wide - .02, back, tallBack, r() < .2 ? 'flat' : 'tiles', 'x'); wing(sx, sz, sideW, mid, 1, flatSide ? 'flat' : 'tiles', 'z', flatSide ? 0 : -side)
  // the court's outer wall
  both('wall', .4, 5.6, mid, -side * (W - .2), -2.6, sz); solids.push({ x: -side * (W - .2), z: sz, w: .5, d: mid, h: 3 }); box(near.tile, .7, .16, mid, -side * (W - .2), 3, sz)
  const n = Math.floor((PLOT.wide - 1) / 2.9)
  openings(0, D, 0, 1, PLOT.wide, 0, { door: Math.floor(r() * n), share: .55 }); if (tallFront > 1) openings(0, D, 0, 1, PLOT.wide, STOREY, { share: .9 })
  openings(court.x, D - front, 0, -1, court.w, 0, { door: 1, share: .8, shutters: .2 }); if (tallFront > 1) openings(court.x, D - front, 0, -1, court.w, STOREY, { shutters: .3 })
  for (let s = 1; s < tallBack; s++) openings(court.x, -D + back, 0, 1, court.w, s * STOREY, { shutters: .4 }); openings(0, -D, 0, -1, PLOT.wide, 0, { share: .4 }); if (tallBack > 1) openings(0, -D, 0, -1, PLOT.wide, STOREY, { share: .7 })
  openings(court.x, -D + back, 0, 1, court.w, 0, { door: 1, share: .9, shutters: .2 }); openings(sx - side * sideW / 2, sz, -side, 0, mid, 0, { door: 1, shutters: .2 })
  // a porch along the back of the court
  for (let i = 0, m = 4; i < m; i++) box(near.trim, .3, 2.7, .3, court.x + ((i + .5) / m - .5) * court.w, 0, -D + back + 2.1)
  box(near.wood, court.w, .26, .36, court.x, 2.7, -D + back + 2.1); { const g = new THREE.BoxGeometry(court.w, .14, 2.9).rotateX(.17).translate(court.x, 3.14, -D + back + 1.2); near.tile.push(g); far.tile.push(g.clone()) }
  // over the street: a wooden balcony, or an awning by the door
  if (tallFront > 1 && r() < .6) { const u = (r() - .5) * 6, w = 3.4 + r() * 2; box(near.wood, w, .16, 1.15, u, STOREY - .1, D + .56); box(near.wood, w, .09, .09, u, STOREY + .95, D + 1.08); for (let i = 0; i <= 6; i++) box(near.wood, .06, 1, .06, u + (i / 6 - .5) * (w - .1), STOREY, D + 1.08); for (const s of [-1, 1]) box(near.wood, .14, .14, 1.1, u + s * w * .36, STOREY - .3, D + .5) }
  // chimney, and a row of beam ends under the eaves
  box(near.wall, .7, 1.7, .7, side * 3.4, tallBack * STOREY + .9, bz - .8); box(near.tile, .95, .12, .95, side * 3.4, tallBack * STOREY + 2.6, bz - .8)
  if (!flatFront) for (let i = 0; i < 9; i++) box(near.wood, .14, .16, .5, (i - 4) * 1.75, tallFront * STOREY, D + .24)

  const merge = list => mergeGeometries(list.map(g => { const m = g.index ? g.toNonIndexed() : g; m.deleteAttribute('uv'); return m }))
  const done = parts => Object.fromEntries(Object.entries(parts).map(([key, list]) => [key, merge(list)]))
  return { solids, court, lampAt: [court.x, 2.4, -D + back + 1.8], near: done(near), far: done(far) }
}
