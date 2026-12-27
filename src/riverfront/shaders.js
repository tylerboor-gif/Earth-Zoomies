import { sunShared } from '../daylight.js'
import { airShared, shared, vertexShared } from '../real-place-shaders.js'
import { surfacesShared } from '../surfaces/shader.js'

// Stone, steel, glass and paving of riverfront.js, in the same light and air as the ground around them.
export const frontShaders = [`${shared}${vertexShared}
in vec3 corner;
in vec2 st;
in vec4 facing;
in vec4 tint;
in vec4 extra;
// Where a boat is: metres east and north, height, and the way it faces. All zero for what stands still.
uniform vec4 u_boat;
out vec3 v_place;
out vec2 v_st;
out vec3 v_normal;
flat out int v_material;
flat out vec3 v_tint;
out vec2 v_light;
flat out vec2 v_set;

void main() {
  v_place = corner;
  float c = cos(u_boat.w), s = sin(u_boat.w);
  mat2 turn = mat2(c, s, -s, c);
  v_place = vec3(turn * corner.xy + u_boat.xy, corner.z + u_boat.z);
  v_st = st;
  v_normal = (facing.xyz * 255.0 - 128.0) / 127.0;
  v_normal.xy = turn * v_normal.xy;
  v_material = int(facing.w * 255.0 + .5);
  v_tint = pow(tint.rgb, vec3(2.2));
  v_light = vec2(tint.a, extra.z);
  v_set = extra.xy * 255.0;
  gl_Position = project(v_place);
}`, `${shared}${airShared}${sunShared}${surfacesShared}
in vec3 v_place;
in vec2 v_st;
in vec3 v_normal;
flat in int v_material;
flat in vec3 v_tint;
in vec2 v_light;
flat in vec2 v_set;

float fronthash(vec2 p) { return fract(sin(dot(p, vec2(41.31, 289.17))) * 7351.317); }
float soft(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  f *= f * (3.0 - 2.0 * f);
  return mix(mix(hash(cell), hash(cell + vec2(1.0, 0.0)), f.x), mix(hash(cell + vec2(0.0, 1.0)), hash(cell + 1.0), f.x), f.y);
}
// How much of a pixel a bar covers. Bars thinner than a pixel leave only their average.
float bar(float offset, float reach, float pixel, float period) {
  float sharp = clamp((reach - abs(offset)) / pixel + .5, 0.0, 1.0);
  return mix(sharp, clamp(2.0 * reach / period, 0.0, 1.0), smoothstep(.20, .60, pixel / period));
}

// What the river sees in a window: the sky over a dark far bank.
vec3 mirrorAt(vec3 ray, float height) {
  vec3 sky = skyAt(ray, u_sun);
  float bank = .10 + .22 * soft(vec2(atan(ray.y, ray.x) * 9.0, 3.0)) - clamp((height - 200.0) / 700.0, 0.0, .24);
  vec3 town = mix(vec3(.15, .14, .125), vec3(.27, .245, .21), soft(vec2(atan(ray.y, ray.x) * 23.0, ray.z * 14.0)));
  return mix(town, sky, smoothstep(bank - .015, bank + .015, ray.z));
}

void main() {
  vec3 toEye = u_camera - v_place;
  float range = length(toEye);
  vec3 view = toEye / range, n = normalize(v_normal);
  if (dot(n, view) < 0.0) {
    // Railings and leaves have two sides. The far side of everything else is hidden by its near side.
    if (v_material != 13 && v_material != 12 && v_material != 17) discard;
    n = -n;
  }
  vec2 dx = dFdx(v_st), dy = dFdy(v_st), pixel = clamp(abs(dx) + abs(dy), vec2(.002), vec2(60.0));
  float lean = length(n.xy);
  vec3 along = lean > .02 ? vec3(-n.y, n.x, 0.0) / lean : vec3(1.0, 0.0, 0.0), up = cross(n, along);
  vec3 colour = v_tint;
  float open = v_light.x;
  int m = v_material;
  if (m == 13) {
    // Railing: pickets between two rails.
    float gap = v_set.x / 100.0, wide = v_set.y / 1000.0;
    float there = bar((fract(v_st.x / gap) - .5) * gap, wide, pixel.x, gap);
    if (there < mix(.5, .16, smoothstep(.2, .7, pixel.x / gap))) discard;
  }
  if (m == 17) {
    // A row of turned stone balusters: round, thin at the ends and full below the middle.
    float gap = v_set.x / 100.0, wide = v_set.y / 1000.0, across = (fract(v_st.x / gap) - .5) * gap, tall = clamp((v_st.y - .24) / .66, 0.0, 1.0);
    wide *= .55 + .45 * smoothstep(.0, .3, tall) * (1.0 - smoothstep(.35, .72, tall)) + .35 * smoothstep(.86, .93, tall);
    float there = bar(across, wide, pixel.x, gap);
    if (there < mix(.5, .16, smoothstep(.2, .7, pixel.x / gap))) discard;
    n = normalize(n + along * clamp(across / wide, -1.0, 1.0) * 1.1 * (1.0 - smoothstep(.2, .7, pixel.x / gap)));
    m = 10;
  }
  if (m == 12) {
    // Single leaves, each its own way round, that merge into tufts further off.
    float shown = 0.0, tone = .5, near = 1.0 - smoothstep(.02, .07, pixel.x);
    float tuft = soft(v_st * 2.3) * .55 + soft(v_st * 6.7) * .45;
    if (near > 0.0) for (int k = 0; k < 3; k++) {
      vec2 at = v_st * 5.6 + vec2(float(k) * .37, float(k) * .61), id = floor(at), spot = fract(at) - .5;
      float a = 6.283 * hash(id + float(k) * 17.0), r = hash(id * 1.7 + 3.0 + float(k));
      vec2 leaf = mat2(cos(a), sin(a), -sin(a), cos(a)) * (spot - .16 * (vec2(r, fract(r * 7.0)) - .5));
      if (length(leaf * vec2(2.1, 4.6)) < 1.0 - .25 * leaf.x) { shown = 1.0; tone = .35 + .65 * r + leaf.y; }
    }
    if (mix(step(.47, tuft), shown * step(.30, tuft), near) < .5) discard;
    colour *= mix(.55 + 1.0 * tuft, .55 + .95 * tone, near);
    n = normalize(n + vec3(soft(v_st * 7.0) - .5, soft(v_st * 7.0 + 30.0) - .5, .5) * 1.3);
  }
  float sunny = max(dot(n, u_sun), 0.0) > 0.0 ? sunReach(v_place, n) * smoothstep(.12, .5, open) : 0.0;
  vec3 lit;
  int layer = m == 0 ? SCAN_CONCRETE : m == 1 ? SCAN_LIMESTONE : m == 2 ? SCAN_SLABS : m == 3 ? SCAN_PAVERS : m == 4 ? SCAN_ASPHALT : m == 6 ? SCAN_LAWN
    : m == 7 ? SCAN_BOARDS : m == 10 ? SCAN_LIMESTONE : m == 14 ? SCAN_SLATE : m == 15 ? SCAN_BRICK : -1;
  if (layer >= 0) {
    Scan s = scanned(layer, v_st, dx, dy);
    // Rain leaves long marks on walls, and paving is never of one tone.
    float worn = lean > .5 ? soft(vec2(v_st.x * .9, v_st.y * .07)) * .6 + soft(vec2(v_st.x * 3.7, v_st.y * .22)) * .4 : soft(v_st * .23) * .6 + soft(v_st * 1.1) * .4;
    colour *= .80 + .40 * worn;
    if (m == 0 && lean > .5 && v_set.x > 0.0) {
      // Poured in lifts, with a line where the water stands and rises.
      float tide = v_place.z - v_set.x * .1 - 170.0 + (soft(vec2(v_st.x * .7, 2.0)) - .5) * .35;
      colour *= mix(vec3(.34, .36, .29), vec3(1.0), smoothstep(-.1, .55, tide));
      colour *= 1.0 - .30 * bar((fract(v_st.x / 6.0) - .5) * 6.0, .03, pixel.x, 6.0);
    }
    // Dressed stone and poured concrete are far more even than the rough faces that were scanned.
    if (m < 4 || m == 10) {
      colour *= .80;
      float grey = dot(s.tint, vec3(.3, .6, .1));
      s.tint = mix(vec3(grey), s.tint, .35);
      s.tint = pow(max(s.tint, .01), vec3(m == 2 || m == 3 ? .7 : .32));
      if (m < 2 || m == 10) s.height = mix(.75, s.height, .28);
    }
    if (m == 1) {
      // Sawn blocks in courses, every other one shifted by half, with a groove around each.
      vec2 cell = vec2(1.30, .62), at = v_st / cell;
      at.x += .5 * mod(floor(at.y), 2.0);
      vec2 inside = (fract(at) - .5) * cell, edge = cell * .5 - abs(inside), groove = 1.0 - smoothstep(.012, .032, edge);
      float clear = 1.0 - smoothstep(.02, .09, max(pixel.x, pixel.y));
      colour *= mix(1.0, (.90 + .20 * hash(floor(at))) * (1.0 - .45 * max(groove.x, groove.y)), clear);
      n = normalize(n + (along * sign(inside.x) * groove.x + up * sign(inside.y) * groove.y) * .5 * clear);
    }
    vec3 tilted = scanTilt(n, along, up, s, m == 10 || m < 2 ? .4 : 1.0);
    lit = scanLight(colour * s.tint, tilted, n, s, view, sunny, open);
    if (lean < .3 && n.z > 0.0 && u_airReady.x > 0.0) {
      // From high above the photograph is the truth.
      float high = photoView(v_place) * smoothstep(420.0, 800.0, toEye.z);
      if (high > 0.0) {
        vec4 air = airPhoto(v_place.xy, vec4(0.0), 0.0);
        lit = mix(lit, air.rgb * 1.12, high * air.a);
      }
    }
  } else {
    float gloss = 0.0, base = .04;
    vec3 shine = vec3(1.0);
    vec3 glow = vec3(0.0);
    if (m == 5) {
      // Painted steel: rivets, seams, and rust where water stands.
      float close = 1.0 - smoothstep(14.0, 46.0, range);
      float blotch = soft(v_st * 1.7) * .6 + soft(v_st * 6.1) * .4;
      colour *= .82 + .30 * blotch;
      colour = mix(colour, vec3(.105, .043, .018), smoothstep(.70, .92, soft(v_st * vec2(2.3, .8) + 17.0) * .7 + blotch * .3) * .55);
      if (close > 0.0 && v_set.y > 0.0) {
        float tall = v_set.y / 50.0;
        vec2 spot = vec2((fract(v_st.x / .16) - .5) * .16, min(abs(v_st.y - .07), abs(tall - .07 - v_st.y)));
        float bump = 1.0 - smoothstep(.016, .030, length(spot));
        n = normalize(n + (along * spot.x + up * (v_st.y < tall * .5 ? v_st.y - .07 : v_st.y - tall + .07)) * 26.0 * bump * close);
      }
      gloss = .30;
    } else if (m == 8 || m == 16) {
      // Windows in rows: every pane its own room, behind glass that mirrors the river's sky.
      vec2 cell = v_set / vec2(20.0, 40.0), at = v_st / cell, id = floor(at), inside = (fract(at) - .5) * cell;
      vec2 half_ = m == 16 ? cell * vec2(.29, .33) : cell * .5 - vec2(.045, .05);
      float slab = m == 8 ? bar(inside.y + cell.y * .5 - .02, .42, pixel.y, cell.y) : 0.0;
      float hole = bar(inside.x, half_.x, pixel.x, cell.x) * bar(inside.y, half_.y, pixel.y, cell.y);
      float room = fronthash(id), curtain = step(.45, room) * smoothstep(half_.x * .35, half_.x * .5, abs(inside.x));
      vec3 deep = mix(vec3(.028, .030, .032), vec3(.10, .083, .058), step(.62, fract(room * 7.3)));
      deep = mix(deep, vec3(.36, .34, .30), max(curtain, step(half_.y * (1.0 - 1.7 * fract(room * 3.7)), inside.y) * step(.5, fract(room * 11.0))) * (m == 8 ? .42 : .75));
      deep = deep * open + vec3(1.0, .72, .40) * .35 * step(.93, fract(room * 5.1)) * smoothstep(-half_.y, half_.y, inside.y);
      deep = mix(deep, deep * .4, m == 16 ? smoothstep(half_.y - .5, half_.y, inside.y) : 0.0);
      vec3 wall = m == 16 ? colour * (.85 + .3 * soft(v_st * .6)) : mix(vec3(.13, .135, .14), colour, .3);
      wall = wall * (SUN_COLOUR * max(dot(n, u_sun), 0.0) * sunny + skyLight(n, open));
      vec3 ray = reflect(-view, n);
      float mirror = (m == 8 ? .16 : .06) + .84 * pow(1.0 - max(dot(n, view), 0.0), 5.0);
      vec3 pane = mix(deep * mix(vec3(1.0), colour * 2.4, m == 8 ? .75 : 0.0), mirrorAt(normalize(ray + (fronthash(id + 9.0) - .5) * .012), v_place.z) * mix(vec3(1.0), colour * 2.2, m == 8 ? .5 : 0.0), mirror * mix(.4, 1.0, open));
      pane += SUN_COLOUR * pow(max(dot(ray, u_sun), 0.0), 700.0) * 5.0 * sunny;
      lit = mix(wall, pane, hole);
      out_FragColor = vec4(toDisplay(throughAir(lit + v_light.y * colour * vec3(1.0, .80, .56), toEye, v_place.z)), 1.0);
      return;
    } else if (m == 9) glow = colour * 5.0;
    else if (m == 11) gloss = .75;
    else if (m == 13) gloss = .25;
    lit = colour * (SUN_COLOUR * max(dot(n, u_sun), 0.0) * sunny + skyLight(n, open)) + glow;
    if (m == 12) lit += colour * vec3(.8, 1.0, .3) * SUN_COLOUR * .22 * sunny * (1.0 - max(dot(n, u_sun), 0.0));
    if (gloss > 0.0) {
      vec3 ray = reflect(-view, n);
      float mirror = base + (1.0 - base) * pow(1.0 - max(dot(n, view), 0.0), 5.0);
      lit += (mirrorAt(ray, v_place.z) * mirror * open + SUN_COLOUR * pow(max(dot(ray, u_sun), 0.0), m == 11 ? 220.0 : 24.0) * (m == 11 ? 1.2 : .10) * sunny) * gloss;
    }
  }
  // Lamps under the decks.
  lit += v_light.y * colour * vec3(1.0, .80, .56) * .9;
  out_FragColor = vec4(toDisplay(throughAir(lit, toEye, v_place.z)), 1.0);
}`]
