import {
  BoundingSphere, Buffer, BufferUsage, Cartesian2, Cartesian3, Cartesian4, ComponentDatatype, DrawCommand, IndexDatatype, Math as CesiumMath,
  Matrix4, Pass, PrimitiveType, RenderState, ShaderProgram, Transforms, VertexArray,
} from 'cesium'
import { frontNear, frontUrl, loadFront } from './front.js'
import { crossing } from './solids.js'
import { frontShaders } from './shaders.js'
import { STRIDE } from './solid.js'
import { Fleet } from '../cars/fleet.js'

const EARTH_RADIUS = 6371000
const REACH = 9000, NEAR = 330, RELEASE = 40000
const LOCATIONS = { corner: 0, st: 1, facing: 2, tint: 3, extra: 4 }
// How far cars in a garage are drawn, in metres.
const CAR_REACH = 1600
const NOWHERE = new Cartesian4(1, 1, 0, 0), STILL = new Cartesian4()
// Boats go up and down the river along this line, keeping to the right: metres, and how many of each kind.
const KEEP = 9, FLEET = [[0, 0], [0, .27], [1, .4], [0, .55], [1, .72], [0, .86], [1, .12]], SPEEDS = [2.6, 4.2]

/** Banks, bridges and landmarks of the riverfront around the player: loads, draws and answers what is solid there. */
export class RiverfrontScene {
  constructor(scene, { photos, daylight, sun, garage, onFront }) {
    Object.assign(this, { photos, daylight, sun, garage, onFront })
    this.shown = false
    this.scene = scene
    this.primitive = scene.primitives.add({ update: frameState => this.draws(frameState), isDestroyed: () => false, destroy() {} })
  }

  /** Reads the plan of a riverfront close to a spot, and has its shapes built. */
  prepare(lat, lon) {
    const found = frontNear(lat, lon, .06)
    if (!found || found === this.place) return
    this.release()
    this.place = found
    void this.load(found)
  }

  async load(place) {
    const url = frontUrl(place), front = await loadFront(url)
    if (this.place !== place) return
    if (!front) {
      this.place = undefined
      return
    }
    this.front = front
    this.onFront(front)
    const worker = this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    const done = () => {
      worker.terminate()
      if (this.worker === worker) this.worker = undefined
    }
    worker.onmessage = ({ data }) => {
      done()
      if (data.error) console.warn('The riverfront could not be built.', data.error)
      else if (this.place === place) {
        this.solids = data.solids
        this.mesh = data
        this.scene.requestRender()
      }
    }
    worker.onerror = event => {
      done()
      console.warn('The riverfront could not be built.', event.message)
    }
    worker.postMessage({ url })
  }

  update(lat, lon, height, shown) {
    this.shown = shown
    this.prepare(lat, lon)
    if (!this.front) return
    const [x, y] = this.front.local(lat, lon)
    if (Math.hypot(x, y) > RELEASE) this.release()
  }

  /** The bridge, street or roof over a spot, unless the player is below it. */
  deck(lat, lon, from = Infinity) {
    if (!this.front) return undefined
    const [x, y] = this.front.local(lat, lon), over = this.front.overhead(x, y)
    return over && from > over.under - .2 ? over.top : undefined
  }

  isWater(lat, lon) {
    if (!this.front) return undefined
    const kind = this.front.kind(...this.front.local(lat, lon))
    return kind ? kind >= 3 && kind < 5 : undefined
  }

  /** Where a step runs into a river wall, a bridge or a pillar. */
  trace(from, to) {
    const { front, solids } = this
    if (!front || !solids) return undefined
    const [ax, ay] = front.local(from.lat, from.lon), [bx, by] = front.local(to.lat, to.lon)
    return crossing(solids, [ax, ay, from.altitude], [bx, by, to.altitude])
  }

  /** Corners and triangles on the graphics card. */
  upload(context, mesh) {
    const vertexBuffer = Buffer.createVertexBuffer({ context, typedArray: mesh.vertices, usage: BufferUsage.STATIC_DRAW })
    const indexBuffer = Buffer.createIndexBuffer({ context, typedArray: mesh.indices, usage: BufferUsage.STATIC_DRAW, indexDatatype: IndexDatatype.UNSIGNED_INT })
    const attribute = (index, componentsPerAttribute, offsetInBytes, bytes) => ({ index, vertexBuffer, componentsPerAttribute, offsetInBytes, strideInBytes: STRIDE,
      componentDatatype: bytes ? ComponentDatatype.UNSIGNED_BYTE : ComponentDatatype.FLOAT, normalize: Boolean(bytes) })
    return new VertexArray({ context, indexBuffer, attributes: [attribute(0, 3, 0), attribute(1, 2, 12), attribute(2, 4, 20, true), attribute(3, 4, 24, true), attribute(4, 4, 28, true)] })
  }

  build(context) {
    const { mesh, front } = this, origin = Cartesian3.fromDegrees(front.lon, front.lat), frame = Transforms.eastNorthUpToFixedFrame(origin)
    const vertexArray = this.upload(context, mesh)
    this.program ??= ShaderProgram.fromCache({ context, vertexShaderSource: frontShaders[0], fragmentShaderSource: frontShaders[1], attributeLocations: LOCATIONS })
    const draw = this.draw = { vertexArray, hulls: mesh.boats.map(boat => this.upload(context, boat)), boats: [], inverse: Matrix4.inverseTransformation(frame, new Matrix4()), camera: new Cartesian3() }
    const place = new Cartesian2(front.area[2], front.area[3]), curve = new Cartesian3(Math.tan(CesiumMath.toRadians(front.lat)) / EARTH_RADIUS, .5 / EARTH_RADIUS, 0)
    const uniformMap = {
      u_place: () => place, u_curve: () => curve, u_sun: () => this.sun, u_camera: () => draw.camera, u_time: () => this.daylight.time, u_live: () => 1, u_hole: () => NOWHERE, u_boat: () => STILL,
      ...this.daylight.uniforms(context), ...this.photos.uniforms(context, front.lat, front.lon, front.metres.east, front.metres.north),
    }
    const renderState = RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true }), middle = new Cartesian3()
    draw.blocks = mesh.blocks.map(({ start, count, near, low, high }) => ({ near, low, high, command: new DrawCommand({
      owner: this, vertexArray, primitiveType: PrimitiveType.TRIANGLES, modelMatrix: frame, shaderProgram: this.program, renderState, uniformMap,
      pass: Pass.OPAQUE, cull: true, occlude: false, castShadows: true, offset: start, count,
      boundingVolume: new BoundingSphere(Matrix4.multiplyByPoint(frame, Cartesian3.fromElements((low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2, middle), new Cartesian3()),
        Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]) / 2 + 1),
    }) }))
    const course = front.course ?? []
    if (course.length > 1) draw.boats = FLEET.map(([kind, start]) => {
      const { indices } = mesh.boats[kind], where = new Cartesian4(), sphere = new BoundingSphere(new Cartesian3(), 18)
      return { kind, start, where, sphere, command: new DrawCommand({ owner: this, vertexArray: draw.hulls[kind], primitiveType: PrimitiveType.TRIANGLES, modelMatrix: frame, shaderProgram: this.program,
        renderState, uniformMap: { ...uniformMap, u_boat: () => where }, pass: Pass.OPAQUE, cull: true, occlude: false, castShadows: true, count: indices.length, boundingVolume: sphere }) }
    })
    draw.frame = frame
    if (mesh.cars.length) draw.fleet = new Fleet(this.garage, mesh.cars, { owner: this, frame, uniforms: uniformMap, town: 1 })
    this.mesh = undefined
  }

  /** Every boat runs up the river on one side and back on the other. */
  sail(parts, eye) {
    const { course, water } = this.front, { boats, frame } = this.draw
    let total = 0
    for (let i = 1; i < course.length; i++) total += Math.hypot(course[i][0] - course[i - 1][0], course[i][1] - course[i - 1][1])
    const spot = s => {
      let left = Math.max(0, Math.min(total, s))
      for (let i = 1; ; i++) {
        const [ax, ay] = course[i - 1], [bx, by] = course[i], long = Math.hypot(bx - ax, by - ay)
        if (left <= long || i === course.length - 1) return [ax + (bx - ax) * left / long, ay + (by - ay) * left / long]
        left -= long
      }
    }
    for (const boat of boats) {
      const gone = (boat.start * 2 * total + this.daylight.time * SPEEDS[boat.kind]) % (2 * total), back = gone > total, s = back ? 2 * total - gone : gone
      const a = spot(s - 9), b = spot(s + 9), angle = Math.atan2(b[1] - a[1], b[0] - a[0]) + (back ? Math.PI : 0), [x, y] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      Cartesian4.fromElements(x + Math.sin(angle) * KEEP, y - Math.cos(angle) * KEEP, water + .02 * Math.sin(this.daylight.time * 1.3 + boat.start * 9), angle, boat.where)
      Matrix4.multiplyByPoint(frame, boat.where, boat.sphere.center)
      const distance = Math.hypot(boat.where.x - eye.x, boat.where.y - eye.y, water - eye.z)
      if (distance < 1800) parts.push({ distance, command: boat.command })
    }
  }

  draws(frameState) {
    if (!this.shown || !frameState.passes.render || !this.front || !this.mesh && !this.draw) return
    if (!this.draw) this.build(frameState.context)
    const { draw } = this, eye = Matrix4.multiplyByPoint(draw.inverse, frameState.camera.positionWC, draw.camera)
    if (Math.hypot(eye.x, eye.y) > REACH || eye.z > REACH) return
    const parts = this.parts ??= []
    parts.length = 0
    for (const part of draw.blocks) {
      const gap = (value, low, high) => Math.max(0, low - value, value - high)
      part.distance = Math.hypot(gap(eye.x, part.low[0], part.high[0]), gap(eye.y, part.low[1], part.high[1]), gap(eye.z, part.low[2], part.high[2]))
      if (!part.near || part.distance < NEAR) parts.push(part)
    }
    this.sail(parts, eye)
    draw.fleet?.collect(parts, frameState, eye, CAR_REACH)
    parts.sort((a, b) => a.distance - b.distance)
    for (const { command } of parts) frameState.commandList.push(command)
  }

  release() {
    this.worker?.terminate()
    this.draw?.vertexArray.destroy()
    for (const hull of this.draw?.hulls ?? []) hull.destroy()
    this.draw?.fleet?.destroy()
    this.worker = this.draw = this.mesh = this.solids = this.front = this.place = undefined
    this.onFront(undefined)
  }

  dispose() {
    this.release()
    this.program?.destroy()
    this.program = undefined
    this.scene.primitives.remove(this.primitive)
  }
}
