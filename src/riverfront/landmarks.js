import { marinaCity } from './marina-city.js'
import { CHICAGO } from './towers.js'

const BUILDERS = { chicago: [marinaCity, ...CHICAGO] }

/** Buildings that no footprint and height can describe. */
export function buildLandmarks(mesh, front, walls) {
  for (const build of BUILDERS[front.name] ?? []) build(mesh, front, walls)
}
