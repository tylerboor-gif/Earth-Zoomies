// How a home probably looks, from what is known of it: its true form (house.js), its line in the national list (list.js) and where it stands.
// What nobody knows follows what builders did there in those years, and stays the same for ever.
import { COLONIAL, CRAFTSMAN, MODERN, RANCH, SPLIT } from '../city/homes-style.js'

const palette = text => text.split(' ').map(value => [0, 2, 4].map(at => parseInt(value.slice(at, at + 2), 16)))
/** Brick that the lower floor of a home may wear. Walls name it by its number. */
export const BRICKS = palette('8a5648 7d4f43 93624f 6e463d 9b6b56 a0705a 84564a 74473b')
// Most siding is white or nearly so. Darker paint came back with this century.
const SIDES = palette('efeee9 efeee9 f2f1ec ebe9e1 ebe9e1 e6e1d3 e6e1d3 dcd5c4 d6ccb6 cfd0cb c6c9c8 b6bcbe 9ea9af 8fa0ab a1ab97 c9bda4')
const LATER = palette('efeee9 e9e7df ddd6c6 d2c9b5 c4c5c1 b0b5b6 949b9e 7f8a91 66727a 4f5a61 8d9683 b9ad98 a69a86')
const wrap = value => (value % 1 + 1) % 1
const sizeOf = ([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0)
const AMERICAN = new Set(['america', 'south'])

/**
 * What the walls of its parts say, each as high as it stands above the ground before it: 'split' where the floors lie half a storey apart, or where the lower one
 * lies half in the ground, 'tall' with two full floors, or 'low'. Right for 44 of 50 homes around one street whose county keeps a record of it.
 */
export function formOf({ parts, walls }, around, groundAt, area) {
  const all = parts.map(({ r, planes }, n) => {
    const [x0, y0, x1, y1] = r, edge = Math.min(...[[x0 + .4, y0 + .4], [x1 - .4, y0 + .4], [x1 - .4, y1 - .4], [x0 + .4, y1 - .4]].map(([x, y]) => Math.min(...planes.map(([a, b, c]) => a * x + b * y + c))))
    const out = walls.filter(({ part, wide }) => part === n && wide > 3.4).map(({ top, at }) => top + around - groundAt(...at))
    return { size: sizeOf(r), high: Math.max(edge, ...out), low: Math.min(edge, ...out) }
  }), large = all.filter(({ size }) => size > Math.max(18, area * .16)), some = large.length ? large : all
  const top = some.reduce((best, one) => one.high > best.high ? one : best), least = Math.min(...some.map(({ high }) => high))
  if (top.high < 4.35) return 'low'
  if (top.high > 5.95) return 'tall'
  return least < top.high - 1.2 || top.low < 5.05 ? 'split' : 'tall'
}

/** Shares of homes that are brick all around, brick below and boards above, and brick on the front alone. */
function brickOf(lat, lon, year, form) {
  const middle = year >= 1953 && year < 1986, old = year < 1953, pick = (split, tall, low) => ({ split, tall, low })[form]
  if (lon < -103) return middle ? [.05, .10, .15] : [.02, .02, .12]
  if (lat < 37.1 && lon < -94) return old ? [.25, .05, .10] : [.70, .06, .12]
  if (lat < 38.9 && lon < -82) return middle ? pick([.25, .55, .05], [.35, .30, .10], [.45, 0, .20]) : old ? [.25, .05, .10] : [.25, .06, .35]
  if (lat < 39.3) return middle ? pick([0, .80, .04], [.05, .42, .12], [.10, 0, .40]) : old ? [.15, .03, .06] : [0, .05, .22]
  if (lon < -80.6) return middle ? pick([.05, .50, .15], [.05, .30, .15], [.12, 0, .35]) : old ? [.18, .02, .10] : [.02, .05, .35]
  return middle ? pick([.02, .35, .10], [.04, .08, .08], [.06, 0, .15]) : old ? [.10, 0, .04] : [.02, .02, .14]
}

/** Decides the style of a home whose form or line is known, for eraOf() in city/homes-style.js. groundAt: metres above the sea at a spot of the tile. */
export function judge(building, [lat, lon], groundAt) {
  const { facts, house, kind, style, seed, area } = building
  if (kind !== 'house' || !AMERICAN.has(style) || !facts && !house) return
  const roll = by => wrap(seed * by), form = building.form = house ? formOf(house, building.around.reduce((sum, p) => sum + groundAt(...p), 0) / building.around.length, groundAt, area) : facts.floors > 1 || building.height > 7 ? 'tall' : 'low'
  // The list knows the year of a neighbourhood only. Nobody built split levels before the war or long after 1985.
  const near = facts?.year || (lon > -80.6 ? 1965 : 1975), year = building.year = form === 'split' ? Math.max(1956, Math.min(near, 1984)) : near, pick = roll(131.7)
  building.era = form === 'split' ? SPLIT
    : year < 1940 ? pick < (form === 'low' ? .75 : .35) ? CRAFTSMAN : COLONIAL
      : form === 'low' ? year < 1992 ? pick < .92 ? RANCH : MODERN : pick < .5 ? RANCH : CRAFTSMAN
        : year < 2004 ? pick < .95 ? COLONIAL : MODERN : pick < .5 ? CRAFTSMAN : pick < .93 ? COLONIAL : MODERN
}

/** Gives a home what is known or likely of its walls. look: see styleHome(). Its `below` is the brick of the lower floor. */
export function dressBy(look, building, [lat, lon]) {
  if (building.era === undefined) return look
  const { facts, house, form, year, seed } = building, roll = by => wrap(seed * by), home = { ...look }
  const choose = (list, by) => list[Math.floor(roll(by) * list.length)], index = Math.floor(roll(911.3) * BRICKS.length)
  // Walls of block under stucco count as masonry as well, all over Florida.
  const stucco = lat < 30.9 && lon > -87.7
  const [all, below, front] = brickOf(lat, lon, year, form)
  // The list calls a wooden frame behind a brick face wood from Kentucky to Texas, and elsewhere knows better.
  const knows = facts && !(lat < 38.9 && lon < -82), at = knows ? all + roll(503.9) * (1 - all) : roll(503.9)
  const siding = choose(year > 1995 ? LATER : SIDES, 677.1)
  delete home.front
  delete home.gable
  if (stucco) Object.assign(home, { wall: facts?.brick || year > 1970 ? 3 : 1, colour: siding })
  else if (at < all || facts?.brick) Object.assign(home, { wall: 2, colour: BRICKS[index], ...(roll(401.3) < .6 ? { gable: { wall: 1, colour: choose(SIDES, 677.1) } } : {}) })
  else {
    Object.assign(home, { wall: 1, colour: siding })
    if (at < all + below) home.below = { wall: 2, colour: BRICKS[index], index }
    else if (at < all + below + front) home.front = { wall: 2, colour: BRICKS[index] }
  }
  if (house) {
    // The scan would show what these stand for.
    home.dormers = 0
    home.porch = false
  }
  // Few homes of those years have a garage in front. Where the photograph shows a drive that is wide enough, there is one all the same.
  if (year < 1978 && form !== 'tall') home.garage = false
  return home
}
