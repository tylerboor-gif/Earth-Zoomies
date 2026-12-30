// The sums behind the thumb controls. Distances are in points of the screen.
export const STICK = 52 // how far the stick travels, in points
export const SPRINT = 1.3 // pushed this much further than that, he runs
export const LOOK = .0052 // radians for each point the thumb moves
export const TURN = 1.35, TILT = .85 // radians a second with the boost thumb at full stretch
const STRETCH = 74, SLACK = 9

export const clamp = (value, low = -1, high = 1) => Math.max(low, Math.min(high, value))

/** The stick as movement, from the thumb's distance to where it came down. run: pushed past the ring. */
export function stickInput(dx, dy) {
  const length = Math.hypot(dx, dy) / STICK
  if (length < .14) return { forward: 0, strafe: 0, run: false }
  const strength = Math.min(1, (length - .14) / .76)
  let strafe = dx / STICK / length, forward = -dy / STICK / length
  // Nobody pushes quite straight. Close to it counts as straight.
  if (Math.abs(strafe) < .2) [strafe, forward] = [0, Math.sign(forward)]
  else if (Math.abs(forward) < .2) [strafe, forward] = [Math.sign(strafe), 0]
  return { forward: forward * strength, strafe: strafe * strength, run: length > SPRINT }
}

/** How fast the boost thumb turns him: nothing near where it came down, then gently more and more. */
export function boostTurn(offset) {
  const pull = clamp((Math.abs(offset) - SLACK) / (STRETCH - SLACK), 0, 1)
  return Math.sign(offset) * pull ** 1.6
}

// Boosting multiplies his speed, so the ring shows doublings, not miles an hour.
export const charge = speed => clamp(Math.log(Math.max(speed, 1) / 40) / Math.log(2120 / 40), 0, 1)
