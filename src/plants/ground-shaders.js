import { sunShared } from '../daylight.js'
import { yardShared } from '../yards/yard-shaders.js'
import { airShared, shared, vertexShared } from '../real-place-shaders.js'

// Clumps in public/world/plants/ground-plants.webp, four across and two down, as
// tools/plants/bake_ground.py prints them: width over height, and the mean light of a leaf.
export const CLUMPS = [
  { id: 'lawn', wide: 1.71, light: .23 }, { id: 'dandelion', wide: 1.71, light: .22 },
  { id: 'meadow', wide: 1.6, light: .25 }, { id: 'seeded', wide: 1.53, light: .27 },
  { id: 'dry', wide: 1.22, light: .48 }, { id: 'fern', wide: 1.25, light: .09 },
  { id: 'weed', wide: 1.05, light: .13 }, { id: 'desert', wide: 1.71, light: .35 },
]
const list = key => CLUMPS.map(clump => clump[key].toFixed(2)).join(', ')

// First a map of the turf around the player is drawn from above: its colour, and how thickly it
// grows. The plants then read one pixel of it each, instead of every photograph and map again.
// Alpha: 0 is paved, wet or rock, .25 is bare soil, 1 is thick grass.
export const turfShaders = [`
in vec4 position;
in vec2 textureCoordinates;
out vec2 v_at;
void main() { v_at = textureCoordinates; gl_Position = position; }`, `${shared}${airShared}
uniform vec3 u_turfSpot;
uniform vec4 u_slab;
uniform sampler2D u_reliefMap;
uniform sampler2D u_colourMap;
uniform sampler2D u_airWide;
uniform float u_airWideReady;
uniform sampler2D u_grainMap;
${yardShared}
in vec2 v_at;

// The same reading of the photographs as in live-ground-shaders.js, so that grass has the colour of its lawn.
vec3 broad(sampler2D picture, vec2 uv, float level) { return pow(textureLod(picture, uv, level).rgb, vec3(2.2)); }
float greenIn(vec3 c) { return clamp((c.g - (c.r * .62 + c.b * .38)) * 24.0, 0.0, 1.0); }
vec3 clearAir(vec3 c, float known) {
  c = max(c - vec3(.003, .006, .011), 0.0) * vec3(1.26, 1.18, 1.14);
  vec3 leaves = vec3(min(c.g * .80 + c.r * .30, c.g * 1.04), c.g * 1.24, c.b * .62) + vec3(.010, .012, .002);
  return mix(c, leaves, greenIn(c) * (1.0 - known * .45));
}

void main() {
  vec2 p = u_turfSpot.xy + (v_at - .5) * u_turfSpot.z;
  vec2 uv = placeUv(p);
  vec4 cover = textureLod(u_coverMap, uv, 0.0), setting = textureLod(u_coverMap, uv, 3.0);
  vec2 lean = textureLod(u_reliefMap, uv, 0.0).rg * 2.0 - 1.0;
  float steep = 1.0 - sqrt(max(.0025, 1.0 - dot(lean, lean)));
  vec3 patchy = textureLod(u_grainMap, p / 31.0, 2.0).rgb;
  vec3 satellite = broad(u_colourMap, uv, 0.0);
  vec3 colour;
  vec3 season = vec3(1.0);
  float grows, soil = 1.0;
  if (u_live > .5) {
    vec3 orbit = broad(u_colourMap, uv, 3.0);
    float flown = textureLod(u_airWide, uv, 3.5).a * u_airWideReady;
    vec3 match = mix(vec3(1.0), clamp(orbit / max(broad(u_airWide, uv, 3.5), .004), .55, 1.9), .55 * flown);
    vec3 around = clearAir(mix(orbit, broad(u_airWide, uv, 3.0) * match, flown), .5);
    if (u_airReady.x > 0.0 && u_airReady.y > 0.0)
      season = clamp(broad(u_airMid, p * u_airMidFit.zw + u_airMidFit.xy, 4.0) / max(broad(u_airFine, p * u_airFineFit.zw + u_airFineFit.xy, 6.0), .004), .55, 1.8);
    vec4 wide = textureLod(u_airWide, uv, 0.0);
    vec4 air = airPhotos(p, vec4(pow(wide.rgb, vec3(2.2)), wide.a * u_airWideReady), season);
    vec3 picture = clearAir(mix(satellite, air.rgb * match, air.a), air.a);
    float built = 1.0 - setting.a, town = smoothstep(.62, .95, built), homes = smoothstep(.12, .36, built);
    float tone = dot(picture, vec3(.3, .5, .2)), broadTone = dot(around, vec3(.3, .59, .11));
    float growing = clamp(max(smoothstep(.15, .75, greenIn(around)), max(setting.b, cover.b)) + homes * .25 * step(.02, greenIn(around)), 0.0, 1.0);
    vec3 lawn = vec3(.80, 1.12, .44) * (.062 + min(broadTone, .28) * .22), dry = around * mix(1.0, .82, homes);
    float worn = smoothstep(.35, .75, patchy.g + (tone - broadTone) * 1.6);
    colour = mix(dry, mix(lawn, mix(lawn, dry, .30), worn), growing);
    float most = max(picture.r, max(picture.g, picture.b)), least = min(picture.r, min(picture.g, picture.b));
    float grey = (1.0 - smoothstep(.20, .42, (most - least) / max(most, .02))) * smoothstep(.13, .21, tone);
    float paved = max(grey * air.a * homes * (1.0 - growing * .92), town * (1.0 - greenIn(picture)));
    float snow = smoothstep(.50, .66, tone) * (1.0 - smoothstep(.03, .10, picture.r - picture.b));
    // Pale, colourless ground in a photograph is a path, a plaza or a beach, whatever the map says.
    float pale = grey * air.a * smoothstep(.20, .30, tone) * (1.0 - greenIn(picture));
    grows = growing * (1.0 - worn * .35);
    soil = (1.0 - smoothstep(.25, .6, max(paved, pale))) * (1.0 - snow) * (1.0 - smoothstep(.13, .28, steep));
    // Sand has no roots in it: bright and warm, beside water.
    soil *= 1.0 - smoothstep(.02, .2, setting.r) * smoothstep(.16, .26, tone) * (1.0 - growing);
  } else {
    float brightness = dot(satellite, vec3(.3, .5, .2)), greenness = clamp((satellite.g - (satellite.r * .62 + satellite.b * .38)) * 26.0, 0.0, 1.0);
    float rock = max(smoothstep(.20, .42, steep), smoothstep(.085, .16, brightness) * (1.0 - greenness) * smoothstep(.015, .10, steep));
    float meadow = smoothstep(.10, .55, cover.b * (1.0 - rock));
    vec3 floor_ = mix(mix(satellite * 1.25, vec3(.150, .108, .068), .5), vec3(.085, .115, .040), greenness * .55);
    vec3 turf = mix(satellite * 1.5, vec3(.150, .176, .058), .80) * (.70 + patchy.b * .60);
    colour = mix(floor_, turf, meadow);
    grows = max(meadow, greenness * .45 * (1.0 - u_layered));
    soil = 1.0 - smoothstep(.2, .6, rock);
  }
  colour *= (.88 + patchy.b * .24) * mix(1.0, 1.39, grows * u_live);
  soil *= 1.0 - smoothstep(.06, .2, cover.g);
  // Among homes the yard map knows each lawn, and where its drive begins.
  if (u_yardReady > 0.0 && u_live > .5) {
    vec2 at = p * u_yardFit.zw + u_yardFit.xy, inner = min(at, 1.0 - at);
    float yard = u_yardReady * smoothstep(.004, .05, min(inner.x, inner.y));
    vec4 soft = textureLod(u_yardLand, vec3(at, 0.0), 0.0);
    vec3 seen = pow(soft.rgb, vec3(2.2));
    float lush = lushness(seen, soft.a);
    vec3 lawn = yardGround(seen, lush, 1.0, 1.0) * season * 1.12 / (SUN_COLOUR * max(u_sun.z, .2) + SKY_COLOUR);
    lawn = mottled(lawn, texture(u_grainMap, p / 23.0).rgb, texture(u_grainMap, p / 3.1).rgb, lush);
    colour = mix(colour, lawn, yard);
    // Dry grass is grass too. Only where all of it is bare is it desert or a flower bed.
    grows = mix(grows, 1.0 - smoothstep(.40, .75, soft.a), yard) * mix(1.0, smoothstep(.05, .35, lush + .25 * step(seen.r, .16)), yard);
    float open = (1.0 - smoothstep(.36, .46, textureLod(u_yardPaved, at, 0.0).r)) * (1.0 - smoothstep(.5, .6, textureLod(u_yardLand, vec3(at, 1.0), 0.0).a));
    soil = mix(soil, open, yard);
  }
  soil *= 1.0 - smoothstep(.10, .25, cover.r);
  if (all(greaterThan(p, u_slab.xy)) && all(lessThan(p, u_slab.zw)) || inHole(p)) soil = 0.0;
  // The turf photo that the ground shader lays over this is much brighter than the plain colour.
  out_FragColor = vec4(pow(colour, vec3(1.0 / 2.2)), soil * (.25 + .75 * grows));
}`]

// Roads, paths and drives of the detailed streets are cut out of the turf map.
export const pavingShaders = [`
in vec3 corner;
uniform vec4 u_fit;
uniform vec3 u_turfSpot;
void main() { gl_Position = vec4((corner.xy * u_fit.xy + u_fit.zw - u_turfSpot.xy) / u_turfSpot.z * 2.0, 0.0, 1.0); }`,
'void main() { out_FragColor = vec4(0.0); }']

const setting = `
uniform float u_sunMapped;
// The baked light has the shade of trees in it, which the shadow map draws better near by.
vec2 daylightAt(vec2 uv) { vec3 light = textureLod(u_lightMap, uv, 0.0).rgb; return vec2(mix(light.r, light.b, step(.01, u_sunMapped)), light.g); }
uniform vec3 u_turfSpot;
uniform sampler2D u_turfMap;
uniform vec3 u_ring;
uniform vec4 u_groundCover;

// The same plants wrap around the camera, but each one stays put on the ground.
vec2 wrapped(vec2 seed) { return u_camera.xy + (fract(seed - u_camera.xy / u_ring.x) - .5) * u_ring.x; }
vec4 turfAt(vec2 p) {
  vec4 turf = textureLod(u_turfMap, (p - u_turfSpot.xy) / u_turfSpot.z + .5, 0.0);
  return vec4(pow(turf.rgb, vec3(2.2)), turf.a);
}
// The height of the drawn ground: flat triangles of 4 m, which can lie some centimetres off the true
// height. Short grass would sink into them otherwise.
float meshAt(vec2 p) {
  vec2 cell = floor(p / 4.0) * 4.0, f = (p - cell) / 4.0;
  float east = heightAt(cell + vec2(4.0, 0.0)), north = heightAt(cell + vec2(0.0, 4.0));
  if (f.x + f.y < 1.0) {
    float here = heightAt(cell);
    return here + (east - here) * f.x + (north - here) * f.y;
  }
  float last = heightAt(cell + 4.0);
  return last + (north - last) * (1.0 - f.x) + (east - last) * (1.0 - f.y);
}
// Towns, parks and yards are mown. Open country is not.
float wildness(vec2 uv) { return u_live > .5 ? smoothstep(.90, .98, textureLod(u_coverMap, uv, 7.0).a) * smoothstep(.86, .97, textureLod(u_coverMap, uv, 4.0).a) : 1.0; }
vec2 wind(vec2 p) {
  float gust = .6 + .4 * sin(u_time * .55 + p.x * .05 + p.y * .03);
  return vec2(sin(u_time * 1.7 + p.x * .35 + p.y * .2), cos(u_time * 1.3 + p.y * .3)) * .09 * gust;
}
const vec4 NOWHERE = vec4(2.0, 2.0, 2.0, 1.0);
// Two thirds of the plants stand beside or behind the player. They are not worth reading any map for.
bool outOfView(vec2 p) {
  vec4 at = project(vec3(p, u_camera.z));
  return at.w < -2.5 || abs(at.x) > abs(at.w) * 1.05 + 4.0;
}
`

const light = `${sunShared}
vec3 plantLight(vec3 colour, vec3 n, vec3 place, vec2 daylight, float inner) {
  vec3 toEye = u_camera - place;
  daylight.r *= leafReach(place + vec3(0.0, 0.0, .05)) * pilotShade(place);
  float direct = max(dot(n, u_sun), 0.0) * daylight.r * inner;
  float glow = pow(max(dot(-normalize(toEye), u_sun), 0.0), 3.0) * daylight.r * inner;
  vec3 lit = colour * (SUN_COLOUR * direct + skyLight(n, daylight.g * mix(.55, 1.0, inner)));
  return lit + colour * vec3(1.0, 1.05, .40) * SUN_COLOUR * glow * .45;
}
`

/** Single blades of real, bent geometry right around the player. */
export const bladeShaders = [`${shared}${vertexShared}${setting}
in vec3 root;
uniform float u_inner;
in vec3 bend;
in vec4 seed;
out vec3 v_place;
out vec3 v_normal;
out vec3 v_colour;
out vec3 v_light;

void main() {
  vec2 p = wrapped(seed.xy);
  if (outOfView(p)) { gl_Position = NOWHERE; return; }
  vec4 turf = turfAt(p);
  float away = distance(p, u_camera.xy), reach = u_ring.y * mix(.5, 1.0, sqrt(fract(seed.w * 11.3)));
  // Every blade has its own reach, so the lawn thins out instead of ending in a line.
  float edge = (1.0 - smoothstep(reach * .6, reach, away)) * step(u_inner, away);
  float thick = (turf.a - .25) / .75;
  if (thick < .2 || seed.z > thick * 2.2 || edge <= 0.0 || inHole(p)) { gl_Position = NOWHERE; return; }
  vec2 uv = placeUv(p);
  float wild = wildness(uv), own = fract(bend.y * 13.7 + seed.w * 7.0);
  float tall = mix(.055 + .034 * own, .10 + .15 * own * own, wild) * edge * mix(.6, 1.0, thick);
  // Tufts the mower missed, low spots, and long grass where the lawn meets the paving.
  float tuft = sin(p.x * 2.3 + sin(p.y * 1.7) * 1.4) * sin(p.y * 2.6 + sin(p.x * 1.3) * 1.7), rim = smoothstep(.95, .75, thick) * step(.3, thick);
  tall *= mix(1.0 + .45 * tuft + .25 * rim, 1.0, wild);
  float turn = seed.w * 6.2832, c = cos(turn), s = sin(turn);
  vec2 at = p + mat2(c, s, -s, c) * root.xy * u_ring.z;
  float up = root.z, facing = bend.y + turn, lean = bend.z * (.7 + .5 * wild);
  vec2 forward = vec2(cos(facing), sin(facing)), across = vec2(-forward.y, forward.x);
  float height = meshAt(at);
  float range = distance(vec3(at, height), u_camera);
  // A blade never gets thinner than the picture can show, or the lawn would sparkle.
  float half_ = max(mix(.0036, .0046, wild), range * .00125) * (1.0 - up * up * up * .85) * bend.x;
  vec2 over = forward * lean * up * up * tall + wind(at) * up * up * tall * 1.4;
  v_place = vec3(at + over + across * half_, height - .012 + up * tall * (1.0 - .28 * lean * up));
  v_normal = normalize(vec3(across * bend.x * .45 - forward * .25, 1.0));
  // Most blades have the lawn's own colour. A few are yellowed, and all are dark at the root.
  vec3 fresh = turf.rgb * mix(vec3(.80, .90, .78), vec3(1.14, 1.12, .92), fract(own * 5.3));
  vec3 straw = dot(turf.rgb, vec3(.3, .59, .11)) * vec3(1.42, 1.34, .74);
  v_colour = mix(fresh, straw, step(.985 - .22 * u_groundCover.y, own)) * mix(.92, 1.50, up);
  v_light = vec3(daylightAt(uv), mix(.70, 1.0, up));
  gl_Position = project(v_place);
}`, `${shared}${light}
in vec3 v_place;
in vec3 v_normal;
in vec3 v_colour;
in vec3 v_light;

void main() {
  vec3 toEye = u_camera - v_place;
  vec3 lit = plantLight(v_colour, normalize(v_normal), v_place, v_light.rg, v_light.b);
  out_FragColor = vec4(toDisplay(throughAir(lit, toEye, v_place.z)), 1.40);
}`]

/** Cut-out clumps: low tufts and dandelions in the lawn, or meadow plants, ferns and bunch grass. */
export const clumpShaders = [`${shared}${vertexShared}${setting}
in vec3 corner;
in vec4 seed;
out vec3 v_place;
out vec3 v_normal;
out vec2 v_uv;
out vec3 v_colour;
out vec4 v_light;
flat out float v_kind;
const float WIDE[8] = float[8](${list('wide')});

void main() {
  vec2 p = wrapped(seed.xy);
  if (outOfView(p)) { gl_Position = NOWHERE; return; }
  vec4 turf = turfAt(p);
  float edge = 1.0 - smoothstep(u_ring.y * .55, u_ring.y, distance(p, u_camera.xy));
  float thick = max(0.0, (turf.a - .25) / .75);
  vec2 uv = placeUv(p);
  float wild = wildness(uv), roll = fract(seed.w * 17.31 + seed.z * 3.7), size = fract(seed.w * 5.93);
  vec4 cover = textureLod(u_coverMap, uv, 0.0);
  // Under trees the ground is green, but nobody mapped it as grass.
  float shade = wild * (1.0 - smoothstep(.1, .5, cover.b));
  float kind, tall, grows, other = fract(roll * 31.0), splay = .30;
  if (wild < .5) {
    // A mown lawn: a dandelion or a flat weed here and there.
    kind = other < .45 ? 1.0 : 6.0;
    tall = kind < 2.0 ? .085 + .045 * size : .045 + .03 * size;
    splay = kind < 2.0 ? .45 : 1.1;
    grows = .05 * thick * u_groundCover.x;
  } else {
    float green = u_groundCover.x + .001, dry = u_groundCover.y;
    kind = roll * (green + dry) < green ? floor(fract(roll * 9.0) * 3.0) : 4.0;
    kind = kind == 1.0 ? 3.0 : kind;
    tall = (kind < 1.0 ? .15 : .24) + .24 * size * size;
    grows = thick * mix(.8, .30, shade);
    if (shade > .5 && other < u_groundCover.z * .75) { kind = 5.0; tall = .34 + .34 * size; grows = thick * .8; splay = .15; }
    else if (other > .955) { kind = 6.0; tall = .22 + .26 * size; }
    // Dry country: single tufts with bare soil between them.
    if (thick < .35 && u_groundCover.w > .1) { kind = 7.0; tall = .20 + .30 * size; grows = .16 * u_groundCover.w; splay = .2; }
  }
  if (turf.a < .2 || seed.z > grows || edge <= 0.0 || inHole(p)) { gl_Position = NOWHERE; return; }
  float height = meshAt(p);
  vec2 dip = vec2(heightAt(p + vec2(1.5, 0.0)), heightAt(p + vec2(0.0, 1.5))) - height;
  // A clump right in front of the eye would hang there as a blurred sheet.
  float eye = distance(vec3(p, height + tall * .6), u_camera);
  tall *= edge * smoothstep(.45, 1.25, eye);
  int k = int(kind + .5);
  float turn = seed.w * 6.2832, c = cos(turn), s = sin(turn);
  vec2 spun = vec2(corner.x * c - corner.y * s, corner.x * s + corner.y * c);
  float side = corner.x > 0.0 ? 1.0 : 0.0;
  // Each card leans outwards, so that from above there is a rosette and never a cross.
  vec2 out_ = vec2(-spun.y, spun.x) * (side * 4.0 - 2.0) * splay;
  vec2 flat_ = spun * tall * WIDE[k] + (out_ * corner.z + wind(p) * corner.z * corner.z) * tall;
  v_place = vec3(p + flat_, height + dot(dip / 1.5, flat_) - .02 - tall * .03 + corner.z * tall);
  v_normal = normalize(vec3(spun * .5 - dip / 1.5, 1.0));
  if (fract(seed.w * 53.0) > .5) side = 1.0 - side;
  v_uv = vec2((mod(kind, 4.0) + .006 + side * .988) / 4.0, (floor(kind / 4.0) + .996 - corner.z * .99) / 2.0);
  v_colour = turf.rgb * mix(vec3(.88, .95, .9), vec3(1.12, 1.06, .95), fract(seed.w * 29.0));
  v_light = vec4(daylightAt(uv), corner.z, fract(seed.w * 71.0));
  v_kind = kind;
  gl_Position = project(v_place);
}`, `${shared}${light}
in vec3 v_place;
in vec3 v_normal;
in vec2 v_uv;
in vec3 v_colour;
in vec4 v_light;
flat in float v_kind;
uniform sampler2D u_groundPlants;
const float LIGHT[8] = float[8](${list('light')});
// How much a plant keeps its own colour instead of the ground's.
const float OWN[8] = float[8](.10, .30, .42, .50, .70, .85, .85, .75);

void main() {
  vec2 texel = v_uv * vec2(textureSize(u_groundPlants, 0));
  float level = clamp(log2(max(length(dFdx(texel)), length(dFdy(texel)))), 0.0, 5.0);
  vec4 leaf = textureLod(u_groundPlants, v_uv, level);
  // Thin blades average away in the smaller copies, so ask for less cover there.
  if (leaf.a < mix(.46, .32, clamp(level / 4.0, 0.0, 1.0))) discard;
  vec3 scan = pow(leaf.rgb, vec3(2.2));
  int k = int(v_kind + .5);
  float bright = dot(scan, vec3(.3, .59, .11)) / LIGHT[k];
  float own = OWN[k];
  if (k == 1) own = mix(own, 1.0, smoothstep(.15, .35, scan.r - scan.b) * step(scan.g, scan.r));
  vec3 colour = mix(v_colour * clamp(.45 + bright * .65, .4, 1.8), scan * mix(vec3(.62, .66, .50), vec3(.74, .70, .56), v_light.a), own);
  if (k == 5 || k == 6) colour *= 1.35;
  // On dark ground, such as a forest floor, a plant with a colour of its own would glow.
  colour *= mix(1.0, clamp(dot(v_colour, vec3(.3, .59, .11)) / .07, .3, 1.0), own);
  float inner = mix(.55, 1.0, smoothstep(0.0, .7, v_light.z));
  vec3 toEye = u_camera - v_place;
  vec3 lit = plantLight(colour, normalize(v_normal), v_place, v_light.rg, inner);
  out_FragColor = vec4(toDisplay(throughAir(lit, toEye, v_place.z)), 1.40);
}`]
