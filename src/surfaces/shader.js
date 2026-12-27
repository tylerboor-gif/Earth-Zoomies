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
// The scan's own average colour, in linear light.
const vec3 SCAN_COLOUR[${SURFACES.length}] = ${list('vec3', SURFACES.map(s => `vec3(${s.colour.map(number).join(', ')})`))};
// One over the metres that a picture covers, how rough it is, its average height, and 1 if it may be shuffled.
// A uniform, because some drivers fill a constant array again for every pixel.
uniform vec4 u_scanNature[${SURFACES.length}];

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

float scanHash(vec2 cell) { return fract(52.9829189 * fract(dot(cell, vec2(.06711056, .00583715)))); }

// at: metres. Reads two pictures, and none where only the average is left.
Scan scanned(int layer, vec2 at, vec2 dx, vec2 dy) {
  vec4 nature = u_scanNature[layer];
  bool loose = nature.w > .5;
  Scan s = Scan(vec3(1.0), vec2(0.0), nature.z, nature.y, 0.0);
  vec2 fit = vec2(1.0, -1.0) * nature.x;
  at *= fit;
  dx *= fit;
  dy *= fit;
  float pixel = sqrt(length(dx) * length(dy));
  // Loose ground is read coarser with distance, twice as large each time, so that turf still shows its tufts
  // where single blades are far smaller than a pixel. Bricks and slabs have one true size.
  float far = loose ? max(0.0, log2(pixel / .007)) : 0.0;
  // Slower machines, which get no help with slants, see the average a little sooner.
  float reach = u_scanReady < 0 ? .62 : 1.0;
  s.clear = loose ? 1.0 - smoothstep(.5, 5.0 * reach, far) * .75 - .25 * smoothstep(4.5 * reach, 6.0 * reach, far) : 1.0 - smoothstep(.018, .062, pixel);
  if (s.clear <= 0.0 || (u_scanReady >> layer & 1) == 0) {
    s.clear = 0.0;
    return s;
  }
  // Without the card's own help for slanted views, find a middle way between shimmer and smear.
  if (u_scanReady < 0) {
    float level = max(.5, pixel / max(max(length(dx), length(dy)), 1e-6));
    dx *= level;
    dy *= level;
  }
  vec2 spot = at;
  if (loose && far > 0.0) {
    // The next octave takes over along a ragged line of grains. Blending the two would read twice as much.
    float octave = floor(far), step_ = clamp((far - octave - .72) / .28, 0.0, 1.0);
    octave += step(scanHash(floor(at * 90.0 * exp2(-octave))) * .98 + .01, step_);
    float size = exp2(-octave);
    spot = at * size + octave * .37;
    dx *= size;
    dy *= size;
  } else if (loose) {
    // Patches of the same scan, each from another spot of it, that meet in the same way.
    vec2 cell = floor(at * .9), f = fract(at * .9);
    f *= f * (3.0 - 2.0 * f);
    float k = 7.0 * mix(mix(scanHash(cell), scanHash(cell + vec2(1.0, 0.0)), f.x), mix(scanHash(cell + vec2(0.0, 1.0)), scanHash(cell + 1.0), f.x), f.y);
    float id = floor(k);
    id += step(scanHash(floor(at * 90.0)) * .98 + .01, clamp((k - id - .34) / .32, 0.0, 1.0));
    spot = at + fract(sin(vec2(3.0, 7.0) * id) * 43.7);
  }
  // These two are the only reads. Every further one is paid for at each place that calls this.
  vec4 skin = textureGrad(u_scanSkin, vec3(spot, layer), dx, dy);
  vec2 slope = textureGrad(u_scanSlope, vec3(spot, layer), dx, dy).rg;
  s.tint = mix(vec3(1.0), skin.rgb * skin.rgb * 4.0, s.clear);
  s.slope = (slope * 2.0 - 1.0) * s.clear;
  s.height = mix(nature.z, skin.a, s.clear);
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
  if (u_scanReady < 0) return lit + SKY_COLOUR * open * (.03 + fresnel) * smooth_ * (.35 + smooth_);
  vec3 half_ = normalize(toEye + u_sun);
  float a = s.rough * s.rough, a2 = a * a, near = max(dot(n, half_), 0.0), low = max(dot(u_sun, half_), .32);
  float d = near * near * (a2 - 1.0) + 1.0;
  lit += SUN_COLOUR * facing * sunny * min(a2 / (d * d * low * low * (s.rough * 4.0 + 2.0)), 6.0) * (.04 + .5 * fresnel * smooth_ * smooth_);
  return lit + SKY_COLOUR * open * (.03 + fresnel) * smooth_ * (.35 + smooth_);
}
`
