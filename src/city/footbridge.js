// The deck of a footbridge. Maps only say that a path is a bridge; the ground at its two ends says how high it is.

const CLEAR = 4.8, STEEP = .22

/**
 * How high the deck stands over the straight line between its ends.
 * length: metres, under: metres of ground over that line where a street passes below, or undefined when nothing does.
 * Over water or a ditch it is nearly flat. Over a street it climbs, but never steeper than a ramp one can walk.
 */
export function deckRise(length, under) {
  const camber = Math.min(.5, length * .012)
  return under === undefined ? camber : Math.max(camber, Math.min(CLEAR + under, length * STEEP / 3))
}

/** The share of its rise that the deck has after s of length metres: level at the top, and no step at the ends. */
export function deckShape(s, length) {
  const t = Math.max(0, Math.min(1, 2 * Math.min(s, length - s) / (length || 1)))
  return t * t * (3 - 2 * t)
}
