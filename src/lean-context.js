// Cesium tells the graphics card again for every single thing it draws which pictures, corners and shader it uses,
// also when they are the ones already in use. On a city street that was 10,000 of 14,000 calls a frame, and each
// one costs time, most of all in Safari. This keeps the calls that change nothing from getting through.

// These work on the picture in the current slot, so the right slot has to be current by then.
const USES_SLOT = ['texImage2D', 'texImage3D', 'texSubImage2D', 'texSubImage3D', 'texStorage2D', 'texStorage3D', 'copyTexImage2D', 'copyTexSubImage2D',
  'copyTexSubImage3D', 'compressedTexImage2D', 'compressedTexImage3D', 'compressedTexSubImage2D', 'compressedTexSubImage3D', 'texParameteri', 'texParameterf',
  'getTexParameter', 'generateMipmap']
// And these on the current set of corners.
const USES_CORNERS = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'enableVertexAttribArray',
  'disableVertexAttribArray', 'vertexAttribPointer', 'vertexAttribIPointer', 'vertexAttribDivisor', 'getVertexAttrib', 'bindBuffer', 'getBufferParameter']

/** Changes one WebGL 2 context for good. */
export function leanContext(gl) {
  const call = name => gl[name].bind(gl)
  const activeTexture = call('activeTexture'), bindTexture = call('bindTexture'), bindVertexArray = call('bindVertexArray'), useProgram = call('useProgram')
  const deleteTexture = call('deleteTexture'), deleteVertexArray = call('deleteVertexArray'), getParameter = call('getParameter')
  // What was asked for last, and what the graphics card has been told.
  let slot = getParameter(gl.ACTIVE_TEXTURE), toldSlot = slot, corners = getParameter(gl.VERTEX_ARRAY_BINDING), toldCorners = corners, program = getParameter(gl.CURRENT_PROGRAM)
  const pictures = new Map()

  const settleSlot = () => {
    if (toldSlot !== slot) activeTexture(toldSlot = slot)
  }
  const settleCorners = () => {
    if (toldCorners !== corners) bindVertexArray(toldCorners = corners)
  }
  const before = (names, settle) => {
    for (const name of names) {
      if (typeof gl[name] !== 'function') continue
      const original = call(name)
      gl[name] = (...values) => {
        settle()
        return original(...values)
      }
    }
  }
  before(USES_SLOT, settleSlot)
  before(USES_CORNERS, settleCorners)

  gl.activeTexture = value => { slot = value }
  gl.bindTexture = (target, picture) => {
    let bound = pictures.get(slot)
    if (!bound) pictures.set(slot, bound = new Map())
    if (bound.get(target) === picture) return
    settleSlot()
    bindTexture(target, picture)
    bound.set(target, picture)
  }
  gl.bindVertexArray = value => { corners = value ?? null }
  gl.useProgram = value => {
    if (program === value) return
    useProgram(value)
    program = value
  }
  // What is deleted leaves its slot by itself, and its place in memory may go to something new.
  gl.deleteTexture = picture => {
    for (const bound of pictures.values()) for (const [target, held] of bound) if (held === picture) bound.delete(target)
    deleteTexture(picture)
  }
  gl.deleteVertexArray = value => {
    if (corners === value) corners = null
    if (toldCorners === value) toldCorners = null
    deleteVertexArray(value)
  }
  gl.getParameter = name => {
    settleSlot()
    settleCorners()
    return getParameter(name)
  }
  // A context that was lost comes back with nothing set.
  gl.canvas?.addEventListener?.('webglcontextrestored', () => {
    slot = toldSlot = gl.TEXTURE0
    corners = toldCorners = program = null
    pictures.clear()
  }, true)
  return gl
}
