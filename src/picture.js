import {
  Cartesian2, Cartesian3, Framebuffer, Matrix3, Matrix4, PixelDatatype, PixelFormat, PostProcessStage, PostProcessStageSampleMode, RenderState,
  Sampler, ShaderSource, Texture, TextureMagnificationFilter, TextureMinificationFilter, TextureWrap, BoundingRectangle,
} from 'cesium'
import { cloudShared, skyShared } from './daylight.js'

// Everything that is worked out from the finished frame and its depth: contact shade, beams of
// light, clouds in the round, reflections on water, glow and colour. How much of it runs is
// decided by picture-ladder.js: 0 only colours the frame, 1 adds contact shade and glow,
// 2 adds clouds and reflections, 3 adds beams of light and sharper detail.
const SMOOTH = new Sampler({ wrapS: TextureWrap.CLAMP_TO_EDGE, wrapT: TextureWrap.CLAMP_TO_EDGE,
  minificationFilter: TextureMinificationFilter.LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR })

const depthShared = `
uniform highp sampler2D depthTexture;
in vec2 v_textureCoordinates;

// The point behind a pixel, in the camera's own axes. Above zero in z where nothing was drawn.
vec3 eyeAt(vec2 at) {
  ivec2 size = textureSize(depthTexture, 0);
  ivec2 cell = clamp(ivec2(at * vec2(size)), ivec2(0), size - 1);
  float depth = texelFetch(depthTexture, cell, 0).r;
  vec2 uv = (vec2(cell) + .5) / vec2(size);
  if (depth >= .9999999 || depth <= 0.0) return vec3(uv, 1.0);
  vec4 point = czm_windowToEyeCoordinates(czm_viewport.xy + uv * u_screen, depth);
  return point.xyz / point.w;
}
float gritAt(vec2 pixel) { return fract(52.9829189 * fract(dot(floor(pixel), vec2(.06711056, .00583715)))); }
`

// Red: open air around the point. Green: sunlit air in front of it. Blue: metres away.
const FIELD = `
uniform vec2 u_screen;
uniform highp sampler2D u_sunMap;
uniform mat4 u_sunCascades[4];
uniform vec4 u_sunSplits[2];
uniform float u_beams;
uniform vec3 u_ray;
${depthShared}

void main() {
  vec2 uv = v_textureCoordinates;
  vec3 point = eyeAt(uv);
  bool empty = point.z > 0.0;
  float grit = gritAt(gl_FragCoord.xy);
  float open = 1.0;
  if (!empty && point.z > -520.0) {
    vec2 pixel = 1.0 / vec2(textureSize(depthTexture, 0));
    vec3 e = eyeAt(uv + vec2(pixel.x, 0.0)), w = eyeAt(uv - vec2(pixel.x, 0.0));
    vec3 s = eyeAt(uv + vec2(0.0, pixel.y)), t = eyeAt(uv - vec2(0.0, pixel.y));
    vec3 dx = abs(e.z - point.z) < abs(point.z - w.z) ? e - point : point - w;
    vec3 dy = abs(s.z - point.z) < abs(point.z - t.z) ? s - point : point - t;
    vec3 normal = normalize(cross(dx, dy));
    // Two sizes of shade at once: seams and sills close by, and the foot of a wall or a hedge.
    float reach = clamp(-point.z * .06, 1.3, 7.0);
    float span = reach * czm_projection[1][1] * .5 / -point.z;
    vec2 wide = vec2(u_screen.y / u_screen.x, 1.0) * min(span, .22);
    float blocked = 0.0, turn = grit * 6.2832;
    for (int i = 0; i < 12; i++) {
      float r = (float(i) + .35 + grit * .6) / 12.0, a = turn + float(i) * 2.39996;
      vec3 other = eyeAt(uv + vec2(cos(a), sin(a)) * r * r * wide + vec2(cos(a), sin(a)) * pixel * 1.5);
      if (other.z > 0.0) continue;
      vec3 delta = other - point;
      float far = length(delta), size = max(reach * r, reach * .12);
      float rise = dot(normal, delta) / max(far, .001);
      blocked += clamp(rise - .10 - .0009 * -point.z / max(far, .05), 0.0, 1.0) * (1.0 - smoothstep(size * 1.1, size * 2.6, far));
    }
    open = pow(clamp(1.0 - blocked / 12.0 * 2.5, 0.0, 1.0), 1.25);
    open = mix(open, 1.0, smoothstep(320.0, 520.0, -point.z));
  }

  float lit = 0.0;
  if (u_beams > 0.0 && u_sunSplits[1].w > 0.0) {
    // Walk towards the point and ask the shadow map how much of the air on the way is in the sun.
    vec4 far4 = czm_inverseProjection * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
    vec3 ray = empty ? normalize(far4.xyz / far4.w) : normalize(point);
    float last = empty ? 190.0 : min(length(point), 190.0);
    const float STEPS = 12.0;
    for (float i = 0.0; i < STEPS; i++) {
      float a = (i + grit) / STEPS, along = last * a * a;
      vec3 at = ray * along;
      float depth = -at.z;
      if (depth > u_sunSplits[1].w) break;
      int slice = depth > u_sunSplits[1].z ? 3 : depth > u_sunSplits[1].y ? 2 : depth > u_sunSplits[1].x ? 1 : 0;
      vec3 spot = (u_sunCascades[slice] * vec4(at, 1.0)).xyz;
      lit += step(spot.z - .0004, textureLod(u_sunMap, spot.xy, 0.0).r) * last * 2.0 * a / STEPS * exp(-along * .006);
    }
    lit *= .0075;
  }
  out_FragColor = vec4(open, lit, empty ? 60000.0 : min(length(point), 60000.0), 1.0);
}`

// Light that sunny things throw on their neighbours: green from a lawn on a white wall, red from a brick
// chimney on its roof. Looks around each point in the frame itself, at a quarter of its pixels.
const BOUNCE = `
uniform vec2 u_screen;
uniform sampler2D u_frame;
${skyShared}
${depthShared}

void main() {
  vec3 point = eyeAt(v_textureCoordinates);
  float far = -point.z;
  out_FragColor = vec4(0.0, 0.0, 0.0, point.z > 0.0 ? 60000.0 : min(length(point), 60000.0));
  if (point.z > 0.0 || far > 260.0) return;
  vec2 pixel = 1.0 / vec2(textureSize(depthTexture, 0));
  vec3 e = eyeAt(v_textureCoordinates + vec2(pixel.x, 0.0)), w = eyeAt(v_textureCoordinates - vec2(pixel.x, 0.0));
  vec3 s = eyeAt(v_textureCoordinates + vec2(0.0, pixel.y)), t = eyeAt(v_textureCoordinates - vec2(0.0, pixel.y));
  vec3 dx = abs(e.z - point.z) < abs(point.z - w.z) ? e - point : point - w;
  vec3 dy = abs(s.z - point.z) < abs(point.z - t.z) ? s - point : point - t;
  vec3 normal = normalize(cross(dx, dy));
  float reach = clamp(far * .16, 2.2, 14.0), span = min(reach * czm_projection[1][1] * .5 / far, .34);
  vec2 wide = vec2(u_screen.y / u_screen.x, 1.0) * span;
  float grit = gritAt(gl_FragCoord.xy), turn = grit * 6.2832;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 14; i++) {
    float r = (float(i) + .4 + grit * .5) / 14.0, a = turn + float(i) * 2.39996;
    vec2 uv = v_textureCoordinates + vec2(cos(a), sin(a)) * r * wide;
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) continue;
    vec3 other = eyeAt(uv);
    if (other.z > 0.0) continue;
    vec3 delta = other - point;
    float away = length(delta), facing = max(dot(normal, delta) / max(away, .01) - .04, 0.0);
    // Only the lit side of a thing sends light, and the frame holds little else than what faces the eye.
    vec3 lit = min(fromDisplay(textureLod(u_frame, uv, 0.0).rgb), vec3(4.0));
    sum += lit * facing * (1.0 - smoothstep(reach * .6, reach * 1.5, away));
  }
  out_FragColor.rgb = sum / 14.0;
}`

const CALM_BOUNCE = `
uniform sampler2D u_field;
uniform vec2 u_way;
in vec2 v_textureCoordinates;

void main() {
  vec2 pixel = u_way / vec2(textureSize(u_field, 0));
  vec4 middle = textureLod(u_field, v_textureCoordinates, 0.0);
  vec3 sum = middle.rgb;
  float weight = 1.0;
  for (int i = -4; i <= 4; i++) {
    if (i == 0) continue;
    vec4 near = textureLod(u_field, v_textureCoordinates + pixel * float(i) * 1.5, 0.0);
    float w = exp(-float(i * i) * .08) * max(0.0, 1.0 - abs(near.a - middle.a) / (middle.a * .05 + .10));
    sum += near.rgb * w;
    weight += w;
  }
  out_FragColor = vec4(sum / weight, middle.a);
}`

// Smooths the grain of the field without crossing an edge in depth.
const CALM = `
uniform sampler2D u_field;
uniform vec2 u_way;
in vec2 v_textureCoordinates;

void main() {
  vec2 pixel = u_way / vec2(textureSize(u_field, 0));
  vec4 middle = textureLod(u_field, v_textureCoordinates, 0.0);
  vec2 sum = middle.rg;
  float weight = 1.0;
  for (int i = -3; i <= 3; i++) {
    if (i == 0) continue;
    vec4 near = textureLod(u_field, v_textureCoordinates + pixel * float(i), 0.0);
    float w = exp(-float(i * i) * .16) * max(0.0, 1.0 - abs(near.b - middle.b) / (middle.b * .035 + .06));
    sum += near.rg * w;
    weight += w;
  }
  out_FragColor = vec4(sum / weight, middle.ba);
}`

// Cumulus as real volumes between two heights. Colour is ready for the screen and already
// multiplied by its cover, which is the fourth value.
export const CLOUDS = `
uniform vec2 u_screen;
uniform sampler2D u_heavens;
uniform highp sampler3D u_billows;
uniform vec4 u_spot;
uniform vec4 u_clouds;
uniform vec3 u_sunward;
uniform mat3 u_level;
uniform float u_height;
${skyShared}
${cloudShared}
${depthShared}

// How far inside a heap this point lies, before its billows: a flat floor and a rounded dome.
float bodyAt(vec3 p, float rise) {
  // Lean each layer a little differently, or steep heaps come out as curtains.
  vec2 lean = vec2(sin(p.z * .013 + p.y * .0041), cos(p.z * .011 + p.x * .0037)) * 95.0;
  float cover = cloudCover(u_heavens, p.xy + lean, 1.6);
  return (cover - .73) * 2.9 - pow(rise, 1.6) * 1.0 - .30 * (1.0 - smoothstep(0.0, .06, rise));
}

float densityAt(vec3 p, float rise, float far) {
  float body = bodyAt(p, rise);
  if (body < -.34) return 0.0;
  float billow = textureLod(u_billows, p / 1500.0, 0.0).r * .62 + textureLod(u_billows, p.yzx / 560.0, 0.0).r * .38;
  if (far < 6000.0) billow += (textureLod(u_billows, p.zxy / 190.0, 0.0).r - .5) * .20 * (1.0 - smoothstep(2500.0, 6000.0, far));
  return clamp((body + (billow - .55) * .95) * 6.0, 0.0, 1.0);
}

void main() {
  vec4 target = czm_inverseProjection * vec4(v_textureCoordinates * 2.0 - 1.0, 1.0, 1.0);
  vec3 eye = normalize(target.xyz / target.w), ray = u_level * eye;
  out_FragColor = vec4(0.0);
  float slope = abs(ray.z) < .0008 ? .0008 : ray.z;
  float a = (u_clouds.x - u_height) / slope, b = (u_clouds.x + u_clouds.y - u_height) / slope;
  float from = max(0.0, min(a, b)), to = min(max(a, b), 42000.0);
  if (to <= from) return;
  // Nothing to do behind a wall. Four looks, since one of these pixels covers sixteen.
  vec2 edge = 1.5 / u_screen;
  float wall = 0.0;
  for (int i = 0; i < 4; i++) {
    vec3 point = eyeAt(v_textureCoordinates + edge * vec2(i % 2 == 0 ? -1.0 : 1.0, i / 2 == 0 ? -1.0 : 1.0));
    wall = max(wall, point.z > 0.0 ? 1e6 : length(point));
  }
  to = min(to, wall);
  if (to <= from) return;

  float sun = dot(ray, u_sunward);
  float forward = pow(max(sun, 0.0), 7.0);
  vec3 bright = SUN_COLOUR * (.39 + .80 * forward), shade = vec3(.50, .61, .84) * .60;
  float grit = gritAt(gl_FragCoord.xy);
  vec3 light = vec3(0.0);
  float clear = 1.0, middle = 0.0, weight = 0.0, empty = 9.0, along = from, back = from;
  // Long strides through clear air. On touching a cloud, step back and walk it slowly.
  for (int i = 0; i < 52; i++) {
    float stride = clamp(along * .022, 70.0, 420.0);
    bool slow = empty < 4.0;
    if (slow) stride *= .30;
    if (i == 0) along += stride * grit;
    if (along > to || clear < .03) break;
    vec3 p = vec3(u_spot.xy + u_spot.zw + ray.xy * along, u_height + ray.z * along - u_clouds.x);
    float rise = clamp(p.z / u_clouds.y, 0.0, 1.0);
    float density = densityAt(p, rise, along) * smoothstep(0.0, 90.0, along);
    if (density <= 0.0) {
      empty += 1.0;
      along += stride;
      continue;
    }
    if (!slow && along > back) {
      back = along;
      along = max(from, along - stride * (.72 + .28 * grit));
      empty = 0.0;
      continue;
    }
    empty = 0.0;
    // How much cloud stands between here and the sun.
    vec3 q = p + u_sunward * 45.0;
    float thick = densityAt(q, clamp(q.z / u_clouds.y, 0.0, 1.0), 9000.0) * .9;
    for (float j = 1.0; j < 4.0; j++) {
      q = p + u_sunward * 75.0 * j * j;
      float up = q.z / u_clouds.y;
      if (up < 1.0) thick += clamp((bodyAt(q, up) + .05) * 2.4, 0.0, 1.0) * j * .9;
    }
    float sunny = exp(-thick * .75) * .82 + exp(-thick * .20) * .18;
    vec3 here = bright * sunny + shade * (.34 + .66 * rise);
    float share = 1.0 - exp(-density * stride * .020);
    light += clear * share * here;
    middle += clear * share * along;
    weight += clear * share;
    clear *= 1.0 - share;
    along += stride;
  }
  if (weight <= .002) return;
  float cover = 1.0 - clear;
  light /= weight;
  // Distance melts them into the horizon.
  float air = exp(-middle / weight * .000048);
  light = mix(horizonLight(sun), light, air);
  cover *= smoothstep(0.0, .25, air) * u_clouds.z;
  out_FragColor = vec4(toDisplay(light) * cover, cover);
}`

const GLOW = `
${skyShared}
uniform sampler2D u_from;
uniform vec2 u_way;
uniform float u_first;
in vec2 v_textureCoordinates;

void main() {
  vec2 pixel = 1.0 / vec2(textureSize(u_from, 0));
  vec3 sum = vec3(0.0);
  if (u_first > .5) {
    for (int y = -1; y <= 1; y += 2) for (int x = -1; x <= 1; x += 2) {
      vec3 c = min(fromDisplay(texture(u_from, v_textureCoordinates + vec2(float(x), float(y)) * pixel * 2.0).rgb), vec3(24.0));
      float bright = max(c.r, max(c.g, c.b));
      sum += c * smoothstep(2.6, 7.0, bright);
    }
    out_FragColor = vec4(sum * .25, 1.0);
    return;
  }
  sum = texture(u_from, v_textureCoordinates).rgb * .204;
  for (float i = 1.0; i < 5.0; i++) {
    vec2 step_ = u_way * pixel * (i * 2.0 - .5);
    float w = i < 1.5 ? .180 : i < 2.5 ? .120 : i < 3.5 ? .066 : .032;
    sum += (texture(u_from, v_textureCoordinates + step_).rgb + texture(u_from, v_textureCoordinates - step_).rgb) * w;
  }
  out_FragColor = vec4(sum, 1.0);
}`

const FINISH = `
uniform sampler2D colorTexture;
uniform vec2 u_screen;
uniform sampler2D u_field;
uniform sampler2D u_cloudPicture;
uniform sampler2D u_glow;
uniform sampler2D u_bounce;
uniform vec4 u_parts;
uniform vec4 u_clouds;
uniform vec3 u_sunward;
uniform mat3 u_level;
uniform float u_height;
uniform sampler2D u_waves;
uniform vec4 u_spot;
uniform float u_time;
uniform float u_eyes;
${skyShared}
${depthShared}

uniform float u_exposure;

// A film curve with a straight middle, a soft shoulder and a short toe (after Uchimura).
vec3 filmed(vec3 x) {
  const float P = 1.0, A = 1.12, M = .22, L = .34, C = 1.62, B = .0;
  float l0 = (P - M) * L / A, S0 = M + l0, S1 = M + A * l0, C2 = A * P / (P - S1), CP = -C2 / P;
  vec3 w0 = 1.0 - smoothstep(0.0, M, x), w2 = step(M + l0, x), w1 = 1.0 - w0 - w2;
  return (M * pow(x / M, vec3(C)) + B) * w0 + (M + A * (x - M)) * w1 + (P - (P - S1) * exp(CP * (x - S0))) * w2;
}

vec3 developed(vec3 light, vec2 uv, float grit) {
  // Bright light pales on film. Part of the curve works on brightness alone, or skies and lawns turn to neon.
  float most = max(light.r, max(light.g, light.b)) + 1e-4;
  vec3 single = filmed(light), whole = light / most * filmed(vec3(most)).r;
  vec3 c = mix(whole, single, .72);
  float tone = dot(c, vec3(.2126, .7152, .0722));
  // Cool shade, warm light.
  c *= mix(vec3(.965, .985, 1.055), vec3(1.040, 1.0, .935), smoothstep(.04, .55, tone));
  c = mix(vec3(tone), c, 1.08);
  vec2 rim = uv - .5;
  c *= 1.0 - dot(rim, rim) * .28;
  c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  return clamp(c + (grit - .5) / 255.0, 0.0, 1.0);
}

// Follow a mirrored ray across the frame until it goes behind something.
vec4 mirrored(vec3 point, vec3 ray) {
  float along = .5 + length(point) * .003, before = 0.0;
  for (int i = 0; i < 26; i++) {
    vec3 at = point + ray * along;
    if (at.z > -.3) break;
    vec4 clip = czm_projection * vec4(at, 1.0);
    vec2 uv = clip.xy / clip.w * .5 + .5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
    vec3 found = eyeAt(uv);
    float behind = found.z > 0.0 ? -1.0 : found.z - at.z;
    if (behind > 0.0 && behind < max(2.0, (along - before) * 2.0)) {
      float low = before, high = along;
      for (int j = 0; j < 5; j++) {
        float half_ = (low + high) * .5;
        clip = czm_projection * vec4(point + ray * half_, 1.0);
        vec2 there = clip.xy / clip.w * .5 + .5;
        vec3 seen = eyeAt(there);
        if (seen.z < 0.0 && seen.z > (point + ray * half_).z) { high = half_; uv = there; } else low = half_;
      }
      vec4 colour = textureLod(colorTexture, uv, 0.0);
      // More water is no reflection, only the ray grazing its own surface.
      if (colour.a < .985) {
        before = along;
        along *= 1.30;
        continue;
      }
      // Ripples smear a mirror image up and down.
      float smear = (1.5 + along * .02) / u_screen.y;
      colour = (colour * 2.0 + textureLod(colorTexture, uv + vec2(0.0, smear), 0.0) + textureLod(colorTexture, uv - vec2(0.0, smear), 0.0)) * .25;
      vec2 rim = min(uv, 1.0 - uv);
      return vec4(colour.rgb, smoothstep(0.0, .10, rim.x) * smoothstep(0.0, .06, rim.y));
    }
    before = along;
    along *= 1.30;
  }
  return vec4(0.0);
}

void main() {
  vec2 uv = v_textureCoordinates;
  vec4 frame = texture(colorTexture, uv);
  vec3 colour = frame.rgb;
  vec3 point = eyeAt(uv);
  bool empty = point.z > 0.0;
  vec4 target = czm_inverseProjection * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  vec3 eye = normalize(target.xyz / target.w), ray = u_level * eye;
  float far = empty ? 1e6 : length(point), sun = max(dot(ray, u_sunward), 0.0);
  float grit = gritAt(gl_FragCoord.xy);

  if (u_parts.w > 0.0) {
    vec2 pixel = 1.0 / u_screen;
    vec3 n = textureLod(colorTexture, uv + vec2(0.0, pixel.y), 0.0).rgb, s = textureLod(colorTexture, uv - vec2(0.0, pixel.y), 0.0).rgb;
    vec3 e = textureLod(colorTexture, uv + vec2(pixel.x, 0.0), 0.0).rgb, w = textureLod(colorTexture, uv - vec2(pixel.x, 0.0), 0.0).rgb;
    vec3 low = min(colour, min(min(n, s), min(e, w))), high = max(colour, max(max(n, s), max(e, w)));
    vec3 room = sqrt(clamp(min(low, 1.0 - high) / max(high, .001), 0.0, 1.0)) * -.125 * u_parts.w;
    colour = clamp((colour + (n + s + e + w) * room) / (1.0 + 4.0 * room), low, high);
  }

  vec2 field = vec2(1.0, 0.0);
  vec3 bounced = vec3(0.0);
  if (u_parts.x > 0.0) {
    // Pick the coarse neighbours that lie on the same surface.
    vec2 size = vec2(textureSize(u_field, 0)), at = uv * size - .5, base = floor(at), f = at - base;
    vec3 sum = vec3(0.0);
    float own = min(far, 60000.0);
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(float(i % 2), float(i / 2));
      vec4 near = texelFetch(u_field, clamp(ivec2(base + o), ivec2(0), ivec2(size) - 1), 0);
      float w = (o.x > .5 ? f.x : 1.0 - f.x) * (o.y > .5 ? f.y : 1.0 - f.y) + .002;
      w /= 1.0 + abs(near.b - own) / (own * .004 + .02);
      sum += vec3(near.rg, 1.0) * w;
      bounced += texelFetch(u_bounce, clamp(ivec2(base + o), ivec2(0), ivec2(size) - 1), 0).rgb * w;
    }
    bounced /= sum.z;
    field = sum.xy / sum.z;
  }

  float water = !empty && frame.a < .985 ? (1.0 - frame.a) / .8 : 0.0;
  if (u_parts.y > 0.0 && water > .03) {
    // The same waves as in waterShared, a little calmer so that a shoreline stays readable.
    vec2 at = (u_level * point).xy + u_spot.xy;
    vec2 long_ = texture(u_waves, (at + vec2(1.5, .9) * u_time) / 128.0).xy - .5;
    vec2 chop = texture(u_waves, (at.yx + vec2(-.7, .5) * u_time) / 32.0).xy - .5;
    vec2 slope = (long_ * .09 + chop * .10) * (1.0 - smoothstep(60.0, 420.0, far) * .7);
    vec3 surface = vec3(-slope.x, slope.y, 1.0) * u_level;
    vec3 ray_ = u_level * reflect(eye, normalize(surface));
    // Seen from far off, a tilted wave would throw its ray under the water.
    ray_.z = max(ray_.z, abs(ray.z) * .5 + .002);
    vec4 shore = mirrored(point, normalize(ray_ * u_level));
    colour = mix(colour, shore.rgb * .92, shore.a * clamp(water * 1.25, 0.0, .92) * u_parts.y);
  } else if (u_parts.x > 0.0) {
    // Corners keep out the light of the sky, and hardly that of the sun. What stands around sends some of its own.
    vec3 light = fromDisplay(colour);
    float share = frame.a > 1.0 ? clamp(frame.a - 1.0, 0.0, 1.0) : .6, open = field.x;
    vec3 fromSky = light * share;
    light -= fromSky * (1.0 - open) + (light - fromSky) * (1.0 - open) * .22;
    // The sky's light is known, so dividing by it leaves the colour of the thing itself.
    light += clamp(fromSky / .58, 0.0, 1.0) * bounced * 1.9;
    colour = toDisplay(light);
  }

  // The last of the land melts into the sky, so that the horizon has no hard rim.
  if (!empty && far > 26000.0) {
    float melt = smoothstep(26000.0, 48000.0, far) * (1.0 - smoothstep(2500.0, 7000.0, u_height));
    colour = mix(colour, toDisplay(skyAt(normalize(vec3(ray.xy, 0.0)), u_sunward)), melt);
  }

  if (u_clouds.w > .5) {
    float slope = abs(ray.z) < .0008 ? .0008 : ray.z;
    float entry = max(0.0, min((u_clouds.x - u_height) / slope, (u_clouds.x + u_clouds.y - u_height) / slope));
    if (far > entry) {
      vec2 soft = .75 / vec2(textureSize(u_cloudPicture, 0));
      vec4 cloud = (texture(u_cloudPicture, uv + soft * vec2(1.0, .4)) + texture(u_cloudPicture, uv + soft * vec2(-.4, 1.0))
        + texture(u_cloudPicture, uv - soft * vec2(1.0, .4)) + texture(u_cloudPicture, uv - soft * vec2(-.4, 1.0))) * .25;
      colour = colour * (1.0 - cloud.a) + cloud.rgb;
    }
  }

  // From here on the frame is light again, and the sun is far brighter than paper.
  vec3 light = fromDisplay(colour);
  if (u_parts.x > 0.0 && !empty) {
    // Every spot moves a little away from what lies around it, as when a photograph is developed in parts:
    // shade under trees and eaves gets its depth, and what stands in the sun comes forward.
    vec2 arm = vec2(u_screen.y / u_screen.x, 1.0) * .030;
    float turn = grit * 6.2832, around = 0.0, here = log2(dot(light, vec3(.3, .59, .11)) + .02);
    mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
    for (int i = 0; i < 8; i++) {
      vec2 o = spin * vec2(cos(float(i) * 2.39996), sin(float(i) * 2.39996)) * sqrt((float(i) + .5) / 8.0);
      around += clamp(log2(dot(fromDisplay(textureLod(colorTexture, uv + o * arm, 0.0).rgb), vec3(.3, .59, .11)) + .02) - here, -1.6, 1.6);
    }
    light *= exp2(clamp(around / 8.0, -1.0, 1.0) * -.34);
  }
  if (u_parts.z > 0.0) {
    float through = field.y * (.004 + .34 * pow(sun, 10.0) + .05 * pow(sun, 3.0));
    light += SUN_COLOUR * through * .55;
  }
  if (u_parts.x > 0.0) light += texture(u_glow, uv).rgb * vec3(.105, .092, .078);

  // Under dense trees the eye opens up.
  light *= u_exposure * (1.0 + 1.1 * u_eyes);
  out_FragColor = vec4(developed(light, uv, grit), 1.0);
}`

/** Cesium keeps eight bits for each colour unless its own film is used. This frame has light brighter than white in it. */
function keepBrightLight(scene) {
  const frame = scene._view.sceneFramebuffer, update = frame.update
  frame.update = function (context, viewport, hdr, samples) {
    return update.call(this, context, viewport, hdr || Boolean(context.colorBufferHalfFloat), samples)
  }
}

export class Picture {
  constructor(scene, daylight) {
    this.scene = scene
    this.daylight = daylight
    this.level = 0
    this.targets = {}
    this.commands = {}
    this.sunward = new Cartesian3(0, 0, 1)
    this.toLevel = new Matrix3()
    this.screen = new Cartesian2()
    this.height = 0
    const input = name => () => this.targets[name]?.texture ?? this.scene.context.defaultTexture
    this.view = {
      u_screen: () => this.screen, u_sunward: () => this.sunward, u_level: () => this.toLevel, u_height: () => this.height,
    }
    this.stage = new PostProcessStage({ name: 'earth-picture', fragmentShader: FINISH, sampleMode: PostProcessStageSampleMode.LINEAR,
      uniforms: { ...this.view, u_field: input('calm'), u_cloudPicture: input('clouds'), u_glow: input('glow'), u_bounce: input('bounceCalm'), u_exposure: () => this.exposure, u_clouds: () => this.daylight.clouds,
        u_parts: () => this.parts, u_waves: () => this.daylight.textures?.waves ?? this.scene.context.defaultTexture, u_spot: () => this.daylight.spot,
        u_time: () => this.daylight.time, u_eyes: () => this.eyes } })
    this.parts = { x: 0, y: 0, z: 0, w: 0 }
    this.eyes = 0
    this.exposure = 1.42
    keepBrightLight(scene)
    const finish = this.stage.execute
    this.stage.execute = (context, colour, depth, id) => {
      this.draw(context, colour, depth)
      finish.call(this.stage, context, colour, depth, id)
    }
    scene.postProcessStages.add(this.stage)
  }

  /** level: 0 to 3, from the picture ladder. sun and frame describe the ground around the player. */
  update({ level, sun, frame, height, gloom = 0 }) {
    // Eyes take about a second to get used to the shade of a wood, and to the light outside.
    const now = performance.now()
    this.eyes += (gloom - this.eyes) * (1 - Math.exp(-Math.min(1, (now - (this.seenAt ?? 0)) / 1000) * 2.2))
    this.seenAt = now
    this.level = level
    this.height = height
    Cartesian3.clone(sun, this.sunward)
    // From the camera's axes to east, north and up.
    const turn = Matrix4.getMatrix3(frame, this.scratch ??= new Matrix3())
    Matrix3.transpose(turn, turn)
    Matrix3.multiply(turn, this.scene.camera.inverseViewMatrix ? Matrix4.getMatrix3(this.scene.camera.inverseViewMatrix, this.scratch2 ??= new Matrix3()) : Matrix3.IDENTITY, this.toLevel)
    this.parts.x = level >= 1 ? 1 : 0
    this.parts.y = level >= 2 ? 1 : 0
    this.parts.z = level >= 3 && this.daylight.state.x > 0 ? 1 : 0
    this.parts.w = level >= 3 ? 1 : 0
  }

  target(context, name, width, height, datatype) {
    const known = this.targets[name]
    if (known?.width === width && known.height === height) return known
    known?.framebuffer.destroy()
    const texture = new Texture({ context, width, height, pixelFormat: PixelFormat.RGBA, pixelDatatype: datatype, sampler: SMOOTH })
    return this.targets[name] = { width, height, texture, framebuffer: new Framebuffer({ context, colorTextures: [texture] }),
      state: RenderState.fromCache({ viewport: new BoundingRectangle(0, 0, width, height) }) }
  }

  pass(context, key, source, target, uniforms) {
    const logarithmic = Boolean(this.stage._useLogDepth)
    let made = this.commands[key]
    if (!made || made.logarithmic !== logarithmic) {
      made?.command.shaderProgram.destroy()
      const inputs = {}
      made = this.commands[key] = { logarithmic, inputs, command: context.createViewportQuadCommand(
        new ShaderSource({ defines: [logarithmic ? 'LOG_DEPTH' : ''], sources: [source] }),
        { owner: this, uniformMap: Object.fromEntries(Object.keys(uniforms).map(name => [name, () => inputs[name]()])) }) }
    }
    Object.assign(made.inputs, uniforms)
    made.command.framebuffer = target.framebuffer
    made.command.renderState = target.state
    made.command.execute(context)
  }

  draw(context, colour, depth) {
    const { width, height } = colour
    Cartesian2.fromElements(width, height, this.screen)
    if (this.level < 1) return
    if (colour.sampler !== SMOOTH) colour.sampler = SMOOTH
    const fine = context.halfFloatingPointTexture && context.colorBufferHalfFloat ? PixelDatatype.HALF_FLOAT : PixelDatatype.FLOAT
    const part = scale => [Math.max(1, Math.ceil(width / scale)), Math.max(1, Math.ceil(height / scale))]
    const light = this.lightUniforms ??= this.daylight.uniforms(context)
    const { u_sunMap, u_sunCascades, u_sunSplits, u_spot, u_clouds, u_heavens } = light
    const depthTexture = () => depth

    const field = this.target(context, 'field', ...part(2), fine), rough = this.target(context, 'rough', ...part(2), fine)
    const calm = this.target(context, 'calm', ...part(2), fine)
    this.pass(context, 'field', FIELD, field, { ...this.view, depthTexture, u_sunMap, u_sunCascades, u_sunSplits, u_beams: () => this.parts.z })
    this.across ??= new Cartesian2(1, 0)
    this.down ??= new Cartesian2(0, 1)
    this.pass(context, 'calm-x', CALM, rough, { u_field: () => field.texture, u_way: () => this.across })
    this.pass(context, 'calm-y', CALM, calm, { u_field: () => rough.texture, u_way: () => this.down })

    const bounce = this.target(context, 'bounce', ...part(2), fine), bounceRough = this.target(context, 'bounceRough', ...part(2), fine)
    const bounceCalm = this.target(context, 'bounceCalm', ...part(2), fine)
    this.pass(context, 'bounce', BOUNCE, bounce, { ...this.view, depthTexture, u_frame: () => colour })
    this.pass(context, 'bounce-x', CALM_BOUNCE, bounceRough, { u_field: () => bounce.texture, u_way: () => this.across })
    this.pass(context, 'bounce-y', CALM_BOUNCE, bounceCalm, { u_field: () => bounceRough.texture, u_way: () => this.down })

    if (this.daylight.clouds.w > .5) {
      const clouds = this.target(context, 'clouds', ...part(4), fine)
      this.pass(context, 'clouds', CLOUDS, clouds, { ...this.view, depthTexture, u_spot, u_clouds, u_heavens,
        u_billows: () => this.daylight.textures.billows })
    }

    const bright = this.target(context, 'bright', ...part(4), fine), half = this.target(context, 'half', ...part(8), fine)
    const glow = this.target(context, 'glow', ...part(8), fine)
    this.pass(context, 'bright', GLOW, bright, { u_from: () => colour, u_way: () => this.across, u_first: () => 1 })
    this.pass(context, 'glow-x', GLOW, half, { u_from: () => bright.texture, u_way: () => this.across, u_first: () => 0 })
    this.pass(context, 'glow-y', GLOW, glow, { u_from: () => half.texture, u_way: () => this.down, u_first: () => 0 })
  }

  destroy() {
    for (const { framebuffer } of Object.values(this.targets)) framebuffer.destroy()
    for (const { command } of Object.values(this.commands)) command.shaderProgram.destroy()
    this.targets = {}
    this.commands = {}
  }
}
