// What stands in many copies in streets and yards: parked cars, poles, mailboxes, bins. Built once each, and drawn wherever a tile says.
import { CARS } from '../src/cars/catalog.js'
import { PAINTED, PROPS } from '../src/city/props.js'
import { Mesh } from '../src/city/tile.js'
import { load } from './load.js'
import { addMesh } from './pack.js'
import { corner } from './record.js'
import { SLOTS } from './skin.js'

const CORNER_BYTES = 20
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const minus = (a, b) => a.map((value, k) => value - b[k])

/** A mesh from its corners, each { p, n, uv, colour }, and triangles by slot. Turns those round that face away from their corners. */
function whole(corners, bySlot) {
  const made = { position: new Float32Array(corners.length * 3), uv: new Float32Array(corners.length * 2), normal: new Float32Array(corners.length * 3), colour: new Uint8Array(corners.length * 4), sections: [] }, indices = []
  corners.forEach(({ p, n, uv, colour }, i) => {
    made.position.set(p, i * 3)
    made.normal.set(n, i * 3)
    made.uv.set(uv, i * 2)
    made.colour.set(colour, i * 4)
  })
  for (const [slot, list] of bySlot) {
    const first = indices.length
    for (let i = 0; i < list.length; i += 3) {
      const [a, b, c] = [list[i], list[i + 1], list[i + 2]], facing = cross(minus(corners[b].p, corners[a].p), minus(corners[c].p, corners[a].p)), n = corners[a].n.map(value => Math.round(value * 127))
      if (facing[0] * n[0] + facing[1] * n[1] + facing[2] * n[2] < 0) indices.push(a, c, b)
      else indices.push(a, b, c)
    }
    if (indices.length > first) made.sections.push({ slot: SLOTS.indexOf(slot), first, count: indices.length - first })
  }
  return { ...made, indices: new Uint32Array(indices) }
}

/** Fourth number of the colour: 0 where the copy's own paint goes. */
function propOf(build) {
  const mesh = new Mesh(1024)
  mesh.anchor = [32768, 32768]
  build(mesh)
  const corners = Array.from({ length: mesh.count }, (_, i) => {
    const { p, n, colour } = corner(mesh, i), painted = colour.every((value, k) => value === PAINTED[k])
    return { p, n, uv: [p[0] + p[1], p[2]], colour: painted ? [255, 255, 255, 0] : [...colour, 255] }
  })
  return whole(corners, [['Enamel', [...mesh.coarse, ...mesh.fine, ...mesh.detailed]]])
}

/**
 * One size of a car. Its paint is a plain colour, and the fourth number says how much of the copy's paint lies on top. Close up the parts
 * with pictures are slots of their own, and red says how open they lie.
 */
function carOf(view, { at, corners: count, indices: total, wide }, fine) {
  const lists = new Map(['CarPaint', 'CarSkin', 'CarPanel', 'CarGlass'].map(name => [name, []])), parts = []
  const corners = Array.from({ length: count }, (_, i) => {
    const o = at + i * CORNER_BYTES, part = view.getUint8(o + 6), open = view.getUint8(o + 7), bend = [view.getInt16(o + 8, true) / 32767, view.getInt16(o + 10, true) / 32767]
    const n = [...bend, 1 - Math.abs(bend[0]) - Math.abs(bend[1])], fold = Math.max(-n[2], 0)
    n[0] += n[0] >= 0 ? -fold : fold
    n[1] += n[1] >= 0 ? -fold : fold
    const size = Math.hypot(...n) || 1, tone = [16, 17, 18, 19].map(k => view.getUint8(o + k))
    parts.push(part)
    const colour = part === 2 ? [30, 33, 34, 0] : part === 0 ? [0, 0, 0, 255] : fine ? [open, 0, 0, 255] : part === 1 ? [...tone.slice(0, 3), 0] : tone
    return { p: [0, 2, 4].map(k => view.getInt16(o + k, true) * 1e-4), n: n.map(value => value / size), uv: [view.getUint16(o + 12, true) / 65535, view.getUint16(o + 14, true) / 65535], colour }
  })
  const start = at + count * CORNER_BYTES
  for (let i = 0; i < total; i += 3) {
    const three = [0, 1, 2].map(k => wide ? view.getUint32(start + (i + k) * 4, true) : view.getUint16(start + (i + k) * 2, true)), part = parts[three[0]]
    lists.get(!fine && part !== 2 ? 'CarPaint' : ['CarPaint', 'CarSkin', 'CarGlass', '', 'CarPanel'][part]).push(...three)
  }
  if (!fine) {
    // Panes are too small from there to look through.
    lists.get('CarPaint').push(...lists.get('CarGlass'))
    lists.get('CarGlass').length = 0
  }
  return whole(corners, lists)
}

/**
 * PMDL: a kind of PROPS and its form. CMDL: a kind of CARS and its form, 0 the finest. REAC: for each kind of prop up to how many metres the
 * first form is drawn, and the second. CBOX: what of a car is solid, five numbers each: kind, from tail, to nose, half its width, height.
 */
export async function packThings(packer) {
  const bytes = await load('game://cars.bin').then(response => response.arrayBuffer()), view = new DataView(bytes), sizeOf = view.getUint32(0, true)
  const places = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, sizeOf)))
  PROPS.forEach(({ build }, kind) => build.forEach((one, form) => addMesh(packer, 'PMDL', [kind, form], propOf(one))))
  packer.add('REAC', new Float32Array(PROPS.flatMap(({ near, far }) => [near, far])))
  const boxes = []
  CARS.forEach(({ name, long, wide, tops, sizes }, kind) => {
    sizes.forEach((size, form) => {
      const file = new DataView(bytes, places[form < 2 ? name : 'far'])
      addMesh(packer, 'CMDL', [kind, form], carOf(file, size, form < 2))
    })
    // The body up to the hood, and the cabin on top, as carSolids() has them.
    const slice = long / tops.length, hood = Math.max(...tops.slice(-4)), cabin = tops.map((top, i) => top > hood + .12 ? i : -1).filter(i => i >= 0)
    boxes.push(kind, -long / 2, long / 2, wide / 2, hood)
    if (cabin.length) boxes.push(kind, cabin[0] * slice - long / 2, (cabin.at(-1) + 1) * slice - long / 2, wide / 2 - .12, Math.max(...tops))
  })
  packer.add('CBOX', new Float32Array(boxes))
}
