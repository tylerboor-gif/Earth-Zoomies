import { SURFACES } from './catalog.js'

const list = (type, values) => `${type}[${SURFACES.length}](${values.join(', ')})`
const number = value => Number.isInteger(value) ? `${value}.0` : `${value}`
const title = name => name.replace(/[A-Z]/g, letter => `_${letter}`).toUpperCase()

/**
 * Scanned surfaces for any outdoor material. Needs sunShared and skyLight before it, and the uniforms of Daylight.
 *
 *   Scan s = scanned(SCAN_LAWN, v_place.xy, dFdx(v_place.xy), dFdy(v_place.xy));
 *   vec3 lit = scanLight(photoColour * s.tint, scanTilt(n, east, north, s, 1.0), n, s, toEye / range, sunReach(v_place, n), open);
 *
 * at: metres across the surface, to the right and up. dx, dy: their dFdx and dFdy, taken outside of any branch.
 * tint is 1 on average, so the photograph from the air, or the paint, decides the colour. Without one, use SCAN_COLOUR[layer].
 */
export const surfacesShared = `
${SURFACES.map(({ name }, i) => `const int SCAN_${title(name)} = ${i};`).join('\n')}
// How many metres one picture covers.
const float SCAN_METRES[${SURFACES.length}] = ${list('float', SURFACES.map(s => number(s.metres)))};
// The scan's own average colour, in linear light.
const vec3 SCAN_COLOUR[${SURFACES.length}] = ${list('vec3', SURFACES.map(s => `vec3(${s.colour.map(number).join(', ')})`))};
// How rough it is, and its average height.
const vec2 SCAN_NATURE[${SURFACES.length}] = ${list('vec2', SURFACES.map(s => `vec2(${number(s.rough)}, ${number(s.middle)})`))};
const bool SCAN_LOOSE[${SURFACES.length}] = ${list('bool', SURFACES.map(s => s.loose))};

uniform highp sampler2DArray u_scanSkin;
uniform highp sampler2DArray u_scanSlope;
uniform int u_scanReady;

struct Scan {
  vec3 tint;     // times the colour of the thing itself. 1 on average
  vec2 slope;    // how the surface leans, to the right and up
  float height;  // 0 in its deepest hollows, 1 on top
  float rough;
  float clear;   // 1 close by, 0 where only the average is left
};

// Set this before a read to save half of it: patches then meet along a ragged line of grains instead of blending.
bool scanRagged = false;

float scanHash(vec2 cell) { return fract(52.9829189 * fract(dot(cell, vec2(.06711056, .00583715)))); }

// at: metres. Reads two pictures as a rule, four where patches meet, and none where only the average is left.
Scan scanned(int layer, vec2 at, vec2 dx, vec2 dy) {
  vec2 nature = SCAN_NATURE[layer];
  Scan s = Scan(vec3(1.0), vec2(0.0), nature.y, nature.x, 0.0);
  vec2 fit = vec2(1.0, -1.0) / SCAN_METRES[layer];
  at *= fit;
  dx *= fit;
  dy *= fit;
  float pixel = sqrt(length(dx) * length(dy));
  // Loose ground is read coarser with distance, twice as large each time, so that turf still shows its tufts
  // where single blades are far smaller than a pixel. Bricks and slabs have one true size.
  float far = SCAN_LOOSE[layer] ? max(0.0, log2(pixel / .007)) : 0.0;
  s.clear = SCAN_LOOSE[layer] ? 1.0 - smoothstep(.5, 5.0, far) * .75 - .25 * smoothstep(4.5, 6.0, far) : 1.0 - smoothstep(.018, .062, pixel);
  if (s.clear <= 0.0 || (u_scanReady >> layer & 1) == 0) {
    s.clear = 0.0;
    return s;
  }
  vec4 skin;
  vec2 slope;
  if (SCAN_LOOSE[layer]) {
    float octave = floor(far), step_ = far - octave;
    // Patches of the same scan, each from another spot of it, that meet where one stands higher than the other.
    vec2 cell = floor(at * .9), f = fract(at * .9);
    f *= f * (3.0 - 2.0 * f);
    float k = 7.0 * mix(mix(scanHash(cell), scanHash(cell + vec2(1.0, 0.0)), f.x), mix(scanHash(cell + vec2(0.0, 1.0)), scanHash(cell + 1.0), f.x), f.y);
    float id = floor(k), turn = clamp((k - id - .34) / .32, 0.0, 1.0);
    vec3 one = vec3(at + fract(sin(vec2(3.0, 7.0) * id) * 43.7), layer), two = vec3(at + fract(sin(vec2(3.0, 7.0) * (id + 1.0)) * 43.7), layer);
    vec2 dx2 = dx, dy2 = dy;
    if (far > 0.0) {
      float size = exp2(-octave);
      turn = clamp((step_ - .72) / .28, 0.0, 1.0);
      one = vec3(at * size + octave * .37, layer);
      two = vec3(at * size * .5 + octave * .37 + .37, layer);
      dx *= size;
      dy *= size;
      dx2 = dx * .5;
      dy2 = dy * .5;
    }
    if (scanRagged) turn = step(scanHash(floor(at * 90.0 * exp2(-floor(far)))) * .98 + .01, turn);
    if (turn <= 0.0 || turn >= 1.0) {
      if (turn >= 1.0) {
        one = two;
        dx = dx2;
        dy = dy2;
      }
      skin = textureGrad(u_scanSkin, one, dx, dy);
      slope = textureGrad(u_scanSlope, one, dx, dy).rg;
    } else {
      vec4 other = textureGrad(u_scanSkin, two, dx2, dy2);
      skin = textureGrad(u_scanSkin, one, dx, dy);
      turn = smoothstep(.25, .75, turn + (other.a - skin.a) * turn * (1.0 - turn) * 2.0);
      skin = mix(skin, other, turn);
      slope = mix(textureGrad(u_scanSlope, one, dx, dy).rg, textureGrad(u_scanSlope, two, dx2, dy2).rg, turn);
    }
  } else {
    skin = textureGrad(u_scanSkin, vec3(at, layer), dx, dy);
    slope = textureGrad(u_scanSlope, vec3(at, layer), dx, dy).rg;
  }
  s.tint = mix(vec3(1.0), pow(skin.rgb, vec3(2.2)) * 4.0, s.clear);
  s.slope = (slope * 2.0 - 1.0) * s.clear;
  s.height = mix(nature.y, skin.a, s.clear);
  return s;
}

// The way the surface faces. along, up: the directions that "at" was measured in. depth: 1 as scanned, more to exaggerate.
vec3 scanTilt(vec3 n, vec3 along, vec3 up, Scan s, float depth) {
  return normalize(n + (along * s.slope.x + up * s.slope.y) * depth);
}

// Sun and sky on it. flat_: the way the whole wall or lawn faces. toEye: of length one.
// sunny: sunReach, times any baked shade. open: how much of the sky it sees.
vec3 scanLight(vec3 colour, vec3 n, vec3 flat_, Scan s, vec3 toEye, float sunny, float open) {
  // Hollows see less of the sky, and a low sun leaves them dark.
  float side = max(dot(flat_, u_sun), 0.0);
  open *= mix(1.0, mix(.42, 1.16, smoothstep(0.0, .85, s.height)), s.clear);
  // Half the light in the shade comes from the bright side of the sky, so relief shows there too.
  open *= max(.3, 1.0 + .75 * dot(n - flat_, u_sun));
  sunny *= mix(1.0, smoothstep(-.12, .32, s.height + (side - .55) * .6), s.clear) * smoothstep(0.0, .06, side);
  float facing = max(dot(n, u_sun), 0.0);
  vec3 lit = colour * (SUN_COLOUR * facing * sunny + skyLight(n, open));
  float smooth_ = 1.0 - s.rough;
  float skim = 1.0 - max(dot(n, toEye), 0.0), fresnel = skim * skim * skim * skim * skim;
  vec3 half_ = normalize(toEye + u_sun);
  float a = s.rough * s.rough, a2 = a * a, near = max(dot(n, half_), 0.0), low = max(dot(u_sun, half_), .32);
  float d = near * near * (a2 - 1.0) + 1.0;
  lit += SUN_COLOUR * facing * sunny * min(a2 / (d * d * low * low * (s.rough * 4.0 + 2.0)), 6.0) * (.04 + .5 * fresnel * smooth_ * smooth_);
  return lit + SKY_COLOUR * open * (.03 + fresnel) * smooth_ * (.35 + smooth_);
}
`
