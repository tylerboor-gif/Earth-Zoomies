import test from 'node:test'
import assert from 'node:assert/strict'
import { STICK, SPRINT, boostTurn, charge, stickInput } from '../src/phone/thumbs.js'
import { PHONE_STEPS, PictureLadder } from '../src/picture-ladder.js'
import { regionAt, reliefMap, useCells } from '../src/live-ground/recipe.js'

test('a resting thumb moves nothing and a firm push goes all the way', () => {
  assert.deepEqual(stickInput(3, -4), { forward: 0, strafe: 0, run: false })
  assert.deepEqual(stickInput(0, -STICK), { forward: 1, strafe: 0, run: false })
  assert.equal(stickInput(0, STICK).forward, -1)
  const half = stickInput(0, -STICK / 2).forward
  assert.ok(half > .3 && half < .7)
})

test('nearly straight counts as straight, and only past the ring he runs', () => {
  assert.equal(stickInput(6, -STICK).strafe, 0)
  assert.equal(stickInput(STICK, 5).forward, 0)
  const slant = stickInput(STICK, -STICK)
  assert.ok(Math.abs(Math.hypot(slant.forward, slant.strafe) - 1) < 1e-9)
  assert.equal(stickInput(0, -STICK * (SPRINT + .05)).run, true)
})

test('the boost thumb steers gently at first, both ways alike, and never past full', () => {
  assert.equal(boostTurn(6), 0)
  assert.ok(boostTurn(30) < .3)
  assert.equal(boostTurn(500), 1)
  assert.equal(boostTurn(-40), -boostTurn(40))
})

test('the boost ring fills evenly while his speed doubles', () => {
  assert.equal(charge(0), 0)
  assert.equal(charge(5000), 1)
  assert.ok(Math.abs(charge(400) - charge(200) - (charge(200) - charge(100))) < 1e-9)
})

test('a phone climbs its own picture steps', () => {
  const ladder = new PictureLadder(3, PHONE_STEPS)
  assert.equal(ladder.current, PHONE_STEPS[3])
  for (let t = 0; t < 60; t += 1 / 60) ladder.frame(1 / 60, true)
  assert.equal(ladder.current, PHONE_STEPS.at(-1))
})

test('the ground can be built with fewer cells', () => {
  useCells(256)
  try {
    const flat = new Float32Array(256 * 256).fill(12)
    const relief = reliefMap(regionAt(51.5, -.12), flat, flat)
    assert.equal(relief.length, 256 * 256 * 4)
  } finally {
    useCells(2048)
  }
})
