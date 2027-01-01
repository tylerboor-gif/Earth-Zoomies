import assert from 'node:assert/strict'
import test from 'node:test'
import { choosePictures } from '../place/archive.js'

const box = (west, south, east, north) => ({ type: 'Polygon', coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]] })
const item = (id, year, gsd, geometry) => ({ id, geometry, properties: { datetime: `${year}-07-01T00:00:00Z`, gsd } })
const quarters = [[0, 1, 1, 2], [0, 0, 1, 1]]

test('a tile across two pictures takes both of its quarters from one summer', () => {
  const list = [item('n25', 2025, .6, box(-5, .98, 5, 5)), item('s25', 2025, .6, box(-5, -5, 5, 1.02)), item('n21', 2021, .6, box(-5, .9, 5, 5)), item('s21', 2021, .6, box(-5, -5, 5, 1.1))]
  assert.deepEqual(choosePictures(list, quarters), [['n25'], ['s25']])
})
test('a strip that the best picture leaves open comes from its neighbour, laid first', () => {
  const list = [item('n25', 2025, .6, box(-5, 1.02, 5, 5)), item('s25', 2025, .6, box(-5, -5, 5, 1.05)), item('all21', 2021, .6, box(-5, -5, 5, 5))]
  assert.deepEqual(choosePictures(list, quarters), [['s25', 'n25'], ['s25']])
})
test('a finer picture wins if it is not much older', () => {
  const list = [item('new', 2025, .6, box(-5, -5, 5, 5)), item('fine', 2023, .3, box(-5, -5, 5, 5)), item('old', 2018, .3, box(-5, -5, 5, 5))]
  assert.deepEqual(choosePictures(list, quarters), [['fine'], ['fine']])
  assert.deepEqual(choosePictures([list[0], list[2]], quarters), [['new'], ['new']])
  assert.deepEqual(choosePictures([], quarters), [[], []])
})
