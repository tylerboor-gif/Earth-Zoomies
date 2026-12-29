import assert from 'node:assert/strict'
import { test } from 'node:test'

import { leanContext } from '../src/lean-context.js'

/** A graphics card that notes, for each drawing and upload, what was in use at that moment. */
function card() {
  const log = [], state = { slot: 0, slots: {}, corners: null, program: null }
  let calls = 0
  const gl = {
    TEXTURE0: 0, ACTIVE_TEXTURE: 'slot', VERTEX_ARRAY_BINDING: 'corners', CURRENT_PROGRAM: 'program',
    activeTexture(slot) { calls++; state.slot = slot },
    bindTexture(target, picture) { calls++; (state.slots[state.slot] ??= {})[target] = picture },
    bindVertexArray(corners) { calls++; state.corners = corners },
    useProgram(program) { calls++; state.program = program },
    deleteTexture(picture) { for (const slot of Object.values(state.slots)) for (const target in slot) if (slot[target] === picture) slot[target] = null },
    deleteVertexArray(corners) { if (state.corners === corners) state.corners = null },
    getParameter(name) { return state[name] },
    bindBuffer(target, buffer) { log.push(['buffer', buffer, state.corners]) },
    texImage2D(target) { log.push(['upload', target, state.slot, state.slots[state.slot]?.[target] ?? null]) },
    drawElements() { log.push(['draw', JSON.stringify(state.slots, (key, value) => value ?? undefined), state.corners, state.program]) },
  }
  return { gl, log, calls: () => calls }
}

test('whatever is asked, each drawing and upload meets the same state with far fewer calls', () => {
  let seed = 7
  const pick = n => (seed = seed * 16807 % 2147483647) % n
  const script = Array.from({ length: 6000 }, () => [pick(9), pick(4), pick(3)])
  const play = ({ gl }) => {
    for (const [kind, a, b] of script) {
      if (kind < 2) { gl.activeTexture(a); gl.bindTexture(b % 2, `picture ${a % 2}${b}`) }
      else if (kind === 2) gl.activeTexture(a)
      else if (kind === 3) gl.bindVertexArray(b ? `corners ${b}` : null)
      else if (kind === 4) gl.useProgram(`program ${b}`)
      else if (kind === 5) gl.texImage2D(b % 2)
      else if (kind === 6) gl.bindBuffer(0, a)
      else if (kind === 7 && a === 0) { gl.deleteTexture(`picture 0${b}`); gl.deleteVertexArray(`corners ${b}`) }
      else gl.drawElements()
    }
  }
  const plain = card(), lean = card()
  leanContext(lean.gl)
  play(plain)
  play(lean)
  assert.ok(plain.log.length > 1000)
  assert.deepEqual(lean.log, plain.log)
  assert.ok(lean.calls() < plain.calls() * .7)
})
