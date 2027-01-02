// Twin homes and rows of town houses: under one roof every home has its own garage, and its own front door beside it.
import { wallOfDrive } from '../yards/driveways.js'

// Metres: a front door with its frame, the least it needs, and between two garages.
const DOOR = 2.2, LEAST = 1.5, APART = .3

/**
 * Where garages stand along the walls: a Map from the index of a wall to [{ from, to }] in metres along it, in order.
 * ring: corners in metres. drives: [{ point, width }], the surest first.
 */
export function garagesOf(ring, drives) {
  const walls = new Map()
  for (const drive of drives) {
    const wall = drive.beside ? undefined : wallOfDrive(ring, drive)
    if (!wall) continue
    const others = walls.get(wall.side) ?? []
    if (others.some(({ from, to }) => wall.from < to + APART && wall.to > from - APART)) continue
    walls.set(wall.side, [...others, { from: wall.from, to: wall.to }].sort((a, b) => a.from - b.from))
  }
  return walls
}

/** The whole wall as [[metres, flag]] from its start to its end: every garage has a door beside it, on the side with more room, and windows fill the rest. */
export function rowOfDoors(width, garages, { garage, door, window, blank }) {
  const gaps = Array.from({ length: garages.length + 1 }, (_, i) => ({ from: i ? garages[i - 1].to : 0, to: garages[i]?.from ?? width, left: 0, right: 0 }))
  const room = gap => gap.to - gap.from - gap.left - gap.right
  garages.forEach((_, i) => {
    const before = gaps[i], after = gaps[i + 1], gap = room(before) > room(after) + .01 ? before : after
    if (room(gap) >= LEAST) gap[gap === before ? 'right' : 'left'] = Math.min(DOOR, room(gap))
  })
  const bays = [], put = (size, flag) => { if (size > .01) bays.push([size, flag]) }
  gaps.forEach((gap, i) => {
    const rest = room(gap)
    put(gap.left, door)
    put(rest, rest < 1.7 ? blank : window)
    put(gap.right, door)
    if (garages[i]) put(garages[i].to - garages[i].from, garage)
  })
  return bays
}
