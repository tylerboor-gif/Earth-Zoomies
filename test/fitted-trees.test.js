import assert from 'node:assert/strict'
import test from 'node:test'
import { fitted } from '../place/trees.js'
import { KIND, SPECIES } from '../src/plants/species.js'

test('a tree is about as wide as the photograph shows it', () => {
  for (const kind of [KIND.oak, KIND.maple, KIND.birch, KIND.pine]) for (const width of [4, 7, 12]) for (const tall of [5, 10, 18]) for (const seed of [.1, .5, .9]) {
    const fit = fitted(kind, tall, width, seed), drawn = fit.tall * SPECIES[fit.kind].spread
    assert.ok(drawn > width * .84 && drawn < width * 1.21, `${SPECIES[fit.kind].id} ${fit.tall} m tall, ${drawn} m wide for ${width}`)
  }
  assert.equal(fitted(KIND.oak, 10, undefined, .5).tall, 10)
})
