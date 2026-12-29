import {
  Cartesian2, ClearCommand, DrawCommand, Framebuffer, PixelDatatype, PixelFormat, PrimitiveType, RenderState, Sampler, ShaderProgram, ShaderSource, Texture,
} from 'cesium'

// A street hides five to ten other streets behind its fronts. Cesium works out the depth of every pixel in the
// shader, so the graphics card can not tell what is hidden before it has painted it, and it painted all of them.
// So the depth of the nearest streets is drawn first, on its own and with next to no work. Then every expensive
// shader looks there whether its pixel will be seen at all. The picture is the same; only wasted work goes.

// Streets up to this many metres away are drawn into the depth picture. Those beyond hide little.
export const FRONT_REACH = 700
// Seen from higher up than this, little stands behind something else.
export const FRONT_BELOW = 260
// The depth picture holds the logarithm of the distance, divided by this.
const SCALE = 20

/** GLSL for materials that may be hidden: `if (behindFront()) discard;` */
export const frontShared = `
uniform highp sampler2D u_front;
// One while the depth picture belongs to this frame. Then whether a pixel holds several samples.
uniform vec2 u_frontState;

float frontAt(ivec2 at) { return texelFetch(u_front, at, 0).r; }

bool behindFront() {
#ifdef SHADOW_MAP
  return false;
#else
  if (u_frontState.x < .5) return false;
  ivec2 at = ivec2(gl_FragCoord.xy);
  float front = frontAt(at);
  // At an edge some samples of a pixel may look past the front.
  if (u_frontState.y > .5) {
    ivec2 last = textureSize(u_front, 0) - 1;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) front = max(front, frontAt(clamp(at + ivec2(x, y), ivec2(0), last)));
  }
  // A hair of room, a five hundredth of the distance. What is that close is painted and sorted out as ever.
  return log2(1.0 / gl_FragCoord.w + 1.0) > front * ${SCALE.toFixed(1)} + .003;
#endif
}
`

const fragment = `
in vec3 v_place;
flat in vec3 v_facing;
flat in ivec2 v_kind;
uniform vec3 u_camera;
uniform float u_frontNear;

bool turnedAway(vec3 n, vec3 toEye, float range, int kind);

void main() {
  vec3 toEye = u_camera - v_place;
  float away = 1.0 / gl_FragCoord.w;
  // What the picture itself leaves out can not hide anything.
  if (away <= u_frontNear || turnedAway(normalize(v_facing), toEye, length(toEye), v_kind.x)) discard;
  gl_FragDepth = log2(away + 1.0) / ${SCALE.toFixed(1)};
}`

export class FrontPass {
  constructor(daylight) {
    this.daylight = daylight
    this.near = 0
    this.state = new Cartesian2()
    this.clear = new ClearCommand({ depth: 1 })
  }

  /** The shader of the streets, but only for depth. vertex: their own vertex shader, so that both agree to the last bit. */
  prepare(context, vertex, turnedAway, attributeLocations) {
    this.program ??= ShaderProgram.fromCache({ context, attributeLocations,
      vertexShaderSource: new ShaderSource({ defines: ['FRONT_PASS'], sources: [vertex] }),
      fragmentShaderSource: new ShaderSource({ sources: [turnedAway, fragment] }) })
    this.renderState ??= RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true, colorMask: { red: false, green: false, blue: false, alpha: false } })
  }

  resize(context) {
    const { drawingBufferWidth: width, drawingBufferHeight: height } = context
    if (this.depth?.width === width && this.depth.height === height) return
    this.framebuffer?.destroy()
    this.depth = new Texture({ context, width, height, pixelFormat: PixelFormat.DEPTH_COMPONENT, pixelDatatype: PixelDatatype.UNSIGNED_INT, sampler: Sampler.NEAREST })
    this.framebuffer = this.clear.framebuffer = new Framebuffer({ context, depthTexture: this.depth })
  }

  /** blocks: the draw commands of the nearest streets. Call before anything of this frame is drawn. */
  draw({ context, camera, cullingVolume }, blocks) {
    this.resize(context)
    this.near = camera.frustum.near
    this.clear.execute(context)
    for (const block of blocks) {
      if (cullingVolume.computeVisibility(block.boundingVolume) === -1) continue
      block.front ??= new DrawCommand({ owner: this, vertexArray: block.vertexArray, offset: block.offset, count: block.count, primitiveType: PrimitiveType.TRIANGLES,
        modelMatrix: block.modelMatrix, shaderProgram: this.program, renderState: this.renderState, uniformMap: { ...block.uniformMap, u_frontNear: () => this.near } })
      block.front.framebuffer = this.framebuffer
      block.front.execute(context)
    }
    this.show(true)
  }

  show(on) {
    this.daylight.front = on ? this.depth : undefined
  }

  destroy() {
    this.show(false)
    this.framebuffer?.destroy()
    this.program?.destroy()
  }
}
