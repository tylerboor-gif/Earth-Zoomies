// Which cars stand in a street, in which colours, and how much room they take up.
import { CARS } from './catalog.js'

export { CARS }
export const CAR = Object.fromEntries(CARS.map(({ name }, index) => [name, index]))
/** Numbers for each parked car: which one, metres east, north and up, heading, colour and how far the nose points up. */
export const CAR_STRIDE = 7
export const PAINTS = [[232, 232, 228], [28, 29, 32], [92, 95, 99], [168, 171, 174], [58, 61, 66], [196, 198, 198], [34, 48, 78], [120, 26, 26], [78, 92, 104], [214, 208, 192], [44, 62, 54], [138, 116, 92]]
const CAB = [244, 164, 6], BUS_PAINTS = [[52, 118, 128], [178, 62, 38], [214, 206, 184], [96, 128, 84]]
// How often each kind is seen.
const MIXES = {
  america: { suv: .23, sedan: .17, pickup: .14, minivan: .09, muscle: .09, wagon: .06, hatchback: .06, coupe: .05, offroad: .04, electric: .03, compact: .03, bus: .01 },
  other: { hatchback: .22, compact: .18, sedan: .14, wagon: .13, coupe: .10, suv: .10, minivan: .06, electric: .04, bus: .03 },
}

/** One number between 0 and 1 decides everything about a car. */
export function pickCar(style, luck, taxis = false) {
  const hue = luck * 991 % 1
  if (taxis && style.city === 'york' && hue < .15) return { kind: CAR.taxi, paint: CAB }
  let left = luck * 313 % 1
  const mix = Object.entries(MIXES[style.region] ?? MIXES.other), kind = CAR[(mix.find(([, share]) => (left -= share) < 0) ?? mix[0])[0]]
  const paints = kind === CAR.bus ? BUS_PAINTS : PAINTS
  return { kind, paint: paints[Math.floor((kind === CAR.bus ? hue : hue ** 1.35) * paints.length)] }
}

/** The body up to the hood, and the cabin on top of it: metres from the middle of the car, half the width and the height. */
const BOXES = CARS.map(({ long, wide, tops }) => {
  const slice = long / tops.length, hood = Math.max(...tops.slice(-4)), cabin = tops.map((top, i) => top > hood + .12 ? i : -1).filter(i => i >= 0)
  const boxes = [{ from: -long / 2, to: long / 2, half: wide / 2, high: hood }]
  if (cabin.length) boxes.push({ from: cabin[0] * slice - long / 2, to: (cabin.at(-1) + 1) * slice - long / 2, half: wide / 2 - .12, high: Math.max(...tops) })
  return boxes
})

/** What of a car is solid, as { middle, reach, across, low, high }. */
export function carSolids(kind, [x, y], [dx, dy], z) {
  return BOXES[kind].map(({ from, to, half, high }) => {
    const middle = (from + to) / 2
    return { middle: [x + dx * middle, y + dy * middle], reach: (to - from) / 2, across: half, low: z - .5, high: z + high }
  })
}

/** The numbers of one parked car. heightAt tells how the ground slopes under its wheels. */
export function parkedCar(kind, [x, y], [dx, dy], z, paint, heightAt) {
  const axle = CARS[kind].long * .3
  const pitch = heightAt ? Math.atan2(heightAt(x + dx * axle, y + dy * axle) - heightAt(x - dx * axle, y - dy * axle), axle * 2) : 0
  return [kind, x, y, z, Math.atan2(dy, dx), paint[0] * 65536 + paint[1] * 256 + paint[2], Math.max(-.24, Math.min(.24, pitch))]
}
