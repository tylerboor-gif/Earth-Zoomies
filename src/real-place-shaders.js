import { skyShared, sunShared } from './daylight.js'

// GLSL for real-places.js. Positions are metres east and north of the middle of
// the place, with the true height above sea level.
export const shared = `
uniform vec2 u_place;
uniform vec3 u_curve;
uniform vec3 u_sun;
uniform vec3 u_camera;
uniform float u_time;
uniform float u_live;
uniform float u_layered;
uniform float u_edge;
uniform vec4 u_hole;
uniform sampler2D u_lightMap;
uniform sampler2D u_coverMap;
uniform sampler2D u_plantMap;

uniform float u_look;
// From high up and looking down, the photograph is the truth. Seen from the side it would look
// flat, so trees and houses stand up there however high the player is.
float photoView(vec3 p) {
  vec3 ray = normalize(u_camera - p);
  return u_look * smoothstep(.26, .58, ray.z);
}

bool inHole(vec2 p) { return all(greaterThan(p, u_hole.xy)) && all(lessThan(p, u_hole.zw)); }
vec2 placeUv(vec2 p) { return vec2(p.x / u_place.x + .5, .5 - p.y / u_place.y); }

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

${skyShared}
vec3 skyLight(vec3 n, float open) {
  return mix(BOUNCE_COLOUR, SKY_COLOUR, n.z * .5 + .5) * open;
}

// Air takes some of the light away over distance and puts the colour of the horizon in its place,
// brighter towards the sun. It thins with height.
vec3 throughAir(vec3 colour, vec3 toEye, float height) {
  float range = length(toEye);
  vec3 ray = -toEye / max(range, 1.0);
  float a = max(0.0, height) / 1500.0, b = max(0.0, u_camera.z) / 1500.0, rise = b - a;
  float thickness = abs(rise) < .01 ? exp(-a) : (exp(-a) - exp(-b)) / rise;
  vec3 lost = exp(-range * thickness * vec3(.000066, .000080, .000112));
  // Distant blue comes before distant white, as on a clear afternoon.
  vec3 glow = horizonLight(dot(ray, u_sun)) * mix(vec3(.80, .92, 1.06), vec3(1.0), 1.0 - lost.g);
  return colour * lost + glow * (1.0 - lost);
}
`

// Only for fragment shaders.
export const airShared = `
uniform vec2 u_airReady;
uniform vec4 u_airMidFit;
uniform vec4 u_airFineFit;
uniform sampler2D u_airMid;
uniform sampler2D u_airFine;

// Aerial photographs around the player: a wide one, and a close one that shows each car.
// The fourth value says how much of this spot they cover.
vec4 airLayer(sampler2D photo, vec4 fit, float ready, vec2 p, float soften) {
  vec2 uv = p * fit.zw + fit.xy;
  vec2 inside = min(uv, 1.0 - uv);
  vec4 found = texture(photo, uv, soften);
  float known = ready * smoothstep(.0, .05, min(inside.x, inside.y)) * found.a * step(.012, max(found.r, max(found.g, found.b)));
  return vec4(pow(found.rgb, vec3(2.2)), known);
}
// The same without softening, with the difference between the two photos worked out beforehand.
vec4 airPhotos(vec2 p, vec4 under, vec3 season) {
  vec4 found = under;
  if (u_airReady.x > 0.0) {
    vec4 mid = airLayer(u_airMid, u_airMidFit, u_airReady.x, p, 0.0);
    found = vec4(mix(found.rgb, mid.rgb, mid.a), max(found.a, mid.a));
  }
  if (u_airReady.y > 0.0) {
    vec4 fine = airLayer(u_airFine, u_airFineFit, u_airReady.y, p, 0.0);
    vec2 uv = p * u_airFineFit.zw + u_airFineFit.xy, inside = min(uv, 1.0 - uv);
    fine.rgb *= mix(vec3(1.0), season, mix(.9, .35, smoothstep(.05, .35, min(inside.x, inside.y))));
    found = vec4(mix(found.rgb, fine.rgb, fine.a), max(found.a, fine.a));
  }
  return found;
}
vec4 airPhoto(vec2 p, vec4 under, float soften) {
  vec4 mid = airLayer(u_airMid, u_airMidFit, u_airReady.x, p, max(0.0, soften - 2.0));
  vec4 fine = airLayer(u_airFine, u_airFineFit, u_airReady.y, p, soften);
  vec4 found = vec4(mix(under.rgb, mid.rgb, mid.a), max(under.a, mid.a));
  if (fine.a > 0.0 && mid.a > 0.0) {
    // The two were taken in different years and seasons. Pull the close one towards the wide one, most at its edge.
    vec2 uv = p * u_airFineFit.zw + u_airFineFit.xy;
    vec2 inside = min(uv, 1.0 - uv);
    vec3 here = pow(textureLod(u_airFine, uv, 6.0).rgb, vec3(2.2));
    vec3 around = pow(textureLod(u_airMid, p * u_airMidFit.zw + u_airMidFit.xy, 4.0).rgb, vec3(2.2));
    fine.rgb *= mix(vec3(1.0), clamp(around / max(here, .004), .55, 1.8), mix(.9, .35, smoothstep(.05, .35, min(inside.x, inside.y))));
  }
  return vec4(mix(found.rgb, fine.rgb, fine.a), max(found.a, fine.a));
}
`

export const vertexShared = `
uniform sampler2D u_heightMap;

float heightAt(vec2 p) {
  vec2 size = vec2(textureSize(u_heightMap, 0));
  vec2 at = clamp(placeUv(p) * size - .5, vec2(0.0), size - 1.001);
  ivec2 cell = ivec2(at);
  vec2 f = at - vec2(cell);
  ivec2 last = ivec2(size) - 1;
  float a = texelFetch(u_heightMap, cell, 0).r;
  float b = texelFetch(u_heightMap, min(cell + ivec2(1, 0), last), 0).r;
  float c = texelFetch(u_heightMap, min(cell + ivec2(0, 1), last), 0).r;
  float d = texelFetch(u_heightMap, min(cell + ivec2(1, 1), last), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

vec4 project(vec3 p) {
  vec3 local = vec3(p.x * (1.0 - p.y * u_curve.x), p.y + p.x * p.x * u_curve.x * .5, p.z - dot(p.xy, p.xy) * u_curve.y);
  return czm_projection * (czm_modelView * vec4(local, 1.0));
}
`

// Moving water: a clear edge, a dark body, and a mirror of the sky that breaks up with distance.
// Needs sunShared. What stands on the shore is mirrored later, in picture.js, as strongly as waterMirror says.
export const waterShared = `
float waterMirror = 0.0;

vec3 wavesAt(vec2 p, vec2 drift, float tile) { return texture(u_waves, (p + drift * u_time) / tile).rgb - vec3(.5, .5, 0.0); }

vec3 waterAt(sampler2D grain, vec3 place, vec3 toEye, float range, vec3 picture, float depth, vec3 light) {
  vec3 v = toEye / range;
  vec2 at = place.xy - u_camera.xy + u_spot.xy;
  // Wide water has a swell, and a river or a pond only ripples.
  float open = u_live > .5 ? mix(.24, 1.0, smoothstep(.55, .98, textureLod(u_coverMap, placeUv(place.xy), 5.0).r)) : .2;
  float near = 1.0 - smoothstep(60.0, 420.0, range), middle = 1.0 - smoothstep(500.0, 3200.0, range);
  vec3 long_ = wavesAt(at, vec2(1.5, .9), 128.0), swell = wavesAt(-at.yx, vec2(.8, -1.1), 512.0);
  vec2 slope = swell.xy * .20 * open + long_.xy * .26 * open * (.35 + .65 * middle);
  float crest = long_.z * .6 + swell.z * .4;
  if (near > 0.0) {
    vec3 chop = wavesAt(at.yx, vec2(-.7, .5), 32.0), ripple = wavesAt(at, vec2(.42, .34), 8.0);
    slope += (chop.xy * .30 * mix(.4, 1.0, open) + ripple.xy * .26 * mix(.55, 1.0, open)) * near;
    crest = mix(crest, crest * .6 + chop.z * .4, near);
  }
  // A picture row is south, so the second slope points the other way.
  vec3 surface = normalize(vec3(-slope.x, slope.y, 1.0));
  float facing = max(dot(surface, v), 0.0);
  float mirror = .02 + .98 * pow(1.0 - facing, 5.0);
  // Waves too small to see still tilt towards the eye, so distant water mirrors less than glass.
  mirror *= mix(1.0, .62, smoothstep(150.0, 2500.0, range) * open);
  vec3 bounce = reflect(-v, surface);
  bounce.z = abs(bounce.z) + .02 + .10 * (1.0 - near) * open;
  bounce = normalize(bounce);
  float sunny = light.r * cloudShade(place) * min(castShade(place, vec3(0.0, 0.0, 1.0)), pilotShade(place));

  vec3 sky = skyAt(bounce, u_sun);
  float overhead = max(1.0, u_clouds.x - place.z);
  vec2 cloudAt = at + u_spot.zw + bounce.xy / max(bounce.z, .06) * overhead;
  float cloud = smoothstep(.67, .85, cloudCover(u_heavens, cloudAt, 2.0)) * u_clouds.z * smoothstep(.04, .25, bounce.z);
  sky = mix(sky, vec3(1.02, 1.0, .98), cloud * .62);

  // Shallows let the bed through, and thin crests glow where the sun shines into them.
  float deep = smoothstep(.42, .80, depth);
  vec3 body = mix(mix(vec3(.030, .052, .045), vec3(.016, .055, .066), open), picture * vec3(.50, .70, .72), .42);
  if (u_live < .5) body = vec3(.030, .055, .042);
  vec3 bed = mix(vec3(.17, .155, .095), vec3(.10, .13, .10), texture(grain, place.xy / 5.3).r);
  vec3 under = mix(bed, body, mix(.55, 1.0, deep));
  vec3 pool = under * (SUN_COLOUR * (.20 + .42 * sunny) + SKY_COLOUR * light.g);
  pool += vec3(.010, .060, .052) * smoothstep(.45, 1.0, crest) * pow(max(dot(-v, u_sun) * .5 + .5, 0.0), 2.0) * sunny * SUN_COLOUR * open;
  pool = mix(pool, sky * (.45 + .55 * light.g), mirror);

  // Thousands of small suns near by, one wide shining path far away.
  float towards = max(dot(reflect(-v, surface), u_sun), 0.0);
  pool += SUN_COLOUR * (pow(towards, 520.0) * 9.0 * near + pow(towards, 130.0) * mix(.42, .16, near)) * sunny;

  // A broken line of foam that breathes along the shore.
  if (range < 700.0) {
    float shore = smoothstep(.36, .46, depth) * (1.0 - smoothstep(.52, .66, depth + .07 * sin(u_time * .7 + long_.z * 9.0)));
    float lace = smoothstep(.50, .80, wavesAt(at, vec2(.25, .15), 16.0).z * .6 + texture(grain, place.xy / 2.7).b * .6);
    pool = mix(pool, vec3(.78, .82, .84) * (SUN_COLOUR * .30 * sunny + SKY_COLOUR), shore * lace * .62 * open * (1.0 - smoothstep(250.0, 700.0, range)));
  }
  waterMirror = clamp(mirror, 0.0, 1.0) * (1.0 - smoothstep(1500.0, 4000.0, range));
  return pool;
}
`

// Places one corner of a square of ground.
export const groundVertex = `
  vec2 p = u_node.xy + corner.xy * u_node.z;
  p = clamp(p, -u_place * .5, u_place * .5);
  v_place = vec3(p, heightAt(p));
  // Sit just above the coarser globe where both are drawn.
  vec2 inside = u_place * .5 - abs(p);
  v_place.z += 5.0 * (1.0 - smoothstep(450.0, 800.0, min(inside.x, inside.y) / u_edge));
  // Sink below a finer place where the two overlap.
  vec2 outside = max(u_hole.xy - p, p - u_hole.zw);
  if (u_hole.z > u_hole.x) v_place.z -= 70.0 * (1.0 - smoothstep(0.0, 380.0, max(outside.x, outside.y)));
  gl_Position = project(v_place - vec3(0.0, 0.0, corner.z * (6.0 + u_node.z * .09)));
`

export const groundShaders = [`${shared}${vertexShared}
in vec3 corner;
uniform vec3 u_node;
out vec3 v_place;

void main() {
${groundVertex}
}`, `${shared}${sunShared}${waterShared}
uniform sampler2D u_reliefMap;
uniform sampler2D u_colourMap;
uniform sampler2D u_grainMap;
uniform sampler2D u_grassMap;
uniform sampler2D u_sandMap;
in vec3 v_place;

vec3 grainOn(vec3 p, vec3 weight, float scale) {
  vec3 q = p / scale;
  return texture(u_grainMap, q.yz).rgb * weight.x + texture(u_grainMap, q.xz).rgb * weight.y + texture(u_grainMap, q.xy).rgb * weight.z;
}

// The slope of the grain texture on whichever plane faces the surface most.
vec3 dent(vec3 p, vec3 weight, float scale, vec3 mask) {
  vec3 q = p / scale;
  bool east = weight.x > weight.y && weight.x > weight.z;
  bool north = !east && weight.y > weight.z;
  vec2 uv = east ? q.yz : north ? q.xz : q.xy;
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  float e = clamp(max(length(dx), length(dy)), 1.0 / 1024.0, .05);
  float here = dot(textureGrad(u_grainMap, uv, dx, dy).rgb, mask);
  vec2 slope = vec2(dot(textureGrad(u_grainMap, uv + vec2(e, 0.0), dx, dy).rgb, mask),
    dot(textureGrad(u_grainMap, uv + vec2(0.0, e), dx, dy).rgb, mask)) - here;
  slope /= e * scale;
  return east ? vec3(0.0, slope) : north ? vec3(slope.x, 0.0, slope.y) : vec3(slope, 0.0);
}

// Two sizes of one photo, turned against each other to hide the repeat, over its own average.
vec3 closeRatio(sampler2D photo, vec2 p, vec3 average) {
  vec3 a = texture(photo, p / 2.3).rgb, b = texture(photo, vec2(p.y, -p.x) / 6.1 + .37).rgb;
  return pow(mix(a, b, .45), vec3(2.2)) / average;
}

void main() {
  if (inHole(v_place.xy)) discard;
  // Dissolve into the globe over the last few hundred metres.
  vec2 inside = u_place * .5 - abs(v_place.xy);
  float border = min(inside.x, inside.y) / u_edge + (texture(u_grainMap, v_place.xy / 620.0 / u_edge).b - .5) * 420.0;
  float grit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  if (smoothstep(110.0, 470.0, border) <= grit) discard;
  vec2 uv = placeUv(v_place.xy);
  vec3 toEye = u_camera - v_place;
  float range = length(toEye);
  vec3 relief = texture(u_reliefMap, uv).rgb;
  // A height grid turns sheer walls into steps, so read those from a softer level.
  vec3 soft = texture(u_reliefMap, uv, 2.6).rgb;
  float sheer = smoothstep(.55, .92, length(soft.rg * 2.0 - 1.0));
  relief = mix(relief, soft, sheer * .8);
  vec2 lean = relief.rg * 2.0 - 1.0;
  vec3 n = normalize(vec3(lean, sqrt(max(.0025, 1.0 - dot(lean, lean)))));
  // Seen from above, a cliff is only a few pixels wide. Draw its colour and light from a softer
  // copy, or those pixels run down the whole face as streaks.
  float face = smoothstep(.45, .85, length(soft.rg * 2.0 - 1.0));
  vec3 light = texture(u_lightMap, uv, face * 2.6).rgb;
  vec3 cover = texture(u_coverMap, uv).rgb;
  vec2 wander = (texture(u_grainMap, vec2(dot(v_place.xy, vec2(.7, .7)) / 90.0, v_place.z / 70.0)).rb - .5) * 34.0 * face / u_place;
  vec3 satellite = pow(texture(u_colourMap, uv + wander, face * 2.2).rgb, vec3(2.2));

  float steep = 1.0 - n.z;
  float greenness = clamp((satellite.g - (satellite.r * .62 + satellite.b * .38)) * 26.0, 0.0, 1.0);
  float brightness = dot(satellite, vec3(.3, .5, .2));
  float rock = max(smoothstep(.20, .42, steep), smoothstep(.085, .16, brightness) * (1.0 - greenness) * smoothstep(.015, .10, steep));
  float meadow = cover.b * (1.0 - rock);

  vec3 weight = pow(abs(n), vec3(5.0));
  weight /= weight.x + weight.y + weight.z;
  // Mixed scales hide the repeat: joints, slabs, then crystals.
  vec3 broad = grainOn(v_place, weight, 210.0);
  vec3 middle = grainOn(v_place + 37.0, weight, 31.0);
  float closeUp = 1.0 - smoothstep(160.0, 700.0, range);
  float touch = 1.0 - smoothstep(12.0, 70.0, range);
  vec3 fine = closeUp > 0.0 ? grainOn(v_place, weight, 5.3) : vec3(.5);
  vec3 tiny = touch > 0.0 ? grainOn(v_place, weight, 1.1) : vec3(.5);

  // Granite: warm grey, with the dark water streaks that run down Yosemite's walls.
  vec3 granite = mix(satellite, vec3(.32, .295, .262), .55) * .80;
  vec2 across = normalize(vec2(-n.y, n.x) + 1e-4);
  float along = dot(v_place.xy, across);
  float streak = texture(u_grainMap, vec2(along / 95.0, v_place.z / 1500.0)).b * .6 + texture(u_grainMap, vec2(along / 23.0, v_place.z / 620.0)).b * .4;
  float wall = smoothstep(.32, .70, steep);
  granite *= mix(vec3(1.0), vec3(.46, .45, .46), smoothstep(.46, .66, streak) * wall * .9);
  // Whole faces differ: pale fresh rock, grey weathered rock, and long curved flakes and ledges.
  float patchy = texture(u_grainMap, vec2(along / 760.0 + .2, v_place.z / 910.0)).g * .6 + texture(u_grainMap, vec2(along, v_place.z).yx / 337.0).b * .4;
  granite *= mix(1.0, .56 + patchy * .86, wall);
  float flake = texture(u_grainMap, vec2(along / 410.0 + v_place.z / 900.0, v_place.z / 1300.0 - along / 700.0)).r;
  granite *= 1.0 - .42 * wall * (1.0 - smoothstep(.004, .022, abs(flake - .52)));
  granite *= mix(vec3(1.0), vec3(1.10, .98, .82), smoothstep(.55, .75, broad.r) * wall * .8);
  granite *= .66 + broad.g * .34 + mix(middle.g, grainOn(v_place.yxz * vec3(1.0, -1.0, 1.0) + 11.0, weight.yxz, 83.0).g, .55) * .34;
  granite *= 1.0 + (fine.r - .5) * .55 * closeUp + (tiny.r - .5) * .7 * touch;

  float joint = smoothstep(.16, .30, middle.g) * mix(1.0, smoothstep(.14, .30, fine.g), closeUp);
  granite *= mix(.50, 1.0, joint);

  // Forest floor: needles, soil and dry grass over the satellite's own tone.
  vec3 soil = mix(satellite * 1.25, vec3(.150, .108, .068), .5) * (.62 + middle.b * .76);
  soil *= 1.0 + (fine.b - .5) * .9 * closeUp + (tiny.b - .5) * 1.1 * touch;
  soil = mix(soil, vec3(.085, .115, .040) * (.6 + fine.b * .8), greenness * .55);
  vec3 turf = mix(satellite * 1.5, vec3(.150, .176, .058), .80) * (.70 + middle.b * .60);
  turf = mix(turf, vec3(.235, .200, .092), smoothstep(.52, .72, broad.b) * .4);
  if (touch > 0.0) {
    vec3 photo = pow(mix(texture(u_grassMap, v_place.xy / 2.3).rgb, texture(u_grassMap, v_place.yx / 5.1 + .37).rgb, .4), vec3(2.2));
    turf = mix(turf, turf * photo / vec3(.075, .105, .032) * .85, touch * .7);
  }
  if (u_layered > .5) {
    // The canyon's beds lie nearly flat, so height picks the bed all the way along both walls.
    float level = v_place.z + (broad.g - .5) * 16.0 + (middle.b - .5) * 5.0;
    float thick = texture(u_grainMap, vec2(.31, level / 150.0)).r, thin = texture(u_grainMap, vec2(.67, level / 27.0)).g;
    float sheet = texture(u_grainMap, vec2(.13, level / 6.5)).r;
    float tone = dot(satellite, vec3(.3, .5, .2));
    vec3 stone = max(mix(vec3(tone), satellite, 1.75), 0.0) * vec3(1.26, 1.08, .92);
    stone *= mix(1.0, .50 + thick * .60 + thin * .45, smoothstep(.10, .40, steep));
    stone *= mix(1.0, .74 + sheet * .52, smoothstep(.22, .5, steep) * (1.0 - smoothstep(500.0, 2600.0, range)));
    // Desert varnish: dark stains below the ledges.
    stone *= mix(vec3(1.0), vec3(.62, .55, .53), smoothstep(.52, .74, streak) * wall * .7);
    stone *= .72 + broad.g * .28 + middle.g * .30;
    stone *= 1.0 + (fine.r - .5) * .55 * closeUp + (tiny.r - .5) * .7 * touch;
    granite = stone * mix(.60, 1.0, joint);
    soil = max(mix(vec3(tone), satellite, 1.5), 0.0) * vec3(1.20, 1.08, .92) * (.78 + middle.b * .44) * (1.0 + (fine.b - .5) * .55 * closeUp + (tiny.b - .5) * .7 * touch);
    float near = 1.0 - smoothstep(25.0, 150.0, range);
    if (near > 0.0) {
      vec3 grit = closeRatio(u_sandMap, v_place.xy, vec3(.34, .25, .15));
      soil *= mix(vec3(1.0), clamp(mix(grit, vec3(dot(grit, vec3(.33))), .5), .3, 2.0), near);
    }
    rock = smoothstep(.10, .30, steep);
  }
  vec3 colour = mix(mix(soil, turf, smoothstep(.10, .55, meadow)), granite, rock);

  // Roads and trails. Maps also trace climbing routes, which leave no mark on a cliff.
  cover.g *= 1.0 - smoothstep(.24, .42, steep);
  float road = smoothstep(.55, .80, cover.g);
  float trail = smoothstep(.12, .36, cover.g) * (1.0 - road);
  colour = mix(colour, vec3(.24, .20, .145) * (.7 + fine.b * .6), trail * .8 * (1.0 - rock * .5));
  colour = mix(colour, vec3(.105, .103, .100) * (.86 + fine.r * .28), road);

  vec3 mask = mix(vec3(0.0, 0.0, 1.0), vec3(0.0, 1.0, 0.0), rock);
  vec3 dents = vec3(0.0);
  if (range < 2600.0) dents += dent(v_place + 37.0, weight, 31.0, mask) * 3.2 * rock * (1.0 - smoothstep(900.0, 2600.0, range));
  if (closeUp > 0.0) dents += dent(v_place, weight, 5.3, mask) * mix(.12, .30, rock) * closeUp;
  if (touch > 0.0) dents += dent(v_place, weight, 1.1, mask) * mix(.03, .06, rock) * touch;
  dents = dents / (1.0 + length(dents) * .55) * (1.0 - road);
  n = normalize(n - (dents - n * dot(dents, n)));

  float direct = max(dot(n, u_sun), 0.0) * mix(light.r, light.b, sunMapped(range)) * sunReach(v_place, n);
  float open = light.g * mix(.72, 1.18, relief.b);
  // In the canyon, sunlit red walls light the shade across from them.
  vec3 lit = colour * (SUN_COLOUR * direct + skyLight(n, open) * (1.0 + .25 * u_layered) + u_layered * vec3(.34, .20, .11) * light.g);

  // The river: a dark, clear bed under a moving mirror of sky and walls.
  float water = smoothstep(.30, .62, cover.r) * (1.0 - smoothstep(.12, .30, steep));
  if (water > 0.0) {
    lit = mix(lit, waterAt(u_grainMap, v_place, toEye, range, satellite, cover.r, light), water);
  }
  out_FragColor = vec4(toDisplay(throughAir(lit, toEye, v_place.z)), 1.0 - .8 * waterMirror * water);
}`]

export const treeShaders = [`${shared}${vertexShared}
in vec3 corner;
in vec3 card;
in vec4 tree;
uniform float u_share;
uniform vec3 u_kind;
out vec3 v_place;
out vec3 v_normal;
out vec2 v_uv;
out vec4 v_tone;
out float v_fade;

void main() {
  vec2 p = (vec2(tree.x, 65535.0 - tree.y) / 65535.0 - .5) * u_place;
  float bits = floor(tree.w / 256.0);
  float sun = mod(tree.w, 256.0) / 255.0;
  bool oak = mod(bits, 2.0) > .5;
  if (inHole(p)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float seed = floor(bits * .5) / 128.0;
  if (oak != (u_kind.x > .5)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float ground = heightAt(p);
  // Trees grow out of the photograph as the player comes down.
  float view = smoothstep(seed * .45, seed * .45 + .55, photoView(vec3(p, ground)));
  float size = tree.z * .01 * (1.0 - view);
  float away = distance(vec3(p, ground + size * .4), u_camera);
  // Trees change detail one at a time, each at its own distance and all at once, never half dissolved.
  bool close = away < u_kind.z * (.80 + seed * .15);
  if (close != (u_kind.y > .5) || view > .98) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float turn = seed * 6.2832 + p.x;
  float c = cos(turn), s = sin(turn);
  float wide = size * (oak ? 1.15 : 1.02 + seed * .55) * mix(1.0, 1.35, 1.0 - u_share);
  vec3 q = vec3(corner.x * c - corner.y * s, corner.x * s + corner.y * c, corner.z);
  vec3 offset = vec3(q.xy * wide, q.z * size);
  float sway = q.z * q.z * size * .0035;
  offset.xy += vec2(sin(u_time * 1.1 + p.x * .07), cos(u_time * .9 + p.y * .06)) * sway;
  v_place = vec3(p, ground - .25) + offset;
  // Shade the whole crown as one rounded shape, so flat cards never show.
  vec3 round = oak ? vec3(q.xy * 1.9, (q.z - .56) * 1.7) : vec3(q.xy * 5.0, .30);
  v_normal = normalize(round + vec3(0.0, 0.0, .12));
  v_uv = card.xy;
  float inner = oak ? mix(.45, 1.0, clamp(length(vec3(q.xy, q.z - .6)) * 2.3, 0.0, 1.0)) * mix(.55, 1.0, smoothstep(.25, .75, q.z)) : mix(.35, 1.0, clamp(length(q.xy) * 5.0 + q.z * .35, 0.0, 1.0)) * mix(.42, 1.0, smoothstep(.05, .75, q.z));
  v_tone = vec4(seed, sun, inner, card.z);
  vec3 ray = normalize(u_camera - v_place);
  // Cards seen on edge fade: uprights from above, flat ones from the side.
  float facing = card.z < .5 ? 1.0 - smoothstep(.84, .95, abs(ray.z)) : card.z < 1.5 ? smoothstep(.12, .20, abs(ray.z)) : 1.0;
  v_fade = facing;
  gl_Position = project(v_place);
}`, `${shared}${sunShared}
in vec3 v_place;
in vec3 v_normal;
in vec2 v_uv;
in vec4 v_tone;
in float v_fade;
uniform float u_kindTone;

void main() {
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  vec4 leaf = texture(u_plantMap, v_uv);
  vec2 texel = fwidth(v_uv) * vec2(textureSize(u_plantMap, 0));
  float level = max(0.0, log2(max(texel.x, texel.y)));
  // Mipmaps thin out needles, so ask for less cover as the tree shrinks.
  float cutoff = mix(.45, .30, clamp(level / 4.0, 0.0, 1.0));
  bool solid = v_tone.w > 1.5 && v_tone.w < 2.5;
  // A card that turns edge on loses its leaves from the rims inwards, and so does one in the player's face.
  float whole = min(v_fade, smoothstep(1.2, 3.8, length(u_camera - v_place)));
  if (solid ? whole <= 0.0 : leaf.a < mix(1.01, cutoff, whole)) discard;
  // The shadow map only asks where the leaves are.
#ifdef SHADOW_MAP
  out_FragColor = vec4(1.0);
#else
  vec3 colour = pow(leaf.rgb, vec3(2.2));
  if (solid) colour = vec3(.112, .084, .062) * (.75 + .5 * noise);
  else if (u_kindTone > .5) colour *= mix(vec3(.80, .86, .78), vec3(1.14, .94, .72), fract(v_tone.x * 7.0)) * .50;
  else colour *= mix(vec3(.62, .82, .74), vec3(1.08, 1.0, .78), v_tone.x) * .40;
  // A few trees died in the drought and beetle years.
  if (!solid && u_live < .5 && u_layered < .5 && fract(v_tone.x * 41.0) > .955) colour = vec3(.075, .048, .030) * (.5 + leaf.g);

  vec3 toEye = u_camera - v_place;
  vec3 n = normalize(v_normal);
  float facing = dot(n, u_sun);
  // Some light always finds its way through a crown.
  float reach = mix(solid ? .06 : .24, 1.0, leafReach(v_place + n * .15));
  float direct = max(facing * .72 + .28, 0.0) * v_tone.y * v_tone.z * reach;
  float glow = pow(max(dot(-normalize(toEye), u_sun), 0.0), 4.0) * v_tone.y * v_tone.z * reach;
  vec3 lit = colour * (SUN_COLOUR * direct * .95 + skyLight(n, .35 + .65 * v_tone.z) * 1.05);
  lit += colour * vec3(1.0, 1.05, .35) * SUN_COLOUR * glow * .5;
  out_FragColor = vec4(toDisplay(throughAir(lit, toEye, v_place.z)), 1.0);
#endif
}`]

export const grassShaders = [`${shared}${vertexShared}
in vec3 corner;
in vec2 uv;
in vec4 seed;
uniform float u_patch;
uniform float u_sunMapped;
uniform sampler2D u_colourMap;
out vec3 v_place;
out vec2 v_uv;
out vec4 v_tone;

void main() {
  // The same tufts wrap around the camera, but each one stays put on the ground.
  vec2 p = u_camera.xy + (fract(seed.xy - u_camera.xy / u_patch) - .5) * u_patch;
  vec2 cell = floor(p / u_patch + .5);
  vec2 place = placeUv(p);
  vec3 cover = textureLod(u_coverMap, place, 0.0).rgb;
  float height = heightAt(p);
  float drop = abs(heightAt(p + vec2(1.5, 0.0)) - height) + abs(heightAt(p + vec2(0.0, 1.5)) - height);
  float edge = 1.0 - smoothstep(u_patch * .14, u_patch * .48, distance(p, u_camera.xy));
  float grows = max(smoothstep(.12, .5, cover.b), .24) * (1.0 - smoothstep(.10, .25, cover.r)) * (1.0 - smoothstep(.04, .12, cover.g))
    * (1.0 - smoothstep(.9, 1.6, drop));
  if (u_live > .5) {
    vec3 satellite = pow(textureLod(u_colourMap, place, 0.0).rgb, vec3(2.2));
    float green = clamp((satellite.g - (satellite.r * .62 + satellite.b * .38)) * 24.0, 0.0, 1.0);
    grows = max(cover.b, green * .75) * step(cover.r, .2) * step(cover.g, .2) * (1.0 - smoothstep(.9, 1.6, drop))
      // Lawns between houses are mown.
      * smoothstep(.86, .97, textureLod(u_coverMap, place, 3.0).a);
  }
  if (seed.z > grows || edge <= 0.0 || inHole(p)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float tall = (.22 + .42 * seed.w) * mix(.7, 1.15, cover.b) * edge;
  float turn = seed.z * 61.0;
  vec2 spun = vec2(corner.x * cos(turn) - corner.y * sin(turn), corner.x * sin(turn) + corner.y * cos(turn));
  vec2 wind = vec2(sin(u_time * 1.7 + p.x * .35 + p.y * .2), cos(u_time * 1.3 + p.y * .3)) * .10 * corner.z;
  v_place = vec3(p + spun * tall * 1.25 + wind * tall, height - .03 + corner.z * tall);
  v_uv = vec2((3.004 + uv.x * .992) / 4.0, (1.004 + uv.y * .992) / 2.0);
  vec3 light = textureLod(u_lightMap, place, 0.0).rgb;
  v_tone = vec4(mix(light.r, light.b, step(.01, u_sunMapped)), light.g, corner.z, fract(seed.w * 17.0 + cell.x * .37));
  gl_Position = project(v_place);
}`, `${shared}${sunShared}
in vec3 v_place;
in vec2 v_uv;
in vec4 v_tone;

void main() {
  vec4 leaf = texture(u_plantMap, v_uv);
  if (leaf.a < .32) discard;
  vec3 colour = pow(leaf.rgb, vec3(2.2)) * mix(vec3(.80, .95, .75), mix(vec3(1.75, 1.32, .95), vec3(1.05, 1.12, .80), u_live), v_tone.w) * mix(1.15, .85, u_live);
  vec3 toEye = u_camera - v_place;
  float inner = mix(.38, 1.0, v_tone.z);
  float glow = pow(max(dot(-normalize(toEye), u_sun), 0.0), 3.0);
  vec3 lit = colour * inner * (SUN_COLOUR * v_tone.x * leafReach(v_place + vec3(0.0, 0.0, .05)) * (.62 + glow * .8) + SKY_COLOUR * v_tone.y);
  out_FragColor = vec4(toDisplay(throughAir(lit, toEye, v_place.z)), 1.0);
}`]

export const fallShaders = [`${shared}${vertexShared}
in vec3 corner;
in vec3 flow;
out vec3 v_place;
out vec3 v_flow;

void main() {
  v_place = corner;
  v_flow = flow;
  gl_Position = project(corner);
}`, `${shared}
uniform sampler2D u_grainMap;
in vec3 v_place;
in vec3 v_flow;

void main() {
  float across = v_flow.x, fallen = v_flow.y;
  // Water speeds up as it falls, so the streaks stretch towards the bottom.
  float phase = sqrt(fallen + 2.0) * .42 - u_time * .52;
  float strands = texture(u_grainMap, vec2(across * .22, phase * .16)).b * .6 + texture(u_grainMap, vec2(across * .75 + .3, phase * .42)).r * .4;
  float side = 1.0 - pow(abs(across * 2.0 - 1.0), 2.2);
  float mist = smoothstep(.45, 1.0, fallen / v_flow.z);
  float body = smoothstep(.36, .62, strands + side * .22) * side;
  float alpha = clamp(mix(body, side * (.35 + strands * .6), mist * .6), 0.0, 1.0) * smoothstep(0.0, 6.0, fallen + 3.0);
  vec3 light = texture(u_lightMap, placeUv(v_place.xy)).rgb;
  vec3 lit = vec3(.80, .84, .88) * (SUN_COLOUR * .30 * light.b + SKY_COLOUR * 1.1);
  out_FragColor = vec4(toDisplay(throughAir(lit, u_camera - v_place, v_place.z)), alpha * .92);
}`]

// The sky of the same afternoon, so haze, sun and clouds agree with the ground.
export const skyShaders = [`
in vec3 corner;
uniform float u_reach;
out vec3 v_ray;

void main() {
  v_ray = corner;
  gl_Position = czm_projection * (czm_modelView * vec4(corner * u_reach, 1.0));
}`, `${shared}${sunShared}
uniform float u_fade;
in vec3 v_ray;

float heap(vec2 at) { return smoothstep(.67, .80, cloudCover(u_heavens, at, 0.0)); }

void main() {
  vec3 ray = normalize(v_ray);
  float sun = max(dot(ray, u_sun), 0.0);
  vec3 sky = skyAt(ray, u_sun);
  sky += SUN_COLOUR * (smoothstep(.99990, .99996, sun) * 14.0 + pow(sun, 1800.0) * 2.2);
  if (ray.z > .01) {
    // Thin ice clouds, far above everything.
    vec2 high = u_spot.xy + u_spot.zw * .5 + ray.xy / (ray.z + .05) * 7000.0;
    float streaks = textureLod(u_heavens, high / SKY_TILE / 2.0, 0.0).b * .65 + textureLod(u_heavens, high.yx / SKY_TILE, 0.0).b * .35;
    float veil = smoothstep(.48, .95, streaks) * smoothstep(.03, .30, ray.z);
    sky = mix(sky, vec3(1.08, 1.05, 1.02) + SUN_COLOUR * pow(sun, 12.0) * .22, veil * .42);
    float rise = u_clouds.x + 260.0 - u_camera.z;
    if (rise > 0.0 && u_clouds.w < .5) {
      // The same cumulus that picture.js draws in the round, painted flat for slower computers.
      vec2 at = u_spot.xy + u_spot.zw + ray.xy / ray.z * rise;
      float cloud = heap(at), shade = heap(at + u_sun.xy * 520.0) * .7 + heap(at + u_sun.xy * 230.0) * .3;
      vec3 puff = mix(vec3(1.42, 1.30, 1.14), vec3(.60, .68, .82), shade * .85) + SUN_COLOUR * pow(sun, 8.0) * .20;
      float air = exp(-rise / ray.z * .000050);
      sky = mix(sky, mix(horizonLight(sun), puff, air), cloud * u_clouds.z * .92 * smoothstep(.015, .10, ray.z));
    }
  }
  out_FragColor = vec4(toDisplay(sky), u_fade);
}`]

// Buildings too far away for the detailed streets: sunlit walls, rows of windows, plain roofs.
export const blockShaders = [`${shared}${vertexShared}
in vec3 corner;
in vec2 wall;
in vec3 block;
uniform vec4 u_near;
out vec3 v_place;
out vec2 v_wall;
flat out float v_seed;
out float v_view;

void main() {
  vec2 anchor = vec2(block.x - .5, .5 - block.y) * u_place;
  v_place = corner;
  v_wall = wall;
  v_seed = block.z;
  v_view = photoView(corner);
  bool detailed = all(greaterThan(anchor, u_near.xy)) && all(lessThan(anchor, u_near.zw));
  gl_Position = detailed || inHole(anchor) ? vec4(2.0, 2.0, 2.0, 1.0) : project(corner);
}`, `${shared}${sunShared}
in vec3 v_place;
in vec2 v_wall;
flat in float v_seed;
in float v_view;

void main() {
  if (v_view > .01 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) < v_view) discard;
  vec3 toEye = u_camera - v_place;
  vec3 n = normalize(cross(dFdx(v_place), dFdy(v_place)));
  if (dot(n, toEye) < 0.0) n = -n;
  vec3 light = texture(u_lightMap, placeUv(v_place.xy)).rgb;
  bool roof = n.z > .5;
  vec3 base = mix(vec3(.42, .37, .30), vec3(.36, .22, .16), step(.78, v_seed));
  base = mix(base, vec3(.30, .31, .32), step(.55, fract(v_seed * 7.3)));
  base *= .8 + .4 * fract(v_seed * 31.0);
  float open = 1.0;
  if (roof) base = mix(vec3(.17, .165, .16), vec3(.26, .15, .10), step(.62, fract(v_seed * 13.0))) * (.8 + .4 * fract(v_seed * 57.0));
  else {
    vec2 grid = v_wall / vec2(3.1, 3.3);
    vec2 pane = abs(fract(grid) - .5);
    float blur = max(fwidth(grid.x), fwidth(grid.y));
    float window = (1.0 - smoothstep(.24, .30, pane.x)) * (1.0 - smoothstep(.30, .36, pane.y));
    window = mix(window, .30, smoothstep(.3, 1.0, blur));
    base = mix(base, vec3(.035, .045, .055), window * .85);
    open = .55 + .45 * smoothstep(0.0, 14.0, v_wall.y);
  }
  vec3 lit = base * (SUN_COLOUR * max(dot(n, u_sun), 0.0) * light.b * sunReach(v_place, n) + skyLight(n, open));
  out_FragColor = vec4(toDisplay(throughAir(lit, toEye, v_place.z)), 1.0);
}`]
