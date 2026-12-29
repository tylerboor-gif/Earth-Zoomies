import { facadeShared } from './facade-shaders.js'
import { signShared } from './sign-shaders.js'
import { sunShared } from '../daylight.js'
import { surfacesShared } from '../surfaces/shader.js'
import { airShared, shared, vertexShared } from '../real-place-shaders.js'
import { streetShared } from './street-shaders.js'
import { homesShader } from './homes-shaders.js'
import { frontShared } from './front-pass.js'

// The far sides of a building are behind its near sides, and painting them would be half of all the work downtown.
export const turnedAway = `
bool turnedAway(vec3 n, vec3 toEye, float range, int kind) {
  bool solid = kind == 19 || kind > 0 && kind < 19 && kind != 6 && kind != 7 && kind != 14;
  return solid && dot(n, toEye) < -.012 * range;
}
`

// Walls, windows, roofs and roads of the streets around the player, lit by the
// same sun and seen through the same air as the ground they stand on.
export const cityShaders = [`${shared}${vertexShared}
in vec3 corner;
in vec2 st;
in vec2 size;
in vec4 tint;
in vec4 facing;
in vec4 kind;
in vec2 anchor;
#ifdef CROWD
// Where one of many copies stands and how far it is turned, then its paint and a number of its own.
in vec4 stand;
in vec4 paint;
#endif
uniform vec4 u_ground;
uniform vec4 u_paved;
uniform vec4 u_photoA[4];
uniform vec4 u_photoB[4];
uniform vec4 u_photoC[4];
out vec3 v_place;
// Where the paving really lies, before it is moved towards the eye, so that its stones stay put.
out vec2 v_spot;
out vec2 v_st;
flat out vec4 v_tint;
flat out vec3 v_facing;
out vec3 v_body;
flat out ivec2 v_kind;
flat out ivec2 v_extra;
flat out vec2 v_size;
out float v_view;
flat out vec4 v_roof;
uniform vec2 u_airReady;
uniform vec4 u_airMidFit;
uniform vec4 u_airFineFit;
uniform sampler2D u_airMid;
uniform sampler2D u_airFine;

// The colour of a whole roof, from a few spots around its middle. Trees that hang over it do not count.
vec4 roofFrom(sampler2D photo, vec4 fit, vec2 middle, float level) {
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 5; i++) {
    vec2 uv = (middle + (i == 0 ? vec2(0.0) : 2.6 * vec2(cos(float(i) * 1.571), sin(float(i) * 1.571)))) * fit.zw + fit.xy;
    vec4 found = textureLod(photo, uv, level);
    vec3 c = found.rgb;
    bool inside = all(greaterThan(uv, vec2(.01))) && all(lessThan(uv, vec2(.99)));
    float good = found.a * step(c.g, max(c.r, c.b) + .025) * step(.16, dot(c, vec3(.333)));
    if (inside) sum += vec4(c, 1.0) * good;
  }
  return sum.a > 0.0 ? vec4(sum.rgb / sum.a, min(1.0, sum.a / 2.0)) : vec4(0.0);
}

bool within(vec2 p, vec4 region) { return region.z > region.x && all(greaterThanEqual(p, region.xy)) && all(lessThanEqual(p, region.zw)); }

void main() {
  v_place = corner;
  v_st = st;
  v_tint = tint;
  v_facing = (facing.xyz * 255.0 - 128.0) / 127.0;
  vec2 around = anchor;
#ifdef CROWD
  mat2 turn = mat2(cos(stand.w), sin(stand.w), -sin(stand.w), cos(stand.w));
  v_place = vec3(turn * corner.xy, corner.z) + stand.xyz;
  v_facing.xy = turn * v_facing.xy;
  around = vec2(stand.x / u_place.x + .5, .5 - stand.y / u_place.y);
  v_tint = vec4(tint.r > .99 && tint.g < .01 && tint.b > .99 ? paint.rgb : tint.rgb, paint.a);
#endif
  v_spot = v_place.xy;
  v_body = v_facing;
  v_kind = ivec2(kind.xy);
  // Lane count or depth, and the family or street style.
  v_extra = ivec2(kind.zw);
  v_size = size;
  // Photographed districts bring their own buildings.
  vec2 spot = u_ground.xy + around * u_ground.zw;
  bool hidden = v_kind.x >= 30 && within(spot, u_paved);
  if (v_kind.x < 30) for (int i = 0; i < 4; i++) hidden = hidden || within(spot, u_photoA[i]) || within(spot, u_photoB[i]) || within(spot, u_photoC[i]);
  // Homes rise out of the photograph as the player comes down.
  // Their roofs wear the same picture, so from above only the shape changes.
  if (v_kind.x < 30) {
#ifdef CROWD
    vec2 foot = vec2(anchor.x - .5, .5 - anchor.y) * u_place;
#else
    // The homes of one tile rise together. anchor only says where a roof finds its colour.
    vec2 foot = vec2(-.5, .5) * u_place;
#endif
    float view = photoView(vec3(foot, corner.z));
    v_place.z -= kind.z * smoothstep(tint.w * .45, tint.w * .45 + .55, view);
    v_view = 0.0;
  } else {
    // Seen from above, a street keeps the photograph until the player is low enough to see its markings.
    vec3 down = u_camera - corner;
    float height = length(down);
    v_view = max(smoothstep(.15, .75, photoView(corner)), (v_kind.x > 36 ? 0.0 : smoothstep(.40, .70, down.z / height) * smoothstep(110.0, 280.0, height)));
  }
  v_roof = vec4(0.0);
#ifndef FRONT_PASS
  if (v_kind.x >= 20 && v_kind.x < 30 && (v_kind.y & 16) == 0) {
    vec2 middle = vec2(anchor.x - .5, .5 - anchor.y) * u_place;
    if (u_airReady.y > 0.0) v_roof = roofFrom(u_airFine, u_airFineFit, middle, 1.5);
    if (v_roof.a == 0.0 && u_airReady.x > 0.0) v_roof = roofFrom(u_airMid, u_airMidFit, middle, 0.0);
  }
#endif
  // Roads lie flat on the ground. Moved a hair towards the eye they stay clear of it from any distance.
  if (v_kind.x >= 30) {
    vec3 ray = u_camera - v_place;
    float range = length(ray);
    v_place += ray / range * min(range * .2, .03 + range * .004);
  }
  // A wire is a ribbon that always turns its face to the eye, and never gets thinner than a pixel.
  if (v_kind.x == 18) {
    vec3 ray = u_camera - v_place;
    float range = length(ray);
    v_place += normalize(cross(v_facing, ray)) * st.x * max(st.y, range * .00050) * (1.0 - smoothstep(150.0, 230.0, range));
    v_facing = v_body = vec3(0.0, 0.0, 1.0);
  }
  gl_Position = hidden ? vec4(2.0, 2.0, 2.0, 1.0) : project(v_place);
#if defined(CORNER_DEPTH) && !defined(SHADOW_MAP)
  if (!hidden) gl_Position.z = cornerDepth(gl_Position.w);
#endif
}`, `${shared}${airShared}${sunShared}${surfacesShared}${signShared}${frontShared}${turnedAway}
uniform sampler2D u_surfaces;
in vec3 v_place;
in vec2 v_spot;
flat in vec4 v_roof;
in vec2 v_st;
flat in vec4 v_tint;
flat in vec3 v_facing;
// The same, but blended between the corners, for round things.
in vec3 v_body;
flat in ivec2 v_kind;
flat in ivec2 v_extra;
flat in vec2 v_size;
in float v_view;

float surfaceNoise(vec2 cell) {
    return fract(52.9829189 * fract(dot(cell, vec2(0.06711056, 0.00583715))));
}

float tileGrain(vec2 uv) {
    vec2 cell = floor(uv);
    vec2 f = fract(uv);
    vec2 blend = f * f * (3.0 - 2.0 * f);
    return mix(mix(surfaceNoise(cell), surfaceNoise(cell + vec2(1.0, 0.0)), blend.x),
        mix(surfaceNoise(cell + vec2(0.0, 1.0)), surfaceNoise(cell + vec2(1.0)), blend.x), blend.y);
}

float distanceToBox(vec2 uv, vec2 radius) {
    vec2 d = abs(uv) - radius;
    return max(d.x, d.y);
}

float covered(float distanceToEdge, float aa) {
    return 1.0 - smoothstep(-aa, aa, distanceToEdge);
}

vec2 surfaceUv(float tile, vec2 uv, float normalRow) {
  vec2 cell = vec2(mod(tile, 3.0), 3.0 - floor(tile / 3.0) - normalRow);
  // The eight-pixel wrap gutter keeps bilinear samples inside their material.
  return (cell + (vec2(8.0) + fract(uv) * 384.0) / 400.0) / vec2(3.0, 4.0);
}

// A photographed material, as a ratio around its own average, so any colour of paint can wear it.
vec3 surface(vec3 base, vec2 uv, float tile, float range, float strength) {
  if (range > 260.0) return base;
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  float detail = (1.0 - smoothstep(.06, .30, max(length(dx), length(dy)))) * (1.0 - smoothstep(110.0, 260.0, range));
  if (detail < .004) return base;
  vec2 scale = vec2(384.0 / 400.0) / vec2(3.0, 4.0);
  vec3 photo = textureGrad(u_surfaces, surfaceUv(tile, uv, 0.0), dx * scale, dy * scale).rgb;
  vec3 bump = textureGrad(u_surfaces, surfaceUv(tile, uv, 2.0), dx * scale, dy * scale).rgb * 2.0 - 1.0;
  vec3 average = tile < .5 ? vec3(.60, .58, .52) : tile < 1.5 ? vec3(.64, .50, .40) : tile < 2.5 ? vec3(.64, .59, .53)
    : tile < 3.5 ? vec3(.36, .36, .34) : tile < 4.5 ? vec3(.25, .25, .24) : vec3(.56, .50, .46);
  vec3 ratio = photo / average;
  ratio = mix(vec3(dot(ratio, vec3(.333))), ratio, .4) * (.62 + .42 * dot(normalize(bump), normalize(vec3(-.4, .55, .75))) * 1.25);
  return base * mix(vec3(1.0), clamp(ratio, .3, 1.8), detail * strength);
}

vec3 shadePhotoSurface(vec3 base, vec2 uv, float tile, float range, float blend) { return surface(base, uv, tile, range, blend); }

vec3 masonry(vec3 base, vec2 uv, float style, float seed, float detail) { return base; }

vec3 shadeFacade(vec3 base, vec2 uv, float style, float distance) {
    float seed = fract(v_tint.a * 13.7);
    bool house = style < 1.5;
    bool glazing = style > 2.5 && style < 3.5;
    bool industrial = style > 4.5;
    float nearDetail = 1.0 - smoothstep(56.0, 240.0, distance);
    float storey = house ? 2.87 : glazing ? 3.78 : 3.33;
    float bay = house ? 2.75 : glazing ? 1.72 : industrial ? 5.70 : 3.08;
    vec2 grid = uv / vec2(bay, storey) + vec2(seed * 0.62, -0.02);
    vec2 uvPixel = max(fwidth(uv), vec2(0.009));
    float aa = clamp(max(uvPixel.x, uvPixel.y), 0.012, 0.26);
    float detail = 1.0 - smoothstep(0.35, 1.35, max(uvPixel.x, uvPixel.y));
    // Past the point where single windows blur, keep the darker tone that they add up to.
    vec3 blurred = mix(base, vec3(0.20, 0.25, 0.29), glazing ? 0.62 : house ? 0.14 : 0.30);
    float floorLevel = floor(grid.y);
    vec2 panel = (fract(grid) - vec2(0.5)) * vec2(bay, storey);
    vec2 opening = house ? vec2(0.58, 0.72) : glazing ? vec2(0.76, 1.53) :
        industrial ? vec2(0.87, 0.52) : vec2(0.86, 1.04);
    bool streetLevel = uv.y < 4.25 && !house && !industrial;
    if (streetLevel) {
        float storefront = uv.x / (glazing ? 3.45 : 3.84) + seed;
        panel = vec2((fract(storefront) - 0.5) * (glazing ? 3.45 : 3.84), uv.y - 1.87);
        opening = vec2(glazing ? 1.47 : 1.40, 1.66);
    }
    float bayShade = surfaceNoise(vec2(floor(grid.x), floorLevel) + seed * 14.0);
    vec3 material = glazing ? mix(base, vec3(0.22, 0.25, 0.27), 0.34) : masonry(base, uv, style, seed, nearDetail);
    if (!glazing) {
        bool siding = house && seed > 0.44;
        bool brick = !siding && (house || (style < 2.5 && seed < 0.68));
        float textureTile = siding ? 0.0 : brick ? 1.0 : 2.0;
        float repeatMeters = siding ? 1.0 : brick ? 4.0 : 1.805;
        vec2 textureUv = uv / repeatMeters + vec2(seed, seed * 0.71);
        material = shadePhotoSurface(material, textureUv, textureTile, distance, 0.92);
    }
    float plinth = 1.0 - smoothstep(0.43, 0.54, uv.y);
    material = mix(material, base * 0.57 + vec3(0.055), plinth * 0.81);
    float stringCourse = covered(abs(fract(grid.y) - 0.07) * storey - 0.055, aa);
    if (!glazing) material = mix(material, base * 1.25, stringCourse * 0.41 * detail);
    float cornice = covered(abs(uv.y - 3.87) - 0.105, aa) * detail;
    if (streetLevel || (!house && floorLevel == 1.0)) {
        material = mix(material, base * 1.24 + vec3(0.045), cornice * 0.82);
    }

    // No windows in the last strip under the roof when a whole storey does not fit there.
    if (!streetLevel && (floorLevel + 1.0) * storey > v_size.y + 0.4 && floorLevel > 0.5) opening = vec2(-9.0);
    float panelEdge = distanceToBox(panel, opening);
    float surround = covered(panelEdge - (house ? 0.11 : 0.15), aa) * detail;
    float aperture = covered(panelEdge, aa) * detail;
    float sill = covered(distanceToBox(panel - vec2(0.0, -opening.y - 0.035), vec2(opening.x + 0.13, 0.045)), aa) * detail;
    material = mix(material, base * (house ? 1.07 : 1.20) + vec3(0.11), max(surround - aperture, sill) * 0.78);
    float fresnel = 0.15;
    vec2 offset = vec2(0.0);
    if (aperture > 0.001) {
        vec2 pane = panel - offset;
        float innerEdge = distanceToBox(pane, opening - vec2(0.055));
        float paneMask = covered(innerEdge, aa);
        float jamb = 1.0 - paneMask;
        float reflectedBand = smoothstep(0.18, 0.87, fract((uv.x + uv.y * 0.69) * 0.097 + fresnel * 0.73 + seed));
        float horizon = smoothstep(-0.72, 0.94, pane.y + uv.y * 0.012);
        vec3 glass = mix(vec3(0.085, 0.108, 0.122), vec3(0.29, 0.47, 0.61), horizon);
        glass *= 0.63 + bayShade * 0.22 + reflectedBand * 0.25 + fresnel * 0.46;
        glass = mix(glass, vec3(0.52, 0.41, 0.25) * 0.58, step(0.80, bayShade) * (1.0 - fresnel) * 0.58);
        float mullion = covered(abs(pane.x) - (glazing ? 0.035 : 0.025), aa);
        float transom = covered(abs(pane.y - opening.y * 0.43) - 0.027, aa);
        vec3 frame = mix(base * 0.62, vec3(0.48, 0.52, 0.51), glazing ? 0.67 : 0.32);
        glass = mix(glass, frame, max(mullion, transom) * detail);
        vec3 recess = mix(glass, base * (0.23 + 0.24 * fresnel), jamb * 0.96);
        material = mix(material, recess, aperture);
    }
    if (house && uv.y < 2.6) {
        vec2 door = vec2((fract(uv.x / 7.8 + seed) - 0.43) * 7.8, uv.y - 0.93);
        float doorCell = covered(distanceToBox(door, vec2(0.51, 1.08)), aa) * nearDetail;
        float doorFrame = covered(distanceToBox(door, vec2(0.59, 1.15)), aa) * nearDetail;
        vec3 doorColor = mix(base * 0.31, vec3(0.25, 0.30, 0.25), seed);
        float panels = covered(abs(fract(door.y * 1.6) - 0.03) - 0.03, aa);
        material = mix(material, base * 0.69 + vec3(0.16), doorFrame - doorCell);
        material = mix(material, doorColor * (0.94 - panels * 0.17), doorCell);
    }
    return mix(blurred, material, detail);
}

vec3 shadeRoad(vec3 base, vec2 uv, float roadHalfWidth, float shoulder, float role, float distance) {
    float lateral = abs(uv.x);
    vec2 pixel = max(fwidth(uv), vec2(0.012));
    float aa = min(pixel.x, 0.12);
    float nearDetail = 1.0 - smoothstep(30.0, 115.0, distance);
    float detail = nearDetail * (1.0 - smoothstep(0.10, 0.60, max(pixel.x, pixel.y)));
    float aggregate = tileGrain(uv * 24.0);
    float wear = tileGrain(uv / vec2(0.70, 6.0));
    vec3 asphalt = base * (0.96 + (aggregate * 0.20 + wear * 0.14 - 0.13) * detail);
    if (role < 2.5 || role > 4.5 && role < 5.5) {
        asphalt = shadePhotoSurface(asphalt, uv / 3.0, 4.0, distance, 0.89);
    }
    asphalt *= 1.0 - 0.11 * exp(-12.0 * abs(roadHalfWidth - lateral));
    if (role > 2.5 && role < 3.5) {
        float ruts = exp(-2.2 * abs(lateral - roadHalfWidth * 0.63));
        return mix(asphalt, asphalt * vec3(1.17, 1.08, 0.92), ruts * 0.80);
    }
    bool slab = role > 3.5 && role < 4.5 || role > 5.5;
    if (shoulder > 0.0 || slab) {
        vec3 concrete = vec3(0.59, 0.58, 0.53) * (0.91 + aggregate * 0.13 * detail);
        concrete = shadePhotoSurface(concrete, uv / 1.8, 5.0, distance, 0.93);
        float joints = covered(abs(fract(uv.y / 1.45) - 0.5) * 1.45 - 0.018, min(pixel.y, 0.08)) * detail;
        concrete *= 1.0 - 0.32 * joints;
        if (slab) return mix(base, concrete, 0.7);
        float edge = smoothstep(roadHalfWidth - aa, roadHalfWidth + aa, lateral);
        float curb = covered(abs(lateral - roadHalfWidth - 0.075) - 0.075, aa);
        asphalt = mix(mix(asphalt, concrete, edge), concrete * 1.20, curb);
    }
    if (role < 1.5 || role > 4.5 && role < 5.5) {
        float dash = smoothstep(0.15, 0.23, fract(uv.y / 8.5)) * (1.0 - smoothstep(0.57, 0.63, fract(uv.y / 8.5)));
        float center = covered(abs(lateral - (role < 1.5 ? 0.13 : 0.0)) - 0.062, aa);
        float edgeLine = covered(abs(lateral - roadHalfWidth + 0.35) - 0.05, aa);
        float paint = (0.78 + 0.22 * aggregate * detail) * (1.0 - smoothstep(0.18, 0.48, pixel.x));
        vec3 stripe = role < 1.5 ? vec3(0.76, 0.67, 0.42) : vec3(0.77, 0.79, 0.77);
        asphalt = mix(asphalt, stripe, center * dash * paint);
        asphalt = mix(asphalt, vec3(0.71, 0.73, 0.73), edgeLine * paint * 0.62);
    }
    return asphalt;
}

struct Look { vec3 colour; float gloss; float hollow; };

// Dark glass with a hint of the room and curtains behind it. Sky is added later, by angle.
vec3 glassAt(vec2 pane, vec2 reach, float seed) {
  vec3 room = mix(vec3(.13, .15, .17), vec3(.25, .22, .18), step(.7, seed));
  float curtain = smoothstep(reach.x * .42, reach.x * .62, abs(pane.x)) * step(.35, seed);
  float blind = step(reach.y * (1.0 - 1.6 * fract(seed * 7.0)), pane.y) * step(fract(seed * 13.0), .45);
  room = mix(room, vec3(.62, .60, .55), max(curtain, blind) * .72);
  return room * (.75 + .35 * smoothstep(-reach.y, reach.y, pane.y));
}

${homesShader}
Look metal(vec3 base, vec2 uv, float seed, float range, float aa) {
  float rib = fract(uv.x / .30);
  Look look = Look(base * (1.0 + (smoothstep(.0, .2, rib) - smoothstep(.5, .7, rib) - .35) * .16 * (1.0 - smoothstep(.05, .2, aa))), .12, 1.0);
  look.colour *= mix(1.0, .84, smoothstep(.55, .85, tileGrain(vec2(uv.x * .7, uv.y * .12) + seed * 30.0)) * .6);
  look.colour = mix(look.colour, vec3(.52, .51, .48), covered(uv.y - .9, aa));
  float slot = uv.x / 7.5 + seed;
  vec2 door = vec2((fract(slot) - .5) * 7.5, uv.y - 1.75);
  float has = step(.52, surfaceNoise(vec2(floor(slot), v_facing.x * 7.0 + seed * 19.0)));
  float edge = distanceToBox(door, vec2(1.55, 1.75));
  vec3 shutter = mix(vec3(.78, .78, .75), base * .7, .3) * (.82 + .22 * step(.5, fract(uv.y / .28)));
  look.colour = mix(look.colour, vec3(.30), covered(edge - .12, aa) * has);
  look.colour = mix(look.colour, shutter, covered(edge, aa) * has);
  return look;
}

Look decks(vec3 base, vec2 uv, float aa) {
  float y = fract(uv.y / 3.0) * 3.0;
  float open = smoothstep(1.05 - aa, 1.05 + aa, y) * (1.0 - smoothstep(2.6 - aa, 2.6 + aa, y));
  float post = covered(abs(fract(uv.x / 8.0) - .5) * 8.0 - .3, aa);
  return Look(mix(base, vec3(.10), open * (1.0 - post)), 0.0, 1.0);
}

// Rows of arches between half columns, with a plain wall and small windows on top.
Look arcade(vec3 base, vec2 uv, float range, float aa) {
  Look look = Look(surface(base, uv / 2.6, 2.0, range, .9), 0.0, 1.0);
  look.colour *= .82 + .30 * tileGrain(uv * .45) * tileGrain(uv * 1.3 + 9.0) + .10 * tileGrain(uv * .12);
  float tier = floor(uv.y / 10.6);
  vec2 cell = vec2((fract(uv.x / 6.8) - .5) * 6.8, uv.y - tier * 10.6);
  if (tier < 3.0) {
    float body = distanceToBox(cell - vec2(0.0, 2.7), vec2(2.05, 2.7));
    float crown = length(cell - vec2(0.0, 5.4)) - 2.05;
    float opening = min(body, crown);
    look.colour = mix(look.colour, base * 1.12, covered(abs(opening - .35) - .22, aa) * .6);
    vec3 depth = mix(base * .30, vec3(.06, .05, .045), smoothstep(-.1, -1.3, opening));
    look.colour = mix(look.colour, depth, covered(opening, aa));
    float column = abs(abs(cell.x) - 3.4) - .42;
    look.colour *= mix(1.0, 1.10 - .35 * abs(abs(cell.x) - 3.4) / .42, covered(column, aa) * step(cell.y, 8.6));
  } else {
    float window = distanceToBox(cell - vec2(0.0, 4.6), vec2(.6, .8)) + step(.5, fract(floor(uv.x / 6.8) * .5)) * 9.0;
    look.colour = mix(look.colour, vec3(.09, .08, .07), covered(window, aa));
  }
  float ledge = covered(abs(cell.y - 9.4) - .55, aa);
  look.colour = mix(look.colour, base * 1.14, ledge * .7);
  look.colour *= 1.0 - .4 * covered(abs(cell.y - 8.6) - .25, aa);
  return look;
}

${streetShared}
${facadeShared}
vec3 linear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }

void paint(vec3 toEye, float range, vec3 n) {
  vec3 base = v_tint.rgb;
  float seed = v_tint.a;
  int kind = v_kind.x, flag = v_kind.y & 15;
  h_slope = vec2(0.0);
  h_sun = h_open = 1.0;
  h_lamp = vec3(0.0);
  h_skin = Scan(vec3(1.0), vec2(0.0), .5, .85, 0.0);
  if (kind < 30 && kind != 19 && kind != 7) homeFrame(n, toEye, range);
  if (kind == 6) n = bodyCurve(normalize(v_body), v_st, v_extra.y);
  float aa = clamp(length(fwidth(v_st)) * .6, .006, .5);
  s_dx = dFdx(v_spot);
  s_dy = dFdy(v_spot);
  s_scan = Scan(vec3(1.0), vec2(0.0), .5, .8, 0.0);
  vec2 stX = dFdx(v_st), stY = dFdy(v_st);
  float open = 1.0, pictured = 0.0;
  Look look = Look(base, 0.0, 1.0);
  if (kind == 37) look.colour = carriageway(base, v_st, v_size.x, v_size.y, v_kind.y, v_extra.x, v_extra.y, range);
  else if (kind == 38) look.colour = pavementAt(base, v_st, v_size.x, seed, v_extra.y, range);
  else if (kind == 39) look.colour = asphaltAt((v_extra.y & 112) == 0 ? base * 1.12 : base, v_spot);
  else if (kind == 6) look = streetObject(base, v_st, v_extra.y);
  else if (kind == 36 || kind == 32) look.colour = homeDrive(base, v_st, v_size.x, seed, kind == 36, range);
  else if (kind >= 30) {
    look.colour = shadeRoad(base, v_st, v_size.x, v_size.y, float(kind - 30), range);
  } else if (kind >= 20) {
    // Roofs. Real aerial photographs give the colour, and the material gives the texture.
    vec2 uv = v_st;
    // Up close the roof has one clean colour, and from the air it wears the photograph itself.
    float far = smoothstep(90.0, 300.0, range);
    vec3 photo = v_roof.rgb;
    float known = v_roof.a * .8;
    if (far > 0.0 && (v_kind.y & 16) == 0) {
      vec4 air = airPhoto(v_place.xy, vec4(0.0), 0.0);
      photo = mix(photo, pow(air.rgb, vec3(1.0 / 2.2)), far * air.a);
      known = mix(known, .97, far * air.a);
      pictured = far * air.a;
    }
    // A tree over the roof is right from above, but from the side it would paint the roof green.
    known *= 1.0 - smoothstep(.0, .06, photo.g - max(photo.r, photo.b)) * (1.0 - smoothstep(.35, .75, toEye.z / range));
    // Shade looks blue from orbit, but a roof in shade is not blue. Sunlit shingle is paler there too.
    float grey = dot(photo, vec3(.3, .59, .11));
    photo = mix(photo, vec3(grey) * vec3(1.03, 1.0, .96), clamp((photo.b - max(photo.r, photo.g)) / max(grey, .02) * 6.0, 0.0, .9));
    // Shingles are quiet greys and browns. A stronger colour comes from the trees beside them.
    if (kind == 20) {
      // Taken at noon and exposed for lawns, every shingle comes out pale. The curve gives back the spread
      // between a charcoal roof, a grey one and a brown one, and keeps which is which.
      grey = dot(photo, vec3(.3, .59, .11));
      vec3 hue = clamp(photo / max(grey, .02), .6, 1.5);
      vec3 true_ = mix(vec3(1.0), hue, .9) * clamp(1.02 * grey * grey + .02, .14, .48);
      photo = mix(true_ / .70, photo, far);
    }
    else if (kind == 21 && base.r - base.b > .30) photo = mix(base * (.4 + .9 * dot(photo, vec3(.3, .59, .11))) , photo, mix(.4, 1.0, far));
    photo = max(photo * mix(.70, 1.0, far), base * .35);
    // Until the photograph is there, or where it shows only trees, a shingle of the usual grey.
    vec3 roof = mix(kind == 20 ? base * 1.3 : base, photo, known);
    // From below, the boards under the eaves.
    if (dot(n, toEye) < 0.0) {
      n = -n;
      roof = soffit(uv, seed, aa);
    } else if (kind == 20) roof = shingles(roof, uv, seed);
    // Barrels are red clay. Brown and grey tiles are flat.
    else if (kind == 21) roof = base.r - base.b > .30 ? clayTiles(roof, uv, seed) : plainTiles(roof, uv, seed);
    else if (kind == 22) {
      roof = seams(roof, uv, aa);
      look.gloss = .10;
    } else if (kind == 24) {
      roof = mix(vec3(.55, .68, .66), vec3(.86), covered(min(abs(fract(uv.x / 1.0) - .5), abs(fract(uv.y / 1.4) - .5)) - .03, aa));
      look.gloss = .6;
    } else {
      // Flat roofs lie under felt and loose gravel.
      roof *= worn(SCAN_GRAVEL, uv, .8, .4);
      roof *= .86 + .2 * tileGrain(uv * .22) + .08 * tileGrain(uv * 1.7);
    }
    look.colour = roof;
  } else if (kind == 7) {
    look = Look(signFace(base, v_st, v_size, v_kind.y, v_extra.y), .25, 1.0);
  } else if (kind == 19) look.gloss = 0.0;
  else if (kind == 0) {
    if (flag == 4) s_scan = scanned(SCAN_CONCRETE, v_st, stX, stY);
    look.colour = flag == 4 ? kerbFace(base, v_st, range) : flag > 4 ? fitting(base, v_st, flag, seed) : surface(base, v_st / 1.8, 2.0, range, .5);
  } else {
    // Painted walls and brick are quieter outdoors than their colour names suggest.
    base = mix(vec3(dot(base, vec3(.3, .59, .11))), base, .74);
    if (kind <= 3) look = house(base, v_st, kind, v_kind.y, seed, range, aa);
    else if (kind == 4) look = barn(base, v_st, flag, seed, range, aa);
    else if (kind == 5) look = house(base, v_st, 1, (v_kind.y & 248) | ((v_kind.y & 7) == 0 ? 3 : v_kind.y & 7), seed, range, aa);
    else if (kind == 12) look = chapel(base, v_st, flag, seed, aa);
    else if (kind == 10) look = metal(base, v_st, seed, range, aa);
    else if (kind == 15 || kind == 18) look = Look(base, 0.0, 1.0);
    else if (kind == 16) look = arcade(base, v_st, range, aa);
    else if (kind == 17) {
      look.colour = surface(base, v_st / 2.2, 2.0, range, .8) * (.90 + .16 * tileGrain(v_st * .5));
      look.colour *= 1.0 - .22 * covered(abs(fract(v_st.y / 7.5) - .5) * 7.5 - .16, aa);
    }
    else if (kind == 13) look = decks(base, v_st, aa);
    else if (kind == 14) look = Look(vec3(.60, .72, .70), .7, 1.0);
    else {
      look.colour = shadeFacade(base, v_st, 2.0, range);
      float lum = dot(look.colour, vec3(.333)), wall = dot(base, vec3(.333));
      look.gloss = smoothstep(wall * .72, wall * .45, lum) * (1.0 - smoothstep(300.0, 900.0, range));
    }
    // Daylight fades under the eaves and close to the ground.
    open = mix(.50, 1.0, smoothstep(0.0, 2.6, v_st.y)) * mix(.62, 1.0, smoothstep(0.0, 1.1, abs(v_size.y - v_st.y)));
  }
  // Shingles are stone chips on tar: the palest give back a third of the light. The photograph, taken
  // in full sun, calls them near white. Dark ones stay as they are.
  float tar = (kind == 20 || kind == 21) ? 1.0 - pictured : 0.0;
  // White boards and shingles in the sun are no whiter than concrete.
  bool home = kind <= 5 || kind == 12;
  vec3 albedo = linear(look.colour) * (home ? .72 : kind < 20 ? .80 : kind < 30 ? mix(.76, .88, pictured) : .88) * s_scan.tint;
  // This sun is golden, and under it grey chips would look like straw.
  if (kind == 20) albedo *= mix(vec3(1.0), vec3(.95, .99, 1.08), tar);
  if (tar > 0.0) albedo *= mix(1.0, 1.0 / (1.0 + 1.3 * dot(albedo, vec3(.3, .59, .11))), tar);
  // House paint and brick fired by the thousand are earth colours. The square of the display curve makes them glow.
  if (home || tar > 0.0) {
    // Fired clay is darker than a paint chart makes it.
    if (kind == 2) albedo *= .78;
    float grey = dot(albedo, vec3(.3, .59, .11)), strong = (max(albedo.r, max(albedo.g, albedo.b)) - min(albedo.r, min(albedo.g, albedo.b))) / max(grey, .01);
    albedo = mix(vec3(grey), albedo, mix(1.0, 1.0 / (1.0 + .28 * strong), home ? 1.0 : tar));
  }
  // The photograph has the sun in it already. Lit again, roofs would jump to near white on the way down.
  albedo *= mix(vec3(1.0), 1.27 / (SUN_COLOUR * max(u_sun.z, .2) + SKY_COLOUR), pictured);
  // Roofs in a tower's shade are photographed blue. Low down they get their shade here instead.
  if (pictured > 0.0) {
    float cold = smoothstep(.0, .30, (albedo.b - albedo.r) / max(albedo.b, .004));
    albedo = mix(albedo, dot(albedo, vec3(.3, .59, .11)) * vec3(1.05, 1.0, .93), cold * .65 * pictured * (1.0 - v_view));
  }
  vec3 level = n;
  if (kind >= 30) n = normalize(n + vec3(s_scan.slope - s_lean, 0.0));
  if (h_slope != vec2(0.0)) n = normalize(n + h_along * h_slope.x + h_up * h_slope.y);
  // Most of the sky's light falls from above, so joints and edges stand out in the shade as well.
  open *= h_open * (1.0 + clamp(h_slope.y * .55 + h_slope.x * .20, -.40, .40) * (1.0 - h_skin.clear));
  float facing = max(dot(n, u_sun), 0.0);
  float reach = sunReach(v_place, n);
  // Where trim and jambs keep the sun off, the lawn and the street still send some of it back.
  float sunny = reach * mix(.20, 1.0, h_sun);
  vec3 lit = kind >= 30 ? scanLight(albedo, n, level, s_scan, toEye / range, reach, open * 1.15)
    : h_skin.clear > 0.0 ? scanLight(albedo, n, level, h_skin, toEye / range, sunny, open * 1.15)
    : albedo * (SUN_COLOUR * facing * sunny + skyLight(n, open) * 1.15);
  if (kind == 19) lit = cityFront(mix(vec3(dot(base, vec3(.3, .59, .11))), base, .84), v_st, seed, v_extra.y & 15, v_extra.y < 16 ? 0.0 : 2.4 + .3 * float(v_extra.y >> 4), v_kind.y, n, toEye, range, reach);
  // Worn asphalt and concrete shine towards a low sun, more the flatter one looks along them.
  if (kind >= 20 && kind < 30 && n.z > .9 && reach > .01) {
    vec3 ray = -toEye / range;
    float skim = 1.0 - max(dot(n, -ray), 0.0);
    lit += SUN_COLOUR * pow(max(dot(reflect(ray, n), u_sun), 0.0), 7.0) * (.012 + .16 * pow(skim, 5.0)) * reach;
  }
  if (look.gloss > .01) {
    vec3 ray = -toEye / range;
    vec3 bounce = reflect(ray, n);
    float mirror = .05 + .95 * pow(1.0 - max(dot(n, -ray), 0.0), 5.0);
    vec3 sky = skyAt(bounce, u_sun);
    // Enamel and glass in the street mirror all of it under a clear layer.
    bool clear = kind == 6 && v_extra.y <= 3;
    // No pane hangs quite true, so each mirrors another piece of the street.
    if (home) bounce = normalize(bounce + vec3(tileGrain(v_st * .9) - .5, tileGrain(v_st * .9 + 7.0) - .5, 0.0) * .05);
    // Homes look out on trees and other homes, not on an empty horizon.
    float line = home ? skyline(bounce) : 0.0;
    // Leaves let some sky through, and are darker inside than on top.
    vec3 yonder = home ? vec3(.075, .095, .055) * (.55 + 1.5 * tileGrain(vec2(atan(bounce.y, bounce.x) * 46.0, bounce.z * 34.0))) : vec3(.12, .12, .11);
    sky = mix(yonder, sky, home ? smoothstep(line - .015, line + .03, bounce.z) : smoothstep(-.08, .05, bounce.z));
    if (home && range < 120.0) sky = mix(sky, streetSeen(bounce) * 1.15, .55 * smoothstep(.12, .02, bounce.z));
    if (clear) {
      sky = range < 90.0 ? streetSeen(bounce) : mix(vec3(.16, .15, .14), sky, smoothstep(.2, .7, bounce.z));
      mirror += .035;
    }
    sky += SUN_COLOUR * pow(max(dot(bounce, u_sun), 0.0), 600.0) * (clear ? 30.0 : 6.0) * reach;
    lit = mix(lit, sky, clamp(mirror + (kind == 9 ? .28 : home ? .42 : clear ? 0.0 : .08), 0.0, 1.0) * look.gloss);
  }
  lit += h_lamp;
  // From high up a road is the road in the photograph.
  float view = 0.0;
  if (v_view > .01) {
    vec4 air = airPhoto(v_place.xy, vec4(0.0), 0.0);
    view = v_view * air.a;
    lit = mix(lit, air.rgb * 1.12 * mix(1.0, cloudShade(v_place), .55), view);
  }
  out_FragColor = vec4(toDisplay(throughAir(lit, toEye * (1.0 - .65 * view), v_place.z)), mix(skyShare(n, open * 1.15, facing * sunny), 1.0, look.gloss * .7));
}

void main() {
  vec3 toEye = u_camera - v_place;
  float range = length(toEye);
  vec3 n = normalize(v_facing);
  // Written as a choice, because the graphics card finishes a pixel that only says discard.
  if (turnedAway(n, toEye, range, v_kind.x) || behindFront()) discard;
  else paint(toEye, range, n);
}`]
