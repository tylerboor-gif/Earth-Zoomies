import { signShared } from './sign-shaders.js'
import { airShared, shared, vertexShared } from '../real-place-shaders.js'
import { streetShared } from './street-shaders.js'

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
uniform vec4 u_ground;
uniform vec4 u_paved;
uniform vec4 u_photoA[4];
uniform vec4 u_photoB[4];
uniform vec4 u_photoC[4];
out vec3 v_place;
out vec2 v_st;
flat out vec4 v_tint;
flat out vec3 v_facing;
flat out ivec2 v_kind;
flat out ivec2 v_extra;
flat out vec2 v_size;
out float v_view;
out vec3 v_normalEC;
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
  v_normalEC = czm_normal * v_facing;
  v_kind = ivec2(kind.xy);
  // Lane count or depth, and the family or street style.
  v_extra = ivec2(kind.zw);
  v_size = size;
  // Photographed districts bring their own buildings.
  vec2 spot = u_ground.xy + anchor * u_ground.zw;
  bool hidden = v_kind.x >= 30 && within(spot, u_paved);
  if (v_kind.x < 30) for (int i = 0; i < 4; i++) hidden = hidden || within(spot, u_photoA[i]) || within(spot, u_photoB[i]) || within(spot, u_photoC[i]);
  // Homes rise out of the photograph as the player comes down, each in its own moment.
  // Their roofs wear the same picture, so from above only the shape changes.
  if (v_kind.x < 30) {
    float view = photoView(vec3(vec2(anchor.x - .5, .5 - anchor.y) * u_place, corner.z));
    v_place.z -= kind.z * smoothstep(tint.w * .45, tint.w * .45 + .55, view);
    v_view = 0.0;
  } else v_view = smoothstep(.15, .75, photoView(corner));
  v_roof = vec4(0.0);
  if (v_kind.x >= 20 && v_kind.x < 30) {
    vec2 middle = vec2(anchor.x - .5, .5 - anchor.y) * u_place;
    if (u_airReady.y > 0.0) v_roof = roofFrom(u_airFine, u_airFineFit, middle, 1.5);
    if (v_roof.a == 0.0 && u_airReady.x > 0.0) v_roof = roofFrom(u_airMid, u_airMidFit, middle, 0.0);
  }
  // Roads lie flat on the ground. Moved a hair towards the eye they stay clear of it from any distance.
  if (v_kind.x >= 30) {
    vec3 ray = u_camera - v_place;
    float range = length(ray);
    v_place += ray / range * min(range * .2, .03 + range * .004);
  }
  gl_Position = hidden ? vec4(2.0, 2.0, 2.0, 1.0) : project(v_place);
}`, `${shared}${airShared}${signShared}
uniform sampler2D u_surfaces;
uniform float u_shadows;
in vec3 v_place;
flat in vec4 v_roof;
in vec2 v_st;
flat in vec4 v_tint;
flat in vec3 v_facing;
flat in ivec2 v_kind;
flat in ivec2 v_extra;
flat in vec2 v_size;
in float v_view;
// Cesium's shadows look for this one by name.
in vec3 v_normalEC;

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

Look house(vec3 base, vec2 uv, int kind, int flag, float seed, float range, float aa) {
  Look look = Look(base, 0.0, 1.0);
  float width = v_size.x, top = v_size.y;
  float near = 1.0 - smoothstep(60.0, 220.0, range);
  if (kind == 2) look.colour = surface(base, uv / vec2(2.6, 2.6), 1.0, range, .95);
  else if (kind == 3) look.colour = surface(base, uv / 2.4 + seed, 2.0, range, .7);
  else {
    look.colour = surface(base, uv / 1.35, 0.0, range, .35);
    float board = fract(uv.y / .19);
    look.colour *= 1.0 - .28 * (1.0 - smoothstep(0.0, .16, board)) * (1.0 - smoothstep(.02, .09, aa));
  }
  vec3 trim = kind == 2 ? vec3(.86, .84, .79) : mix(base * 1.12 + .08, vec3(.90, .89, .86), .75);
  float storey = max(2.4, top / max(1.0, floor(top / 2.55 + .15)));
  float level = floor(uv.y / storey);
  bool gable = uv.y > top + .02;
  // Corner boards, a band under the eaves, and the foundation.
  if (kind == 1) look.colour = mix(look.colour, trim, (covered(uv.x - .11, aa) + covered(width - uv.x - .11, aa)) * .9 * step(uv.y, top));
  vec3 stone = surface(vec3(.50, .49, .46), uv / 1.8, 2.0, range, .8);
  if (flag == 4) {
    look.colour = stone;
    return look;
  }
  if (gable) {
    vec2 vent = vec2(uv.x - width * .5, uv.y - top - .75);
    float edge = distanceToBox(vent, vec2(.30, .38));
    if (width > 5.0) {
      look.colour = mix(look.colour, trim, covered(edge - .09, aa));
      look.colour = mix(look.colour, base * .30 * (.7 + .6 * step(.5, fract(uv.y / .11))), covered(edge, aa));
    }
    return look;
  }
  if (flag == 3 || uv.y < 0.0) return look;
  float y = uv.y - level * storey;
  if (flag == 2 && level < .5) {
    float span = min(width * .84, 5.0);
    vec2 door = vec2(uv.x - width * .5, uv.y - 1.08);
    float edge = distanceToBox(door, vec2(span * .5, 1.08));
    vec3 panel = mix(vec3(.88, .87, .84), base * .8, step(.72, fract(seed * 5.0)));
    vec2 cell = fract(vec2(door.x / (span / 4.0), (door.y + 1.08) / .54));
    float groove = 1.0 - smoothstep(.02, .06, min(min(cell.x, 1.0 - cell.x), min(cell.y, 1.0 - cell.y)));
    panel *= 1.0 - .30 * groove * near;
    if (door.y > .58) panel = mix(panel, vec3(.16, .19, .22), step(.14, cell.x) * step(cell.x, .86) * step(.2, cell.y) * step(cell.y, .8) * step(.4, fract(seed * 17.0)));
    look.colour = mix(look.colour, trim, covered(edge - .12, aa));
    look.colour = mix(look.colour, panel, covered(edge, aa));
    look.hollow = mix(1.0, .8, covered(edge, aa));
    return look;
  }
  if (flag == 1 && level < .5) {
    vec2 door = vec2(uv.x - width * .5, uv.y - 1.05);
    float edge = distanceToBox(door, vec2(.46, 1.05));
    float hue = fract(seed * 37.0);
    vec3 paint = hue < .25 ? vec3(.42, .12, .10) : hue < .45 ? vec3(.12, .19, .28) : hue < .6 ? vec3(.14, .24, .18) : hue < .8 ? vec3(.36, .23, .14) : vec3(.16, .15, .15);
    vec2 panel = abs(vec2(abs(door.x) - .21, abs(door.y - .1) - .44)) - vec2(.13, .33);
    paint *= 1.0 - .35 * covered(abs(max(panel.x, panel.y)) - .012, aa) * near;
    if (distanceToBox(door - vec2(0.0, .72), vec2(.30, .14)) < 0.0) {
      paint = vec3(.20, .24, .28);
      look.gloss = 1.0;
    }
    paint = mix(paint, vec3(.75, .62, .30), covered(length(door - vec2(.36, -.08)) - .035, aa));
    look.colour = mix(look.colour, trim, covered(edge - .11, aa));
    look.colour = mix(look.colour, paint, covered(edge, aa));
    look.gloss *= covered(edge, aa);
    return look;
  }
  // Windows sit evenly along each stretch of wall.
  float count = max(1.0, floor(width / 3.3 + fract(seed * 11.0) * .5));
  float slot = uv.x / width * count;
  vec2 pane = vec2((fract(slot) - .5) * width / count, y - 1.52);
  float id = surfaceNoise(vec2(floor(slot) + v_facing.x * 9.0, level) + seed * 71.0);
  vec2 half_ = vec2(id > .72 && width / count > 3.0 ? .92 : .50, id < .16 ? .42 : .70);
  half_.x = min(half_.x, width / count * .5 - .28);
  if (half_.x < .22 || id < .07) return look;
  float edge = distanceToBox(pane, half_);
  float shutter = step(.60, fract(seed * 23.0)) * step(half_.x, .6);
  float shut = covered(distanceToBox(vec2(abs(pane.x) - half_.x - .26, pane.y), vec2(.17, half_.y + .03)), aa) * shutter;
  vec3 leaf = mix(vec3(.13, .16, .15), base * .42, fract(seed * 3.0)) * (.75 + .4 * step(.45, fract(uv.y / .075)) * near + .15);
  look.colour = mix(look.colour, leaf, shut);
  look.colour = mix(look.colour, trim, covered(edge - .085, aa));
  look.colour = mix(look.colour, trim * .92, covered(distanceToBox(pane + vec2(0.0, half_.y + .10), vec2(half_.x + .14, .045)), aa));
  float glass = covered(edge, aa);
  float bars = max(covered(abs(pane.y) - .028, aa), covered(abs(half_.x > .7 ? pane.x : pane.x + 9.0) - .035, aa));
  look.colour = mix(look.colour, glassAt(pane, half_, id), glass);
  look.colour = mix(look.colour, trim, glass * bars * (1.0 - smoothstep(.05, .2, aa)));
  look.colour *= 1.0 - glass * .45 * (1.0 - smoothstep(0.0, .12, half_.y - pane.y));
  look.gloss = glass * (1.0 - bars * near);
  return look;
}

Look barn(vec3 base, vec2 uv, int flag, float seed, float range, float aa) {
  float board = fract(uv.x / .22);
  Look look = Look(base * (.84 + .28 * surfaceNoise(vec2(floor(uv.x / .22), seed * 40.0))), 0.0, 1.0);
  look.colour *= 1.0 - .34 * (1.0 - smoothstep(0.0, .14, board)) * (1.0 - smoothstep(.03, .12, aa));
  look.colour *= .86 + .2 * tileGrain(uv * vec2(9.0, .7));
  if (flag != 1) return look;
  float span = min(3.6, v_size.x * .55), tall = min(3.5, v_size.y * .85);
  vec2 door = vec2(uv.x - v_size.x * .5, uv.y - tall * .5);
  float edge = distanceToBox(door, vec2(span, tall) * .5);
  vec3 trim = vec3(.84, .82, .77);
  float brace = covered(abs(abs(door.x) - span * .25 - (door.y / tall) * span * .5 * sign(door.x)) - .06, aa);
  float frame = max(covered(abs(edge) - .09, aa), covered(abs(door.x) - .05, aa));
  look.colour = mix(look.colour, base * .72, covered(edge, aa));
  look.colour = mix(look.colour, trim, max(frame, brace) * covered(edge - .09, aa));
  return look;
}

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

Look deco(vec3 base, vec2 uv, float seed, float range, float aa) {
  Look look = Look(surface(base, uv / 1.8, 2.0, range, .5), 0.0, 1.0);
  float bay = 2.9;
  float x = (fract(uv.x / bay + .5) - .5) * bay;
  float y = fract(uv.y / 3.7) * 3.7;
  float strip = covered(abs(x) - .78, aa);
  float pane = covered(abs(y - 2.1) - 1.05, aa);
  bool foot = uv.y < 7.0;
  if (foot) pane = covered(abs(uv.y - 3.3) - 2.6, aa);
  float id = surfaceNoise(vec2(floor(uv.x / bay + .5), floor(uv.y / 3.7)) + seed * 63.0);
  vec3 spandrel = mix(base * .46, vec3(.24, .24, .23), .5);
  look.colour = mix(look.colour, spandrel, strip);
  look.colour = mix(look.colour, glassAt(vec2(x, y - 2.1), vec2(.78, 1.05), id), strip * pane);
  look.colour = mix(look.colour, spandrel, strip * pane * covered(abs(y - 2.15) - .04, aa) * (foot ? 0.0 : 1.0));
  look.gloss = strip * pane;
  // Every third pier stands a little prouder, and the parapet is plain stone.
  float pier = covered(abs((fract(uv.x / (bay * 3.0)) - .5) * bay * 3.0) - .62, aa);
  look.colour *= 1.0 + .10 * pier;
  if (uv.y > v_size.y - 2.2) look = Look(base * 1.05, 0.0, 1.0);
  return look;
}

${streetShared}
vec3 linear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }

void main() {
  vec3 toEye = u_camera - v_place;
  float range = length(toEye);
  vec3 n = normalize(v_facing);
  vec3 base = v_tint.rgb;
  float seed = v_tint.a;
  int kind = v_kind.x, flag = v_kind.y & 15;
  bool mansard = v_kind.y >= 16;
  float aa = clamp(length(fwidth(v_st)) * .6, .006, .5);
  float open = 1.0;
  Look look = Look(base, 0.0, 1.0);
  if (kind == 37) look.colour = carriageway(base, v_st, v_size.x, v_size.y, v_kind.y, v_extra.x, v_extra.y, range);
  else if (kind == 38) look.colour = pavementAt(base, v_st, v_size.x, seed, v_extra.y, range);
  else if (kind == 39) look.colour = asphaltAt(base, v_place.xy, range, length(fwidth(v_place.xy)));
  else if (kind == 6) look = streetObject(base, v_st, v_size, v_kind.y, v_extra.y, range);
  else if (kind >= 30) {
    look.colour = shadeRoad(base, v_st, v_size.x, v_size.y, float(kind - 30), range);
  } else if (kind >= 20) {
    // Roofs. Real aerial photographs give the colour, and the material gives the texture.
    vec2 uv = v_st;
    // Up close the roof has one clean colour, and from the air it wears the photograph itself.
    float far = smoothstep(90.0, 300.0, range);
    vec3 photo = v_roof.rgb;
    float known = v_roof.a * .8;
    if (far > 0.0) {
      vec4 air = airPhoto(v_place.xy, vec4(0.0), 0.0);
      photo = mix(photo, pow(air.rgb, vec3(1.0 / 2.2)), far * air.a);
      known = mix(known, .97, far * air.a);
    }
    // Shade looks blue from orbit, but a roof in shade is not blue. Sunlit shingle is paler there too.
    float grey = dot(photo, vec3(.3, .59, .11));
    photo = mix(photo, vec3(grey) * vec3(1.03, 1.0, .96), clamp((photo.b - max(photo.r, photo.g)) / max(grey, .02) * 6.0, 0.0, .9));
    photo = max(photo * mix(.80, 1.0, far), base * .35);
    vec3 roof = mix(base, photo, known);
    if (kind == 20) roof = surface(roof, uv / 3.4, 3.0, range, 1.0);
    else if (kind == 21) {
      vec2 tile = fract(vec2(uv.x / .24, uv.y / .34));
      float fade = 1.0 - smoothstep(.04, .2, aa);
      roof *= 1.0 + (sin(tile.x * 6.2832) * .20 - .30 * (1.0 - smoothstep(0.0, .22, tile.y)) + (surfaceNoise(floor(vec2(uv.x / .24, uv.y / .34))) - .5) * .28) * fade;
      roof *= .88 + .24 * tileGrain(uv * .6);
    } else if (kind == 22) {
      roof *= 1.0 - .25 * covered(abs(fract(uv.x / .45) - .5) * .45 - .025, aa) * (1.0 - smoothstep(.06, .25, aa));
      roof *= .9 + .2 * tileGrain(uv * vec2(1.3, .3));
      look.gloss = .10;
    } else if (kind == 24) {
      roof = mix(vec3(.55, .68, .66), vec3(.86), covered(min(abs(fract(uv.x / 1.0) - .5), abs(fract(uv.y / 1.4) - .5)) - .03, aa));
      look.gloss = .6;
    } else {
      roof = surface(roof, uv / 3.0, 2.0, range, .65);
      roof *= .86 + .2 * tileGrain(uv * .22) + .08 * tileGrain(uv * 1.7);
    }
    look.colour = roof;
  } else if (kind == 7) {
    look = Look(signFace(base, v_st, v_size, v_kind.y, v_extra.y), .25, 1.0);
  } else if (kind == 0) {
    look.colour = surface(base, v_st / 1.8, 2.0, range, .5);
  } else {
    // Painted walls and brick are quieter outdoors than their colour names suggest.
    base = mix(vec3(dot(base, vec3(.3, .59, .11))), base, .74);
    if (kind <= 3) look = house(base, v_st, kind, flag, seed, range, aa);
    else if (kind == 4) look = barn(base, v_st, flag, seed, range, aa);
    else if (kind == 5) look = house(base, v_st, 1, flag == 2 ? 2 : 3, seed, range, aa);
    else if (kind == 10) look = metal(base, v_st, seed, range, aa);
    else if (kind == 15) look = Look(base, 0.0, 1.0);
    else if (kind == 16) look = arcade(base, v_st, range, aa);
    else if (kind == 17) {
      look.colour = surface(base, v_st / 2.2, 2.0, range, .8) * (.90 + .16 * tileGrain(v_st * .5));
      look.colour *= 1.0 - .22 * covered(abs(fract(v_st.y / 7.5) - .5) * 7.5 - .16, aa);
    }
    else if (kind == 18) look = deco(base, v_st, seed, range, aa);
    else if (kind == 13) look = decks(base, v_st, aa);
    else if (kind == 14) look = Look(vec3(.60, .72, .70), .7, 1.0);
    else {
      float style = kind == 9 ? 3.0 : kind == 8 ? 4.0 : kind == 7 ? 2.0 : 2.0;
      if (mansard && v_st.y > v_size.y - 3.1) {
        // The top floor sits in the roof, behind dormers.
        vec3 slate = surface(vec3(.33, .35, .38), v_st / 2.2, 3.0, range, .8);
        vec2 dormer = vec2((fract(v_st.x / 3.4 + seed) - .5) * 3.4, v_st.y - v_size.y + 1.6);
        float edge = distanceToBox(dormer, vec2(.55, .95));
        look.colour = mix(slate, vec3(.80, .77, .70), covered(edge - .16, aa));
        look.colour = mix(look.colour, glassAt(dormer, vec2(.55, .95), seed), covered(edge, aa));
        look.gloss = covered(edge, aa);
      } else {
        look.colour = shadeFacade(base, v_st, style, range);
        float lum = dot(look.colour, vec3(.333)), wall = dot(base, vec3(.333));
        look.gloss = kind == 9 ? .75 : smoothstep(wall * .72, wall * .45, lum) * (1.0 - smoothstep(300.0, 900.0, range));
      }
    }
    // Daylight fades under the eaves and close to the ground.
    open = mix(.62, 1.0, smoothstep(0.0, 2.6, v_st.y)) * mix(.80, 1.0, smoothstep(0.0, .9, abs(v_size.y - v_st.y)));
  }
  vec3 albedo = linear(look.colour) * (kind < 20 ? .80 : .88);
  float facing = max(dot(n, u_sun), 0.0);
  // Where the shadow map draws, it darkens walls that face away, so they must not go dark twice.
  float floor_ = u_shadows > 0.0 && kind < 20 ? .36 * (1.0 - smoothstep(u_shadows * .7, u_shadows, range)) : 0.0;
  vec3 lit = albedo * (SUN_COLOUR * max(facing, floor_) + skyLight(n, open) * 1.15);
  if (look.gloss > .01) {
    vec3 ray = -toEye / range;
    vec3 bounce = reflect(ray, n);
    float mirror = .05 + .95 * pow(1.0 - max(dot(n, -ray), 0.0), 5.0);
    vec3 sky = mix(vec3(.62, .72, .84), vec3(.12, .27, .55), smoothstep(-.02, .6, bounce.z));
    sky = mix(vec3(.12, .12, .11), sky, smoothstep(-.08, .05, bounce.z));
    sky += SUN_COLOUR * pow(max(dot(bounce, u_sun), 0.0), 600.0) * 6.0;
    lit = mix(lit, sky, clamp(mirror + (kind == 9 ? .28 : .08), 0.0, 1.0) * look.gloss);
  }
  // From high up a road is the road in the photograph.
  float view = 0.0;
  if (v_view > .01) {
    vec4 air = airPhoto(v_place.xy, vec4(0.0), 0.0);
    view = v_view * air.a;
    lit = mix(lit, air.rgb * 1.12, view);
  }
  out_FragColor = vec4(toDisplay(throughAir(lit, toEye * (1.0 - .65 * view), v_place.z)), 1.0);
}`]
