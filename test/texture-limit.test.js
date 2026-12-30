import test from 'node:test'
import assert from 'node:assert/strict'
import { carShaders } from '../src/cars/shaders.js'
import { cityShaders } from '../src/city/shaders.js'
import { liveGroundShaders } from '../src/live-ground-shaders.js'
import { bladeShaders, clumpShaders, pavingShaders, turfShaders } from '../src/plants/ground-shaders.js'
import { meshShaders, pictureShaders } from '../src/plants/tree-shaders.js'
import { blockShaders, fallShaders, groundShaders, skyShaders } from '../src/real-place-shaders.js'
import { ROOMS } from '../src/steady-shaders.js'

// An iPhone, and Safari on a Mac, let one shader read 16 textures, and refuse a shader that wants more. Browsers
// with a software renderer allow 32, so they never show it. The iPhone simulator does, see ios/simulate.sh.
const LIMIT = 16

/** Names of the textures that a shader reads. One that is only declared costs nothing. */
export function texturesOf(source) {
  const bare = source.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')
  const names = new Set([...bare.matchAll(/uniform\s+(?:\w+\s+)?[iu]?sampler\w+\s+(\w+)\s*;/g)].map(([, name]) => name))
  return [...names].filter(name => bare.match(new RegExp(`\\b${name}\\b`, 'g')).length > 1)
}

const materials = { liveGroundShaders, groundShaders, fallShaders, skyShaders, blockShaders, cityShaders, carShaders, turfShaders, pavingShaders,
  bladeShaders, clumpShaders, meshShaders, pictureShaders }

for (const [name, sources] of Object.entries(materials)) test(`${name} read no more textures than an iPhone allows`, () => {
  sources.forEach((source, stage) => {
    const found = texturesOf(source)
    assert.ok(found.length <= LIMIT, `${stage ? 'fragment' : 'corner'} shader reads ${found.length}: ${found.join(', ')}`)
  })
})

test('the check finds the textures of the ground', () => {
  assert.ok(texturesOf(liveGroundShaders[1]).includes('u_yardLand'))
  assert.ok(texturesOf(liveGroundShaders[1]).length > 12)
})

test('the globe has room for its pictures, its shadows and its holes', () => {
  for (const rooms of ROOMS) assert.ok(rooms + 1 + 3 <= LIMIT)
})
