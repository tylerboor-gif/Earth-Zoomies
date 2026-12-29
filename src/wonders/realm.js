import { Mesh, PlaneGeometry } from 'three'

// Meshes drawn for the first time together while a wonder gets ready.
const WARM_AT_ONCE = 3
const WARM_WIDTH = 96, WARM_HEIGHT = 54

/**
 * What the wonders share: they can be built bit by bit while the player is still over the Earth.
 * `build` is a generator that pauses between its parts. Without `later` it runs in one go, as before.
 */
export class Realm {
  constructor(container, quality, later = false) {
    this.steps = this.build(container, quality)
    this.built = this.warm = false
    if (!later) this.finish()
  }

  /** Do the next bit. True when the wonder is built and everything in it has been drawn once. */
  advance() {
    if (this.warm || this.disposed || this.contextLost) return true
    const { value, done } = this.steps.next()
    this.waiting = value === 'wait'
    if (done) {
      if (this.built) this.warm = true
      else {
        this.built = true
        this.steps = this.warmUp()
      }
    }
    return this.warm
  }

  /** Build what is still missing at once. */
  finish() {
    while (!this.built) if (this.advance() && !this.built) throw new Error('The graphics card let go of the wonder.')
  }

  /** Nobody comes in after all. What is half built can only be thrown away once it is whole. */
  discard() {
    if (this.built) return this.dispose()
    try {
      if (this.advance()) return
    } catch {
      return
    }
    setTimeout(() => this.discard(), 50)
  }

  /** The player comes in. */
  open() {
    this.finish()
    this.steps.return?.()
    this.warm = true
    this.container.append(this.canvas)
  }

  /** Stand where the player will come in. */
  lookIn() {
    const { camera, renderer, pipeline } = this, { x, y, z, heading } = this.arrival ?? { x: 0, y: 60, z: 300, heading: 0 }
    camera.position.set(x, y, z)
    camera.up.set(0, 1, 0)
    camera.lookAt(x + Math.sin(heading), y - .1, z - Math.cos(heading))
    camera.fov = 60
    camera.aspect = WARM_WIDTH / WARM_HEIGHT
    camera.updateProjectionMatrix()
    Object.assign(this, { width: WARM_WIDTH, height: WARM_HEIGHT, ratio: 1 })
    renderer.setPixelRatio(1); renderer.setSize(WARM_WIDTH, WARM_HEIGHT, false)
    pipeline?.setPixelRatio(1); pipeline?.setSize(WARM_WIDTH, WARM_HEIGHT)
  }

  * warmUp() {
    const { renderer, scene, camera } = this
    // Statues and trees arrive from the network, and the sky lights everything once more.
    let settled = false
    Promise.resolve(this.ready).then(() => settled = true, () => settled = true)
    while (!settled) yield 'wait'
    // Work out what can be seen from the way in, with a very small picture.
    this.lookIn()
    this.step(0, null, .016)
    const meshes = []
    scene.updateMatrixWorld()
    scene.traverseVisible(node => { if (node.isMesh || node.isPoints || node.isLine || node.isSprite) meshes.push(node) })
    yield
    // Shaders first. The graphics driver works on them beside the game where the browser lets it.
    const seen = new Set()
    for (const mesh of meshes) {
      // One material can need several shaders, by what the mesh brings along.
      const kind = `${Object.keys(mesh.geometry?.attributes ?? {})} ${mesh.isInstancedMesh} ${Boolean(mesh.instanceColor)} ${mesh.receiveShadow}`
      const fresh = [mesh.material].flat().filter(material => material && !seen.has(material.uuid + kind))
      if (!fresh.length) continue
      for (const material of fresh) seen.add(material.uuid + kind)
      const target = renderer.getRenderTarget()
      renderer.setRenderTarget(this.pipelineOn ? this.pipeline.ao.beautyRenderTarget : null)
      renderer.compile(mesh, camera, scene)
      renderer.setRenderTarget(target)
      yield
    }
    // The passes draw on a scene of their own, without lights.
    const sheet = new Mesh(new PlaneGeometry(2, 2).deleteAttribute('normal'))
    for (const material of this.pipelineOn ? this.pipeline.materials : []) {
      sheet.material = material
      const target = renderer.getRenderTarget()
      renderer.setRenderTarget(this.pipeline.composer.renderTarget1)
      renderer.compile(sheet, camera)
      renderer.setRenderTarget(target)
    }
    yield
    const gl = renderer.getContext(), parallel = renderer.extensions.get('KHR_parallel_shader_compile')
    if (parallel) for (const { program } of renderer.info.programs) while (!gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) yield 'wait'
    // Then a few things at a time are drawn, which sends their shapes and pictures.
    // The pictures go over one by one.
    const pictures = new Set()
    for (const material of meshes.flatMap(mesh => mesh.material)) {
      for (const value of [...Object.values(material ?? {}), ...Object.values(material?.uniforms ?? {}).map(uniform => uniform?.value)]) {
        if (value?.isTexture && !value.isRenderTargetTexture && (value.image?.width || value.image?.data)) pictures.add(value)
      }
    }
    for (const picture of pictures) {
      renderer.initTexture(picture)
      yield
    }
    const kept = meshes.map(({ layers, frustumCulled }) => [layers.mask, frustumCulled])
    try {
      for (const mesh of meshes) mesh.layers.mask = 0
      if (this.pipelineOn) yield* this.pipeline.warmUp()
      for (let i = 0; i < meshes.length; i += WARM_AT_ONCE) {
        const some = meshes.slice(i, i + WARM_AT_ONCE)
        some.forEach((mesh, j) => { mesh.layers.mask = kept[i + j][0]; mesh.frustumCulled = false })
        renderer.shadowMap.needsUpdate = renderer.shadowMap.enabled
        this.render()
        some.forEach((mesh, j) => { mesh.layers.mask = 0; mesh.frustumCulled = kept[i + j][1] })
        yield
      }
    } finally {
      meshes.forEach((mesh, i) => { [mesh.layers.mask, mesh.frustumCulled] = kept[i] })
      renderer.shadowMap.needsUpdate = renderer.shadowMap.enabled
    }
    this.render()
  }
}
