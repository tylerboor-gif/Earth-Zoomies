// Fronts of city buildings: wall kind 19. The wall is one flat quad, but every opening in it is worked out
// as a real hole: the line of sight runs into the opening, meets its side, sill or glass, and the
// sun casts the shadow of the edge into it. That gives depth without any extra triangles.
// How a front is built (family), its bays, its storeys and its ground floor come from urban.js.
export const FAMILY = { sash: 0, frame: 1, piers: 2, ribbon: 3, curtain: 4, steel: 5, grid: 6, balcony: 7, paris: 8, georgian: 9, shutters: 10, tiled: 11, classical: 12, panels: 13 }
export const ROLE = { street: 0, back: 1, party: 2 }
export const ATTIC = 4, SHOPS = 8

export const facadeShared = `
uniform float u_detail;
// How much of a pixel a bar covers. Where bars get narrower than pixels only their average is left, so far
// towers keep their tone without shimmering.
float barAt(float offset, float reach, float pixel, float period) {
  float sharp = clamp((reach - abs(offset)) / pixel + .5, 0.0, 1.0);
  return mix(sharp, clamp(2.0 * reach / period, 0.0, 1.0), smoothstep(.20, .60, pixel / period));
}
float roomHash(vec2 p) { return fract(sin(dot(p, vec2(41.31, 289.17))) * 7351.317); }

// What stands across the street, for the glass to mirror: a row of buildings under the sky.
vec3 mirrored(vec3 ray, vec3 n, vec3 along, vec2 at, float tall) {
  vec3 sky = skyAt(ray, u_sun);
  if (u_detail > .5) {
    float cloud = tileGrain(ray.xy / max(ray.z + .25, .1) * 2.6 + 40.0) * .6 + tileGrain(ray.xy / max(ray.z + .25, .1) * 6.1) * .4;
    sky = mix(sky, vec3(.86, .88, .92), smoothstep(.52, .80, cloud) * .65);
  }
  float ahead = 26.0 / max(dot(ray, n), .04);
  vec2 spot = vec2(at.x + dot(ray, along) * ahead, at.y + ray.z * ahead);
  float plot = floor(spot.x / 23.0);
  float roof = (.25 + .85 * surfaceNoise(vec2(plot, 3.0))) * clamp(tall * .75, 9.0, 95.0);
  float soft = clamp(fwidth(at.y) * 3.0 + ahead * .01, .2, 4.0);
  float built = 1.0 - smoothstep(roof - soft, roof + soft, spot.y);
  vec3 wall = mix(vec3(.17, .155, .135), vec3(.26, .235, .20), surfaceNoise(vec2(plot, 9.0)));
  vec2 pane = abs(fract(spot / vec2(3.1, 3.6)) - .5);
  wall *= 1.0 - .45 * smoothstep(.33, .27, pane.x) * smoothstep(.36, .30, pane.y) * (1.0 - smoothstep(90.0, 260.0, ahead));
  wall = mix(wall * .55, wall, smoothstep(0.0, 14.0, spot.y));
  return mix(sky, wall, built);
}

// A room behind the glass: walls, floor, a ceiling with lamps, and what stands along the back.
vec3 roomBehind(vec2 at, vec3 look, vec2 low, vec2 high, float deep, float id, float shop) {
  vec3 ray = vec3(look.xy, max(look.z, .02));
  vec3 far = vec3(ray.x > 0.0 ? high.x : low.x, ray.y > 0.0 ? high.y : low.y, deep);
  vec3 reach = (far - vec3(at, 0.0)) / (ray + vec3(1e-4));
  float t = min(reach.x, min(reach.y, reach.z));
  vec3 hit = vec3(at, 0.0) + ray * t;
  vec3 paint = mix(vec3(.30, .28, .25), vec3(.42, .36, .27), id);
  float fall = mix(1.0, .35, clamp(hit.z / deep, 0.0, 1.0));
  if (reach.y <= t) {
    if (ray.y < 0.0) return paint * .32 * fall;
    vec2 lamp = abs(fract(vec2(hit.x / 1.7, hit.z / 1.9)) - .5);
    return paint * .55 + vec3(1.0, .90, .72) * smoothstep(.20, .14, lamp.x) * smoothstep(.34, .28, lamp.y) * mix(.45, 1.3, shop);
  }
  if (reach.z <= t) {
    // Shelves along the back wall: boards with goods of every height on them, or a few cabinets.
    vec2 thing = vec2(hit.x / mix(.62, .17, shop), (hit.y - low.y) / mix(.48, .38, shop)), at_ = fract(thing);
    float tone = roomHash(floor(thing) + id * 17.0), row = roomHash(vec2(floor(thing.y), id * 5.0));
    float shelf = step(hit.y - low.y, mix(1.1, 2.3, shop)), board = shelf * step(at_.y, .09);
    float filled = shelf * step(.14, tone) * step(at_.y, .42 + .5 * fract(tone * 7.0)) * step(.05, at_.x) * step(at_.x, .70 + .28 * fract(tone * 13.0));
    vec3 goods = mix(mix(vec3(.24, .19, .14), vec3(.56, .51, .43), fract(tone * 5.0)), mix(vec3(.38, .15, .11), vec3(.13, .22, .28), step(.5, fract(tone * 23.0))), step(.72, fract(row * 3.0 + tone * 11.0)));
    goods *= (.72 + .4 * step(abs(at_.y - .34), .07)) * (1.0 - .35 * smoothstep(.55, 1.0, at_.y));
    vec3 seen = mix(paint * mix(.5, .26, shop), goods * .62, filled);
    return mix(seen, paint * .75, board) * mix(.55, 1.0, shop);
  }
  return paint * .5 * fall;
}

vec3 cityFront(vec3 base, vec2 uv, float seed, int family, float g, int flags, vec3 n, vec3 toEye, float range, float reach) {
  int role = flags & 3;
  bool attic = (flags & 4) != 0, shops = (flags & 8) != 0;
  int variant = flags >> 4;
  float vary = float(variant) / 15.0;
  float bays = floor(v_size.x / 2048.0), width = v_size.x - bays * 2048.0;
  float floors = floor(v_size.y / 2048.0), top = v_size.y - floors * 2048.0;
  float bay = width / max(bays, 1.0), storey = (top - g) / max(floors, 1.0);
  vec3 along = vec3(-n.y, n.x, 0.0), ray = -toEye / range;
  vec2 pixel = clamp(fwidth(uv) * 1.15, vec2(.004), vec2(40.0));
  float fine = max(pixel.x, pixel.y);

  // Line of sight and sun, as steps along the wall for each metre into it.
  float into = max(-dot(ray, n), .07);
  vec2 sight = vec2(dot(ray, along), ray.z) / into;
  sight *= min(1.0, 7.0 / max(length(sight), .001));
  float facing = dot(n, u_sun);
  vec2 shade = vec2(dot(u_sun, along), u_sun.z) / max(facing, .05);

  bool ground = uv.y < g && g > 0.0, crown = uv.y >= top;
  float level = floor((uv.y - g) / storey);
  float middle = g + (level + .5) * storey, high = storey;
  float cellX = (fract(uv.x / bay) - .5) * bay, column = floor(uv.x / bay);
  vec2 hole = vec2(.55, .85);
  float lift = 0.0, deep = .20;
  // 0 brick, 1 stone in courses, 2 concrete or render, 3 metal
  int skin = 0;
  vec3 trim = mix(base, vec3(.80, .77, .70), .55);
  vec3 frame = vec3(.78, .77, .73);
  vec3 spandrel = base * .5;
  float bars = 1.0, infill = 0.0, coated = .07;
  vec3 tint = vec3(1.0);
  bool rail = false, leaf = false;

  if (family == 0) {
    hole = vec2(min(.58 + .18 * vary, bay * .5 - .3), min(.92, storey * .5 - .45));
    deep = .20;
    frame = vary < .4 ? vec3(.12, .13, .13) : vary < .7 ? vec3(.70, .69, .65) : vec3(.20, .25, .22);
  } else if (family == 1) {
    skin = vary < .35 ? 0 : 1;
    hole = vec2(bay * .5 - .38, storey * .5 - .52);
    lift = .06;
    deep = .38;
    bars = 3.0;
    frame = vec3(.17, .17, .16);
  } else if (family == 2) {
    skin = 1;
    hole = vec2(bay * .5 - .42, 900.0);
    deep = .45;
    infill = .34;
    spandrel = mix(base * .52, vec3(.20, .21, .20), vary);
    frame = vec3(.16, .16, .15);
  } else if (family == 3) {
    skin = 2;
    hole = vec2(900.0, storey * (.24 + .06 * vary));
    lift = .1;
    deep = .28;
    frame = vec3(.18, .19, .20);
    coated = .16;
    tint = vec3(.72, .84, .90);
  } else if (family == 4) {
    skin = 3;
    hole = vec2(bay * .5 - .035, 900.0);
    deep = .09;
    infill = .26;
    tint = base * 1.6;
    spandrel = base * .55;
    frame = mix(vec3(.50, .53, .55), vec3(.13, .14, .15), step(.4, vary));
    coated = .34;
    bars = 1.0;
  } else if (family == 5) {
    skin = 3;
    hole = vec2(bay * .5 - .07, 900.0);
    deep = .22;
    infill = .30;
    spandrel = base * .9;
    frame = base * 1.1;
    tint = mix(vec3(.80, .66, .48), vec3(.60, .68, .74), step(.5, vary));
    coated = .17;
  } else if (family == 6) {
    skin = 2;
    hole = vec2(bay * .5 - .26, storey * .5 - .34);
    deep = .62;
    frame = vec3(.16, .16, .16);
    coated = .12;
  } else if (family == 7) {
    skin = 2;
    hole = vec2(bay * .5 - .11, storey * .5 - .12);
    deep = 1.35;
    rail = true;
    coated = .10;
    frame = vec3(.30, .31, .31);
  } else if (family == 8) {
    skin = 1;
    hole = vec2(min(.62, bay * .5 - .4), storey * .5 - .32);
    lift = -.12;
    deep = .30;
    rail = true;
    frame = vec3(.80, .79, .74);
  } else if (family == 9) {
    hole = vec2(min(.55, bay * .5 - .4), storey * .5 - (level < 1.5 ? .52 : .78));
    deep = .13;
    frame = vec3(.88, .87, .83);
    trim = vec3(.80, .78, .72);
  } else if (family == 10) {
    skin = 2;
    hole = vec2(min(.56, bay * .5 - .75), min(1.05, storey * .5 - .38));
    lift = -.05;
    deep = .24;
    leaf = true;
    rail = vary > .45;
    frame = vec3(.62, .55, .44);
  } else if (family == 11) {
    skin = 2;
    hole = vec2(bay * .5 - .34, min(.86, storey * .5 - .5));
    deep = .15;
    frame = vec3(.62, .64, .65);
    coated = .12;
  } else if (family == 12) {
    skin = 1;
    hole = vec2(min(.95, bay * .5 - .7), storey * .5 - .72);
    lift = -.08;
    deep = .48;
    frame = vec3(.22, .22, .20);
  } else {
    skin = 2;
    float slip = roomHash(vec2(column, level) + seed * 30.0);
    hole = vec2(bay * mix(.24, .40, slip), storey * .5 - .20);
    cellX -= (slip - .5) * (bay - hole.x * 2.0 - .3);
    deep = .22;
    frame = vec3(.14, .15, .16);
    coated = .15;
  }
  bool brick = skin == 0;
  float sideBlank = 0.0;
  if (role == 1 && family != 4 && family != 5 && family != 7) {
    // Backs are plain: common brick or render, smaller windows, no ornament.
    if (skin == 1) {
      base = mix(base, vec3(.55, .43, .34), .7);
      skin = 0;
    }
    hole = vec2(min(.52, bay * .5 - .3), min(.80, storey * .5 - .5));
    lift = 0.0;
    deep = .17;
    infill = 0.0;
    rail = leaf = false;
    trim = base * 1.06;
    sideBlank = step(.72, roomHash(vec2(column, seed * 90.0)));
  }

  float street = 0.0, door = 0.0, lobby = 0.0;
  if (ground) {
    high = g;
    level = -1.0;
    middle = g * .5;
    float id = roomHash(vec2(column, seed * 77.0));
    infill = 0.0;
    leaf = rail = false;
    if (role == 1) {
      // Loading doors and small high windows.
      door = step(.62, id);
      hole = door > .5 ? vec2(min(1.35, bay * .5 - .25), min(1.45, g * .5 - .3)) : vec2(min(.6, bay * .5 - .3), .5);
      lift = door > .5 ? hole.y - g * .5 : g * .5 - 1.3;
      deep = .25;
    } else if (family == 4 || family == 5 || family == 7) {
      lobby = 1.0;
      hole = vec2(bay * .5 - .16, g * .5 - .3);
      lift = -.28;
      deep = family == 7 ? .9 : .24;
      coated = .10;
      tint = vec3(.92, .96, .95);
    } else if (shops) {
      street = 1.0;
      // One bay in three has the door, and its glass reaches the pavement.
      door = step(.62, id);
      float foot = door > .5 ? .06 : .48, head = g - 1.02;
      hole = vec2(bay * .5 - .24, (head - foot) * .5);
      lift = (head + foot) * .5 - middle;
      deep = door > .5 ? .75 : .26;
      // One shop, one paint, over all of its bays.
      float owner = roomHash(vec2(floor((column + floor(seed * 31.0)) / (2.0 + step(.5, fract(seed * 7.0)))), seed * 45.0));
      vec3 paint = mix(vec3(.12, .13, .13), mix(vec3(.17, .22, .20), vec3(.27, .15, .12), step(.5, fract(owner * 7.0))), step(.5, fract(owner * 3.0)));
      frame = paint;
      coated = .06;
      if (skin == 0 && vary > .3) skin = 1;
      if (skin == 1) base = mix(base, trim, .4);
    } else {
      door = step(.86, id);
      hole = vec2(door > .5 ? min(1.1, bay * .5 - .3) : min(.75, bay * .5 - .35), door > .5 ? min(1.55, g * .5 - .3) : g * .5 - .95);
      lift = door > .5 ? hole.y - middle + .05 : .12;
      deep = .32;
      if (skin == 0) skin = 1;
      base = mix(base, trim, .55);
    }
  }
  if (role == 2 || crown) hole = vec2(-9.0);
  if (sideBlank > .5) hole.x = -9.0;
  if (width < 1.3) hole.x = -9.0;

  // The attic floor of a mansard roof: slate, with dormers.
  bool slate = attic && !ground && !crown && level > floors - 1.5 && role != 2;
  if (slate) {
    base = vec3(.31, .33, .36);
    skin = 4;
    hole = vec2(min(.52, bay * .5 - .4), storey * .5 - .45);
    lift = -.1;
    deep = .12;
    trim = vec3(.74, .72, .66);
    rail = leaf = false;
  }

  vec2 p = vec2(cellX, uv.y - middle - lift);
  bool open = hole.x > 0.0;
  float acrossK = open ? barAt(p.x, hole.x, pixel.x, bay) : 0.0;
  float upK = open ? (hole.y > 500.0 ? 1.0 : barAt(p.y, hole.y, pixel.y, ground ? 99.0 : high)) : 0.0;
  if (hole.x > 500.0) acrossK = 1.0;
  float inside = acrossK * upK;

  // The face of the wall, and how it leans at joints and mouldings: along the wall, and up.
  vec2 lean = vec2(0.0), upX = dFdx(uv), upY = dFdy(uv);
  float bare = role == 2 || crown ? 1.0 : 1.0 - smoothstep(.93, 1.0, inside);
  // Deep openings show the side of the wall, which is made of the same stuff.
  float turned = open && hole.x < 500.0 && inside > .5 && fine < .06 ? (sign(sight.x) * hole.x - p.x) / (sight.x + 1e-5) : 99.0;
  bool cheeky = turned < deep && abs(p.y + sight.y * turned) < hole.y;
  if ((bare > 0.0 || cheeky) && skin != 3) {
    vec2 at = (cheeky ? vec2(uv.x + turned, uv.y) : uv) + seed * vec2(37.0, 0.0);
    if (cheeky) {
      upX.x = upX.y;
      upY.x = upY.y;
    }
    int layer = skin == 0 ? SCAN_BRICK : skin == 1 ? SCAN_LIMESTONE : skin == 4 ? SCAN_SLATE : family == 8 || family == 10 ? SCAN_STUCCO : SCAN_CAST;
    if (skin == 1) {
      // Every block shows another part of the stone.
      float course = ground ? .62 : .48, row = floor(uv.y / course);
      at += vec2(roomHash(vec2(floor(uv.x / (course * 2.1) + .5 * mod(row, 2.0)), row)), roomHash(vec2(row, seed * 9.0))) * 11.0;
    }
    // Cast concrete has large stains, on which a ragged seam would show.
    scanRagged = layer != SCAN_CAST;
    s_scan = scanned(layer, at, upX, upY);
    // The scan's red bricks lie in blue-grey mortar relative to their average. On pale brick only light and dark count.
    if (skin == 0) s_scan.tint = mix(vec3(dot(s_scan.tint, vec3(.3, .59, .11))), s_scan.tint, clamp((base.r - base.b) * 2.6 - .1, 0.0, .9));
    // City stone was sawn or rubbed smooth, and only the ground floor was left rougher.
    if (skin == 1) {
      float rough = ground ? .55 : .45;
      s_scan.tint = mix(vec3(1.0), s_scan.tint, rough);
      s_scan.slope *= rough;
      s_scan.clear *= rough;
    }
  }
  vec3 wall = base;
  float near = 1.0 - smoothstep(.05, .30, fine);
  if (skin == 0) {
    wall *= .93 + .14 * tileGrain(uv * vec2(.35, .8) + seed * 50.0);
  } else if (skin == 1) {
    float course = ground ? .62 : .48;
    vec2 block = vec2(uv.x / (course * 2.1) + .5 * mod(floor(uv.y / course), 2.0), uv.y / course);
    float joint = max(barAt(fract(block.y) - .5, .5 - .018 / course, pixel.y / course, 9.0) * -1.0 + 1.0, 1.0 - barAt(fract(block.x) - .5, .5 - .008 / course, pixel.x / course * .5, 9.0));
    vec2 from = vec2(fract(block.x) - .5, fract(block.y) - .5), room = (.5 - abs(from)) * vec2(course * 2.1, course);
    float cut = ground && role == 0 ? .035 : .014, sharp = 1.0 - smoothstep(cut * .5, cut * 2.0, fine);
    if (sharp > 0.0) lean += (room.x < room.y ? vec2(sign(from.x), 0.0) : vec2(0.0, sign(from.y))) * .8 * smoothstep(cut, cut * .35, min(room.x, room.y)) * sharp;
    // No two blocks come from the same bed of the quarry, and their edges have weathered.
    float bed = roomHash(floor(block) + floor(seed * 90.0));
    wall *= mix(vec3(1.0), mix(vec3(.90, .90, .92), vec3(1.10, 1.07, 1.01), bed), near) * (1.0 - .10 * smoothstep(.09, 0.0, min(room.x, room.y)) * near);
    wall *= 1.0 + ((surfaceNoise(floor(block) + seed * 20.0) - .5) * .13 - joint * (ground && role == 0 ? .40 : .16)) * (1.0 - smoothstep(.08, .35, fine));
  } else if (skin == 2) {
    if (family == 11) {
      vec2 tile = fract(uv / vec2(.24, .08));
      wall *= 1.0 - .14 * (1.0 - smoothstep(.02, .10, min(min(tile.x, 1.0 - tile.x), min(tile.y, 1.0 - tile.y)))) * (1.0 - smoothstep(.015, .05, fine));
    }
  } else if (skin == 4) {
    if (abs(p.x) < hole.x + .17 && abs(p.y - .1) < hole.y + .26) {
      wall = trim;
      bare = 0.0;
    }
  }
  // Rain leaves long streaks, and streets leave soot near the ground.
  float grime = tileGrain(vec2(uv.x * 1.3 + seed * 90.0, uv.y * .05)) * .6 + tileGrain(vec2(uv.x * .22, uv.y * .09) + seed * 31.0) * .4;
  wall *= (skin == 3 ? 1.0 : mix(1.04, .90, smoothstep(.35, .85, grime))) * mix(.86, 1.0, smoothstep(0.0, 1.5, uv.y + (g > 0.0 ? 0.0 : 9.0)));

  if (open && !slate && hole.y < 500.0 && hole.x < 500.0 && skin < 2 || open && (family == 8 || family == 10) && !ground) {
    // Sill, lintel and surround.
    float lintel = barAt(p.y - hole.y - .13, .13, pixel.y, 99.0) * barAt(p.x, hole.x + .14, pixel.x, 99.0);
    float sill = barAt(p.y + hole.y + .07, .07, pixel.y, 99.0) * barAt(p.x, hole.x + .16, pixel.x, 99.0);
    float edge = family == 8 || family == 12 || family == 10 && vary > .6 ? barAt(p.x, hole.x + .16, pixel.x, 99.0) * barAt(p.y, hole.y + .02, pixel.y, 99.0) : 0.0;
    float strength = 1.0 - smoothstep(.10, .55, fine);
    float dressed = max(max(lintel * (family == 9 && vary < .5 ? .0 : 1.0), sill), edge) * strength * .9;
    wall = mix(wall, trim, dressed);
    if (skin == 0) bare *= 1.0 - dressed;
    wall *= 1.0 - .30 * barAt(p.y + hole.y + .21, .06, pixel.y, 99.0) * barAt(p.x, hole.x + .16, pixel.x, 99.0) * strength;
    // Rain runs off both ends of a sill and draws dark tongues down the wall.
    float below = -(p.y + hole.y + .14);
    if (below > 0.0 && role < 2) wall *= 1.0 - .24 * exp(-below * 1.5) * exp(-9.0 * abs(abs(p.x) - hole.x - .06)) * (.4 + tileGrain(vec2(uv.x * 14.0, uv.y * .6))) * strength;
  }
  if (leaf && open && !ground) {
    // Shutters folded back against the wall. A few are closed.
    float side = barAt(abs(p.x) - hole.x - hole.x * .5 - .03, hole.x * .5, pixel.x, 99.0) * barAt(p.y, hole.y, pixel.y, 99.0);
    vec3 paint = vary < .3 ? vec3(.20, .30, .24) : vary < .6 ? vec3(.36, .26, .19) : vary < .8 ? vec3(.30, .38, .44) : vec3(.58, .54, .46);
    paint *= .80 + .30 * step(.5, fract(p.y / .09)) * near + .10 * (1.0 - near);
    wall = mix(wall, paint, side * (1.0 - smoothstep(.2, .7, fine)));
    bare *= 1.0 - side;
  }
  if (street > .5) {
    // The band over the windows, where names go. Neighbouring bays belong to one shop, and each shop built its
    // own: the stone of the house with a sunk panel, painted boards in frames, small panes, or slats.
    float shopWide = 2.0 + step(.5, fract(seed * 7.0)), unit = floor((column + floor(seed * 31.0)) / shopWide);
    float make = roomHash(vec2(unit, floor(seed * 251.0) + 3.0)), y = uv.y - (g - .60);
    float band = barAt(y, .40, pixel.y, 99.0), detail = 1.0 - smoothstep(.02, .09, fine);
    vec3 paint = mix(frame * 1.25, trim * .82, step(.6, fract(make * 19.0))), face = paint;
    if (make < .34) face = wall * 1.04;
    if (make < .66) {
      float boards = make < .34 ? 1.0 : max(2.0, floor(bay / 1.15 + .5)), size = bay / boards;
      float x = (fract(uv.x / size) - .5) * size;
      vec2 room = vec2(size * .5 - .10 - abs(x), .29 - abs(y));
      float edge = min(room.x, room.y);
      face *= mix(1.0, edge > 0.0 ? .93 : 1.05, detail);
      face *= 1.0 - .42 * smoothstep(.018, .004, abs(edge)) * detail;
      lean += (room.x < room.y ? vec2(-sign(x), 0.0) : vec2(0.0, -sign(y))) * .9 * smoothstep(.030, .012, abs(edge - .018)) * detail * band;
    } else if (make < .84) {
      // Small panes that let light deep into the shop.
      vec2 small = vec2(bay / floor(bay / .34 + .5), .39), at = (fract(vec2(uv.x, y) / small) - .5) * small;
      float lead = 1.0 - barAt(at.x, small.x * .5 - .022, pixel.x, small.x) * barAt(at.y, small.y * .5 - .022, pixel.y, small.y);
      float tone = roomHash(floor(vec2(uv.x, y) / small) + unit);
      vec3 pane = mix(vec3(.21, .25, .26), vec3(.50, .44, .33), .25 + .45 * tone) * (.8 + .4 * smoothstep(-.4, .4, y));
      face = mix(pane, paint, lead);
    } else {
      float slat = fract(y / .075);
      face *= mix(.72, mix(1.12, .42, smoothstep(.35, .95, slat)), 1.0 - smoothstep(.02, .06, fine));
    }
    // Old paint fades and streaks.
    face *= .90 + .20 * tileGrain(vec2(uv.x * 5.0, uv.y * .8) + seed * 60.0);
    wall = mix(wall, face, band);
    if (make >= .34) bare *= 1.0 - band;
    wall *= 1.0 - .42 * smoothstep(.26, 0.0, .40 - y) * band;
    // Mouldings along the top and the bottom, lit from above and dark beneath.
    float ledge = barAt(abs(y) - .42, .035, pixel.y, 99.0);
    wall = mix(wall, mix(paint, trim, step(make, .34)) * (1.0 + .22 * sign(fract(abs(y) * 14.0) - .5) * detail), ledge);
    lean.y += ledge * .5 * detail;
    wall *= 1.0 - .40 * barAt(y - .33, .04, pixel.y, 99.0) - .35 * barAt(y + .50, .035, pixel.y, 99.0);
  } else if (!ground && !crown && family != 4 && family != 5 && skin < 2 && role == 0 && variant % 3 == 0) {
    // A thin course between the storeys.
    wall = mix(wall, trim, barAt(fract((uv.y - g) / storey + .5) * storey - storey * .5, .07, pixel.y, storey) * .5);
  }

  vec3 normal = n;
  float sunny = 1.0, openSky = 1.0, gloss = 0.0;
  vec3 colour = wall, glow = vec3(0.0), mirror = vec3(0.0);
  if (skin == 3) colour = mix(frame, base, .3);

  if (inside > .003) {
    // Into the opening.
    vec2 q = p + sight * deep;
    vec2 past = abs(q) - hole;
    vec2 stepAt = (sign(sight) * hole - p) / (sight + vec2(1e-5));
    bool side = stepAt.x < stepAt.y;
    float reveal = clamp(max(past.x / pixel.x, past.y / pixel.y) + .5, 0.0, 1.0) * (1.0 - smoothstep(deep * .8, deep * 2.5, fine));
    float t = clamp(min(stepAt.x, stepAt.y), 0.0, deep);

    // The back of the opening: glass in its frame, or a panel between two storeys.
    vec2 b = clamp(q, -hole, hole);
    float row = hole.y > 500.0 ? floor((uv.y + sight.y * deep - g) / storey) : level;
    float backX = hole.x > 500.0 ? uv.x + sight.x * deep : column;
    vec2 paneAt = b, half_ = hole;
    if (hole.y > 500.0) {
      paneAt.y = (fract((uv.y + sight.y * deep - g) / storey) - .5 - infill * .5) * storey;
      half_.y = storey * (1.0 - infill) * .5;
    }
    if (hole.x > 500.0) {
      float unit = width / max(1.0, floor(width / 1.55 + .5));
      backX = floor((uv.x + sight.x * deep) / unit);
      paneAt.x = (fract((uv.x + sight.x * deep) / unit) - .5) * unit;
      half_.x = unit * .5;
    }
    vec2 cell = vec2(hole.x > 500.0 ? backX : column, row);
    float id = roomHash(cell + floor(seed * 251.0));
    float edgeX = half_.x - abs(paneAt.x), edgeY = half_.y - abs(paneAt.y);
    float periodY = hole.y > 500.0 ? storey : 99.0;
    float panel = hole.y > 500.0 ? 1.0 - barAt(paneAt.y, half_.y, pixel.y, storey) : 0.0;
    float bead = family == 4 ? .03 : family == 8 || family == 9 ? .07 : .055;
    float sash = 1.0 - barAt(paneAt.x, half_.x - bead, pixel.x, hole.x > 500.0 ? half_.x * 2.0 : bay);
    sash = max(sash, 1.0 - barAt(paneAt.y, half_.y - bead, pixel.y, periodY));
    float thin = 1.0 - smoothstep(.10, .5, fine);
    if (ground) {
      if (street > .5 || lobby > .5) {
        sash = max(sash, barAt(paneAt.y - half_.y + .75, .035, pixel.y, 99.0) * thin);
        if (door > .5 || lobby > .5) sash = max(sash, max(barAt(abs(paneAt.x) - .95, .04, pixel.x, 99.0), barAt(paneAt.x, .035, pixel.x, 99.0) * step(paneAt.y, half_.y - .75)) * thin);
        else sash = max(sash, barAt(abs(paneAt.x) - half_.x * .34, .025, pixel.x, 99.0) * thin);
      } else if (door > .5) sash = max(sash, barAt(paneAt.x, .05, pixel.x, 99.0) * thin);
    } else if (family == 0 || role == 1) {
      sash = max(sash, barAt(paneAt.y, .035, pixel.y, 99.0) * thin);
      if (half_.x > .66) sash = max(sash, barAt(paneAt.x, .045, pixel.x, 99.0) * thin);
    } else if (family == 1) {
      sash = max(sash, barAt(abs(paneAt.x) - half_.x * .48, .05, pixel.x, 99.0) * thin);
      sash = max(sash, barAt(paneAt.y, .035, pixel.y, 99.0) * thin * step(half_.x * .48, abs(paneAt.x)));
    } else if (family == 2) {
      sash = max(sash, max(barAt(paneAt.x, .05, pixel.x, 99.0) * step(1.0, half_.x), barAt(paneAt.y, .035, pixel.y, 99.0)) * thin);
    } else if (family == 8 || family == 10) {
      sash = max(sash, barAt(paneAt.x, .05, pixel.x, 99.0) * thin);
      sash = max(sash, barAt(paneAt.y - half_.y * .45, .025, pixel.y, 99.0) * thin);
    } else if (family == 9) {
      vec2 small = vec2(half_.x * 2.0 / 3.0, half_.y);
      sash = max(sash, max(barAt((fract(paneAt.x / small.x) - .5) * small.x + small.x * .5 * sign(.5 - fract(paneAt.x / small.x)), .018, pixel.x, 99.0), barAt(paneAt.y, .035, pixel.y, 99.0)) * thin);
    } else if (family == 7) {
      sash = max(sash, barAt(paneAt.x - half_.x * .1, .04, pixel.x, 99.0) * thin);
    } else if (family == 12) {
      sash = max(sash, max(barAt(paneAt.x, .04, pixel.x, 99.0), barAt((fract(paneAt.y / 1.1) - .5) * 1.1, .03, pixel.y, 1.1)) * thin);
    } else if (family == 11) {
      sash = max(sash, barAt(paneAt.x, .04, pixel.x, 99.0) * thin);
    }

    // Behind the glass: a dark room with blinds or curtains, and close up a real one.
    vec3 room = vec3(.045, .050, .055) * (.7 + .9 * id) + vec3(.05, .038, .022) * step(.72, id);
    float shopLight = max(street, lobby);
    float close = (1.0 - smoothstep(55.0, 95.0, range)) * (1.0 - smoothstep(.05, .2, fine)) * u_detail;
    if (shopLight > .5) room = vec3(.13, .115, .09);
    if (close > 0.0 && family != 8 && (shopLight > .5 || id > .30)) {
      vec3 look = normalize(vec3(sight, 1.0));
      vec2 low = vec2(-bay * .5, -high * .5 - lift + .02), up = vec2(bay * .5, high * .5 - lift - .3);
      vec2 at = hole.x > 500.0 || hole.y > 500.0 ? vec2(clamp(paneAt.x, -bay * .5, bay * .5), paneAt.y) : b;
      vec3 seen = roomBehind(clamp(at, low + .01, up - .01), look, low, up, shopLight > .5 ? 6.5 : 4.2, id, shopLight);
      if (street > .5) {
        // What stands in the window: a low plinth with boxes, bottles or books, and here and there a dressed figure.
        vec2 show = b + sight * .55;
        float rise = show.y + hole.y - .34, sort_ = fract(id * 23.0), wide = sort_ < .4 ? .16 : sort_ < .7 ? .09 : .27;
        float item = show.x / wide, pick = roomHash(vec2(floor(item) + column * 9.0, id * 31.0)), across = abs(fract(item) - .5) * wide;
        float tall = pick < .30 ? 0.0 : (sort_ < .4 ? .10 + pick * .22 : sort_ < .7 ? .26 + .06 * pick : .10 + pick * .5);
        float half_width = sort_ > .4 && sort_ < .7 ? mix(.034, .012, smoothstep(tall * .55, tall * .75, rise)) : wide * .42;
        float there = step(rise, tall) * step(across, half_width);
        vec3 thing = mix(mix(vec3(.55, .48, .38), vec3(.22, .28, .30), step(.6, fract(pick * 11.0))), vec3(.45, .17, .12), step(.84, fract(pick * 17.0)));
        // Labels, caps and lids.
        float up_ = rise / max(tall, .01), bottle = step(.4, sort_) * step(sort_, .7);
        thing = mix(thing, vec3(.66, .62, .52), step(abs(up_ - .28), .14) * bottle + step(abs(up_ - .55), .16) * step(across, wide * .26) * (1.0 - bottle) * step(.4, fract(pick * 29.0)));
        thing = mix(thing, vec3(.10, .09, .08), step(.94, up_) * bottle + step(abs(up_ - .86), .012) * (1.0 - bottle));
        thing += .22 * smoothstep(half_width * .30, .0, abs(across - half_width * .45)) * bottle;
        thing *= (.65 + .35 * smoothstep(0.0, max(tall, .01), rise)) * (1.0 - .35 * smoothstep(half_width * .5, half_width, across));
        if (id > .62) {
          // Shoulders, waist and skirt or legs, on a stand.
          float slot = show.x / 1.15, who = roomHash(vec2(floor(slot), id * 9.0)), x = abs(fract(slot) - .5) * 1.15;
          float body = rise < .75 ? mix(.17, .13, rise / .75) : rise < 1.0 ? mix(.12, .20, (rise - .75) / .25) : rise < 1.17 ? .205 - .9 * (rise - 1.0) : rise < 1.24 ? .04 : .075 * sqrt(max(0.0, 1.0 - pow((rise - 1.34) / .11, 2.0)));
          float dressed = step(x, body) * step(.05, rise) * step(rise, 1.45) * step(.35, who);
          vec3 cloth = rise > 1.17 ? vec3(.62, .57, .50) : mix(mix(vec3(.18, .20, .26), vec3(.50, .44, .36), fract(who * 5.0)), vec3(.42, .16, .15), step(.8, fract(who * 13.0))) * (rise > .75 ? 1.1 : .8);
          thing = mix(thing, cloth * (1.0 - .45 * x / max(body, .02)), dressed);
          there = max(there * step(.5, fract(id * 41.0)), dressed);
        }
        float base_ = step(rise, 0.0);
        seen = mix(seen, mix(thing, vec3(.27, .25, .22) * (.8 + .2 * step(-.03, rise)), base_), max(there, base_) * step(door, .5) * step(.25, id * 1.9));
      }
      room = mix(room, pow(seen * 1.5, vec3(1.7)) * mix(.42, .62, shopLight), close);
    }
    if (shopLight < .5 && family != 4 || family == 4 && id > .75) {
      float drop = fract(id * 7.3);
      float blind = step(.42, fract(id * 13.0)) * smoothstep(-pixel.y, pixel.y, paneAt.y - half_.y * (1.0 - 1.7 * drop));
      float curtain = step(.55, fract(id * 29.0)) * smoothstep(half_.x * .55, half_.x * .62, abs(paneAt.x)) * (family == 3 || family == 5 ? 0.0 : 1.0);
      vec3 cloth = mix(vec3(.40, .38, .33), vec3(.30, .29, .27), fract(id * 3.0)) * (family == 4 || family == 5 ? .35 : .62);
      room = mix(room, cloth, max(blind, curtain) * .8);
    }
    vec3 back = pow(max(mix(frame, spandrel, panel * step(.01, infill)), 0.0), vec3(2.2));
    float glass = (1.0 - max(sash, panel)) * (role == 1 && ground && door > .5 ? 0.0 : 1.0);
    if (role == 1 && ground && door > .5) back = pow(mix(vec3(.42, .43, .42), base * .7, fract(id * 5.0)) * (.86 + .2 * step(.5, fract(p.y / .22)) * near), vec3(2.2));
    // Panels between storeys of a glass tower are glass too.
    float glossy = family == 4 ? max(glass, panel * .85) : glass;

    // The sun reaches in only as far as the edges let it.
    vec2 shadowSpot = b + shade * deep;
    vec2 softness = max(pixel, vec2(.03));
    float sunIn = clamp((hole.x - abs(shadowSpot.x)) / softness.x + .5, 0.0, 1.0) * clamp((hole.y - abs(shadowSpot.y)) / softness.y + .5, 0.0, 1.0);
    vec2 sideSpot = p + sight * t + shade * t;
    float sideSun = clamp((hole.x - abs(sideSpot.x)) / softness.x + .5, 0.0, 1.0) * clamp((hole.y - abs(sideSpot.y)) / softness.y + .5, 0.0, 1.0);
    // Where a pixel is wider than the hole is deep, use the share that is in shade.
    float blurred = smoothstep(deep * .7, deep * 2.0, fine);
    sideSun *= reach;
    sunIn = mix(sunIn, clamp(1.0 - deep * abs(shade.y) / min(hole.y, storey) * .5 - deep * abs(shade.x) / min(hole.x, bay) * .5, .15, 1.0), blurred) * reach;

    // Each pane hangs a little differently, so a tower never mirrors one smooth picture.
    vec2 tilt = (vec2(roomHash(cell + 5.0), roomHash(cell + 11.0)) - .5) * (family == 4 || family == 3 || family == 5 ? .022 : .05);
    tilt += (tileGrain(uv * .8 + seed * 9.0) - .5) * .012 * near;
    vec3 pane = normalize(n + along * tilt.x + vec3(0.0, 0.0, tilt.y));
    vec3 bounce = reflect(ray, pane);
    bounce = normalize(bounce + n * max(0.0, .03 - dot(bounce, n)));
    vec3 seenIn = mirrored(bounce, n, along, uv, top);
    float glance = pow(1.0 - clamp(dot(pane, -ray), 0.0, 1.0), 5.0);
    float strength = mix(coated, 1.0, glance * .92);
    vec3 backLit = back * (SUN_COLOUR * max(facing, 0.0) * sunIn + skyLight(n, .55 / (1.0 + deep * .5)));
    vec3 through = room * (skyLight(n, 1.0) * .9 + .30 + SUN_COLOUR * max(facing, 0.0) * sunIn * .22) * mix(vec3(1.0), tint, .7);
    if (shopLight > .5) through += room * 1.25;
    vec3 inGlass = through * (1.0 - strength) + seenIn * mix(tint, vec3(1.0), glance) * strength;
    inGlass += SUN_COLOUR * pow(max(dot(bounce, u_sun), 0.0), 900.0) * 7.0 * sunIn;
    vec3 seen = mix(backLit, inGlass, glossy);
    if (family == 4 && panel > .01) seen = mix(seen, backLit * .4 + seenIn * tint * strength * .85, panel);

    vec3 sideNormal = side ? -sign(sight.x) * along : vec3(0.0, 0.0, -sign(sight.y));
    vec3 cheek = pow(max(skin == 3 ? frame : wall, 0.0), vec3(2.2)) * .82 * (cheeky ? s_scan.tint : vec3(1.0));
    vec3 sideLit = cheek * (SUN_COLOUR * max(dot(sideNormal, u_sun), 0.0) * sideSun * step(0.0, facing) + skyLight(sideNormal, .62) * mix(1.0, .6, t / max(deep, .01)));
    seen = mix(seen, sideLit, reveal);

    if (rail && !ground && role == 0) {
      // Railings stand at the front edge, before everything else.
      float height = family == 7 ? 1.05 : .95, foot = p.y + hole.y;
      bool there = family == 7 || family == 10 || level == 1.0 || level == floors - 2.0 || vary > .7;
      if (there && foot < height + .1) {
        vec3 iron = vec3(.012, .013, .014) * (skyLight(n, 1.0) + SUN_COLOUR * max(facing, 0.0) * reach);
        float hand = barAt(foot - height, .035, pixel.y, 99.0);
        if (family == 7 && vary < .55) {
          // Glass balustrade.
          float sheet = step(foot, height);
          seen = mix(seen, seen * vec3(.62, .70, .70) + seenIn * (.10 + .8 * glance), sheet * .85);
          seen = mix(seen, vec3(.22) * (skyLight(n, 1.0) + SUN_COLOUR * max(facing, 0.0) * reach), hand);
        } else {
          float rods = barAt((fract(p.x / .12) - .5) * .12, .011, pixel.x, .12) * step(foot, height);
          float scroll = family == 7 ? 0.0 : barAt(abs(length(vec2((fract(p.x / .24) - .5) * .24, foot - height * .5)) - .10), .012, max(pixel.x, pixel.y), .24) * step(abs(foot - height * .5), .16);
          seen = mix(seen, iron, clamp(max(max(rods, scroll), max(hand, barAt(foot - .08, .02, pixel.y, 99.0))), 0.0, 1.0));
        }
      }
    }
    glow = seen;
    gloss = inside;
  }

  if (crown || role == 2) {
    colour = wall;
    // Old side walls keep the ghosts of repairs.
    if (role == 2) colour *= .86 + .22 * tileGrain(uv * vec2(.13, .21) + seed * 40.0);
  }
  if (skin == 3 && (crown || role == 2)) colour = mix(frame, base, .5) * .8;
  // Canyons between towers get less sky lower down.
  float canyon = mix(.66, 1.0, smoothstep(0.0, 30.0, uv.y + (g > 0.0 ? 0.0 : 30.0)));
  s_scan.clear *= bare;
  s_scan.slope = s_scan.slope * bare + lean;
  normal = scanTilt(n, along, vec3(0.0, 0.0, 1.0), s_scan, 1.0);
  vec3 lit = scanLight(pow(max(colour, 0.0), vec3(2.2)) * .82 * mix(vec3(1.0), s_scan.tint, bare), normal, n, s_scan, -ray, reach, canyon * 1.15);
  return mix(lit, glow * mix(canyon, 1.0, .5), gloss);
}
`
