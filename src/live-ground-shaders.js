import { sunShared } from './daylight.js'
import { airShared, groundVertex, shared, vertexShared, waterShared } from './real-place-shaders.js'

// Any ground on Earth, seen from anywhere between the sky and the pavement. This covers most of
// the screen most of the time, so every texture read here has to earn its place:
// broad, soft values are read once for each corner of the mesh and not for each pixel.
export const liveGroundShaders = [`${shared}${vertexShared}
uniform sampler2D u_colourMap;
uniform sampler2D u_airWide;
uniform float u_airWideReady;
uniform vec4 u_airMidFit;
uniform vec4 u_airFineFit;
uniform sampler2D u_airMid;
uniform sampler2D u_airFine;
uniform vec2 u_airReady;
in vec3 corner;
uniform vec3 u_node;
out vec3 v_place;
out vec3 v_around;
out vec3 v_match;
out vec3 v_season;
out vec2 v_setting;

vec3 broad(sampler2D picture, vec2 uv, float level) { return pow(textureLod(picture, uv, level).rgb, vec3(2.2)); }

void main() {
${groundVertex}
  vec2 uv = placeUv(v_place.xy);
  vec3 orbit = broad(u_colourMap, uv, 3.0);
  // The aircraft and the satellite saw different light. Meet halfway, so nothing jumps at the edges.
  float flown = textureLod(u_airWide, uv, 3.5).a * u_airWideReady;
  v_match = mix(vec3(1.0), clamp(orbit / max(broad(u_airWide, uv, 3.5), .004), .55, 1.9), .55 * flown);
  v_around = mix(orbit, broad(u_airWide, uv, 3.0) * v_match, flown);
  // The close photo and the wide one were taken in different years and seasons.
  v_season = vec3(1.0);
  if (u_airReady.x > 0.0 && u_airReady.y > 0.0) {
    vec2 fine = v_place.xy * u_airFineFit.zw + u_airFineFit.xy;
    if (all(greaterThan(fine, vec2(0.0))) && all(lessThan(fine, vec2(1.0))))
      v_season = clamp(broad(u_airMid, v_place.xy * u_airMidFit.zw + u_airMidFit.xy, 4.0) / max(broad(u_airFine, fine, 6.0), .004), .55, 1.8);
  }
  // How built-up and how grassy the neighbourhood is.
  vec4 cover = textureLod(u_coverMap, uv, 3.0);
  v_setting = vec2(1.0 - cover.a, cover.b);
}`, `${shared}${airShared}${sunShared}${waterShared}
uniform sampler2D u_reliefMap;
uniform sampler2D u_colourMap;
uniform sampler2D u_airWide;
uniform float u_airWideReady;
uniform sampler2D u_grainMap;
uniform sampler2D u_grassMap;
uniform sampler2D u_sandMap;
uniform vec4 u_near;
in vec3 v_place;
in vec3 v_around;
in vec3 v_match;
in vec3 v_season;
in vec2 v_setting;

float greenIn(vec3 c) { return clamp((c.g - (c.r * .62 + c.b * .38)) * 24.0, 0.0, 1.0); }

// Photos from the air are bluer and darker than the bare ground, and their leaves nearly black.
vec3 clearAir(vec3 c, float known) {
  c = max(c - vec3(.003, .006, .011), 0.0) * vec3(1.26, 1.18, 1.14);
  vec3 leaves = vec3(min(c.g * .80 + c.r * .30, c.g * 1.04), c.g * 1.24, c.b * .62) + vec3(.010, .012, .002);
  return mix(c, leaves, greenIn(c) * (1.0 - known * .45));
}

// Cliffs keep the local rock's colour. Warm, dry rock is mostly laid down in beds.
vec3 cliff(vec3 local, vec3 n, float steep, float closeUp) {
  float tone = dot(local, vec3(.3, .5, .2)), warm = clamp((local.r - local.b) * 5.0, 0.0, 1.0);
  vec2 side = abs(n.x) > abs(n.y) ? v_place.yz : v_place.xz;
  vec3 wide = texture(u_grainMap, side / 210.0).rgb, middle = texture(u_grainMap, side / 31.0 + .3).rgb;
  vec3 fine = texture(u_grainMap, side / 5.3).rgb;
  float level = v_place.z + wide.g * 26.0 + middle.b * 5.0;
  float beds = texture(u_grainMap, vec2(.31, level / 190.0)).r * .55 + texture(u_grainMap, vec2(.67, level / 47.0)).g * .45;
  vec3 stone = mix(local, vec3(tone) * vec3(1.06, 1.0, .92), .25 * (1.0 - warm)) * 1.05;
  stone *= mix(1.0, .52 + beds, (.25 + .65 * warm) * smoothstep(.16, .45, steep));
  stone *= .70 + wide.g * .30 + middle.g * .32;
  stone *= 1.0 + (fine.r - .5) * .75 * closeUp;
  return stone * mix(.55, 1.0, smoothstep(.16, .30, middle.g) * mix(1.0, smoothstep(.14, .30, fine.g), closeUp));
}

void main() {
  // Ground that is all in view skips this, so that the graphics card can leave hidden parts out early.
#ifndef WHOLE
  if (inHole(v_place.xy)) discard;
  // Dissolve into the globe over the last few hundred metres.
  vec2 inside = u_place * .5 - abs(v_place.xy);
  float border = min(inside.x, inside.y) / u_edge;
  if (border < 700.0) {
    border += (textureLod(u_grainMap, v_place.xy / 620.0 / u_edge, 0.0).b - .5) * 420.0;
    if (smoothstep(110.0, 470.0, border) <= fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))))) discard;
  }
#endif
  vec2 uv = placeUv(v_place.xy);
  vec3 toEye = u_camera - v_place;
  float range = length(toEye);
  vec3 relief = texture(u_reliefMap, uv).rgb;
  vec2 lean = relief.rg * 2.0 - 1.0;
  vec3 n = normalize(vec3(lean, sqrt(max(.0025, 1.0 - dot(lean, lean)))));
  float steep = 1.0 - n.z;
  vec3 light = texture(u_lightMap, uv).rgb;
  vec4 cover = texture(u_coverMap, uv);
  float water = smoothstep(.30, .62, cover.r) * (1.0 - smoothstep(.12, .30, steep));

  // The best picture there is of this spot.
  vec2 size = vec2(textureSize(u_airWide, 0)) * fwidth(uv);
  vec4 wide = textureLod(u_airWide, uv, max(0.0, log2(max(size.x, size.y))));
  vec4 air = airPhotos(v_place.xy, vec4(pow(wide.rgb, vec3(2.2)), wide.a * u_airWideReady), v_season);
  vec3 picture = clearAir(mix(pow(texture(u_colourMap, uv).rgb, vec3(2.2)), air.rgb * v_match, air.a), air.a);
  float view = photoView(v_place) * air.a;

  float closeUp = 1.0 - smoothstep(160.0, 700.0, range);
  // The wide country around has no map of its towns, so it keeps the picture.
  float near = u_edge > 1.5 ? 0.0 : 1.0 - smoothstep(70.0, 330.0, range);
  float town = smoothstep(.62, .95, v_setting.x), homes = smoothstep(.12, .36, v_setting.x);
  float tone = dot(picture, vec3(.3, .5, .2));
  float snow = smoothstep(.50, .66, tone) * (1.0 - smoothstep(.03, .10, picture.r - picture.b));
  float leafy = max(greenIn(picture), cover.b * (1.0 - smoothstep(.10, .25, steep)));
  vec3 patchy = texture(u_grainMap, v_place.xy / 31.0).rgb;

  // From a distance the picture is the ground. Growing things are pulled to the green and the
  // darkness of real grass, since one pixel mixes a lawn with roofs and dry verges.
  vec3 land = picture * (.80 + patchy.b * .40);
  float bright = dot(land, vec3(.3, .59, .11));
  land = mix(land, vec3(.80, 1.17, .46) * min(bright, .085 + bright * .32), leafy * .72 * (1.0 - snow) * (1.0 - air.a * .6));
  land = mix(land, mix(vec3(tone), vec3(.25, .24, .22), .62 * (1.0 - air.a * .75)) * (.84 + patchy.b * .28), town * (1.0 - leafy * .92));

  // Underfoot a photograph is a blur of shadows and parked cars. It only says what the ground is
  // made of here, and clean lawn, dry soil and paving are laid down in its place.
  if (near > 0.0 && water < 1.0) {
    vec3 around = clearAir(v_around, .5);
    float broadTone = dot(around, vec3(.3, .59, .11));
    float growing = clamp(max(smoothstep(.15, .75, greenIn(around)), max(v_setting.y, cover.b)) + homes * .25 * step(.02, greenIn(around)), 0.0, 1.0);
    vec3 lawn = vec3(.80, 1.12, .44) * (.062 + min(broadTone, .28) * .22);
    vec3 dry = around * mix(1.0, .82, homes);
    float worn = smoothstep(.35, .75, patchy.g + (tone - broadTone) * 1.6);
    vec3 open = mix(dry, mix(lawn, mix(lawn, dry, .30), worn), growing);
    float most = max(picture.r, max(picture.g, picture.b)), least = min(picture.r, min(picture.g, picture.b));
    float grey = (1.0 - smoothstep(.20, .42, (most - least) / max(most, .02))) * smoothstep(.13, .21, tone);
    // On a green lot a grey smudge is a driveway or a car, and driveways are laid down on their own.
    float paved = max(grey * air.a * homes * (1.0 - growing * .92), town * (1.0 - greenIn(picture)));
    if (range < 150.0) {
      float touch = 1.0 - smoothstep(30.0, 150.0, range);
      vec3 turf = texture(u_grassMap, v_place.xy / 2.3).rgb * .6 + texture(u_grassMap, v_place.yx / 6.1 + .37).rgb * .4;
      vec3 grit = texture(u_sandMap, v_place.xy / 2.9).rgb;
      float blades = dot(pow(turf, vec3(2.2)), vec3(4.4)), grains = dot(pow(grit, vec3(2.2)), vec3(1.32));
      open *= mix(1.0, clamp(mix(grains, blades, growing), .45, 1.7), touch);
    }
    vec3 paving = vec3(.205, .198, .184) * clamp(.55 + tone * 1.7, .8, 1.3) * (.90 + patchy.r * .20);
    if (range < 60.0) paving *= .92 + .16 * texture(u_grainMap, v_place.xy / 1.7).b;
    vec3 ground = mix(open * (.88 + patchy.b * .24), paving, paved);
    land = mix(land, ground, near * (1.0 - snow));
  }

  // Roads that only the map knows. Around the player real ones are laid on top instead.
  bool streets = all(greaterThan(v_place.xy, u_near.xy)) && all(lessThan(v_place.xy, u_near.zw));
  if (!streets && cover.g > .1) {
    float road = smoothstep(.55, .80, cover.g), flatter = 1.0 - smoothstep(.24, .42, steep);
    land = mix(land, vec3(.24, .20, .145), smoothstep(.12, .36, cover.g) * (1.0 - road) * .8 * flatter * (1.0 - town));
    land = mix(land, vec3(.115, .113, .110), road * (1.0 - air.a * .5) * flatter);
  }

  float rock = smoothstep(.13, .34, steep + (tone - .2) * .12) * (1.0 - snow * .8) * (1.0 - homes);
  if (rock > .01) land = mix(land, cliff(picture, n, steep, closeUp), rock);

  // Close by the shadow map shades each tree. Beyond it the baked light does.
  float direct = max(dot(n, u_sun), 0.0) * mix(light.r, light.b, sunMapped(range)) * sunReach(v_place, n);
  float open = light.g * mix(.72, 1.18, relief.b);
  vec3 lit = land * (SUN_COLOUR * direct + skyLight(n, open));
  if (water > 0.0) lit = mix(lit, waterAt(u_grainMap, v_place, toEye, range, picture, cover.r, light), water);
  // The photograph brings its own daylight and shadows.
  lit = mix(lit, air.rgb * 1.12 * mix(1.0, cloudShade(v_place), .55), view * (1.0 - water * .5));
  out_FragColor = vec4(toDisplay(throughAir(lit, toEye * (1.0 - .65 * view), v_place.z)), 1.0 - .8 * waterMirror * water * (1.0 - view));
}`]
