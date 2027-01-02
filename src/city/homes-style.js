// When and in which style a home was built. Neighbours were mostly built together, so most homes
// follow their few streets, and the rest go their own way. Nothing here is random: a home never changes.
export const EUROPEAN = 0, RANCH = 1, COLONIAL = 2, SPLIT = 3, CRAFTSMAN = 4, MODERN = 5, BRITISH = 6, SPANISH = 7
export const HOMES = ['house', 'rowhouse', 'garage', 'shed']

const palette = text => text.split(' ').map(value => [0, 2, 4].map(at => parseInt(value.slice(at, at + 2), 16)))
// As whole walls look across a street, mortar and dust included: a single clean brick is redder.
const BRICK = palette('6f4f47 7c5b50 624640 85685d 8e7769 6f5952 99867a 76564e')
const SIDING = {
  [RANCH]: palette('e4e1d8 d8d2c1 c6c3b6 b4bbbc a3b2b6 a8af9b d3c9b2 c8bfae'),
  // Counted over 727 houses of Kentucky suburbs: nearly all white, light grey or between grey and beige.
  [COLONIAL]: palette('eceae3 e8e5db e6e2d6 dcd8ca d3cfc3 c9c4b6 c0bdb4 d8d1bd b2b5b2 a9b0b2 7b868e 969f92'),
  [SPLIT]: palette('dcd8cc cfc7b2 b8bcb8 a4adb0 c6bba4 9aa090 b0a594'),
  [CRAFTSMAN]: palette('8b9482 7a8886 9a8c78 6c7b87 8c7a68 c0b8a4 6a7264 85736a b4aea0'),
  [MODERN]: palette('e6e4de 4c4f52 8c8e8d c4c0b6 435059 e9e7e2 70695f'),
}
// London stock and northern red, sooty by now, and the colours of painted fronts.
const STOCK = palette('9c8260 8c7355 a08a6a 7c4f40 875848')
const PAINTED_FRONTS = palette('e4e0d6 d9d3c4 cfd6d8 e6d9c0')
const wrap = value => (value % 1 + 1) % 1

/** One number for each patch of a few streets. */
function patch(x, y, size) {
  const value = Math.sin(Math.floor(x / size) * 127.1 + Math.floor(y / size) * 311.7) * 43758.5453
  return value - Math.floor(value)
}

/** Shares of ranch, colonial, split level, craftsman and modern homes, by height and region. */
function shares(tall, lat, lon, southern) {
  if (lon < -114) return tall ? [0, .16, .14, .44, .26] : [.46, .04, 0, .36, .14]
  if (lon > -80.6 && lat > 38.5) return tall ? [0, .56, .18, .18, .08] : [.36, .42, 0, .16, .06]
  if (southern) return tall ? [0, .54, .08, .28, .10] : [.70, .08, 0, .17, .05]
  return tall ? [0, .42, .24, .24, .10] : [.60, .16, 0, .19, .05]
}

export function eraOf(building, style, [lat, lon]) {
  if (style === 'britain') return BRITISH
  if (style === 'southwest' || style === 'mediterranean') return SPANISH
  if (style === 'australia') return RANCH
  if (style !== 'america' && style !== 'south') return EUROPEAN
  // What is known of it, see facts/style.js.
  if (building.era) return building.era
  const { seed, centre, area, height } = building
  const own = wrap(seed * 131.7)
  // The north-eastern suburbs were built all alike, and every owner since has rebuilt a front.
  const alike = lon > -80.6 && lat > 38.5 ? .30 : .62
  const pick = own < alike ? patch(centre[0] + lat * 7000, centre[1] + lon * 7000, 240) : wrap(seed * 263.3)
  let sum = 0
  // Nobody puts a second floor on a home this long and calls it a colonial.
  const parts = shares(height > 7 && area < 330, lat, lon, style === 'south' || lat < 37.5)
  for (let era = 0; era < parts.length; era++) if (pick < (sum += parts[era])) return era + 1
  return RANCH
}

/** Refines what dress() chose for a home: its era, colours, front wall, roof and porch. */
export function styleHome(look, building, where) {
  const { kind, style, seed } = building
  const era = eraOf(building, style, where)
  const home = { ...look, era, usualPitch: look.pitch }
  const roll = by => wrap(seed * by)
  const choose = (list, by) => list[Math.floor(roll(by) * list.length)]
  const american = era >= RANCH && era <= MODERN && style !== 'australia'
  const southern = style === 'south' || american && where[0] < 37.5
  if (home.wall === 2 && style !== 'britain') home.colour = choose(BRICK, 911.3)
  if (kind === 'rowhouse' && era === BRITISH) {
    // One builder put up a whole street, in one brick and under one roof. Since then a few owners have painted theirs.
    const street = patch(building.centre[0] + where[0] * 7000, building.centre[1] + where[1] * 7000, 170), slate = wrap(street * 17.3) < .8
    const shade = value => Math.round(value * (.94 + .12 * roll(677.1)))
    home.roof = 21
    home.roofColour = (slate ? [92, 91, 92] : [112, 74, 60]).map(shade)
    const painted = roll(503.9) < .16
    home.wall = painted ? 3 : 2
    home.colour = painted ? choose(PAINTED_FRONTS, 911.3) : STOCK[Math.floor(street * STOCK.length)].map(shade)
    home.terraced = true
  }
  if (!american) return home
  const brick = roll(503.9)
  if (kind === 'house') {
    const all = { [RANCH]: southern ? .58 : .34, [COLONIAL]: southern ? .16 : .12, [SPLIT]: .08, [CRAFTSMAN]: .05, [MODERN]: .08 }[era]
    home.wall = brick < all ? 2 : 1
    // A brick face to the street and boards round the back is how many builders save.
    if (home.wall === 1 && (era === COLONIAL || era === RANCH || era === SPLIT && southern) && brick < all + (southern ? era === COLONIAL ? .46 : .30 : .18)) home.front = { wall: 2, colour: choose(BRICK, 911.3) }
    home.colour = home.wall === 2 ? choose(BRICK, 911.3) : choose(SIDING[era], 677.1)
    // Boards fill the gables of most brick homes.
    if (home.wall === 2 && roll(401.3) < .6) home.gable = { wall: 1, colour: choose(SIDING[RANCH], 677.1) }
    const hip = { [RANCH]: southern ? .5 : .34, [COLONIAL]: southern ? .34 : .14, [SPLIT]: .15, [CRAFTSMAN]: .08, [MODERN]: .2 }[era]
    home.shape = roll(57) < hip ? 'hip' : 'gable'
    home.pitch *= { [RANCH]: .74, [COLONIAL]: 1.22, [SPLIT]: .86, [CRAFTSMAN]: 1, [MODERN]: .80 }[era]
    home.eave = { [RANCH]: .60, [COLONIAL]: .30, [SPLIT]: .45, [CRAFTSMAN]: .75, [MODERN]: .55 }[era]
    home.porch = roll(97) < { [RANCH]: .4, [COLONIAL]: .55, [SPLIT]: .2, [CRAFTSMAN]: .95, [MODERN]: .6 }[era]
    home.chimney = roll(43) < { [RANCH]: .5, [COLONIAL]: southern ? .3 : .5, [SPLIT]: .4, [CRAFTSMAN]: .6, [MODERN]: .15 }[era]
    // Capes and bungalows have rooms under the roof.
    if (home.shape === 'gable' && (era === COLONIAL && building.height < 8 || era === CRAFTSMAN)) {
      home.dormers = roll(613.7) < .6 ? era === CRAFTSMAN ? 1 : 2 + Math.round(roll(29.3)) : 0
      if (home.dormers) home.pitch *= 1.25
    }
  } else if (kind === 'garage' && !building.paint) home.colour = choose(SIDING[era], 677.1)
  if (era === MODERN && roll(83.7) < .45) home.roofColour = [62, 63, 66]
  return home
}

/** Whether drives around here are black: asphalt in the cold north-east, concrete nearly everywhere else in America. Neighbours mostly agree. */
export function blackDrive([x, y], [lat, lon], style, seed) {
  const share = style !== 'america' && style !== 'south' && style !== 'southwest' ? .5 : lon > -80.6 && lat > 39.6 ? .85 : lon > -85 && lat > 36 && lat < 42 ? .3 : lat > 41 ? .4 : .08
  return (seed * 173 % 1 < .8 ? patch(x + lat * 7000, y + lon * 7000, 260) : wrap(seed * 29)) < share
}

/** The colour of painted woodwork, the same one that the walls are drawn with. */
export function trimOf(era, seed) {
  // The picture knows the seed only in 255 steps.
  const pick = wrap(Math.floor(seed * 255) / 255 * 41)
  if (era === MODERN && pick < .55) return [36, 36, 38]
  if (era === CRAFTSMAN) return pick < .72 ? [230, 222, 199] : [92, 72, 56]
  return [232, 229, 220]
}
