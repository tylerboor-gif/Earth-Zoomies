import { sunShared } from './daylight.js'
import { surfacesShared } from './surfaces/shader.js'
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
}`, `${shared}${airShared}${sunShared}${surfacesShared}${waterShared}
uniform sampler2D u_reliefMap;
uniform sampler2D u_colourMap;
uniform sampler2D u_airWide;
uniform float u_airWideReady;
uniform sampler2D u_grainMap;
uniform sampler2D u_grassMap;
uniform sampler2D u_sandMap;
uniform vec4 u_near;
uniform float u_yardReady;
uniform vec4 u_yardFit;
uniform sampler2D u_yardSoft;
uniform sampler2D u_yardHard;
uniform sampler2D u_yardPaved;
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

// A garden pool: blue plaster under clear water that moves.
vec3 poolWater(vec3 toEye, float range, vec3 light) {
  vec3 v = toEye / range;
  float calm = 1.0 - smoothstep(25.0, 160.0, range);
  vec2 drift = vec2(u_time * .045, u_time * .031);
  vec2 waves = (texture(u_grainMap, v_place.xy / 3.1 + drift).rb + texture(u_grainMap, v_place.yx / 1.3 - drift * 1.7).br - 1.0) * calm;
  vec3 surface = normalize(vec3(waves * .11, 1.0));
  vec2 floorAt = v_place.xy - v.xy / max(v.z, .35) * 1.1 + waves * .25;
  float web = 1.0 - abs(texture(u_grainMap, floorAt / 2.3 + drift * .7).g - texture(u_grainMap, floorAt / 1.7 - drift * .6).b) * 7.0;
  vec3 bed = vec3(.085, .40, .50) * (1.0 + max(web, 0.0) * .55 * calm);
  float mirror = .02 + .98 * pow(1.0 - max(dot(surface, v), 0.0), 5.0);
  vec3 bounce = reflect(-v, surface);
  vec3 lit = bed * (SUN_COLOUR * max(u_sun.z, 0.0) * light.r + SKY_COLOUR * light.g);
  lit = mix(lit, mix(vec3(.40, .54, .74), vec3(.13, .28, .58), smoothstep(.0, .7, bounce.z)), mirror);
  return lit + SUN_COLOUR * pow(max(dot(bounce, u_sun), 0.0), 420.0) * 4.0 * light.r;
}

// Where the photograph lies in the shade of a tree it is nearly black, and blue. The trees here throw
// their own shade, so the lawn under them has to be as bright as the rest of it.
vec3 outOfShade(vec3 seen, float below, float risen) {
  float dim = dot(seen, vec3(.3, .59, .11));
  if (dim >= below || risen <= 0.0) return seen;
  vec3 lawn = mix(seen * (.15 / max(dim, .012)), vec3(.150, .172, .082), .7);
  return mix(seen, lawn, (1.0 - smoothstep(below * .2, below, dim)) * .85 * risen);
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

  // Around the player the photograph has been read: what is paved, what grows, without cars, trees and roofs.
  float yard = 0.0, pool = 0.0;
  vec2 east = dFdx(v_place.xy), north = dFdy(v_place.xy);
  Scan skin = Scan(vec3(1.0), vec2(0.0), .5, .85, 0.0);
  vec3 yardLand = vec3(0.0);
  float scanShown = 0.0;  // how much of the scan shows
  if (u_yardReady > 0.0 && u_edge < 1.5) {
    vec2 at = v_place.xy * u_yardFit.zw + u_yardFit.xy, inner = min(at, 1.0 - at);
    yard = u_yardReady * smoothstep(.004, .05, min(inner.x, inner.y));
    if (yard > 0.0) {
      vec4 soft = texture(u_yardSoft, at), hard = texture(u_yardHard, at);
      float field = texture(u_yardPaved, at).r;
      float touch = 1.0 - smoothstep(45.0, 170.0, range);
      float lush = (1.0 - soft.a) * smoothstep(-.03, .03, soft.g - soft.r * .97);
      vec3 clumps = texture(u_grainMap, v_place.xy / 4.7).rgb;
      Scan turf = skin;
      scanRagged = true;
      if (field < .62) turf = scanned(lush + (clumps.b - .5) * .9 > .42 ? SCAN_LAWN : SCAN_STRAW, v_place.xy, east, north);
      // Blades hang over the edge of the paving.
      field += ((turf.height - .5) * .16 + (clumps.g - .5) * .10) * touch;
      float edge = clamp(fwidth(field) * .75, .035, .5), paved = smoothstep(.5 - edge, .5 + edge, field);
      float wet = hard.a, coping = smoothstep(.54, .62, wet);
      pool = smoothstep(.74, .77, wet);
      float concrete = clamp(wet * 2.2, 0.0, 1.0);
      vec3 growing = pow(soft.rgb, vec3(2.2)), laid = pow(hard.rgb, vec3(2.2));
      float low = 1.0 - photoView(v_place);
      growing = outOfShade(growing, .15, low);
      // Photographs from the sky lean to blue. Low down that turns lawns teal and driveways icy.
      growing *= mix(vec3(1.0), vec3(1.10, 1.02, .78), low);
      laid = mix(laid, dot(laid, vec3(.3, .59, .11)) * vec3(1.05, 1.0, .91), .6 * low);
      laid = mix(laid, max(laid, vec3(.40, .38, .34)), coping);
      paved = max(paved, coping);
      if (touch > 0.0) {
        // The picture keeps its colours. Only what is too fine for it is added, light and dark in equal parts.
        growing *= mix(1.0, .84 + clumps.b * .32, touch);
        // A photograph from the sky is exposed for roofs and concrete, and lawns come out nearly black in it.
        float dull = dot(growing, vec3(.3, .59, .11));
        growing *= 1.0 + touch * .55 * (1.0 - smoothstep(.10, .34, dull));
        // The air between the camera and the ground washed the picture out. Close by there is none.
        growing *= mix(vec3(1.0), mix(vec3(.91, .84, .72), vec3(.82, .85, .66), lush), touch);
        laid *= mix(vec3(1.0), vec3(.84, .81, .76), touch);
        // Pale concrete burns out to white in a photograph. Underfoot it is a light grey.
        laid /= 1.0 + max(0.0, dot(laid, vec3(.3, .59, .11)) - .16) * 2.6 * touch;
        // No field is as yellow as a photograph of ripe grass.
        float rich = 1.0 - min(growing.r, min(growing.g, growing.b)) / max(growing.r, max(growing.g, max(growing.b, .001)));
        growing = mix(growing, vec3(dot(growing, vec3(.3, .59, .11))), smoothstep(.72, 1.0, rich) * .45 * touch);
        // Clover, moss and straw between the blades.
        growing *= mix(vec3(1.0), mix(vec3(1.10, 1.0, .86), vec3(.92, 1.03, .96), smoothstep(.35, .65, clumps.g)), touch * .8);
        laid *= 1.0 + (clumps.b - .5) * .16 * touch;
        // Earth and dust gather where the paving ends.
        float rim = smoothstep(.5, .56, field) * (1.0 - smoothstep(.60, .95, field)) * (1.0 - coping);
        laid *= 1.0 - rim * .14 * touch;
      }
      skin = turf;
      if (paved > 0.0) {
        Scan hardScan = scanned(concrete > .5 ? SCAN_CONCRETE : SCAN_ASPHALT, v_place.xy, east, north);
        skin = Scan(mix(turf.tint, hardScan.tint, paved), mix(turf.slope, hardScan.slope, paved), mix(turf.height, hardScan.height, paved),
          mix(turf.rough, hardScan.rough, paved), mix(turf.clear, hardScan.clear, paved));
      }
      yardLand = mix(growing, laid, paved) * mix(vec3(1.0), v_season, mix(.9, .35, smoothstep(.05, .35, min(inner.x, inner.y))));
      // Lit by the sun on level ground this is as bright as the photograph from the sky, so nothing jumps on the way down.
      yardLand *= 1.12 / (SUN_COLOUR * max(u_sun.z, .2) + SKY_COLOUR);
      pool *= yard;
    }
  }

  // The best picture there is of this spot. Where the yards are known all of it is in them already.
  vec4 air = vec4(0.0);
  vec3 picture = yardLand;
  float view = 0.0;
  if (yard < 1.0 || u_look > 0.0) {
    vec2 size = vec2(textureSize(u_airWide, 0)) * fwidth(uv);
    vec4 wide = textureLod(u_airWide, uv, max(0.0, log2(max(size.x, size.y))));
    air = airPhotos(v_place.xy, vec4(pow(wide.rgb, vec3(2.2)), wide.a * u_airWideReady), v_season);
    picture = clearAir(mix(pow(texture(u_colourMap, uv).rgb, vec3(2.2)), air.rgb * v_match, air.a), air.a);
    view = photoView(v_place) * air.a;
  }

  float closeUp = 1.0 - smoothstep(160.0, 700.0, range);
  // The wide country around has no map of its towns, so it keeps the picture.
  float near = u_edge > 1.5 ? 0.0 : 1.0 - smoothstep(70.0, 330.0, range);
  float town = smoothstep(.62, .95, v_setting.x), homes = smoothstep(.12, .36, v_setting.x);
  float tone = dot(picture, vec3(.3, .5, .2));
  float snow = smoothstep(.50, .66, tone) * (1.0 - smoothstep(.03, .10, picture.r - picture.b));
  float leafy = max(greenIn(picture), cover.b * (1.0 - smoothstep(.10, .25, steep)));
  vec3 patchy = yard < 1.0 ? texture(u_grainMap, v_place.xy / 31.0).rgb : vec3(.5);

  // From a distance the picture is the ground. Growing things are pulled to the green and the
  // darkness of real grass, since one pixel mixes a lawn with roofs and dry verges.
  vec3 land = picture;
  if (yard < 1.0) {
    land *= .80 + patchy.b * .40;
    float bright = dot(land, vec3(.3, .59, .11));
    land = mix(land, vec3(.80, 1.17, .46) * min(bright, .085 + bright * .32), leafy * .72 * (1.0 - snow) * (1.0 - air.a * .6));
    land = mix(land, mix(vec3(tone), vec3(.25, .24, .22), .62 * (1.0 - air.a * .75)) * (.84 + patchy.b * .28), town * (1.0 - leafy * .92));
  }

  // Lit by the sun, the photograph has to come out as bright as it was from the sky.
  if (yard < 1.0) land = mix(land, outOfShade(air.rgb, .05, 1.0 - photoView(v_place)) * 1.12 / (SUN_COLOUR * max(u_sun.z, .2) + SKY_COLOUR), air.a * .9);

  // Underfoot a photograph is a blur of shadows and parked cars. It only says what the ground is
  // made of here, and clean lawn, dry soil and paving are laid down in its place.
  if (near > 0.0 && water < 1.0 && yard < 1.0) {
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
      if (yard < .5) {
        // One scan for each spot, with a frayed border where two kinds of ground meet.
        float fray = (texture(u_grainMap, v_place.xy / 4.7).b - .5) * .7;
        int kind = paved + fray * .3 > .5 ? SCAN_ASPHALT
          : growing + fray < .10 ? SCAN_SOIL : growing + fray < .45 ? SCAN_STRAW
          : max(homes, town) > .3 || patchy.r + fray * .3 < .56 ? SCAN_LAWN : SCAN_MEADOW;
        // The hollows between the blades take light away, which the flat colour did not count on.
        open *= 1.0 + .22 * growing;
        scanRagged = true;
        skin = scanned(kind, v_place.xy, east, north);
        scanShown = near * (1.0 - snow) * (1.0 - water);
      }
    }
    vec3 paving = vec3(.205, .198, .184) * clamp(.55 + tone * 1.7, .8, 1.3) * (.90 + patchy.r * .20);
    if (range < 60.0) paving *= .92 + .16 * texture(u_grainMap, v_place.xy / 1.7).b;
    vec3 ground = mix(open * (.88 + patchy.b * .24), paving, paved);
    land = mix(land, ground, near * (1.0 - snow));
  }

  land = mix(land, yardLand, yard);
  scanShown = max(scanShown, yard);

  // Roads that only the map knows. Around the player real ones are laid on top instead.
  bool streets = all(greaterThan(v_place.xy, u_near.xy)) && all(lessThan(v_place.xy, u_near.zw));
  if (!streets && cover.g > .1 && yard < 1.0) {
    vec3 seen = land;
    float road = smoothstep(.55, .80, cover.g), flatter = 1.0 - smoothstep(.24, .42, steep);
    land = mix(land, vec3(.24, .20, .145), smoothstep(.12, .36, cover.g) * (1.0 - road) * .8 * flatter * (1.0 - town));
    land = mix(land, vec3(.115, .113, .110), road * (1.0 - air.a * .5) * flatter);
    land = mix(land, seen, yard);
  }

  float rock = smoothstep(.13, .34, steep + (tone - .2) * .12) * (1.0 - snow * .8) * (1.0 - homes) * (1.0 - yard * .85);
  if (rock > .01) {
    land = mix(land, cliff(picture, n, steep, closeUp), rock);
    scanShown *= 1.0 - rock;
  }

  // Close by the shadow map shades each tree. Beyond it the baked light does.
  float sunny = mix(light.r, light.b, sunMapped(range)) * sunReach(v_place, n), direct = max(dot(n, u_sun), 0.0) * sunny;
  // Sunny grass and walls all around light up the shade of a tree as well.
  float open = mix(light.g, 1.0, .5 * near) * mix(.72, 1.18, relief.b);
  float dressed = skin.clear > 0.0 ? scanShown : 0.0;
  vec3 lit = dressed < 1.0 ? land * (SUN_COLOUR * direct + skyLight(n, open)) : vec3(0.0);
  if (dressed > 0.0) {
    vec3 flat_ = n, tilted = scanTilt(n, vec3(1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0), skin, 1.0);
    lit = mix(lit, scanLight(land * skin.tint, tilted, flat_, skin, toEye / range, sunny, open), dressed);
  }
  if (pool > 0.0) lit = mix(lit, poolWater(toEye, range, vec3(light.r * sunReach(v_place, vec3(0.0, 0.0, 1.0)), light.gb)), pool);
  if (water > 0.0) lit = mix(lit, waterAt(u_grainMap, v_place, toEye, range, picture, cover.r, light), water);
  // The photograph brings its own daylight and shadows.
  lit = mix(lit, air.rgb * 1.12 * mix(1.0, cloudShade(v_place), .55), view * (1.0 - water * .5));
  out_FragColor = vec4(toDisplay(throughAir(lit, toEye * (1.0 - .65 * view), v_place.z)), 1.0 - .8 * waterMirror * water * (1.0 - view));
}`]
