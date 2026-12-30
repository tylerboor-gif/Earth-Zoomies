import assert from 'node:assert/strict'
import test from 'node:test'
import { fewShaders, throughWindow } from '../src/short-frames.js'

const shader = (length, ready) => ({ _program: ready ? {} : undefined, _fragmentShaderText: 'x'.repeat(length) })

test('only a few new shaders are prepared for one picture, and the rest come with the next ones', () => {
  const drawn = []
  let questions = 0
  class Context {
    _gl = { getError() { questions++ } }
    draw(command) { command._shaderProgram._program = {}; drawn.push(command.name) }
  }
  const context = new Context(), pass = {}
  const commands = [['old', shader(9, true)], ['small', shader(5000)], ['large', shader(129000)], ['large too', shader(129000)], ['old again', shader(9, true)]]
    .map(([name, _shaderProgram]) => ({ name, _shaderProgram }))
  const picture = () => {
    for (const command of commands) context.draw(command, pass)
    context.draw({ name: 'kept', _shaderProgram: shader(129000) })
  }
  assert.equal(fewShaders(context, picture), true)
  assert.deepEqual(drawn, ['old', 'small', 'large', 'old again', 'kept'])
  assert.equal(questions, 2)
  assert.equal(fewShaders(context, picture), false)
  assert.ok(drawn.includes('large too'))
  assert.equal(Object.hasOwn(context, 'draw'), false)
})

test('only a window in the middle is painted meanwhile, whatever Cesium sets, and all of it afterwards', () => {
  const passState = { viewport: { width: 1048, height: 482 }, scissorTest: undefined }, scene = { context: {}, defaultView: { passState } }
  assert.throws(() => throughWindow(scene, () => {
    passState.scissorTest = undefined
    const { enabled, rectangle } = passState.scissorTest
    assert.ok(enabled)
    assert.deepEqual([rectangle.x, rectangle.y, rectangle.width, rectangle.height], [500, 217, 48, 48])
    throw new Error('stop')
  }), /stop/)
  assert.equal(passState.scissorTest, undefined)
  passState.scissorTest = 7
  assert.equal(passState.scissorTest, 7)
  // Not the object Cesium will meet next, so that it sends the change.
  assert.notEqual(scene.context._currentPassState, passState)
})
