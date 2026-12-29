import { Solid } from './solid.js'
import { Walls } from './solids.js'
import { buildBanks } from './banks.js'
import { buildBridges } from './bridges.js'
import { buildLandmarks } from './landmarks.js'
import { buildBoat, buildRiverwalk } from './riverwalk.js'

/** Everything of a riverfront that the map and the elevation data do not know, as one mesh. */
export function buildFront(front) {
  const mesh = new Solid(), walls = new Walls()
  buildBanks(mesh, front, walls)
  buildBridges(mesh, front, walls)
  buildLandmarks(mesh, front, walls)
  buildRiverwalk(mesh, front, walls)
  const boats = [0, 1].map(kind => {
    const boat = new Solid()
    buildBoat(boat, kind)
    return boat.finish()
  })
  return { ...mesh.finish(), boats, cars: new Float32Array(mesh.cars), solids: { walls: walls.walls, cells: walls.cells } }
}
