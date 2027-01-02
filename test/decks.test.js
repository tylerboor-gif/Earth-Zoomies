import test from 'node:test'
import assert from 'node:assert/strict'
import { layDecks } from '../src/city/decks.js'

// A river from x = -150 to 150, five metres below its banks. Bridges run from west to east.
const groundAt = x => Math.abs(x) < 150 ? 0 : 5, wet = x => Math.abs(x) < 150
const build = (pieces, streets) => {
  const nodes = new Map(), nodeAt = x => nodes.get(x) ?? nodes.set(x, { p: [x, 0], arms: [] }).get(x)
  const edges = pieces.map(([from, to, layer]) => {
    const edge = { raised: layer > 0, layer, length: to - from, from: nodeAt(from), to: nodeAt(to), at: s => ({ p: [from + s, 0] }) }
    edge.from.arms.push({ edge, end: 0 })
    edge.to.arms.push({ edge, end: 1 })
    return edge
  })
  return { edges, nodes: [...nodes.values()] }
}
const heights = (web, half = 1000) => {
  layDecks(web, { groundAt, wet, own: ([x]) => Math.abs(x) <= half })
  return web.edges.filter(edge => edge.raised).map(edge => s => edge.deck(edge.from.p[0] + s, 0, s))
}

test('a bridge in two pieces stays above the river where they meet, and without a step', () => {
  const [west, east] = heights(build([[-400, -160, 0], [-160, 0, 1], [0, 160, 1], [160, 400, 0]]))
  assert.ok(Math.abs(west(160) - east(0)) < .01)
  assert.ok(Math.abs(west(160) - 9.2) < .1, `${west(160)}`)
  // On land it starts where the street ends.
  assert.ok(Math.abs(west(0) - 5.3) < .1)
})

test('a bridge of one piece lies as before', () => {
  const [deck] = heights(build([[-400, -160, 0], [-160, 160, 1], [160, 400, 0]]))
  assert.ok(Math.abs(deck(160) - 9.2) < .01)
  assert.ok(Math.abs(deck(30) - 7.1) < .2)
})

test('two pieces on different levels meet without a step', () => {
  const [low, high] = heights(build([[-400, -160, 0], [-160, 0, 1], [0, 160, 2], [160, 400, 0]]))
  assert.ok(Math.abs(low(160) - high(0)) < .01)
})

test('two tiles have the same height where a bridge crosses from one to the other', () => {
  // The edge of both tiles is at x = 0 of the river. The western one knows 29 metres beyond it, as does the eastern one.
  const edge = x => ([at]) => x * at <= 0, tile = (pieces, own) => { const web = build(pieces); layDecks(web, { groundAt, wet, own }); return web.edges.find(({ raised }) => raised) }
  const west = tile([[-400, -160, 0], [-160, 29, 1]], edge(1)), east = tile([[-25, 160, 1], [160, 400, 0]], edge(-1))
  const [one, two] = [west.deck(0, 0, 160), east.deck(0, 0, 25)]
  assert.ok(Math.abs(one - two) < .35, `${one} ${two}`)
  assert.ok(one > 8, `${one}`)
})
