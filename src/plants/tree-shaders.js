import { sunShared } from '../daylight.js'
import { KIND } from './species.js'
import { shared, vertexShared } from '../real-place-shaders.js'

// Trees near by are models, and all others are pictures taken from 36 sides (tools/plants), lit anew here.
const FRAMES = 6, KINDS = 16, COLUMNS = 4
const PINK = KINDS - 1

// Cesium keeps depth on a curve and works it out for each pixel, which stops the graphics card from
// skipping what is hidden. Leaves are small, so their corners are enough. The programs in trees.js say
// LOG_DEPTH_READ_ONLY, so that Cesium leaves them alone.
const depthShared = `
#ifdef COVER
const float LIFT = 0.0;
#else
// The light pass comes a hair nearer than the pass before it, as cards may round the same place differently.
const float LIFT = 3e-5;
#endif
vec4 onScreen(vec3 p) {
  vec4 at = project(p);
#ifndef SHADOW_MAP
  at.z = (2.0 * log2(max(at.w - czm_currentFrustum.x + 1.0, 1e-6)) * czm_oneOverLog2FarDepthFromNearPlusOne - 1.0 - LIFT) * at.w;
#endif
  return at;
}
`

// Reads one packed tree (src/plants/species.js) and decides who draws it.
const setting = `
uniform vec4 u_limits;
struct Tree { vec2 p; float ground, size, wide, seed, sun; int kind; vec2 tone; vec2 turn; };

Tree readTree(vec4 tree) {
  Tree t;
  t.p = (vec2(tree.x, 65535.0 - tree.y) / 65535.0 - .5) * u_place;
  float tone = floor(tree.z / 1024.0), bits = floor(tree.w / 32.0);
  t.size = mod(tree.z, 1024.0) * .1;
  t.tone = vec2(mod(tone, 8.0), floor(tone / 8.0)) / 7.0;
  t.sun = mod(tree.w, 32.0) / 31.0;
  t.kind = int(mod(bits, 16.0));
  t.seed = floor(bits / 16.0) / 128.0;
  // Neighbours of one kind still differ in girth.
  t.wide = .86 + .30 * fract(t.seed * 11.3 + t.p.y * .037);
  float turn = t.seed * 6.2832 + t.p.x;
  t.turn = vec2(cos(turn), sin(turn));
  return t;
}
// How much of the tree the photograph has taken over: trees grow out of it as the player comes down.
float asleep(Tree t) { return smoothstep(t.seed * .45, t.seed * .45 + .55, photoView(vec3(t.p, t.ground))); }
// Trees change detail one at a time, each at its own distance and all at once, never half dissolved.
vec2 limitsOf(Tree t) { return min(t.size * u_limits.xz, u_limits.yw) * (.84 + .16 * fract(t.seed * 7.7)); }
vec3 spin(vec3 q, vec2 turn) { return vec3(q.x * turn.x - q.y * turn.y, q.x * turn.y + q.y * turn.x, q.z); }
vec2 breeze(Tree t, float up) {
  float gust = .65 + .35 * sin(u_time * .5 + t.p.x * .011 + t.p.y * .008);
  return vec2(sin(u_time * 1.1 + t.p.x * .07), cos(u_time * .9 + t.p.y * .06)) * up * up * min(t.size, 14.0) * .0045 * gust;
}
// The photograph's own colour of this crown, over the kind's.
vec3 tintOf(Tree t) {
  vec3 warm = mix(vec3(.88, 1.0, 1.08), vec3(1.14, 1.0, .82), t.tone.y);
  vec3 tint = mix(.70, 1.30, t.tone.x) * warm * (.80 + .40 * fract(t.seed * 31.7));
  // Each tree is its own green, some towards blue and some towards yellow.
  tint *= mix(vec3(.84, .97, 1.12), vec3(1.08, 1.02, .86), fract(t.seed * 57.3 + t.p.x * .013));
  return t.kind == ${PINK} ? mix(vec3(1.0), tint, .35) : tint;
}
const vec4 NOWHERE = vec4(2.0, 2.0, 2.0, 1.0);
`

const light = `
// Leaves catch the sun on their side of the crown, pass some on to the other, and glow against the light.
vec3 leafLight(vec3 colour, vec3 n, float open, float sun, vec3 place, float clear, vec3 toEye) {
  // Trees throw their shadow as a flat picture, so a crown asks for its shade from just outside itself.
  float facing = dot(n, u_sun), reach = sun * mix(.40, 1.0, leafReach(place + u_sun * clear));
  float deep = mix(.12, 1.0, smoothstep(.14, .74, open));
  float direct = max(facing * .84 + .16, 0.0) * deep * reach;
  // Photographs of leaves are taken against the light. In the crown they are a deeper, cooler green.
  colour *= mix(vec3(.58, .72, .62), vec3(.62, .76, .60), open);
  vec3 eye = normalize(toEye);
  float back = max(-dot(eye, u_sun), 0.0), glow = back * back * back * (.35 + .65 * open) * reach;
  // Leaves let through about as much light as they send back, so the side away from the sun is never black.
  float through = max(-facing, 0.0) * .30 * deep * reach + glow * .55;
  vec3 lit = colour * (SUN_COLOUR * direct + skyLight(n, .25 + 1.08 * open));
  // Their waxy side gives back a little white light, or a crown looks cut from felt.
  float wax = max(dot(n, normalize(eye + u_sun)), 0.0);
  wax *= wax;
  wax *= wax;
  wax *= wax * .016 * deep * reach;
  return lit + SUN_COLOUR * (colour * vec3(1.02, 1.04, .50) * through + wax);
}
`

/** A tree near by. One vertex holds its place and sway, slant and openness, and where to read the picture. */
export const meshShaders = [`${shared}${vertexShared}${depthShared}${setting}
in vec4 corner;
in vec4 slant;
in vec2 look;
in vec4 tree;
in float stand;
in vec3 up;
in vec3 side;
uniform float u_whole;
uniform float u_reach[${KINDS}];
out vec3 v_place;
out vec4 v_slant;
out vec2 v_look;
out vec4 v_tint;
flat out vec3 v_bark;
flat out vec3 v_cell;

// Turns one way of a spray across the line of sight. What lies along that line would be seen from its thin side.
vec3 across(vec3 way, vec3 eye) {
  vec3 turned = way - eye * dot(way, eye) * .8;
  return turned * sqrt(dot(way, way) / max(dot(turned, turned), 1e-12));
}

void main() {
  Tree t = readTree(tree);
  t.ground = stand;
  float asleep_ = asleep(t), away = distance(vec3(t.p, t.ground + t.size * .5), u_camera);
  vec2 limits = limitsOf(t);
  bool mine = u_whole > .5 ? away < limits.x : away >= limits.x && away < limits.y;
  if (!mine || asleep_ > .98 || inHole(t.p)) { gl_Position = NOWHERE; return; }
  t.size *= 1.0 - asleep_;
  bool bark = corner.w < 0.0;
  vec3 q = corner.xyz * 1.6;
  vec3 offset = spin(vec3(q.xy * t.wide, q.z), t.turn) * t.size;
  offset.xy += breeze(t, q.z);
  if (!bark) {
    // Sprays nod a little on their own.
    float phase = u_time * 2.1 + dot(q, vec3(17.0, 23.0, 11.0)) + t.seed * 40.0;
    offset += vec3(sin(phase), cos(phase * .83), sin(phase * 1.27) * .7) * corner.w * min(.035, t.size * .004);
  }
  v_place = vec3(t.p, t.ground - .05) + offset;
  float times = 1.0;
  if (dot(up, up) > 0.0) {
    vec3 rise = up * abs(up), reach = side * abs(side);
    vec3 a = spin(vec3(rise.xy * t.wide, rise.z), t.turn) * t.size * .5, b = spin(vec3(reach.xy * t.wide, reach.z), t.turn) * t.size * .5;
    vec3 middle = v_place - a - b, eye = normalize(u_camera - middle);
    v_place = middle + across(a, eye) + across(b, eye);
    // A tall tree has more leaves and not larger ones: the picture of a twig comes as often as it fits.
    if (t.kind <= ${KIND.birch}) times = clamp(floor(2.0 * length(a) / .80 + .5), 1.0, 4.0);
  }
  v_slant = vec4(normalize(spin(vec3(slant.xy / t.wide, slant.z), t.turn)), slant.w);
  v_cell = vec3(floor(look * 4.0), times);
  v_look = bark ? vec2(look.x, look.y * 16.0) : (look * 4.0 - v_cell.xy) * times;
  v_bark = vec3(bark ? 1.0 : 0.0, t.size * u_reach[t.kind] * .62, t.kind == ${KIND.palm} ? 0.0 : 1.0);
  // Real gaps between sprays make a model darker than its picture, most of all between needles.
  float match = t.kind >= ${KIND.pine} && t.kind <= ${KIND.cypress} ? 1.24 : 1.17;
  v_tint = vec4(bark ? vec3(.86 + .28 * fract(t.seed * 31.7)) : tintOf(t) * match, t.sun);
  gl_Position = onScreen(v_place);
}`, `${shared}${sunShared}${light}
uniform sampler2D u_sprayMap;
uniform sampler2D u_barkMap;
in vec3 v_place;
in vec4 v_slant;
in vec2 v_look;
in vec4 v_tint;
flat in vec3 v_bark;
flat in vec3 v_cell;

// How much of a trunk one bark covers in metres, across and up. Eight of them stand side by side in the picture.
const vec2 BARK = vec2(.6, 1.2);

// Mirrored where it ends, so that it has no seam. dx and dy say how fast the spot moves across the screen.
vec3 barkAt(vec2 spot, vec2 dx, vec2 dy, float column) {
  float u = abs(fract(spot.x / BARK.x * .5) - .5) * 2.0;
  vec2 scale = 1.0 / (BARK * vec2(8.0, 1.0));
  return pow(textureGrad(u_barkMap, vec2((column + .02 + .96 * u) / 8.0, spot.y / BARK.y), dx * scale, dy * scale).rgb, vec3(2.2));
}

void main() {
  vec2 dx = dFdx(v_look), dy = dFdy(v_look), at = v_look;
  vec3 placeX = dFdx(v_place), placeY = dFdy(v_place);
  vec3 toEye = u_camera - v_place;
  float range = length(toEye);
  vec4 leaf;
  bool hole = false;
  if (v_bark.x < .5) {
    // A little sharper than usual, or leaves on a slanted spray run together.
    vec2 tile = min(floor(v_look), v_cell.z - 1.0), local = v_look - tile;
    // Every other twig is mirrored, or their stalks would stand in rows.
    if (mod(tile.x + tile.y, 2.0) > .5) local.x = 1.0 - local.x;
    at = (v_cell.xy + clamp(local, .004, .996)) * .25;
    dx *= .25;
    dy *= .25;
    float texels = sqrt(length(dx) * length(dy)) * float(textureSize(u_sprayMap, 0).x), level = clamp(log2(max(texels, 1.0)) - .6, 0.0, 5.0);
    leaf = textureLod(u_sprayMap, at, level);
    // Seen along its edge a spray is a smear of long streaks, so it thins out as it turns away.
    float turned = 2.0 * abs(dx.x * dy.y - dx.y * dy.x) / max(dot(dx, dx) + dot(dy, dy), 1e-16);
    leaf.a *= mix(1.0, smoothstep(.42, .80, turned), v_bark.z);
    // A spray in the player's face loses its leaves from the rims inwards.
    if (leaf.a < mix(1.6, .47 + level * .02, smoothstep(.5, 1.7, range))) hole = true;
  }
  // Written as a choice: after a bare discard the chip may still work out the light.
  if (hole) discard; else {
#ifdef COVER
  // How near it is, in the plain colour of shade. The light comes afterwards, and then what lies behind
  // other leaves is skipped. Where the two passes round differently, a shaded leaf shows and not the sky.
  vec3 plain = v_bark.x > .5 ? vec3(.10, .08, .06) * v_tint.rgb : pow(leaf.rgb, vec3(2.2)) * v_tint.rgb;
  out_FragColor = vec4(toDisplay(plain * skyLight(normalize(v_slant.xyz + vec3(0.0, 0.0, 2e-3)), .30 + .62 * v_slant.w)), 1.0);
#else
  // On thin twigs the slants of two corners can cancel out half way between them.
  vec3 lit, n = normalize(v_slant.xyz + vec3(0.0, 0.0, 2e-3));
  if (v_bark.x > .5) {
    // Laid on from the two sides of the world it faces most, so that it never swirls around knots and forks.
    bool faced = abs(n.x) > abs(n.y);
    vec3 along = faced ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), aside = along.yxz;
    float column = clamp(floor(v_look.x * 8.0), 0.0, 7.0), blend = smoothstep(.72, 1.0, min(abs(n.x), abs(n.y)) / max(max(abs(n.x), abs(n.y)), .01)) * .5;
    vec2 wall = vec2(dot(v_place, along), v_place.z), wallX = vec2(dot(placeX, along), placeX.z), wallY = vec2(dot(placeY, along), placeY.z);
    vec3 colour = barkAt(wall, wallX, wallY, column);
    if (blend > .01) colour = mix(colour, barkAt(vec2(dot(v_place, aside), v_place.z), vec2(dot(placeX, aside), placeX.z), vec2(dot(placeY, aside), placeY.z), column), blend);
    colour *= v_tint.rgb;
    // Bark has a grain that light picks out, read from the picture itself.
    vec3 across = normalize(cross(vec3(0.0, 0.0, 1.0), n) + 1e-4);
    vec2 step_ = vec2(max(.004, range * .0012), 0.0);
    float rough = dot(sqrt(barkAt(wall + step_, wallX, wallY, column)) - sqrt(barkAt(wall - step_, wallX, wallY, column)), vec3(.6)) * (dot(across, along) < 0.0 ? -1.0 : 1.0);
    n = normalize(n - across * rough * 2.2 * (1.0 - smoothstep(8.0, 30.0, range)));
    lit = colour * (SUN_COLOUR * max(dot(n, u_sun), 0.0) * v_tint.a * sunReach(v_place, normalize(v_slant.xyz + vec3(0.0, 0.0, 2e-3))) + skyLight(n, .2 + .8 * v_slant.w));
  } else {
    // Each leaf lies its own way. How bright it is beside its neighbours tells which, so a spray is no longer a flat card.
    float own = dot(leaf.rgb, vec3(.3, .6, .1)) / max(dot(textureLod(u_sprayMap, at, 6.0).rgb, vec3(.3, .6, .1)), .02) - 1.0;
    float near = 1.0 - smoothstep(25.0, 90.0, range);
    own = clamp(own, -.7, .9) * near;
    n = normalize(n + (u_sun + vec3(0.0, 0.0, .4)) * own * .9);
    lit = leafLight(pow(leaf.rgb, vec3(2.2)) * v_tint.rgb, n, clamp(v_slant.w * (1.0 + own * .6), 0.0, 1.0), v_tint.a, v_place, v_bark.y, toEye);
  }
  out_FragColor = vec4(toDisplay(throughAir(lit, toEye, v_place.z)), 1.42);
#endif
  }
}`]

/**
 * A tree further away: one square that faces the player and mixes the three pictures taken from
 * nearest to that side. In the shadow map it faces the sun instead, for near trees too.
 */
export const pictureShaders = [`${shared}${vertexShared}${depthShared}${setting}
in vec2 corner;
in vec4 tree;
uniform float u_share;
uniform float u_grown;
uniform float u_reach[${KINDS}];
out vec3 v_place;
out vec2 v_at0;
out vec2 v_at1;
out vec2 v_at2;
out vec3 v_grain;
flat out vec4 v_spot01;
flat out vec3 v_spot2;
flat out vec3 v_weight;
flat out vec4 v_shift01;
flat out vec2 v_shift2;
flat out vec3 v_right;
flat out vec3 v_up;
flat out vec3 v_out;
flat out vec4 v_tint;

vec3 sideOf(vec2 frame) {
  vec2 g = frame / ${(FRAMES - 1).toFixed(1)} * 2.0 - 1.0;
  vec2 d = vec2(g.x + g.y, g.x - g.y) * .5;
  return normalize(vec3(d, 1.0 - abs(d.x) - abs(d.y)));
}
// Where a point of the square lies on the picture from another side, and how it moves with depth.
void onto(vec2 frame, vec3 q, vec3 d, out vec2 at, out vec2 shift) {
  vec3 side = sideOf(frame), right = normalize(vec3(-side.y, side.x, 0.0)), up = cross(side, right);
  at = vec2(dot(q, right), -dot(q, up));
  shift = vec2(dot(d, right), -dot(d, up));
}

void main() {
  Tree t = readTree(tree);
  t.size *= u_grown;
  t.ground = heightAt(t.p);
  float asleep_ = asleep(t);
  vec3 middle = vec3(t.p, t.ground - .05 + t.size * .5 * (1.0 - asleep_));
  float away = distance(vec3(t.p, t.ground + t.size * .5), u_camera);
#ifdef SHADOW_MAP
  bool mine = true;
#else
  bool mine = away >= limitsOf(t).y;
#endif
  if (!mine || asleep_ > .98 || inHole(t.p)) { gl_Position = NOWHERE; return; }
  t.size *= 1.0 - asleep_;
  t.wide *= mix(1.0, 1.4, 1.0 - u_share);
#ifdef SHADOW_MAP
  vec3 toEye = u_sun;
#else
  vec3 toEye = u_camera - middle;
#endif
  // Into the tree's own space, where it stands unturned and one metre tall.
  vec3 d = vec3((toEye.x * t.turn.x + toEye.y * t.turn.y) / t.wide, (toEye.y * t.turn.x - toEye.x * t.turn.y) / t.wide, max(toEye.z, length(toEye.xy) * .01));
  d = normalize(d + vec3(1e-4, 0.0, 0.0));
  vec3 right = normalize(vec3(-d.y, d.x, 0.0)), up = cross(d, right);
  float reach = u_reach[t.kind];
  vec3 q = right * corner.x + up * corner.y;
  vec3 offset = spin(vec3(q.xy * t.wide, q.z), t.turn) * reach * t.size;
  offset.xy += breeze(t, clamp(q.z * reach + .5, 0.0, 1.0));
  v_place = middle + offset;
  // Seven metres of leaves to a tile, and another part of it for each tree.
  v_grain = vec3(corner * reach * t.size / 7.0 + t.seed * vec2(7.3, 3.7), t.kind >= ${KIND.pine} && t.kind <= ${KIND.cypress} ? 1.0 : 0.0);

  vec3 folded = d / (abs(d.x) + abs(d.y) + abs(d.z));
  vec2 grid = clamp(vec2(folded.x + folded.y, folded.x - folded.y) * .5 + .5, 0.0, 1.0) * ${(FRAMES - 1).toFixed(1)};
  vec2 low = min(floor(grid), ${(FRAMES - 2).toFixed(1)}), f = grid - low;
  vec2 a = low, b = low + (f.x > f.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0)), c = low + 1.0;
  vec3 weight = f.x > f.y ? vec3(1.0 - f.x, f.x - f.y, f.y) : vec3(1.0 - f.y, f.y - f.x, f.x);
  weight *= weight;
  weight /= weight.x + weight.y + weight.z;
  // A tree that is only some pixels tall needs one picture.
  if (away > t.size * 34.0) weight = weight.x >= max(weight.y, weight.z) ? vec3(1.0, 0.0, 0.0) : weight.y >= weight.z ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
#ifdef SHADOW_MAP
  // One picture is enough for a shadow.
  float most = max(weight.x, max(weight.y, weight.z));
  weight = weight.x == most ? vec3(1.0, 0.0, 0.0) : weight.y == most ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
#else
  // A picture with a small say is left out altogether, which saves reading it.
  weight = max(weight - .14, 0.0);
  weight /= weight.x + weight.y + weight.z;
#endif
  v_weight = weight;
  vec2 shift0, shift1, shift2;
  onto(a, q, d, v_at0, shift0);
  onto(b, q, d, v_at1, shift1);
  onto(c, q, d, v_at2, shift2);
  v_shift01 = vec4(shift0, shift1) / reach;
  v_shift2 = shift2 / reach;
  vec2 block = vec2(float(t.kind % ${COLUMNS}), float(t.kind / ${COLUMNS})) * ${FRAMES.toFixed(1)};
  v_spot01 = vec4(block + a, block + b);
  v_spot2 = vec3(block + c, t.size * reach * .62);
  v_right = normalize(spin(vec3(right.xy / t.wide, right.z), t.turn));
  v_up = normalize(spin(vec3(up.xy / t.wide, up.z), t.turn));
  v_out = normalize(spin(vec3(d.xy / t.wide, d.z), t.turn));
  v_tint = vec4(tintOf(t), t.sun);
  gl_Position = onScreen(v_place);
}`, `${shared}${sunShared}${light}
uniform sampler2D u_farColour;
uniform sampler2D u_farShape;
uniform sampler2D u_farGrain;
in vec3 v_place;
in vec2 v_at0;
in vec2 v_at1;
in vec2 v_at2;
in vec3 v_grain;
flat in vec4 v_spot01;
flat in vec3 v_spot2;
flat in vec3 v_weight;
flat in vec4 v_shift01;
flat in vec2 v_shift2;
flat in vec3 v_right;
flat in vec3 v_up;
flat in vec3 v_out;
flat in vec4 v_tint;
const float ACROSS = ${(FRAMES * COLUMNS).toFixed(1)};

vec4 sumColour = vec4(0.0), sumShape = vec4(0.0);
void look(vec2 at, vec2 spot, vec2 shift, float weight, float level) {
  if (weight < .02) return;
  float rim = .5 / 64.0 * exp2(min(level, 3.0));
  vec2 uv = clamp(at * .5 + .5, rim, 1.0 - rim);
  vec4 shape = textureLod(u_farShape, (spot + uv) / ACROSS, max(0.0, level - 1.0));
  // Depth moves each leaf to where it stands in this picture, or crossed pictures would blur.
  uv = clamp(uv + shift * (shape.a * 2.0 - 1.0) * .5, rim, 1.0 - rim);
  vec4 colour = textureLod(u_farColour, (spot + uv) / ACROSS, level);
  float share = weight * colour.a;
  sumColour += vec4(pow(colour.rgb, vec3(2.2)) * share, share);
  sumShape += vec4(shape.rgb, 1.0) * share;
}

#ifdef SHADOW_MAP
// The sun sees one flat picture of each tree, and only its outline counts.
void main() {
  vec2 at = v_weight.x > .5 ? v_at0 : v_weight.y > .5 ? v_at1 : v_at2, spot = v_weight.x > .5 ? v_spot01.xy : v_weight.y > .5 ? v_spot01.zw : v_spot2.xy;
  if (max(abs(at.x), abs(at.y)) > .985) discard;
  float texels = max(length(dFdx(v_at0)), length(dFdy(v_at0))) * .5 * float(textureSize(u_farColour, 0).x) / ACROSS;
  float level = clamp(log2(max(texels, 1.0)), 0.0, 4.0), rim = .5 / 64.0 * exp2(min(level, 3.0));
  float solid = textureLod(u_farColour, (spot + clamp(at * .5 + .5, rim, 1.0 - rim)) / ACROSS, level).a;
  // Light falls through a crown in flecks. The holes between branches are wide, those between leaves are small.
  float leaves = dot(texture(u_farGrain, v_grain.xy * .9).rg, vec2(1.0 - v_grain.z, v_grain.z)), branches = texture(u_farGrain, v_grain.yx * .27 + .4).r;
  if (solid + (leaves - .5) * .9 + (branches - .5) * 1.1 < mix(.46, .36, level / 4.0)) discard;
  out_FragColor = vec4(1.0);
}
#else
void main() {
  float texels = max(length(dFdx(v_at0)), length(dFdy(v_at0))) * .5 * float(textureSize(u_farColour, 0).x) / ACROSS;
  float level = clamp(log2(max(texels, 1.0)), 0.0, 4.0);
  look(v_at0, v_spot01.xy, v_shift01.xy, v_weight.x, level);
  look(v_at1, v_spot01.zw, v_shift01.zw, v_weight.y, level);
  look(v_at2, v_spot2.xy, v_shift2, v_weight.z, level);
  // Seen larger than it was taken, a picture is soft, so leaves of the right size are laid over it.
  float larger = 1.0 - smoothstep(.45, 1.1, texels), leaves = .5;
  if (larger > 0.0) leaves = mix(.5, dot(texture(u_farGrain, v_grain.xy).rg, vec2(1.0 - v_grain.z, v_grain.z)), larger);
  // Twigs in bunches as wide as an arm: they break the outline, stand in the light or lie in the shade of the next one.
  // Without them a crown further off is a smooth ball.
  vec2 bunches = texture(u_farGrain, v_grain.yx * .31 + .37).rg - .5, boughs = textureLod(u_farGrain, v_grain.xy * .11 + .71, 2.0).rg - .5;
  float bunch = (bunches.x * 1.5 + boughs.y * 1.3) * (1.0 - .5 * v_grain.z);
  leaves = .5 + (leaves - .5) * 1.1;
  if (sumColour.a + (leaves - .5) * .55 + bunch * .55 < mix(.46, .36, level / 4.0)) discard; else {
  vec3 colour = sumColour.rgb / sumColour.a * v_tint.rgb * max(.22, .1 + 1.8 * leaves) * clamp(1.0 + bunch * 1.5, .35, 1.9);
  vec3 shape = sumShape.rgb / sumShape.a;
  vec2 lean = shape.xy * 2.0 - 1.0;
  vec3 n = normalize(v_right * lean.x + v_up * lean.y + v_out * sqrt(max(.02, 1.0 - dot(lean, lean))));
  vec3 toEye = u_camera - v_place;
  n = normalize(n + (v_right * bunches.x + v_up * bunches.y) * 1.8);
  vec3 lit = leafLight(colour, n, clamp(shape.z + bunch * .8, 0.0, 1.0), v_tint.a, v_place, v_spot2.z, toEye);
  out_FragColor = vec4(toDisplay(throughAir(lit, toEye, v_place.z)), 1.42);
  }
}
#endif`]
