// What asphalt, paint, paving and street furniture look like. Joined into the city shader after its
// helpers (covered, surface, tileGrain, surfaceNoise) and before main().
export const streetShared = `
// Cracks run across the road where it shrinks in winter, and along it where the wheels press.
// Each one is crooked, and stops somewhere.
float cracksAt(vec2 st, float seed, float pixel) {
  float crook = (tileGrain(st * vec2(1.1, .3) + seed * 90.0) - .5) * 1.5 + (tileGrain(st * vec2(5.0, 1.0)) - .5) * .22;
  float row = floor(st.y / 9.0), luck = surfaceNoise(vec2(row, seed * 200.0));
  float across = abs((fract(st.y / 9.0) - .3 - .4 * fract(luck * 7.0)) * 9.0 + crook);
  float reach = smoothstep(.1, .5, luck * 7.0 - abs(st.x + (fract(luck * 31.0) - .5) * 6.0));
  float line = covered(across - .009, max(pixel, .006)) * reach * step(.35, luck);
  float sway = (tileGrain(st * vec2(.2, .5) + seed * 40.0) - .5) * 1.1 + (tileGrain(st.yx * vec2(4.0, 1.0)) - .5) * .16;
  float beside = abs(abs(st.x) - 1.75 + sway);
  line = max(line, covered(beside - .008, max(pixel, .006)) * smoothstep(.52, .62, tileGrain(vec2(st.y * .07, seed * 70.0 + sign(st.x)))));
  return line;
}

// Loose grain without the weave that the cheaper noise shows up close.
float gravel(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  return mix(mix(hash(cell), hash(cell + vec2(1.0, 0.0)), f.x), mix(hash(cell + vec2(0.0, 1.0)), hash(cell + 1.0), f.x), f.y);
}

// Asphalt in the tile's own metres, so that streets which overlap in a junction match exactly.
vec3 asphaltAt(vec3 base, vec2 p, float range, float pixel) {
  float close = 1.0 - smoothstep(35.0, 130.0, range);
  vec3 colour = base * vec3(.90, .90, .915) * (.90 + .14 * tileGrain(p * .06) + .09 * tileGrain(p * .31));
  colour = surface(colour, p / 2.4, 4.0, range, .12);
  if (close > .01) {
    colour *= 1.0 + (gravel(p * 34.0) - .5) * .34 * close * (1.0 - smoothstep(.02, .10, pixel));
    // Squares cut out for pipes and filled again, a little darker or paler, with a tar edge.
    vec2 cell = floor(p / vec2(8.5, 6.5)), at = (fract(p / vec2(8.5, 6.5)) - .5) * vec2(8.5, 6.5);
    float luck = surfaceNoise(cell + 11.0);
    if (luck > .74) {
      vec2 size = vec2(.6 + 2.2 * fract(luck * 37.0), .5 + 1.4 * fract(luck * 91.0));
      float edge = distanceToBox(at - (vec2(fract(luck * 53.0), fract(luck * 71.0)) - .5) * 2.0, size);
      float inside = covered(edge, max(pixel, .02));
      colour *= mix(1.0, luck > .88 ? 1.10 : .84, inside * close);
      colour *= 1.0 - .34 * covered(abs(edge) - .035, max(pixel, .02)) * close;
    }
  }
  return colour;
}

float worn(vec2 p, float pixel) {
  return .93 - .42 * smoothstep(.50, .78, tileGrain(p * 5.5)) * (1.0 - smoothstep(.04, .25, pixel)) - .10 * tileGrain(p * .4);
}

// How much of a pixel a repeating stripe covers. Past the pixel size it fades to its average.
float stripes(float x, float period, float wide, float pixel) {
  float line = covered(abs(fract(x / period) - .5) * period - wide * .5, clamp(pixel * .6, .006, period * .5));
  return mix(line, wide / period, smoothstep(.35, .9, pixel / period));
}

vec3 carriageway(vec3 base, vec2 st, float halfWidth, float clear, int flags, int lanes, int family, float range) {
  int region = family & 7;
  bool leftHand = (family & 8) != 0, city = (family & 16) != 0, service = (family & 32) != 0, fast = (family & 64) != 0;
  bool oneway = (flags & 16) != 0;
  vec2 pixel = max(fwidth(st), vec2(.008));
  float px = max(pixel.x, pixel.y);
  vec2 p = v_place.xy;
  vec3 colour = asphaltAt(service ? base * .93 : base, p, range, px);
  float lateral = abs(st.x);
  if (lateral > halfWidth && !service) {
    vec3 pan = surface(vec3(.58, .57, .53), p / 1.8, 5.0, range, .8);
    float joint = covered(abs(fract(st.y / 3.0) - .5) * 3.0 - .012, pixel.y);
    return mix(colour, pan * (1.0 - .3 * joint * (1.0 - smoothstep(.05, .2, pixel.y))), covered(halfWidth - lateral, pixel.x));
  }
  float parkLeft = (flags & 32) != 0 ? 2.2 : 0.0, parkRight = (flags & 64) != 0 ? 2.2 : 0.0;
  float left = -halfWidth + parkLeft, right = halfWidth - parkRight;
  float lane = (right - left) / float(max(lanes, 1));
  float inLane = (fract((st.x - left) / lane) - .5) * lane;
  bool driven = st.x > left && st.x < right;
  float middle = oneway || lanes < 2 ? 99.0 : left + lane * float(lanes / 2);
  float zone = min(st.y, clear - st.y);
  float along = smoothstep(-.4, .4, zone);
  // Tyres polish two paths in every lane, and engines drip between them.
  if (driven && !service) {
    float track = exp(-7.0 * pow(abs(abs(inLane) - .82), 2.0));
    colour *= 1.0 + (.10 * track - .10 * exp(-5.0 * inLane * inLane) * (.6 + .8 * tileGrain(vec2(st.x * 2.0, st.y * .09)))) * along;
  }
  if (!driven) colour *= .90 + .10 * tileGrain(p * .8);
  // Dust and damp collect in the gutter.
  if (city && !service) colour *= 1.0 - .26 * smoothstep(halfWidth - .55, halfWidth, lateral);
  float close = 1.0 - smoothstep(45.0, 130.0, range);
  if (close > .01 && !service) {
    // Seams run where two passes of the paver met.
    float seam = lanes > 1 ? covered(abs(abs(inLane) - lane * .5) - .012, pixel.x) : 0.0;
    colour *= 1.0 - .22 * seam * close * along * step(.35, tileGrain(vec2(st.x, st.y * .12)));
    if (city) {
      float step_ = floor(st.y / 23.0), pick = surfaceNoise(vec2(step_, floor(v_tint.a * 255.0)));
      vec2 lid = vec2(st.x - (pick - .5) * halfWidth * .9, st.y - (step_ + .3 + .4 * fract(pick * 17.0)) * 23.0);
      float r = length(lid), iron = covered(r - .33, px);
      if (r < 1.0 && zone > 6.0) {
        vec3 iron_ = vec3(.20, .19, .18) * (.8 + .5 * covered(abs(fract(lid.x * 7.0) - .5) - .22, px * 5.0) * covered(abs(fract(lid.y * 7.0) - .5) - .22, px * 5.0));
        colour = mix(colour * (1.0 - .3 * covered(abs(r - .38) - .05, px)), iron_, iron * close);
      }
      vec2 drain = vec2(halfWidth - .24 - lateral, (fract(st.y / 29.0 + v_tint.a) - .5) * 29.0);
      float grate = covered(distanceToBox(drain, vec2(.2, .34)), px);
      if (grate > 0.0 && zone > 3.0) colour = mix(colour, mix(vec3(.05), vec3(.27, .26, .25), stripes(drain.y, .11, .05, pixel.y)), grate * close);
    }
  }
  if (close > .01) colour *= 1.0 - .52 * cracksAt(st, v_tint.a, px) * close * (1.0 - smoothstep(.02, .10, px)) * (zone > 0.0 ? 1.0 : 0.0);
  if (service) return colour;

  // Paint.
  float white = 0.0, yellow = 0.0;
  float wear = worn(p, px);
  bool american = region == 0, british = region == 1, japanese = region == 4;
  bool startCross = (flags & 1) != 0, endCross = (flags & 2) != 0;
  bool nearStart = st.y < clear * .5;
  bool crossing = nearStart ? startCross : endCross, halt = nearStart ? (flags & 4) != 0 : (flags & 8) != 0;
  float band = american ? 3.0 : british ? 2.6 : 3.4;
  float hold = crossing ? .8 + band + 1.2 : .9;
  float open = zone - hold - .3;
  float clearOf = covered(-open, pixel.y);
  if (zone > 0.0 && clear > 4.0) {
    float edgeAa = clamp(pixel.x * .6, .006, .6);
    float strength = 1.0 - smoothstep(.35, 1.1, pixel.x);
    if (middle < 90.0 && halfWidth > (american && !city ? 3.9 : 2.7)) {
      float off = abs(st.x - middle);
      if (american) yellow = max(yellow, mix(covered(abs(off - .13) - .055, edgeAa), covered(off - .19, edgeAa) * .6, smoothstep(.08, .2, pixel.x)) * clearOf);
      else {
        float dash = british ? stripes(st.y, 6.0, zone < 26.0 ? 4.0 : 2.0, pixel.y) : japanese ? 1.0 : stripes(st.y, 5.0, zone < 20.0 ? 5.0 : 2.4, pixel.y);
        white = max(white, covered(off - .06, edgeAa) * dash * clearOf);
      }
    }
    if (lanes > 2 || oneway && lanes > 1) {
      float border = (st.x - left) / lane, nearest = floor(border + .5);
      bool inner = nearest > .5 && nearest < float(lanes) - .5 && abs(left + nearest * lane - st.x) < .3 && abs(left + nearest * lane - middle) > .5;
      if (inner) white = max(white, covered(abs(border - nearest) * lane - .055, edgeAa) * clearOf * (zone < hold + 15.0 && halt ? 1.0 : stripes(st.y, american ? 12.0 : 7.5, 3.0, pixel.y)));
    }
    // The border of the parking lane, and the solid lines beside fast roads.
    float side = st.x < 0.0 ? left : right;
    if (abs(side) < halfWidth - .5 && !british) white = max(white, covered(abs(st.x - side) - .05, edgeAa) * clearOf * .8);
    if (fast) {
      float rim = covered(abs(lateral - halfWidth + .45) - .06, edgeAa);
      if (american && oneway && st.x < 0.0) yellow = max(yellow, rim);
      else white = max(white, rim);
    }
    // Double yellow lines at the kerb: no parking in a British town.
    if (british && city && abs(side) > halfWidth - .5) yellow = max(yellow, max(covered(abs(lateral - halfWidth + .28) - .035, edgeAa), covered(abs(lateral - halfWidth + .45) - .035, edgeAa)) * .85 * clearOf);
    if (halt) {
      bool mine = oneway ? !nearStart : (st.x > (middle < 90.0 ? middle : 0.0)) == (nearStart == leftHand);
      float bar = covered(abs(zone - hold + .2) - (american ? .2 : .13), clamp(pixel.y * .6, .006, .5));
      // Give way: broken lines instead of a solid one.
      if (british && !crossing) bar = max(bar, covered(abs(zone - hold + .65) - .08, pixel.y)) * stripes(st.x, .9, .6, pixel.x);
      if (mine && lateral < halfWidth - .2) white = max(white, bar);
    }
    if (crossing) {
      float inBand = covered(abs(zone - .8 - band * .5) - band * .5, clamp(pixel.y * .6, .006, .5)) * covered(lateral - halfWidth + .25, pixel.x);
      if (american && halfWidth < 4.2) inBand = max(covered(abs(zone - .95) - .15, pixel.y), covered(abs(zone - .8 - band) - .15, pixel.y));
      else if (british) inBand = max(covered(abs(zone - .9) - .06, pixel.y), covered(abs(zone - .9 - band) - .06, pixel.y)) * stripes(st.x, .7, .32, pixel.x);
      else inBand *= stripes(st.x, american ? 1.2 : .95, american ? .55 : .48, pixel.x);
      white = max(white, inBand);
    }
    // Arrows before the lights.
    if (halt && crossing && halfWidth > 4.4 && driven && range < 160.0) {
      bool mine = oneway ? !nearStart : (st.x > (middle < 90.0 ? middle : 0.0)) == (nearStart == leftHand);
      float reach = zone - hold - 6.0;
      if (mine && reach > -.2 && reach < 3.4) {
        float shaft = max(abs(inLane) - .08, abs(reach - 2.1) - 1.0);
        float head = max(abs(inLane) - reach * .32, abs(reach - .6) - .6);
        white = max(white, covered(min(shaft, head), px));
      }
    }
    white *= strength;
    yellow *= strength;
  }
  colour = mix(colour, vec3(.80, .60, .18), yellow * wear * .90);
  return mix(colour, vec3(.80, .81, .79), white * wear * .92);
}

// One tone for each slab, and thin dark joints that melt into the average far away.
vec3 slabs(vec3 tone, vec2 uv, vec2 size, float shift, float joint, float vary, float pixel) {
  float row = floor(uv.y / size.y);
  uv.x += shift * size.x * mod(row, 2.0);
  vec2 cell = floor(uv / size), at = abs(fract(uv / size) - .5) * size;
  float gap = min(size.x * .5 - at.x, size.y * .5 - at.y);
  float keep = 1.0 - smoothstep(.18, .6, pixel / min(size.x, size.y));
  tone *= 1.0 + (surfaceNoise(cell + 5.0) - .5) * vary * keep;
  return tone * (1.0 - .42 * covered(gap - joint, max(pixel * .6, .003)) * keep * smoothstep(0.0, .4, joint * 2.0 / max(pixel, .001) * .5 + .15));
}

// The drive or front walk of a home. Concrete is poured in slabs, asphalt is rolled in one piece.
// Made without a picture, because the same crack in every drive of a street gives a picture away.
vec3 homeDrive(vec3 base, vec2 st, float halfWidth, float seed, bool concrete, float range) {
  vec2 pixel = max(fwidth(st), vec2(.003)), p = st + seed * vec2(31.0, 57.0);
  float px = max(pixel.x, pixel.y), close = 1.0 - smoothstep(25.0, 90.0, range), fine = close * (1.0 - smoothstep(.01, .05, px));
  float cloudy = tileGrain(p * .35) * .6 + tileGrain(p * 1.3) * .4;
  float edge = halfWidth - abs(st.x);
  // Scanned concrete and tarmac give the grain. Slabs, joints and cracks have their place on the drive.
  h_along = vec3(1.0, 0.0, 0.0);
  h_up = vec3(0.0, 1.0, 0.0);
  h_dx = dFdx(v_place.xy);
  h_dy = dFdy(v_place.xy);
  vec3 wear = worn(concrete ? SCAN_BROOMED : SCAN_OLD_ASPHALT, v_place.xy, 1.0, .5);
  if (!concrete) {
    vec3 tar = base * vec3(.80, .80, .81) * (.88 + .24 * cloudy);
    tar *= wear;
    return tar * (1.0 - .30 * cracksAt(p, seed, px) * close) * (1.0 - .22 * smoothstep(.16, .0, edge) * close);
  }
  bool walk = halfWidth < .9;
  vec2 size = walk ? vec2(halfWidth * 2.0, 1.2) : vec2(halfWidth, 3.0);
  vec2 at = vec2(st.x + halfWidth, st.y), slab = floor(at / size), within_ = abs(fract(at / size) - .5) * size;
  float luck = surfaceNoise(slab + seed * 77.0);
  vec3 tone = vec3(.60, .585, .54) * mix(vec3(1.0), base / .63, .5) * (.93 + .12 * cloudy) * (1.0 + (luck - .5) * .09);
  // The broom leaves fine lines across.
  tone *= wear * (1.0 + (tileGrain(vec2(p.x * 2.0, p.y * 85.0)) - .5) * .08 * fine);
  float gap = min(size.x * .5 - within_.x, size.y * .5 - within_.y);
  if (walk) gap = size.y * .5 - within_.y;
  tone *= 1.0 - .45 * covered(gap - .006, max(px * .6, .003)) * min(1.0, .012 / px) * close;
  // A smooth rim runs around each slab.
  tone *= 1.0 + .06 * covered(gap - .06, px) * (1.0 - covered(gap - .008, px)) * fine;
  if (luck > .86) tone *= 1.0 - .34 * cracksAt(p, luck, px) * close;
  // Where cars stand there is a little oil.
  if (!walk) tone *= 1.0 - .16 * smoothstep(.55, .9, tileGrain(p * vec2(.9, .5) + 5.0)) * exp(-1.4 * pow(abs(abs(st.x) - halfWidth * .5), 2.0));
  return tone * (1.0 - .16 * smoothstep(.10, .0, edge) * close);
}

vec3 pavementAt(vec3 base, vec2 st, float wide, float lay, int family, float range) {
  int region = family & 7;
  bool smoothTop = (family & 8) != 0;
  float angle = lay * 1.5707963, c = cos(angle), s = sin(angle);
  vec2 p = vec2(v_place.x * c + v_place.y * s, v_place.y * c - v_place.x * s);
  vec2 spread = max(fwidth(p), vec2(.004));
  float px = max(spread.x, spread.y);
  float close = 1.0 - smoothstep(30.0, 110.0, range);
  vec3 tone = base * (.92 + .10 * tileGrain(p * .09) + .08 * tileGrain(p * .7));
  tone = surface(tone, p / 1.9, region == 1 || region == 3 ? 2.0 : 5.0, range, .55);
  if (region == 0) tone = slabs(tone, p, vec2(1.52), 0.0, .010, .13, px);
  else if (region == 1) tone = slabs(tone, p, vec2(.90, .60), .5, .007, .20, px);
  else if (region == 3) {
    tone = slabs(tone, p, vec2(.40), 0.0, .006, .10, px);
    vec2 flower = fract(p / .40) - .5;
    tone *= 1.0 - .16 * covered(abs(length(abs(flower) - .17) - .13) - .02, px * 2.5) * (1.0 - smoothstep(.03, .09, px));
  } else if (region == 4) tone = slabs(tone, p, vec2(.21, .105), .5, .004, .26, px);
  else if (smoothTop) tone = asphaltAt(base * .82, p, range, px);
  else tone = slabs(tone, p, vec2(.62, .42), .5, .007, .18, px);
  // Old chewing gum and stains.
  if (close > .01) {
    vec2 cell = floor(p * 1.7);
    float luck = surfaceNoise(cell + 40.0);
    float spot = length(fract(p * 1.7) - .3 - .4 * vec2(fract(luck * 13.0), fract(luck * 29.0)));
    tone *= 1.0 - .28 * step(.72, luck) * covered(spot - .045 - .03 * fract(luck * 7.0), px * 1.7) * close;
    tone *= 1.0 - .14 * smoothstep(.62, .85, tileGrain(p * .45 + 17.0)) * close;
  }
  // Japan lays a yellow ribbed path for blind walkers.
  if (region == 4 && wide > 2.0) {
    float guide = covered(abs(st.x - min(1.5, wide * .5)) - .15, max(px, .01));
    tone = mix(tone, vec3(.78, .62, .16) * (.86 + .22 * stripes(p.x + p.y, .1, .05, px)), guide);
  }
  // The kerbstone.
  float kerb = covered(st.x - (region == 0 ? .16 : .28), max(fwidth(st.x), .004));
  vec3 stone = region == 0 ? vec3(.66, .645, .60) : smoothTop ? vec3(.62, .60, .58) : vec3(.60, .595, .58);
  stone *= .92 + .14 * surfaceNoise(vec2(floor(st.y / 1.2), 3.0)) + .06 * tileGrain(p * 9.0);
  stone *= 1.0 - .35 * covered(abs(fract(st.y / 1.2) - .5) * 1.2 - .008, max(fwidth(st.y), .004)) * close;
  return mix(tone, stone, kerb);
}

// Car paint, glass, wheels and steel. The flag says which panel of the car this is.
// Stone courses and car bodies: surfaces whose shape is finer than their triangles.
vec3 bodyCurve(vec3 n, vec2 st, vec2 size, int flag, int family) {
  if (family == 5) {
    // Each course is an upright face with a ledge on top, until they get too fine to tell apart.
    float pixel = fwidth(st.y) / .78, ledge = smoothstep(.62 - pixel, .62 + pixel, fract(st.y / .78));
    return normalize(mix(mix(vec3(n.xy, .12), vec3(n.xy * .22, 1.0), ledge), n, smoothstep(.12, .42, pixel)));
  }
  if (family > 1 || size.x < 1.5) return n;
  return n;
}

Look streetObject(vec3 base, vec2 st, vec2 size, int flag, int family, float range) {
  Look look = Look(base, .5, 1.0);
  float aa = clamp(length(fwidth(st)) * .6, .003, .3), near = 1.0 - smoothstep(18.0, 70.0, range);
  if (family == 2) {
    float r = length(st);
    look.colour = mix(vec3(.055), vec3(.50, .51, .53) * (.55 + .45 * step(.35, abs(sin(atan(st.y, st.x) * 2.5)))), covered(r - .62, aa * 1.5));
    look.colour = mix(look.colour, vec3(.32), covered(r - .16, aa));
    look.gloss = .15;
    return look;
  }
  if (family == 6) {
    // The word TAXI in black on a lit box.
    vec2 p = vec2(st.x * 2.3 + 2.0, (st.y - .5) * 1.5);
    float slot = floor(p.x);
    vec2 q = vec2(fract(p.x) - .5, p.y);
    float d = 9.0, h = .42;
    if (slot == 0.0) d = min(distanceToBox(q - vec2(0.0, h - .07), vec2(.34, .07)), distanceToBox(q, vec2(.075, h)));
    else if (slot == 1.0) d = max(min(abs(abs(q.x) - (h - q.y) * .36) - .075, distanceToBox(q + vec2(0.0, .14), vec2(.2, .055))), abs(q.y) - h);
    else if (slot == 2.0) d = max(abs(abs(q.x) - abs(q.y) * .68) - .075, abs(q.y) - h);
    else if (slot == 3.0) d = distanceToBox(q, vec2(.075, h));
    return Look(mix(base * 1.05, vec3(.03), covered(d, max(fwidth(p.x), .01) * .7)), .1, 1.0);
  }
  if (family == 3) return look;
  if (family == 5) {
    // Courses of limestone blocks: some paler, some broken away, with sand on the ledges.
    float step_ = st.y / .78, row = floor(step_), rise = fract(step_), pixel = fwidth(step_), fade = 1.0 - smoothstep(.12, .42, pixel);
    float slot = st.x / 1.35 + fract(row * .5) + surfaceNoise(vec2(row, 7.0)) * .6, luck = surfaceNoise(vec2(floor(slot), row));
    vec3 stone = base * (.80 + .26 * tileGrain(st * .045) + .16 * tileGrain(st * vec2(.02, .35) + 9.0));
    float joint = covered(abs(fract(slot) - .5) * -1.0 + .5 - .018, fwidth(slot) * .7) * step(rise, .62);
    vec3 close = stone * (.80 + .34 * luck) * (.84 + .32 * tileGrain(st * 2.3));
    close *= 1.0 - .55 * joint * (1.0 - smoothstep(.05, .3, fwidth(slot)));
    close *= mix(.62, 1.0, smoothstep(.0, .16, rise));
    close = mix(close, stone * 1.10, smoothstep(.62 - pixel, .62 + pixel, rise) * .7);
    look.colour = mix(stone * .93, close, fade);
    look.gloss = 0.0;
    return look;
  }
  if (family == 4) {
    // Two rails on timber sleepers, with the street far below showing dark between them.
    float tie = stripes(st.y, .62, .27, fwidth(st.y)), side = abs(st.x);
    look.colour = mix(vec3(.10, .095, .09), base * (.80 + .35 * tileGrain(st * vec2(.9, 3.0))), tie * covered(side - 1.35, aa));
    look.colour = mix(look.colour, base * .62, covered(abs(side - 1.85) - .32, aa));
    look.colour = mix(look.colour, vec3(.52, .50, .48), covered(abs(side - .72) - .045, aa));
    look.gloss = 0.0;
    return look;
  }
  if (size.x < 1.5) return Look(mix(base, vec3(.55, .65, .68), .3), .8, 1.0);
  bool van = size.x > 5.2, high = size.x > 4.72 && !van;
  if (family == 1) {
    // Dark glass, with the seats and the dashboard just showing through.
    look.gloss = .72;
    float seat = min(distanceToBox(vec2(abs(st.x) - .37, st.y - size.x * .012 - 1.10), vec2(.13, .16)), 9.0);
    look.colour = vec3(.035, .040, .043) * (1.0 + 1.1 * covered(size.y > .5 ? .5 : seat, .05) * near) * mix(.7, 1.5, smoothstep(1.0, 1.7, st.y));
    if (size.y > 1.5) {
      // Side windows: pillars, a frame along the roof and a bright strip under the glass.
      float belt = van ? 1.32 : high ? 1.20 : 1.05, top = van ? 2.10 : high ? 1.64 : 1.36;
      float pillar = min(abs(st.x - size.x * .52), van && st.x > size.x * .5 ? 0.0 : 9.0) - .05;
      float body = max(covered(top - st.y, aa), covered(belt - .03 - st.y, aa) * 0.0);
      body = max(max(covered(pillar, aa), body), covered(st.y - belt, aa));
      look.colour = mix(look.colour, base, body);
      look.colour = mix(look.colour, vec3(.50, .51, .52), covered(abs(st.y - belt - .012) - .014, aa) * near * (van ? 0.0 : 1.0));
      look.gloss = mix(.72, .5, body);
    } else if (flag == 8) {
      // Wipers, and the dark border that hides the glue.
      look.colour *= 1.0 + 1.6 * covered(abs(abs(st.x) - .33) - .02, aa) * near;
    }
    return look;
  }
  float x = st.x, y = st.y;
  if (size.y > .5) {
    // The side: wheel arches, doors, handles, sill and lamps that wrap around the corners.
    float wheels = min(length(vec2(x - .82, y - .33)), length(vec2(x - size.x + .86, y - .33))), arch = wheels - .39;
    float rise = van ? .34 : high ? .22 : .06;
    look.colour *= 1.0 + .16 * smoothstep(.012, 0.0, abs(y - .70 - rise * .4) - .004) * near;
    look.colour *= 1.0 - .22 * covered(abs(wheels - .43) - .012, aa) * near;
    look.colour = mix(look.colour, vec3(.018), covered(arch, aa));
    float seam = min(min(abs(x - size.x * .315), abs(x - size.x * .52)), abs(x - size.x * .735)) - .007;
    look.colour *= 1.0 - .62 * covered(seam, aa) * near * step(.32, y) * step(.42, wheels);
    look.colour = mix(look.colour, vec3(.035), covered(y - (high ? .36 : .27), aa) * .9);
    float handle = distanceToBox(vec2(min(abs(x - size.x * .475), abs(x - size.x * .69)), y - .82 - rise * .8), vec2(.09, .013));
    look.colour = mix(look.colour, base * .45 + .12, covered(handle, aa) * near);
    float nose = covered(distanceToBox(vec2(x - .08, y - .66 - rise * .8), vec2(.22, .062)), aa), back = covered(distanceToBox(vec2(x - size.x + .06, y - .80 - rise), vec2(.20, .075)), aa);
    look.colour = mix(mix(look.colour, vec3(.56, .59, .61), nose), vec3(.40, .016, .014), back);
    if (flag == 1) {
      // A taxi's chequered band along the doors.
      vec2 cell = floor(vec2(x, y - .60 - rise * .4) / .062);
      float band = covered(distanceToBox(vec2(x - size.x * .52, y - .662 - rise * .4), vec2(size.x * .5 - 1.28, .062)), aa);
      float dark = mix(mod(cell.x + cell.y, 2.0), .5, smoothstep(.02, .06, aa));
      look.colour = mix(look.colour, mix(look.colour, vec3(.025), dark), band);
    }
    look.gloss = mix(look.gloss, .9, max(nose, back)) * (1.0 - covered(arch, aa)) * (1.0 - .8 * covered(y - .27, aa));
    return look;
  }
  float rise = van ? .30 : high ? .18 : .04, wide = van ? .80 : high ? .77 : .72;
  if (flag == 2) {
    // The front: lamps with a dark rim, a grille with bars, the plate and the intake below.
    float light = distanceToBox(vec2(abs(x) - wide + .20, y - .63 - rise * .7), vec2(.20, .058 + rise * .12));
    float grille = distanceToBox(vec2(x, y - .61 - rise * .7), vec2(.42, .075 + rise * .3)), intake = distanceToBox(vec2(x, y - .33), vec2(wide - .16, .062));
    look.colour = mix(look.colour, vec3(.022) + .10 * stripes(y, .045, .014, fwidth(y)), covered(min(grille, intake), aa));
    look.colour = mix(look.colour, vec3(.60, .61, .62), covered(abs(grille) - .010, aa) * near);
    look.colour = mix(look.colour, vec3(.03), covered(light - .014, aa));
    look.colour = mix(look.colour, vec3(.70, .73, .75) * (.60 + .4 * smoothstep(.09, .02, length(vec2(abs(abs(x) - wide + .20) - .08, y - .63 - rise * .7)))), covered(light, aa));
    look.colour = mix(look.colour, vec3(.74, .75, .72), covered(distanceToBox(vec2(x, y - .455), vec2(.155, .048)), aa));
    look.colour = mix(look.colour, vec3(.03), covered(y - .24, aa));
  } else if (flag == 6) {
    float light = distanceToBox(vec2(abs(x) - wide + .16, y - .78 - rise), vec2(.19, .062 + rise * .2));
    look.colour *= 1.0 - .5 * covered(abs(distanceToBox(vec2(x, y - .86), vec2(wide - .06, .30))) - .006, aa) * near;
    look.colour = mix(look.colour, vec3(.74, .75, .72), covered(distanceToBox(vec2(x, y - .66), vec2(.155, .052)), aa));
    look.colour = mix(look.colour, vec3(.42, .014, .012) * (1.0 + 1.2 * smoothstep(.05, .0, abs(y - .78 - rise))), covered(light, aa));
    look.colour = mix(look.colour, vec3(.035), covered(y - .34, aa));
  }
  return look;
}
`
