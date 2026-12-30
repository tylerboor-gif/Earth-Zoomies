// iOS takes the graphics away from a page whose work keeps the graphics chip busy for too long in one go. Behind the
// title screen we draw a whole city from ten heights, unseen, and send everything there is. On a phone this keeps
// each piece of that short.
import { BoundingRectangle } from 'cesium'

/** Pixels across the window that is painted while nobody sees the picture. A shader is as ready after a few as after all. */
const WINDOW = 48
// Room for shaders that are prepared for one picture, in letters of source. The first picture of a city wants about
// twenty of them at once. The one for buildings alone has 129,000, and takes far longer than any other.
const NEW_SOURCE = 100000

/**
 * Lets Cesium paint only a small window in the middle of its picture while `job` runs. Shadows and the pictures
 * it works out once and keeps are drawn whole, because they use a state of their own.
 */
export function throughWindow(scene, job) {
  const { context } = scene, { passState } = scene.defaultView
  const window = { enabled: true, rectangle: new BoundingRectangle() }
  // Cesium clears this at the start of each picture, and sends a change only when it sees another object than before.
  const settle = () => { context._currentPassState = Object.assign(Object.create(passState), { scissorTest: { enabled: false } }) }
  Object.defineProperty(passState, 'scissorTest', {
    configurable: true,
    enumerable: true,
    get() {
      const { width, height } = this.viewport ?? { width: 0, height: 0 }
      window.rectangle.x = Math.max(0, Math.floor((width - WINDOW) / 2))
      window.rectangle.y = Math.max(0, Math.floor((height - WINDOW) / 2))
      window.rectangle.width = window.rectangle.height = WINDOW
      return window
    },
    set() {},
  })
  settle()
  try {
    return job()
  } finally {
    Object.defineProperty(passState, 'scissorTest', { configurable: true, enumerable: true, writable: true, value: undefined })
    settle()
  }
}

/**
 * Leaves out what is drawn with a shader that is not ready, except for the first few, while `job` runs. Returns whether
 * anything was left out, so that the caller draws the picture again. What is drawn without a state of its pass, such as
 * a picture that is worked out once and kept, is never left out.
 */
export function fewShaders(context, job) {
  const { draw, _gl: gl } = context
  let source = 0, left = false
  context.draw = function (command, passState, shader, uniforms) {
    const program = shader ?? command._shaderProgram
    if (!passState || program._program) return draw.call(this, command, passState, shader, uniforms)
    if (source >= NEW_SOURCE) {
      left = true
      return
    }
    source += program._fragmentShaderText.length
    draw.call(this, command, passState, shader, uniforms)
    // Asking for something makes WebKit wait until this shader is through. It gives up on a graphics chip that lets
    // it wait too long, so no question may have to wait for several of them.
    gl.getError()
  }
  try {
    job()
  } finally {
    delete context.draw
  }
  return left
}

const pixel = new Uint8Array(4)

/** Waits until the graphics chip has done all it was asked for, so that the next picture is a piece of its own. */
export function catchUp(gl) {
  gl.flush()
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
}
