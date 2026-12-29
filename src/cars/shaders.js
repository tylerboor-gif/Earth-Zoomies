import { sunShared } from '../daylight.js'
import { shared, vertexShared } from '../real-place-shaders.js'

// Parked cars: lacquered paint, glass that shows the seats behind it, and the scanned details of the model.
// Parts: 0 paint, 1 details, 2 glass, 3 the dark patch on the ground under a car,
// 4 a body whose picture holds the lines between its panels, and how much of the paint shows.
export const carShaders = [`${shared}${vertexShared}
in vec3 corner;
in vec2 part;
in vec2 bend;
in vec2 st;
in vec4 tone;
// Where one of many cars stands and its heading, then its paint and how far the nose points up.
in vec4 stand;
in vec4 paint;
uniform vec2 u_half;
out vec3 v_place;
out vec3 v_normal;
out vec2 v_st;
out float v_open;
flat out int v_part;
flat out vec3 v_paint;
out vec4 v_tone;

void main() {
  v_part = int(part.x + .5);
  v_open = part.y / 255.0;
  v_st = st;
  v_tone = tone;
  v_paint = paint.rgb;
  vec3 p = v_part == 3 ? vec3(corner.xy * (u_half + .35), 0.0) : corner * .0001;
  vec3 n = vec3(bend, 1.0 - abs(bend.x) - abs(bend.y));
  float fold = max(-n.z, 0.0);
  n.xy += vec2(n.x >= 0.0 ? -fold : fold, n.y >= 0.0 ? -fold : fold);
  float rise = (paint.a * 255.0 - 128.0) / 508.0, c = cos(rise), s = sin(rise);
  p.xz = vec2(p.x * c - p.z * s, p.x * s + p.z * c);
  n.xz = vec2(n.x * c - n.z * s, n.x * s + n.z * c);
  mat2 turn = mat2(cos(stand.w), sin(stand.w), -sin(stand.w), cos(stand.w));
  v_place = vec3(turn * p.xy, p.z) + stand.xyz;
  v_normal = vec3(turn * n.xy, n.z);
  if (v_part == 3) {
    // Streets are moved a hair towards the eye, and this lies on them.
    vec3 ray = u_camera - v_place;
    float range = length(ray);
    v_st = corner.xy;
    v_place += ray / range * min(range * .3, .05 + range * .006);
  }
  gl_Position = project(v_place);
}`, `${shared}
#define SMOOTH_SHADE
${sunShared}
in vec3 v_place;
in vec3 v_normal;
in vec2 v_st;
in float v_open;
flat in int v_part;
flat in vec3 v_paint;
in vec4 v_tone;
uniform sampler2D u_skin;
uniform sampler2D u_shape;
uniform sampler2D u_metal;
uniform vec2 u_half;
// One where the pictures of the details are used, zero for cars that are only a few pixels wide.
uniform float u_fine;
// One between tall fronts, zero among homes and trees.
uniform float u_town;

float grain(vec2 uv) {
  vec2 cell = floor(uv), f = fract(uv);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(cell), hash(cell + vec2(1.0, 0.0)), f.x), mix(hash(cell + vec2(0.0, 1.0)), hash(cell + 1.0), f.x), f.y);
}

// What a car mirrors: the road, a line of homes and trees or of tall fronts, and the sky above. rough: 0 sharp, 1 only its average.
vec3 aroundSeen(vec3 ray, float rough) {
  float climb = ray.z / max(length(ray.xy), .05), blur = .02 + rough * .5;
  vec2 way = normalize(ray.xy + 1e-4);
  float leafy = .20 + .16 * grain(way * 3.0 + 20.0) + .10 * grain(way * 11.0 + 5.0) + .03 * grain(way * 40.0);
  float fronts = .55 + 1.3 * grain(floor(way * 3.5 + .5) + 9.0);
  float line = mix(leafy, fronts, u_town);
  vec3 sky = skyAt(normalize(vec3(ray.xy, max(ray.z, .02))), u_sun);
  sky *= 1.0 + .55 * smoothstep(.5, .85, grain(ray.xy / (abs(ray.z) + .35) * 1.6 + 30.0)) * (1.0 - rough);
  vec3 wall = mix(mix(vec3(.060, .078, .034), vec3(.17, .17, .075), grain(way * 19.0 + climb * 14.0)), mix(vec3(.12, .11, .10), vec3(.34, .29, .23), grain(floor(way * 3.5) + 2.0)), u_town);
  // Fronts and crowns that face the sun are bright.
  wall *= 1.0 + 1.5 * max(-dot(way, normalize(u_sun.xy)), 0.0);
  vec3 seen = mix(wall, sky, smoothstep(line - blur, line + blur, climb));
  vec3 road = mix(vec3(.20, .19, .165), vec3(.36, .33, .27), smoothstep(-1.2, -.1, climb));
  return mix(road, seen, smoothstep(-.02 - blur * .5, .02 + blur * .5, climb));
}

vec3 linear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }

void main() {
  if (v_part == 3) {
    vec2 out_ = (abs(v_st) * (u_half + .35) - u_half + .30) / .62;
    float dark = 1.0 - smoothstep(0.0, 1.0, length(max(out_, 0.0)));
    out_FragColor = vec4(vec3(.012, .012, .013), dark * .72);
    return;
  }
  vec3 toEye = u_camera - v_place;
  float range = length(toEye);
  vec3 ray = -toEye / range, n = normalize(v_normal);
  // Sheets of metal and glass are seen from both sides.
  if (dot(n, ray) > 0.0) n = v_part == 0 || v_part == 4 ? normalize(n - ray * dot(n, ray) * 1.02) : -n;
  vec3 albedo, level = n;
  float rough = .5, metal = 0.0, coat = v_part == 0 ? 1.0 : 0.0;
  if (v_part == 1) {
    vec2 dx = dFdx(v_st), dy = dFdy(v_st);
    if (u_fine > .5) {
      albedo = linear(textureGrad(u_skin, v_st, dx, dy).rgb);
      vec3 shape = textureGrad(u_shape, v_st, dx, dy).rgb;
      metal = textureGrad(u_metal, v_st, dx, dy).r;
      rough = clamp(shape.z, .06, 1.0);
      vec3 px = dFdx(v_place), py = dFdy(v_place);
      vec3 along = px * dy.y - py * dx.y, up = py * dx.x - px * dy.x;
      float size = max(dot(along, along), dot(up, up)), way = dx.x * dy.y - dx.y * dy.x;
      if (size > 0.0 && way != 0.0) {
        vec2 lean = (shape.xy * 2.0 - 1.004) * (1.0 - smoothstep(12.0, 30.0, range)) * sign(way);
        n = normalize(n + (along * lean.x + up * lean.y) / sqrt(size));
      }
    } else albedo = linear(v_tone.rgb);
  } else if (v_part == 4) {
    vec4 tone = v_tone;
    if (u_fine > .5) {
      tone = vec4(texture(u_skin, v_st).rgb, texture(u_metal, v_st).r);
      vec3 shape = texture(u_shape, v_st).rgb;
      metal = shape.x;
      rough = clamp(shape.z, .08, 1.0);
    }
    albedo = linear(tone.rgb + v_paint * tone.a) * .86;
    coat = smoothstep(.12, .45, tone.a);
  } else if (v_part == 2) {
    albedo = vec3(.012, .014, .015);
    rough = .02;
  } else albedo = linear(v_paint) * .86;

  float facing = max(dot(n, u_sun), 0.0), reach = sunReach(v_place, level), open = v_part == 2 ? 1.0 : v_open;
  float seen = max(dot(n, -ray), 0.0), rim = pow(1.0 - seen, 5.0);
  vec3 bounce = reflect(ray, n), half_ = normalize(u_sun - ray);
  float shiny = max(dot(n, half_), 0.0);
  // Corners that see little of the street mirror little of it.
  float clear = smoothstep(.05, .75, open);
  vec3 light = SUN_COLOUR * facing * reach + skyLight(n, open) * 1.15, lit;
  if (v_part == 2) {
    float mirror = .045 + .95 * rim;
    vec3 shown = aroundSeen(bounce, 0.0) + SUN_COLOUR * pow(max(dot(bounce, u_sun), 0.0), 2200.0) * 60.0 * reach;
    if (u_fine < .5) lit = mix(albedo, shown, max(mirror, .12));
    else {
      // Tinted glass: it takes a little of the light from inside and adds what it mirrors.
      float tint = .30, cover = 1.0 - (1.0 - tint) * (1.0 - mirror);
      vec3 colour = toDisplay(throughAir((albedo * tint * (1.0 - mirror) + shown * mirror) / cover, toEye, v_place.z));
      out_FragColor = vec4(colour, cover);
      return;
    }
  } else {
    vec3 plain = vec3(0.0), painted = vec3(0.0);
    if (coat > 0.0) {
      // Flakes in the paint catch the sun over a broad patch. The lacquer on top mirrors the street sharply.
      float bright = dot(albedo, vec3(.333));
      painted = albedo * light;
      painted += mix(albedo, vec3(bright), .3) * (SUN_COLOUR * pow(shiny, 22.0) * .55 * reach + aroundSeen(bounce, .8) * .32 * clear);
      float mirror = .045 + .90 * rim;
      vec3 shown = aroundSeen(bounce, .02) * mix(.12, 1.0, clear);
      shown += SUN_COLOUR * (pow(max(dot(bounce, u_sun), 0.0), 1800.0) * 60.0 + pow(max(dot(bounce, u_sun), 0.0), 90.0) * .35) * reach;
      painted = mix(painted, shown, mirror);
    }
    if (coat < 1.0) {
      float tight = 2.0 / max(rough * rough * rough * rough, .0004);
      vec3 base = mix(vec3(.04), albedo, metal), mirror = base + (max(vec3(1.0 - rough), base) - base) * rim;
      vec3 shown = aroundSeen(normalize(mix(bounce, n, rough * rough)), rough) * clear;
      plain = albedo * (1.0 - metal) * light + mirror * (shown + SUN_COLOUR * facing * reach * min((tight + 2.0) * .125 * pow(shiny, tight), 40.0));
    }
    lit = mix(plain, painted, coat);
  }
  out_FragColor = vec4(toDisplay(throughAir(lit, toEye, v_place.z)), mix(skyShare(n, open * 1.15, facing * reach), 1.0, v_part == 2 ? .6 : mix(.2, .6, coat)));
}`]
