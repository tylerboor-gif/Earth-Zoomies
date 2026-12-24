import { PostProcessStage, PostProcessStageComposite, PostProcessStageSampleMode } from 'cesium'

const CONTACT = `
uniform sampler2D depthTexture;
in vec2 v_textureCoordinates;

vec3 eyePoint(vec2 at) {
  // This runs at half size, where a sample falls right between two depth pixels. Settle on one,
  // or flat walls come out in stripes.
  vec2 size = vec2(textureSize(depthTexture, 0));
  vec2 uv = (floor(at * size + .01) + .5) / size;
  float depth = texture(depthTexture, uv).r;
  if (depth >= .999999 || depth <= 0.0) return vec3(0.0, 0.0, -100000.0);
  vec4 point = czm_windowToEyeCoordinates(czm_viewport.xy + uv * czm_viewport.zw, depth);
  return point.xyz / point.w;
}

float tap(vec3 point, vec3 outward, vec2 at, float radius) {
  vec3 delta = eyePoint(at) - point;
  float distance = length(delta);
  float obstruction = max(0.0, dot(outward, delta) / max(.03, distance) - .13);
  return obstruction * (1.0 - smoothstep(radius * .25, radius, distance));
}

void main() {
  vec2 uv = v_textureCoordinates;
  vec3 point = eyePoint(uv);
  if (point.z < -210.0) {
    out_FragColor = vec4(1.0);
    return;
  }
  vec2 pixel = 1.0 / vec2(textureSize(depthTexture, 0));
  vec3 dx1 = eyePoint(uv + vec2(pixel.x, 0.0)) - point;
  vec3 dx2 = point - eyePoint(uv - vec2(pixel.x, 0.0));
  vec3 dy1 = eyePoint(uv + vec2(0.0, pixel.y)) - point;
  vec3 dy2 = point - eyePoint(uv - vec2(0.0, pixel.y));
  vec3 normal = normalize(cross(length(dx1) < length(dx2) ? dx1 : dx2, length(dy1) < length(dy2) ? dy1 : dy2));
  float pixelWidth = max(.015, min(length(dx1), length(dx2)));
  float span = clamp(.85 / pixelWidth, 2.0, 27.0);
  vec2 d = span * pixel;
  float ao = tap(point, normal, uv + vec2(d.x, 0.0), 1.6)
    + tap(point, normal, uv - vec2(d.x, 0.0), 1.6)
    + tap(point, normal, uv + vec2(0.0, d.y), 1.6)
    + tap(point, normal, uv - vec2(0.0, d.y), 1.6)
    + tap(point, normal, uv + vec2(d.x, d.y) * .47, 1.0)
    + tap(point, normal, uv - vec2(d.x, d.y) * .47, 1.0)
    + tap(point, normal, uv + vec2(d.x, -d.y) * .47, 1.0)
    + tap(point, normal, uv - vec2(d.x, -d.y) * .47, 1.0);
  float distanceFade = 1.0 - smoothstep(52.0, 205.0, -point.z);
  out_FragColor = vec4(vec3(1.0 - min(.28, ao * .23) * distanceFade), 1.0);
}`

export function createContactShadows() {
  const field = new PostProcessStage({ name: 'earth-contact-field', fragmentShader: CONTACT, textureScale: .5,
    sampleMode: PostProcessStageSampleMode.LINEAR })
  const composite = new PostProcessStage({
    name: 'earth-contact-composite',
    fragmentShader: `uniform sampler2D colorTexture;
uniform sampler2D contactTexture;
in vec2 v_textureCoordinates;
void main() {
  vec4 color = texture(colorTexture, v_textureCoordinates);
  float lighting = texture(contactTexture, v_textureCoordinates).r;
  out_FragColor = vec4(color.rgb * lighting, color.a);
}`,
    uniforms: { contactTexture: field.name },
  })
  return new PostProcessStageComposite({ name: 'earth-contact-shadows', stages: [field, composite], inputPreviousStageTexture: false })
}
