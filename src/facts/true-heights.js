// The map's heights of American homes are mostly read from photographs by a machine. Beside laser scans of 14 suburbs in 12 states they told nearly nothing: a home
// of two floors, 7.5 m high, has 4.3 to 6 m there, and one in thirty homes of one floor has more than 9. Near Tampa all are 6 m too high.
// The national list counts the floors, and there the scans agree with it.

/** How high the ridge of a home is, by its floors. */
export const heightOf = floors => floors * 2.9 + 2
// A map's height that fits so many floors stays. Homes that share their walls often have a flat roof, and in old cities somebody measured them.
const fits = (height, floors, touching) => touching ? height > floors * 2.5 && height < floors * 3.6 + 4 : height > floors * 2.75 + 1.3 && height < floors * 2.75 + 4.6
// Metres by which the middle home has to be off before everything on the map is, and of how many homes.
const OFF = 3, MANY = 20
// What is on no list and stands among homes: square metres up to which it is a garage or a shed, and how high that may be. And the same for the rest.
const SMALL = 130, LOW = 5.8, LARGE = 420, HIGH = 9
// So many homes within so many metres.
const AMONG = 5, NEAR = 90

/** Puts right the heights of whole, a list of buildings with what takeList() gave them. near(x, y, reach): those around a spot. storeys: how many floors a home has for sure. */
export function trueHeights(whole, near) {
  const homes = whole.filter(({ listed, facts, hasParts, area }) => listed && facts.home && facts.floors && !hasParts && area < 800), floorsOf = ({ floors, facts }) => Math.max(1, Math.round(floors ?? facts.floors))
  const offs = homes.filter(({ height }) => height).map(one => one.height - heightOf(floorsOf(one))).sort((a, b) => a - b), off = offs.length >= MANY ? offs[offs.length >> 1] : 0
  if (off > OFF) for (const one of whole) if (one.height && !one.hasParts) one.height = Math.max(one.height - off, 2.6)
  const sure = new Set(homes)
  for (const one of homes) {
    const floors = floorsOf(one)
    if (!one.touching) one.storeys = floors
    if (!(one.height && fits(one.height, floors, one.touching))) one.height = one.touching ? floors * 3.1 + 1 : heightOf(floors)
  }
  for (const one of whole) {
    if (sure.has(one) || one.listed || one.floors || one.touching || one.hasParts || one.area > LARGE || !(one.height > (one.area < SMALL ? LOW : HIGH))) continue
    const [x, y] = one.centre
    if (near(x, y, NEAR).filter(other => sure.has(other) && Math.hypot(other.centre[0] - x, other.centre[1] - y) < NEAR).length >= AMONG) one.height = undefined
  }
}
