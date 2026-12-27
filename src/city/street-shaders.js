// What asphalt, paint, paving and street furniture look like. Joined into the city shader after its
// helpers (covered, surface, tileGrain, surfaceNoise) and before main().
export const streetShared = `
// How the paving under this pixel leans: added to its normal, so joints and patches catch the sun.
vec2 s_lean = vec2(0.0);
// The scanned surface under this pixel. Each pixel reads one: a second would cost as much again.
Scan s_scan;
vec2 s_dx, s_dy;
float roomy(float pixel, float size) { return 1.0 - smoothstep(.25, 1.1, pixel / size); }

// Which way a value grows over the ground.
vec2 uphill(float value, vec2 p) {
  vec2 a = dFdx(p), b = dFdy(p);
  float turn = a.x * b.y - a.y * b.x, dx = dFdx(value), dy = dFdy(value);
  return abs(turn) < 1e-9 ? vec2(0.0) : vec2(b.y * dx - a.y * dy, a.x * dy - b.x * dx) / turn;
}

// Cracks run across the road where it shrinks in winter, and along it where the wheels press.
// Each one is crooked, and stops somewhere.
float cracksAt(vec2 st, float seed, float pixel, float wide) {
  float row = floor(st.y / 9.0), luck = surfaceNoise(vec2(row, seed * 200.0)), line = 0.0;
  float across = (fract(st.y / 9.0) - .3 - .4 * fract(luck * 7.0)) * 9.0;
  float reach = smoothstep(.1, .5, luck * 7.0 - abs(st.x + (fract(luck * 31.0) - .5) * 6.0));
  if (luck > .35 && reach > 0.0 && abs(across) < 1.0) {
    float crook = (tileGrain(st * vec2(1.1, .3) + seed * 90.0) - .5) * 1.5 + (tileGrain(st * vec2(5.0, 1.0)) - .5) * .22;
    line = covered(abs(across + crook) - wide, max(pixel, .006)) * reach;
  }
  float beside = abs(st.x) - 1.75;
  if (abs(beside) < .75) {
    float some = smoothstep(.52, .62, tileGrain(vec2(st.y * .07, seed * 70.0 + sign(st.x))));
    if (some > 0.0) {
      float sway = (tileGrain(st * vec2(.2, .5) + seed * 40.0) - .5) * 1.1 + (tileGrain(st.yx * vec2(4.0, 1.0)) - .5) * .16;
      line = max(line, covered(abs(beside + sway) - wide, max(pixel, .006)) * some);
    }
  }
  return line;
}

// Asphalt in the tile's own metres, so that streets which overlap in a junction match exactly.
vec3 asphaltAt(vec3 base, vec2 p) {
  s_scan = scanned(SCAN_ASPHALT, p, s_dx, s_dy);
  s_scan.tint = mix(vec3(dot(s_scan.tint, vec3(.3, .59, .11))), s_scan.tint, .5);
  return base * vec3(.93, .915, .895) * (.93 + .16 * tileGrain(p * .09));
}

// Where the road was opened and closed again: long trenches for pipes, and squares cut around a leak. Each is
// newer or older than the road, sealed with tar along its edges, and has sunk a little.
vec3 repaired(vec3 colour, vec2 st, float halfWidth, float seed, float pixel, float close, vec2 across, bool city) {
  float block = floor(st.y / 19.0), luck = hash(vec2(block, seed * 251.0));
  // Few pipes lie under a quiet street of homes, and it is dug up as seldom.
  if (luck < (city ? .42 : .70)) return colour;
  bool trench = luck > (city ? .74 : .88);
  float a = fract(luck * 37.0), b = fract(luck * 91.0), c = fract(luck * 153.0);
  vec2 size = trench ? vec2(.32 + .22 * a, 3.5 + 5.5 * b) : vec2(.55 + .75 * a, .5 + 1.1 * b);
  vec2 at = vec2(st.x - (c - .5) * (halfWidth * 2.0 - 3.4), (fract(st.y / 19.0) - .5) * 19.0);
  float edge = distanceToBox(at, size);
  if (edge > .2) return colour;
  edge += (tileGrain(st * 3.7) - .5) * .07;
  float inside = covered(edge, max(pixel, .012)) * close;
  colour *= mix(1.0, (c > .35 ? .70 : 1.17) * (.95 + .10 * tileGrain(st * 1.3)), inside);
  // A band of tar over the cut, uneven because it was poured by hand.
  float band = covered(abs(edge + .01) - .028 - .03 * tileGrain(st * 6.0), max(pixel, .01)) * close * roomy(pixel, .10);
  colour = mix(colour, vec3(.105, .105, .11), band * .78);
  s_lean += across * sign(at.x) * .16 * smoothstep(.10, .0, abs(edge)) * step(abs(at.y), size.y) * roomy(pixel, .08) * close;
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
  vec2 pixel = max(fwidth(st), vec2(.004));
  float px = max(pixel.x, pixel.y);
  vec2 p = v_spot, across = uphill(st.x, p);
  vec3 colour = asphaltAt(service ? base * .93 : base, p);
  bool home = !city && !service && !fast;
  if (home) {
    // Old tarmac: greyer and paler where the sun and the wheels have had it, dark where water stands.
    float aged = tileGrain(vec2(st.x * .30, st.y * .055) + v_tint.a * 60.0) * .65 + tileGrain(st * vec2(.9, .22)) * .35;
    colour *= vec3(.80, .815, .84) * mix(.74, 1.20, smoothstep(.25, .75, aged));
  }
  float lateral = abs(st.x);
  if (lateral > halfWidth && !service) {
    vec3 pan = vec3(.47, .46, .43) * (.86 + .22 * tileGrain(p * .7)) * (1.0 - .22 * smoothstep(.62, .80, tileGrain(p * 3.1)));
    float joint = covered(abs(fract(st.y / 3.0) - .5) * 3.0 - .012, pixel.y);
    // Rain leaves silt in it, darkest in the bend, and rubber on its lip.
    float silt = smoothstep(.30, .75, tileGrain(vec2(st.y * .8, lateral * 5.0)) * .6 + tileGrain(vec2(st.y * .13, 4.0)) * .5);
    pan *= mix(vec3(.80), vec3(.46, .42, .35), silt * .8) * (1.0 - .25 * smoothstep(.12, .0, lateral - halfWidth));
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
    // Lanes were laid in different years.
    float lane_ = floor((st.x - left) / lane);
    colour *= .93 + .14 * hash(vec2(lane_, floor(v_tint.a * 255.0)));
    colour *= 1.0 + (.13 * track - .10 * exp(-5.0 * inLane * inLane) * (.6 + .8 * tileGrain(vec2(st.x * 2.0, st.y * .09)))) * along;
  }
  if (!driven) colour *= .90 + .10 * tileGrain(p * .8);
  // Dust and damp collect in the gutter.
  if (!service) colour *= 1.0 - (city ? .26 : .34) * smoothstep(halfWidth - .55, halfWidth, lateral);
  float close = 1.0 - smoothstep(45.0, 130.0, range);
  if (close > .01 && !service && zone > 5.0) colour = repaired(colour, st, halfWidth, v_tint.a, px, close, across, city);
  if (close > .01 && !service) {
    // Grit, leaves and flattened litter gather along the kerb.
    if (halfWidth - lateral < 1.1) {
      vec2 cell = floor(st * 6.0), spot = fract(st * 6.0) - .5;
      float bit = hash(cell), turn = bit * 90.0, heap = smoothstep(1.1, .1, halfWidth - lateral);
      spot -= (vec2(hash(cell + 9.0), hash(cell + 4.0)) - .5) * .6;
      spot = vec2(spot.x * cos(turn) + spot.y * sin(turn), (spot.y * cos(turn) - spot.x * sin(turn)) * 2.2);
      float leaf = covered(length(spot) - .17 - .10 * fract(turn), px * 6.0) * step(bit, heap * .30) * roomy(px, .10);
      colour = mix(colour, mix(vec3(.30, .23, .14), vec3(.46, .42, .36), fract(bit * 71.0)), leaf * .8);
    }
    // Sand washed off the lawns, in tongues along the gutter.
    if (home) {
      float tongue = smoothstep(.34, .72, tileGrain(vec2(st.y * .21, sign(st.x) * 3.0)) * .7 + tileGrain(st * vec2(2.4, 1.1)) * .4 - (halfWidth - lateral) * .55);
      colour = mix(colour, vec3(.235, .205, .16) * (.75 + .5 * tileGrain(st * 14.0)), tongue * .7 * close);
    }
    // Seams run where two passes of the paver met.
    float seam = lanes > 1 ? covered(abs(abs(inLane) - lane * .5) - .012, pixel.x) : 0.0;
    colour *= 1.0 - .22 * seam * close * along * step(.35, tileGrain(vec2(st.x, st.y * .12)));
    // What drips from parked cars, in the lane beside the kerb, and what rubber leaves behind.
    if (!city) {
      float spot = floor(st.y / 6.6), luck = hash(vec2(spot + sign(st.x) * 40.0, floor(v_tint.a * 255.0)));
      vec2 drip = vec2(lateral - halfWidth + 1.1 + (luck - .5) * .5, (fract(st.y / 6.6) - .5) * 6.6 + (luck - .5) * 3.0);
      float oil = exp(-dot(drip, drip) * (5.0 + 9.0 * luck)) * step(luck, .55) * (.6 + .8 * tileGrain(st * 5.0));
      colour *= 1.0 - .52 * clamp(oil, 0.0, 1.0) * close;
    }
    {
      float step_ = floor(st.y / 23.0), pick = surfaceNoise(vec2(step_, floor(v_tint.a * 255.0)));
      vec2 lid = vec2(st.x - (pick - .5) * halfWidth * .9, st.y - (step_ + .3 + .4 * fract(pick * 17.0)) * 23.0);
      float r = length(lid), iron = covered(r - .33, px);
      if (r < 1.0 && zone > 6.0 && (city || pick < .55)) {
        vec3 iron_ = vec3(.20, .19, .18) * (.8 + .5 * covered(abs(fract(lid.x * 7.0) - .5) - .22, px * 5.0) * covered(abs(fract(lid.y * 7.0) - .5) - .22, px * 5.0));
        colour = mix(colour * (1.0 - .3 * covered(abs(r - .38) - .05, px)), iron_, iron * close);
      }
      vec2 drain = vec2(halfWidth - .24 - lateral, (fract(st.y / 29.0 + v_tint.a) - .5) * 29.0);
      float grate = covered(distanceToBox(drain, vec2(.2, .34)), px);
      if (grate > 0.0 && zone > 3.0) colour = mix(colour, mix(vec3(.05), vec3(.27, .26, .25), stripes(drain.y, .11, .05, pixel.y)), grate * close);
    }
  }
  if (close > .01 && zone > 0.0) {
    // Some streets have had their cracks filled with tar, which leaves wide black ribbons.
    bool filled = fract(v_tint.a * 5.7) > (city ? .55 : .30);
    float crack = px > (filled ? .22 : .10) ? 0.0 : cracksAt(st, v_tint.a, px, filled ? (city ? .032 : .016) + .022 * tileGrain(st * 3.0) : .008) * close * (1.0 - smoothstep(.02, filled && city ? .22 : .10, px));
    colour = mix(colour, filled ? vec3(.115, .115, .12) : colour * .42, crack * (filled ? .85 : 1.0));
    // Tar is smoother than the stones around it, and shines against the light.
    if (filled) s_scan.rough = mix(s_scan.rough, .74, crack);
    // Where wheels break the edge, the crust falls into scales as wide as a hand.
    if (home && px < .12) {
      float weak = smoothstep(.60, .74, tileGrain(vec2(st.y * .16, sign(st.x) * 9.0 + v_tint.a * 30.0))) * smoothstep(1.9, .7, abs(halfWidth - lateral - .9));
      if (weak > 0.0) {
        vec2 q = st * 5.2 + (tileGrain(st * 3.0) - .5) * .8, c = floor(q), f = fract(q);
        float first = 9.0, second = 9.0;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 o = vec2(float(i), float(j)), d = o + vec2(surfaceNoise(c + o), surfaceNoise(c + o + 31.0)) * .8 + .1 - f;
          float r = dot(d, d);
          if (r < first) { second = first; first = r; } else second = min(second, r);
        }
        colour *= 1.0 - .55 * weak * covered(sqrt(second) - sqrt(first) - .07, max(px * 5.2, .03)) * (1.0 - smoothstep(.03, .10, px)) * close;
      }
    }
  }
  if (service) return colour;

  // Paint.
  float white = 0.0, yellow = 0.0;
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
  // Paint fills the gaps between the stones.
  if (max(white, yellow) < .004) return colour;
  float wear = worn(p, px), paint = max(white, yellow) * wear;
  s_scan.tint = mix(s_scan.tint, vec3(1.0), paint * .75);
  s_scan.slope *= 1.0 - paint * .5;
  colour = mix(colour, vec3(.80, .60, .18), yellow * wear * .90);
  return mix(colour, vec3(.80, .81, .79), white * wear * .92);
}

// Slabs poured or laid one by one: each has its own age, tilt and wear, joints with rounded edges, and dirt in
// them. Far away they melt into the average. frame turns a lean along the slabs into one on the map.
vec3 slabs(vec3 tone, vec2 uv, vec2 size, float shift, float joint, float vary, float pixel, mat2 frame) {
  float row = floor(uv.y / size.y);
  uv.x += shift * size.x * mod(row, 2.0);
  vec2 cell = floor(uv / size), from = (fract(uv / size) - .5) * size, room = size * .5 - abs(from);
  float gap = min(room.x, room.y), least = min(size.x, size.y);
  float keep = 1.0 - smoothstep(.18, .6, pixel / least);
  if (keep < .01) return tone;
  float luck = hash(cell + 5.0), other = hash(cell.yx + 31.0);
  tone *= 1.0 + ((luck - .5) * vary + (luck > .93 ? .10 : luck < .06 ? -.13 : 0.0) * vary * 5.0) * keep;
  tone *= 1.0 - .11 * smoothstep(least * .10, 0.0, gap - joint) * (.5 + tileGrain(uv * 2.3)) * keep;
  float sharp = roomy(pixel, joint * 3.0 + .012);
  vec2 lean = (vec2(luck, other) - .5) * .05 * keep;
  vec2 way = room.x < room.y ? vec2(sign(from.x), 0.0) : vec2(0.0, sign(from.y));
  lean += way * .55 * smoothstep(joint + .012, joint, gap) * sharp;
  s_lean += frame * lean;
  return tone * (1.0 - .58 * covered(gap - joint, max(pixel * .6, .002)) * keep * smoothstep(0.0, .4, joint * 2.0 / max(pixel, .001) * .5 + .15));
}

// Poured concrete: smoothed by hand around the edge, and cracked since.
vec3 poured(vec3 tone, vec2 p, float size, float pixel) {
  vec2 cell = floor(p / size), from = (fract(p / size) - .5) * size;
  float luck = hash(cell + 77.0), gap = size * .5 - max(abs(from.x), abs(from.y));
  // The margin was smoothed with a trowel, so the brush marks stop short of the joint.
  float margin = covered(gap - .065, .006) * roomy(pixel, .05);
  tone *= 1.0 + .05 * margin;
  s_scan.slope *= 1.0 - .7 * margin;
  if (luck > .70) {
    // A crack from one side to the other, with a branch.
    float turn = luck * 40.0, c = cos(turn), s = sin(turn);
    vec2 q = vec2(from.x * c + from.y * s, from.y * c - from.x * s);
    float wander = (tileGrain(vec2(q.x * 2.1, luck * 90.0)) - .5) * .5 + (tileGrain(vec2(q.x * 11.0, luck * 30.0)) - .5) * .09;
    float line = abs(q.y - wander), branch = q.x > 0.1 ? abs(q.y - wander - (q.x - .1) * .8) : 9.0;
    tone *= 1.0 - .55 * covered(min(line, branch) - .0035, max(pixel, .003)) * roomy(pixel, .02);
  }
  return tone;
}

// The drive or front walk of a home. Concrete is poured in slabs, asphalt is rolled in one piece.
// Made without a picture, because the same crack in every drive of a street gives a picture away.
vec3 homeDrive(vec3 base, vec2 st, float halfWidth, float seed, bool concrete, float range) {
  vec2 pixel = max(fwidth(st), vec2(.003)), p = st + seed * vec2(31.0, 57.0);
  float px = max(pixel.x, pixel.y), close = 1.0 - smoothstep(25.0, 90.0, range), fine = close * (1.0 - smoothstep(.01, .05, px));
  float cloudy = tileGrain(p * .35) * .6 + tileGrain(p * 1.3) * .4;
  float edge = halfWidth - abs(st.x);
  // Scanned concrete and tarmac give the grain. Slabs, joints and cracks have their place on the drive.
  s_scan = scanned(concrete ? SCAN_BROOMED : SCAN_OLD_ASPHALT, v_spot, s_dx, s_dy);
  s_scan.tint = mix(vec3(dot(s_scan.tint, vec3(.3, .59, .11))), s_scan.tint, .5);
  if (!concrete) {
    vec3 tar = base * vec3(.80, .80, .81) * (.88 + .24 * cloudy);
    return tar * (1.0 - .30 * cracksAt(p, seed, px, .004) * close) * (1.0 - .22 * smoothstep(.16, .0, edge) * close);
  }
  bool walk = halfWidth < .9;
  vec2 size = walk ? vec2(halfWidth * 2.0, 1.2) : vec2(halfWidth, 3.0);
  vec2 at = vec2(st.x + halfWidth, st.y), slab = floor(at / size), within_ = abs(fract(at / size) - .5) * size;
  float luck = surfaceNoise(slab + seed * 77.0);
  vec3 tone = vec3(.535, .525, .495) * mix(vec3(1.0), base / .63, .5) * (.93 + .12 * cloudy) * (1.0 + (luck - .5) * .09);
  // The broom leaves fine lines across.
  tone *= 1.0 + (tileGrain(vec2(p.x * 2.0, p.y * 85.0)) - .5) * .08 * fine;
  float gap = min(size.x * .5 - within_.x, size.y * .5 - within_.y);
  if (walk) gap = size.y * .5 - within_.y;
  tone *= 1.0 - .45 * covered(gap - .006, max(px * .6, .003)) * min(1.0, .012 / px) * close;
  // A smooth rim runs around each slab.
  tone *= 1.0 + .06 * covered(gap - .06, px) * (1.0 - covered(gap - .008, px)) * fine;
  if (luck > .86) tone *= 1.0 - .34 * cracksAt(p, luck, px, .003) * close;
  // Where cars stand there is a little oil.
  if (!walk) tone *= 1.0 - .16 * smoothstep(.55, .9, tileGrain(p * vec2(.9, .5) + 5.0)) * exp(-1.4 * pow(abs(abs(st.x) - halfWidth * .5), 2.0));
  return tone * (1.0 - .16 * smoothstep(.10, .0, edge) * close);
}

vec3 pavementAt(vec3 base, vec2 st, float wide, float lay, int family, float range) {
  int region = family & 7;
  bool smoothTop = (family & 8) != 0;
  float angle = lay * 1.5707963, c = cos(angle), s = sin(angle);
  vec2 p = vec2(v_spot.x * c + v_spot.y * s, v_spot.y * c - v_spot.x * s);
  vec2 spread = max(fwidth(p), vec2(.002));
  float px = max(spread.x, spread.y);
  mat2 frame = mat2(c, s, -s, c);
  float close = 1.0 - smoothstep(30.0, 110.0, range);
  vec3 tone = base * (.92 + .16 * tileGrain(p * .3));
  // Every slab was cut from another piece, so each shows another part of the scan, and some are laid the other way.
  vec2 size = region == 0 ? vec2(1.52) : region == 1 ? vec2(.90, .60) : region == 3 ? vec2(.40) : region == 4 ? vec2(.21, .105) : vec2(.62, .42);
  float row = floor(p.y / size.y);
  vec2 piece = floor(vec2(p.x + (region == 0 || region == 3 ? 0.0 : .5) * size.x * mod(row, 2.0), p.y) / size);
  float cut = hash(piece + 60.0), way = step(.5, cut);
  if (!smoothTop) {
    vec2 q = way > .5 ? p.yx : p, dx = vec2(s_dx.x * c + s_dx.y * s, s_dx.y * c - s_dx.x * s), dy = vec2(s_dy.x * c + s_dy.y * s, s_dy.y * c - s_dy.x * s);
    s_scan = scanned(region == 0 ? SCAN_BROOMED : region == 1 ? SCAN_LIMESTONE : SCAN_CONCRETE, q + vec2(cut, fract(cut * 17.0)) * 9.0, way > .5 ? dx.yx : dx, way > .5 ? dy.yx : dy);
    s_scan.slope = frame * (way > .5 ? s_scan.slope.yx : s_scan.slope);
  }
  if (region == 0) {
    tone = slabs(tone, p, vec2(1.52), 0.0, .008, .15, px, frame);
    if (close > .01 && px < .06) tone = poured(tone, p, 1.52, px);
  }
  else if (region == 1) tone = slabs(tone, p, vec2(.90, .60), .5, .007, .20, px, frame);
  else if (region == 3) {
    tone = slabs(tone, p, vec2(.40), 0.0, .006, .10, px, frame);
    vec2 flower = fract(p / .40) - .5;
    tone *= 1.0 - .16 * covered(abs(length(abs(flower) - .17) - .13) - .02, px * 2.5) * (1.0 - smoothstep(.03, .09, px));
  } else if (region == 4) tone = slabs(tone, p, vec2(.21, .105), .5, .004, .26, px, frame);
  else if (smoothTop) tone = asphaltAt(base * .82, v_spot);
  else tone = slabs(tone, p, vec2(.62, .42), .5, .007, .18, px, frame);
  // Old chewing gum and stains.
  if (close > .01) {
    vec2 cell = floor(p * 1.7);
    float luck = surfaceNoise(cell + 40.0);
    float spot = length(fract(p * 1.7) - .3 - .4 * vec2(fract(luck * 13.0), fract(luck * 29.0)));
    tone *= 1.0 - .28 * step(.72, luck) * covered(spot - .045 - .03 * fract(luck * 7.0), px * 1.7) * close;
    // Spills, and the dark line of dirt where walls and kerbs keep the rain and the brooms away.
    tone *= 1.0 - .16 * smoothstep(.58, .80, tileGrain(p * .8 + 17.0) * .7 + tileGrain(p * 4.1) * .3) * close;
    if (wide > 1.6) tone *= 1.0 - .30 * smoothstep(.55, 0.0, wide - st.x + (tileGrain(p * 2.3) - .5) * .5) * close;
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
  // Kerbs meet end to end, their front edge is rounded, and wheels have knocked pieces off it.
  float end = .6 - abs(fract(st.y / 1.2) - .5) * 1.2, along = max(fwidth(st.y), .003);
  stone *= 1.0 - .55 * covered(end - .006, along) * close * roomy(along, .03);
  if (kerb > 0.0 && close > .01) {
    vec2 out_ = uphill(st.x, v_spot);
    float chip = smoothstep(.70, .85, tileGrain(vec2(st.y * 6.3, 7.0))) * smoothstep(.035, .01, st.x);
    stone *= 1.0 - .22 * chip * close;
    s_lean -= out_ * (.75 * smoothstep(.045, 0.0, st.x) * roomy(px, .05)) * kerb;
  }
  return mix(tone, stone, kerb);
}

// The upright face of a kerb: rubber, splashes and dirt at the foot, a paler worn edge on top.
vec3 kerbFace(vec3 base, vec2 st, float range) {
  float along = max(fwidth(st.x), .003), close = 1.0 - smoothstep(25.0, 80.0, range);
  vec3 stone = base * (.90 + .08 * hash(vec2(floor(st.x / 1.2), 3.0)));
  float end = .6 - abs(fract(st.x / 1.2) - .5) * 1.2;
  stone *= 1.0 - .55 * covered(end - .006, along) * close * roomy(along, .03);
  stone *= mix(1.0, .62 + .38 * smoothstep(-.17, .0, st.y) + .18 * (tileGrain(st * vec2(2.2, 14.0)) - .5), close);
  return stone * (1.0 - .14 * smoothstep(.60, .85, tileGrain(vec2(st.x * 1.7, st.y * 9.0))) * close);
}

// Car paint, glass, wheels and steel. The flag says which panel of the car this is.
// Stone courses and car bodies: surfaces whose shape is finer than their triangles.
vec3 bodyCurve(vec3 n, vec2 st, vec2 size, int flag, int family) {
  if (family == 5) {
    // Each course is an upright face with a ledge on top, until they get too fine to tell apart.
    float pixel = fwidth(st.y) / .78, ledge = smoothstep(.62 - pixel, .62 + pixel, fract(st.y / .78));
    return normalize(mix(mix(vec3(n.xy, .12), vec3(n.xy * .22, 1.0), ledge), n, smoothstep(.12, .42, pixel)));
  }
  if (family == 0 && size.x > 1.5 && size.y > .5 && fwidth(st.y) < .03) {
    // Pressed steel: a crease under the windows, a hollow below it, and lips around the wheels.
    float rise = size.x > 5.2 ? .34 : size.x > 4.72 ? .22 : .06, line = st.y - .74 - rise * .7;
    n.z += .34 * smoothstep(-.012, .012, line) * smoothstep(.14, .02, line) - .30 * smoothstep(.012, -.012, line) * smoothstep(-.26, -.03, line);
    n.z += .16 * smoothstep(.16, .0, abs(st.y - .40)) * sign(.40 - st.y + .001) * -1.0;
    float wheels = min(length(vec2(st.x - .82, st.y - .33)), length(vec2(st.x - size.x + .86, st.y - .33)));
    n.z += .55 * smoothstep(.47, .41, wheels) * step(.33, st.y);
    n = normalize(n);
  }
  return n;
}

// The street as a car sees it, for paint and glass to mirror: road below, fronts with windows, sky in the gap.
vec3 streetSeen(vec3 ray) {
  float turn = atan(ray.y, ray.x), climb = ray.z / max(length(ray.xy), .02);
  float plot = turn * 5.1, roof = mix(.35, 1.5, surfaceNoise(vec2(floor(plot), 4.0)));
  vec3 sky = skyAt(ray, u_sun);
  sky = mix(vec3(dot(sky, vec3(.3, .59, .11))), sky, .62) * (.85 + .5 * smoothstep(.45, .8, tileGrain(ray.xy / max(ray.z + .3, .1) * 2.2 + 30.0)));
  vec3 wall = mix(vec3(.10, .09, .08), vec3(.30, .26, .21), surfaceNoise(vec2(floor(plot), 9.0)));
  vec2 pane = abs(fract(vec2(turn * 38.0, climb * 9.0)) - .5);
  wall *= 1.0 - .18 * smoothstep(.5, .14, pane.x) * smoothstep(.44, .20, pane.y);
  vec3 seen = mix(wall, sky, smoothstep(roof - .03, roof + .03, climb));
  vec3 road = vec3(.085, .083, .08) * (1.0 + .9 * smoothstep(-.5, -.05, climb));
  return mix(road, seen, smoothstep(-.03, .02, climb));
}

// How far the line of sight moves sideways and up for each metre it goes level into the car.
vec2 sightInto(vec3 n, vec2 st, vec3 toEye) {
  float level = length(n.xy);
  if (level < .1) return vec2(0.0);
  vec2 in_ = -n.xy / level, along = vec2(-in_.y, in_.x);
  float same = dot(dFdx(v_place.xy), along) * dFdx(st.x) + dot(dFdy(v_place.xy), along) * dFdy(st.x);
  vec3 ray = -normalize(toEye);
  return clamp(vec2(dot(ray.xy, along) * sign(same), ray.z) / max(dot(ray.xy, in_), .2), -3.0, 3.0);
}

// Seats, wheel and dashboard behind the glass, and daylight through the windows on the far side.
vec3 cabinSeen(vec2 st, vec2 sight, float belt, float top, bool side, bool front, float long_) {
  // The windscreen leans back, so its top is nearer to the seats than its foot.
  float lean = side ? 0.0 : (st.y - belt) * 1.3;
  vec3 dark = vec3(.018, .018, .020);
  vec2 far = st + sight * (side ? 1.35 : 2.6 - lean);
  float half_ = side ? long_ * .22 : .52;
  vec2 mid = vec2(side ? long_ * .54 : 0.0, (belt + top) * .5 + .02);
  float window = covered(distanceToBox(far - mid, vec2(half_, (top - belt) * .5 - .08)), .03);
  if (side) window *= smoothstep(.03, .06, abs(far.x - long_ * .52));
  vec3 seen = mix(dark, vec3(.34, .36, .37) * (.7 + .5 * smoothstep(belt, top, far.y)), window);
  // Seats with their headrests, in two rows.
  for (int i = 1; i >= 0; i--) {
    vec2 q = st + sight * (side ? .42 : (front ? 1.0 + .85 * float(i) : 1.6 - .85 * float(i)) - lean);
    if (side) q.x -= long_ * (.47 + .20 * float(i)); else q.x = abs(q.x) - .36;
    q.y -= belt;
    float back = distanceToBox(q - vec2(side ? q.y * .18 : 0.0, -.12), vec2(side ? .07 : .22, .22)) - .03;
    float rest = distanceToBox(q - vec2(side ? .05 : 0.0, .22), vec2(side ? .035 : .10, .055)) - .025;
    float post = distanceToBox(q - vec2(side ? .04 : 0.0, .13), vec2(side ? .01 : .05, .05));
    seen = mix(seen, vec3(.060, .056, .052) * (1.0 + .7 * smoothstep(-.1, .25, q.y)), covered(min(min(back, rest), post), .012));
  }
  if (front) {
    vec2 w = st + sight * max(.05, .52 - lean) - vec2(.34, belt + .02);
    seen = mix(seen, vec3(.045), covered(abs(length(w * vec2(1.0, 1.15)) - .17) - .013, .008));
    vec2 d = st + sight * max(.0, .30 - lean);
    seen = mix(seen, vec3(.05, .049, .047) * (.7 + .6 * smoothstep(belt - .1, belt + .04, d.y)), covered(d.y - belt - .02 - .03 * smoothstep(.12, .0, abs(d.x - .34) - .16), .008));
    // The mirror inside.
    seen = mix(seen, vec3(.03), covered(distanceToBox(st + sight * .08 - vec2(0.0, top - .13), vec2(.11, .026)) - .01, .008));
  }
  return seen;
}

Look streetObject(vec3 base, vec2 st, vec2 size, int flag, int family, float range, vec3 n, vec3 toEye) {
  vec2 sight = family <= 1 && size.x > 1.5 && range < 45.0 ? sightInto(n, st, toEye) : vec2(0.0);
  Look look = Look(base, .5, 1.0);
  float aa = clamp(length(fwidth(st)) * .6, .003, .3), near = 1.0 - smoothstep(18.0, 70.0, range);
  if (family == 2) {
    float r = length(st);
    look.colour = mix(vec3(.055), vec3(.50, .51, .53) * (.55 + .45 * step(.35, abs(sin(atan(st.y, st.x) * 2.5)))), covered(r - .62, aa * 1.5));
    look.colour = mix(look.colour, vec3(.32), covered(r - .16, aa));
    look.gloss = .55 * covered(r - .62, aa);
    look.colour *= mix(1.0, .55, covered(abs(r - .64) - .03, aa));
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
    look.gloss = .95;
    look.colour = vec3(.05, .052, .054);
    if (range < 45.0) {
      float sill = van ? 1.32 : high ? 1.20 : 1.05, crown = van ? 2.10 : high ? 1.64 : 1.36;
      look.colour = mix(look.colour, pow(cabinSeen(st, sight, sill, crown, size.y > 1.5, flag == 8, size.x) * 2.3, vec3(.4545)), 1.0 - smoothstep(28.0, 45.0, range));
    }
    if (size.y > 1.5) {
      // Side windows: pillars, a frame along the roof and a bright strip under the glass.
      float belt = van ? 1.32 : high ? 1.20 : 1.05, top = van ? 2.10 : high ? 1.64 : 1.36;
      float pillar = min(abs(st.x - size.x * .52), van && st.x > size.x * .5 ? 0.0 : 9.0) - .05;
      float body = max(covered(top - st.y, aa), covered(belt - .03 - st.y, aa) * 0.0);
      body = max(max(covered(pillar, aa), body), covered(st.y - belt, aa));
      look.colour = mix(look.colour, base, body);
      look.colour = mix(look.colour, vec3(.50, .51, .52), covered(abs(st.y - belt - .012) - .014, aa) * near * (van ? 0.0 : 1.0));
      look.gloss = mix(.95, .6, body);
    } else if (flag == 8) {
      // Wipers, and the dark border that hides the glue.
      float wiper = abs(st.y - 1.0 - (high ? .13 : van ? .27 : 0.0) - .10 * fract((st.x + .62) / .62)) - .008;
      look.colour = mix(look.colour, vec3(.02), covered(wiper, aa) * near * step(abs(st.x), .56));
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
    look.colour *= 1.0 - .55 * covered(seam + .003, aa) * near * step(.32, y) * step(.42, wheels);
    look.colour = mix(look.colour, vec3(.035), covered(y - (high ? .36 : .27), aa) * .9);
    look.colour *= 1.0 - .30 * covered(length((vec2(min(abs(x - size.x * .475), abs(x - size.x * .69)), y - .83 - rise * .8)) * vec2(.5, 1.0)) - .035, .012) * near;
    float handle = distanceToBox(vec2(min(abs(x - size.x * .475), abs(x - size.x * .69)), y - .82 - rise * .8), vec2(.09, .013));
    look.colour = mix(look.colour, base * .45 + .12, covered(handle, aa) * near);
    float nose = covered(distanceToBox(vec2(x - .08, y - .66 - rise * .8), vec2(.22, .062)), aa), back = covered(distanceToBox(vec2(x - size.x + .06, y - .80 - rise), vec2(.20, .075)), aa);
    look.colour = mix(mix(look.colour, mix(vec3(.30, .32, .34), vec3(.62, .64, .65), smoothstep(-.06, .06, y - .66 - rise * .8)), nose), vec3(.40, .016, .014), back);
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
    float level = .63 + rise * .7, tall = .058 + rise * .12;
    vec2 lampAt = vec2(abs(x) - wide + .20, y - level);
    float light = distanceToBox(vec2(lampAt.x, lampAt.y - .10 * lampAt.x), vec2(.20, tall) - .02) - .02;
    float grille = distanceToBox(vec2(x, y - level + .02), vec2(.42 - .25 * max(0.0, level - y), .075 + rise * .3) - .02) - .02;
    float intake = distanceToBox(vec2(x, y - .33), vec2(wide - .16, .062) - .02) - .02;
    // Openings: a bright rim, slats at the front, and darkness some way behind them.
    float hole = min(grille, intake);
    vec2 deep = vec2(x, y) + sight * .055;
    float walls = covered(min(distanceToBox(vec2(deep.x, deep.y - level + .02), vec2(.42, .075 + rise * .3)), distanceToBox(vec2(deep.x, deep.y - .33), vec2(wide - .16, .062))), .006);
    float slat = grille < intake ? stripes(y, .040, .012, fwidth(y)) : max(stripes(y, .062, .010, fwidth(y)), stripes(x, .30, .012, fwidth(x)));
    vec3 inside = mix(vec3(.10), vec3(.012), walls);
    inside = mix(inside, grille < intake ? vec3(.40, .41, .42) * (.7 + .5 * smoothstep(.0, .5, fract(y / .040))) : vec3(.07), slat);
    look.colour = mix(look.colour, inside, covered(hole, aa));
    look.gloss = mix(look.gloss, slat * .7, covered(hole, aa));
    look.colour = mix(look.colour, vec3(.64, .65, .66), covered(abs(grille) - .012, aa) * near);
    look.colour *= 1.0 - .55 * covered(abs(intake) - .006, aa) * near;
    // Lamps: a clear cover over a chromed bowl, with two round lenses and a strip of daytime light.
    vec2 bowl = lampAt + vec2(sign(x) * sight.x, sight.y) * .06;
    float lens = length(vec2(abs(bowl.x) - .085, bowl.y) * vec2(1.0, 1.05)), reachOf = tall * .80;
    vec3 lamp = mix(vec3(.16, .165, .17), vec3(.46, .48, .50), smoothstep(-tall, tall, bowl.y + .03 * sin(bowl.x * 60.0)));
    lamp = mix(lamp, vec3(.05), covered(abs(lens - reachOf) - .007, .004));
    lamp = mix(lamp, mix(vec3(.86, .89, .92), vec3(.24, .27, .31), smoothstep(.0, reachOf, length(vec2(abs(bowl.x) - .085, bowl.y - .015)))), covered(lens - reachOf + .009, .004));
    lamp = mix(lamp, vec3(.95, .95, .92), covered(abs(bowl.y + tall * .92) - .006, .004));
    look.colour = mix(look.colour, vec3(.03), covered(light - .012, aa));
    look.colour = mix(look.colour, lamp, covered(light, aa));
    look.gloss = mix(look.gloss, .95, covered(light, aa));
    look.colour = mix(look.colour, vec3(.74, .75, .72), covered(distanceToBox(vec2(x, y - .455), vec2(.155, .048)), aa));
    look.colour = mix(look.colour, vec3(.03), covered(y - .24, aa));
  } else if (flag == 6) {
    float light = distanceToBox(vec2(abs(x) - wide + .16, y - .78 - rise), vec2(.19, .062 + rise * .2));
    look.colour *= 1.0 - .5 * covered(abs(distanceToBox(vec2(x, y - .86), vec2(wide - .06, .30))) - .006, aa) * near;
    look.colour = mix(look.colour, vec3(.74, .75, .72), covered(distanceToBox(vec2(x, y - .66), vec2(.155, .052)), aa));
    look.colour = mix(look.colour, vec3(.40, .016, .014) * (.7 + 1.1 * smoothstep(.05, .0, abs(y + sight.y * .03 - .78 - rise)) + .25 * step(.5, fract((x + sight.x * .03) * 40.0)) * near), covered(light, aa));
    look.colour = mix(look.colour, vec3(.035), covered(y - .34, aa));
  }
  return look;
}
`
