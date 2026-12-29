const DEG = Math.PI / 180
const METERS_PER_DEGREE = 111195
export const DROP_HEIGHT = 1420

const clamp01 = value => Math.max(0, Math.min(1, value))
function ease(start, end, value) {
  const t = clamp01((value - start) / (end - start))
  return t * t * (3 - 2 * t)
}

export function dropView(elapsed, height, motion) {
  const reveal = 1 - ease(140, 720, height)
  const throughCloud = ease(860, 1010, height) * (1 - ease(1170, 1400, height))
  const turbulence = (.58 + .42 * throughCloud) * (1 - .84 * reveal)
  const scale = motion ? 1 : 0
  return {
    yaw: scale * (.21 * Math.sin(elapsed * 2.3) + .09 * Math.sin(elapsed * 5.7)) * turbulence,
    pitch: -.40 * reveal + scale * .24 * Math.sin(elapsed * 2.5 + .8) * turbulence,
    roll: scale * (Math.PI * 2 * ease(.35, 5.4, elapsed)
      + turbulence * (.42 * Math.sin(elapsed * 3.4) + .11 * Math.sin(elapsed * 7.9))),
    // The view widens as he gains speed.
    fov: scale * (.22 * ease(1420, 60, height) + .08 * throughCloud),
    turbulence: scale * turbulence,
  }
}

const vertices = `#version 300 es
out vec2 screen;
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  screen = corner * 2.0 - 1.0;
  gl_Position = vec4(screen, 0.0, 1.0);
}`

const fragments = `#version 300 es
precision mediump float;

in vec2 screen;
out vec4 picture;
uniform vec3 position;
uniform vec3 forward;
uniform vec3 right;
uniform vec3 up;
uniform vec2 viewScale;
uniform float elapsed;

float hash(vec3 p) {
  p = fract(p * .1031);
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x),
        mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
        mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z
  );
}

void main() {
  const float base = 960.0;
  const float top = 1250.0;
  vec3 ray = normalize(forward + right * screen.x * viewScale.x + up * screen.y * viewScale.y);
  float z = ray.z;
  if (abs(z) < .001) z = z < 0.0 ? -.001 : .001;
  vec2 interval = (vec2(base, top) - position.z) / z;
  float nearT = max(0.0, min(interval.x, interval.y));
  float farT = min(2450.0, max(interval.x, interval.y));
  if (nearT >= farT) {
    picture = vec4(0);
    return;
  }

  float span = farT - nearT;
  float stepT = span / 7.0;
  vec4 cloud = vec4(0);
  for (int stepIndex = 0; stepIndex < 7; ++stepIndex) {
    float t = nearT + (float(stepIndex) + .48) * stepT;
    vec3 samplePoint = position + ray * t;
    vec3 cell = (samplePoint + vec3(elapsed * 5.0, elapsed * 2.0, 0.0)) / vec3(295.0, 295.0, 190.0);
    float broad = noise(cell + vec3(3.7, 1.3, 9.0));
    float detail = noise(cell * 2.25 + vec3(1.8, 4.6, 2.1));
    float fringe = noise(cell * 4.6);
    float height = clamp((samplePoint.z - base) / (top - base), 0.0, 1.0);
    float ceiling = smoothstep(0.0, .26, height) * (1.0 - smoothstep(.58, 1.0, height));
    // The main bank crosses the drop path, with gaps and wisps around the edges.
    vec2 bankOffset = (samplePoint.xy - vec2(-42.0, 36.0)) / vec2(395.0, 515.0);
    float bank = exp(-dot(bankOffset, bankOffset));
    float density = smoothstep(.54, .80, broad * .63 + detail * .26 + fringe * .11 + bank * .30) * ceiling;
    density *= 1.0 - smoothstep(1450.0, 2450.0, t);
    float alpha = 1.0 - exp(-density * stepT * .011);
    float light = clamp(.26 + height * .55 + (1.0 - density) * .22 - detail * .13, 0.0, 1.0);
    vec3 tint = mix(vec3(.44, .53, .67), vec3(.98, .965, .91), light);
    cloud += (1.0 - cloud.a) * vec4(tint * alpha, alpha);
    if (cloud.a > .98) break;
  }
  picture = cloud;
}`

function compile(gl, stage, source) {
  const shader = gl.createShader(stage)
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader))
  return shader
}

function localDirection(vector, sinLat, cosLat, sinLon, cosLon) {
  return [
    -sinLon * vector.x + cosLon * vector.y,
    -sinLat * cosLon * vector.x - sinLat * sinLon * vector.y + cosLat * vector.z,
    cosLat * cosLon * vector.x + cosLat * sinLon * vector.y + sinLat * vector.z,
  ]
}

export class DropClouds {
  constructor(canvas) {
    this.canvas = canvas
  }

  initialize() {
    const gl = this.canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false })
    if (!gl) return false
    const program = gl.createProgram()
    const vertex = compile(gl, gl.VERTEX_SHADER, vertices)
    const fragment = compile(gl, gl.FRAGMENT_SHADER, fragments)
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    gl.deleteShader(vertex)
    gl.deleteShader(fragment)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program))
    gl.useProgram(program)
    this.gl = gl
    this.locations = Object.fromEntries(
      ['position', 'forward', 'right', 'up', 'viewScale', 'elapsed'].map(name => [name, gl.getUniformLocation(program, name)]),
    )
    return true
  }

  /** Draws them once, unseen, so that the first drop does not have to wait for them. */
  warmUp(camera, quality) {
    this.draw(camera, { lat: 0, lon: 0, ground: 0, elapsed: 0 }, quality)
    this.hide()
  }

  hide() {
    this.canvas.hidden = true
  }

  draw(camera, drop, quality, elevationOffset = 0) {
    if (this.failed) return
    if (!this.gl) {
      try {
        if (!this.initialize()) this.failed = true
      } catch (error) {
        this.failed = true
        console.warn('Drop clouds could not start.', error)
      }
      if (this.failed) return
    }
    const { gl, locations, canvas } = this
    const { clientWidth, clientHeight } = canvas.parentElement
    if (!clientWidth || !clientHeight) return
    const limit = { low: 345, balanced: 560, high: 760, phone: 420 }[quality] ?? 560
    const width = Math.min(clientWidth, limit)
    const height = Math.max(1, Math.round(width * clientHeight / clientWidth))
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
      gl.viewport(0, 0, width, height)
    }
    canvas.hidden = false

    const cameraPosition = camera.positionCartographic
    const sinLat = Math.sin(cameraPosition.latitude)
    const cosLat = Math.cos(cameraPosition.latitude)
    const sinLon = Math.sin(cameraPosition.longitude)
    const cosLon = Math.cos(cameraPosition.longitude)
    const lonOffset = ((cameraPosition.longitude / DEG - drop.lon + 540) % 360) - 180
    const vertical = Math.tan((camera.frustum.fovy ?? camera.frustum.fov ?? Math.PI / 3) * .5)
    gl.uniform3f(locations.position, lonOffset * METERS_PER_DEGREE * cosLat,
      (cameraPosition.latitude / DEG - drop.lat) * METERS_PER_DEGREE, cameraPosition.height - drop.ground - elevationOffset)
    gl.uniform3fv(locations.forward, localDirection(camera.directionWC, sinLat, cosLat, sinLon, cosLon))
    gl.uniform3fv(locations.right, localDirection(camera.rightWC, sinLat, cosLat, sinLon, cosLon))
    gl.uniform3fv(locations.up, localDirection(camera.upWC, sinLat, cosLat, sinLon, cosLon))
    gl.uniform2f(locations.viewScale, vertical * clientWidth / clientHeight, vertical)
    gl.uniform1f(locations.elapsed, drop.elapsed)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
}
