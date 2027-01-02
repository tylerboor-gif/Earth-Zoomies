/**
 * A drive of winter-drives.js in another measure. put: a point there. wallOf: how far out the front of its house lies there, which is a line along front.along.
 */
export const moved = ({ point, foot, traced, front, more, walk, ...drive }, put, wallOf) => ({
  ...drive, ...point && { point: put(point) },
  ...foot && { foot: put(foot) },
  ...traced && { traced: traced.map(put) },
  ...more && { more: more.map(one => ({ ...one, point: put(one.point) })) },
  ...walk && { walk: walk.map(put) },
  ...front && { front: { ...front, wall: wallOf(front) } },
})
