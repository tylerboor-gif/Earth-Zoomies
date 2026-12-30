// What homes, garages, sheds, barns and churches are made of. Everything has its true size, and
// what stands out or lies deep on a real wall does so here too, by the angle of the eye and the sun.
// Eras: 0 European, 1 ranch, 2 colonial, 3 split level, 4 craftsman, 5 modern, 6 British, 7 Spanish.
export const homesShader = `
// Along the wall, up the wall, and out of it.
vec3 h_along, h_up;
// The way into the wall for the eye, and the way back to the sun, for each metre of depth.
vec2 h_into, h_toSun;
vec2 h_dx, h_dy;
vec2 h_slope;
float h_sun, h_open, h_near;
// Lamplight that a window gives off by itself.
vec3 h_lamp;
// The scanned material at this spot, for the light. Trim, glass and doors take it away again.
Scan h_skin;

void homeFrame(vec3 n, vec3 toEye, float range) {
  vec3 t = length(n.xy) > .05 ? vec3(normalize(vec2(-n.y, n.x)), 0.0) : vec3(1.0, 0.0, 0.0);
  h_dx = dFdx(v_st);
  h_dy = dFdy(v_st);
  // A wall may run either way round, so ask the picture itself which way is along.
  if (abs(n.z) < .02 && dot(dFdx(v_place), t) * h_dx.x + dot(dFdy(v_place), t) * h_dy.x < 0.0) t = -t;
  h_along = t;
  h_up = abs(n.z) < .02 ? vec3(0.0, 0.0, 1.0) : cross(n, vec3(-n.y, n.x, 0.0) / max(length(n.xy), .01));
  if (n.z > .995) h_up = vec3(0.0, 1.0, 0.0);
  vec3 ray = -toEye / range;
  h_into = vec2(dot(ray, h_along), dot(ray, h_up)) / max(-dot(ray, n), .16);
  h_toSun = clamp(vec2(dot(u_sun, h_along), dot(u_sun, h_up)) / max(dot(u_sun, n), .12), -3.5, 3.5);
  h_near = 1.0 - smoothstep(70.0, 200.0, range);
}

// A stripe that grows paler instead of wider once it is thinner than a pixel.
float stripe(float away, float half_, float aa) {
  float wide = max(half_, aa);
  return covered(away - wide, aa * .7) * half_ / wide;
}

// What a scanned material does to the paint. rich: how much of its own colours it keeps.
vec3 worn(int layer, vec2 uv, float depth, float rich) {
  h_skin = scanned(layer, uv, h_dx, h_dy);
  h_slope = h_skin.slope * depth;
  return pow(max(mix(vec3(dot(h_skin.tint, vec3(.3, .59, .11))), h_skin.tint, rich), .001), vec3(1.0 / 2.2));
}

// Something smooth covers the wall here.
void smoothed(float on) {
  h_slope *= 1.0 - on;
  h_skin.clear *= 1.0 - on;
}

float patchy(vec2 uv, float seed) { return .96 + .035 * tileGrain(uv * .55 + seed * 40.0) + .045 * tileGrain(uv * 2.3); }

vec3 brickwork(vec3 base, vec2 uv, float seed) {
  base = mix(vec3(dot(base, vec3(.3, .59, .11))), base, .80);
  vec3 wear = worn(SCAN_BRICK, uv + floor(seed * 3.0) * .7, 1.0, .55);
  // The joints are deeper than the bricks, and their mortar is no redder on a red wall.
  float joint = smoothstep(.42, .22, h_skin.height) * h_skin.clear;
  vec3 mortar = mix(vec3(.60, .57, .52), vec3(.70, .67, .61), fract(seed * 9.0));
  return mix(base * wear, mortar * mix(.8, 1.0, min(wear.g, 1.0)), joint * .7) * patchy(uv, seed);
}

// Boards that overlap. Each one keeps the top of the board below it in shade.
vec3 boards(vec3 base, vec2 uv, float show, float seed) {
  float row = uv.y / show, at = fract(row);
  float pixel = (abs(h_dx.y) + abs(h_dy.y)) * .6 + .0006;
  float clear = (1.0 - smoothstep(show * .10, show * .32, pixel));
  float shade = clamp(.013 * max(h_toSun.y, .35), .006, show * .45);
  float edge = (1.0 - at) * show;
  h_sun *= 1.0 - mix(shade / show * .8, 1.0 - smoothstep(shade - pixel, shade + pixel, edge), clear);
  base *= 1.0 - .30 * stripe(edge, .004, pixel) * clear;
  float id = surfaceNoise(vec2(floor(row), seed * 90.0));
  float joint = abs(fract(uv.x / 3.66 + id * 5.0) - .5) * 3.66;
  base *= 1.0 - .22 * stripe(joint, .0018, abs(h_dx.x) + abs(h_dy.x) + .0006) * h_near;
  h_slope.y += .07;
  return base * (1.0 + (id - .5) * .05 * clear) * patchy(uv, seed);
}

// Wide upright boards with a narrow one over each joint.
vec3 battens(vec3 base, vec2 uv, float seed) {
  float x = abs(fract(uv.x / .405) - .5) * .405;
  float pixel = (abs(h_dx.x) + abs(h_dy.x)) * .6 + .0006;
  float clear = 1.0 - smoothstep(.04, .16, pixel);
  float lit = fract(uv.x / .405) - .5;
  float shade = covered(abs(lit * .405 - h_toSun.x * -.010) - .022, pixel) * (1.0 - covered(x - .022, pixel));
  h_sun *= 1.0 - shade * clear;
  h_slope.x += sign(lit) * .5 * stripe(abs(x - .022), .003, pixel) * clear;
  return base * (1.0 - .12 * stripe(abs(x - .024), .003, pixel)) * patchy(uv, seed);
}

vec3 rendered(vec3 base, vec2 uv, float seed) {
  // Sprayed on homes, it has a finer grain than the scanned wall.
  h_dx *= 2.2;
  h_dy *= 2.2;
  vec3 wear = worn(SCAN_STUCCO, uv * 2.2 + seed * 5.0, .32, .3);
  h_dx /= 2.2;
  h_dy /= 2.2;
  h_skin.height = mix(.75, h_skin.height, .4);
  // Rain leaves long faint marks down a rendered wall.
  float rain = tileGrain(vec2(uv.x * 2.2 + seed * 60.0, uv.y * .22));
  return base * wear * (.98 + .03 * rain) * patchy(uv * .6, seed);
}

vec3 stonework(vec3 base, vec2 uv, float seed) {
  return base * worn(fract(seed * 13.0) < .6 ? SCAN_ASHLAR : SCAN_RUBBLE, uv + seed * 5.0, 1.0, .8) * patchy(uv, seed);
}

// Rows of tiles still show from the street, where single ones are too small to see.
float courses(vec2 uv, float show) {
  float pixel = (abs(h_dx.y) + abs(h_dy.y)) * .6 + .0006;
  return 1.0 - .34 * stripe((1.0 - fract(uv.y / show)) * show, .035, pixel) * (1.0 - h_skin.clear) * (1.0 - smoothstep(show * .3, show * .9, pixel));
}

// Asphalt shingles in tabs of all widths, as they are laid today.
vec3 shingles(vec3 base, vec2 uv, float seed) {
  vec3 wear = worn(SCAN_SHINGLES, uv + seed * 7.0, 1.0, 1.0);
  // Rain and algae run down it in long dark tongues, some roofs far more than others, and whole patches bleach.
  float age = fract(seed * 83.0);
  float runs = tileGrain(vec2(uv.x * 1.7, uv.y * .16) + seed * 50.0) * .6 + tileGrain(vec2(uv.x * 5.3, uv.y * .35) + seed * 90.0) * .4;
  float tongues = smoothstep(.55, .85, runs) * (.04 + .26 * age * age);
  float bleach = tileGrain(uv * vec2(.22, .30) + seed * 20.0);
  // From across the street the single tabs melt into courses and into patches of a few bundles each.
  float pixel = max(abs(h_dx.y) + abs(h_dy.y), .3 * (abs(h_dx.x) + abs(h_dy.x)));
  float course = floor(uv.y / .29), shift = surfaceNoise(vec2(course, seed * 31.0));
  float tab = surfaceNoise(vec2(floor(uv.x / .92 + shift * 7.0), course)) - .5;
  float far = (1.0 - smoothstep(.12, .34, pixel)) * (1.0 - h_skin.clear * .6);
  float line = stripe((1.0 - fract(uv.y / .29)) * .29, .022, pixel * .6 + .001);
  return base * wear * (.90 + .20 * bleach) * (1.0 + (tab * .26 + (shift - .5) * .10) * far) * (1.0 - .45 * line * far) * mix(vec3(1.0), vec3(.60, .61, .62), tongues);
}

// Barrel tiles: rows of rounded backs, each course over the next.
vec3 clayTiles(vec3 base, vec2 uv, float seed) {
  return base * worn(SCAN_CLAY, uv + seed * 7.0, 1.0, .35) * courses(uv, .36) * (.96 + .07 * tileGrain(uv * .7));
}

// Flat clay or concrete tiles and slates.
vec3 plainTiles(vec3 base, vec2 uv, float seed) {
  // The scan has stains that would show again and again across a street of roofs. Its joints are enough.
  vec3 wear = mix(vec3(1.0), clamp(worn(SCAN_SLATE, uv + seed * 7.0, 1.0, .25), .72, 1.22), .7);
  float row = floor(uv.y / .24), slip = surfaceNoise(vec2(row, seed * 31.0)), pixel = max(abs(h_dx.y) + abs(h_dy.y), .4 * (abs(h_dx.x) + abs(h_dy.x)));
  float one = surfaceNoise(vec2(floor(uv.x / .30 + slip), row)) - .5, far = 1.0 - smoothstep(.08, .28, pixel);
  return base * wear * courses(uv, .24) * (1.0 + one * .30 * far) * (.90 + .20 * tileGrain(uv * .45 + seed * 30.0));
}

vec3 seams(vec3 base, vec2 uv, float aa) {
  float at = (fract(uv.x / .42) - .5) * .42, clear = 1.0 - smoothstep(.05, .2, aa);
  h_slope.x += (stripe(abs(at - .012), .008, aa) - stripe(abs(at + .012), .008, aa)) * 1.4;
  h_sun *= 1.0 - covered(abs(at + h_toSun.x * .02) - .02, aa) * step(.012, abs(at)) * clear * .8;
  return base * (.93 + .12 * tileGrain(uv * vec2(1.3, .3)));
}

// The shade that a box standing out from the wall throws on it.
float shadeOf(vec2 p, vec2 half_, float out_, float aa) {
  vec2 reach = h_toSun * out_ * .5;
  return covered(distanceToBox(p + reach, half_ + abs(reach)), aa + .004);
}

// A flat piece that stands a little proud of the wall, with its shadow and its edges.
void raised(inout Look look, vec2 p, vec2 half_, float out_, vec3 colour, float aa) {
  float edge = distanceToBox(p, half_), on = covered(edge, aa);
  h_sun *= 1.0 - shadeOf(p, half_, out_, aa) * (1.0 - on);
  if (on < .004) return;
  smoothed(on);
  h_sun = mix(h_sun, 1.0, on);
  h_open = mix(h_open, 1.0, on);
  look.colour = mix(look.colour, colour * (1.0 - .35 * stripe(abs(edge + .003), .003, aa)), on);
}

// The bevel around a panel in a door, as a slope that catches the light on one side.
float bevel(vec2 p, vec2 half_, float wide, float aa) {
  vec2 d = abs(p) - half_;
  float edge = max(d.x, d.y), on = stripe(abs(edge), wide, aa);
  vec2 way = d.x > d.y ? vec2(sign(p.x), 0.0) : vec2(0.0, sign(p.y));
  h_slope += way * on * -.8;
  return on;
}

// What the eye meets behind the glass: blinds or curtains, and between them a room that is dark by day, with
// furniture in it and pictures on its walls. By a lamp it is warm around the lamp and nowhere else.
vec3 roomBehind(vec2 p, vec2 half_, float id, float aa) {
  vec2 near = p + h_into * .10;
  float kind_ = fract(id * 7.31), pull = fract(id * 23.7);
  float cloth = 0.0;
  vec3 fabric = mix(vec3(.84, .82, .77), vec3(.62, .57, .50), step(.62, fract(id * 3.7)));
  if (kind_ < .34) {
    float slat = fract(near.y / .05);
    cloth = step(half_.y * (1.0 - 2.0 * smoothstep(0.0, .9, pull * .8)), near.y);
    fabric *= mix(.80, .58 + .42 * slat, 1.0 - smoothstep(.01, .04, aa));
  } else if (kind_ < .90) {
    float side = half_.x * (.38 + .34 * pull), fold = near.x * 62.0 + sin(near.y * 2.0);
    cloth = max(smoothstep(-.012, .012, abs(near.x) - side), step(half_.y - .16, near.y) * step(.5, fract(id * 91.0)));
    fabric *= .74 + .26 * sin(fold) * (1.0 - smoothstep(.02, .06, aa));
  }
  // A box of a room, three and a half metres deep.
  vec2 wall = vec2(half_.x + .9, half_.y + (h_into.y > 0.0 ? .40 : 1.0));
  vec2 reach = (sign(h_into) * wall - p) / (sign(h_into) * max(abs(h_into), .001));
  float deep = min(3.5, min(reach.x, reach.y));
  vec2 hit = p + h_into * deep;
  vec3 room = reach.y <= deep + .001 ? (h_into.y > 0.0 ? vec3(.62, .61, .58) : vec3(.36, .27, .20)) : mix(vec3(.55, .52, .46), vec3(.42, .47, .48), step(.6, fract(id * 41.0)));
  if (deep > 3.49) {
    // A sofa or a cupboard stands against the far wall, with a picture over it.
    float left = (id - .5) * 1.6;
    float low = distanceToBox(hit - vec2(left, -.75), vec2(.95, .42)), art = distanceToBox(hit - vec2(left + .1, .42), vec2(.40, .28));
    room = mix(room, mix(vec3(.17, .20, .25), vec3(.30, .19, .12), step(.5, fract(id * 17.0))), covered(low, aa * 2.0 + .01));
    room = mix(room, vec3(.70, .68, .62), covered(art, aa * 2.0 + .01));
    room = mix(room, vec3(.22, .28, .30) + .25 * tileGrain(hit * 3.0 + id * 9.0), covered(art + .06, aa * 2.0 + .01));
  }
  // Daylight falls in a metre or so.
  float day = mix(.46, .07, smoothstep(.1, 2.6, deep));
  if (fract(id * 53.9) < .30) {
    vec2 lamp = hit - vec2(sign(id - .5) * -.7, .1);
    float glow = exp(-dot(lamp, lamp) * 1.3);
    h_lamp = vec3(1.0, .60, .27) * mix(room * (.05 + 1.5 * glow) + vec3(1.6) * exp(-dot(lamp, lamp) * 40.0) * step(3.49, deep), fabric * .16, cloth);
  }
  h_sun = mix(0.0, .45 * h_sun, cloth);
  h_open = mix(1.1, .62, cloth);
  // Under the frame at the top the glass lies in its shade.
  float shade = mix(.72, 1.0, smoothstep(0.0, .22, half_.y - p.y));
  // Seen through a pane, cloth is a good deal darker than the trim around it.
  return mix(room * day, fabric * shade * .62, cloth);
}

struct Window { vec2 half_; float units; vec2 upper; vec2 lower; float hung; float casing; float depth; vec3 trim; vec3 sash; };

void window(inout Look look, vec2 p, Window w, float id, float aa) {
  w.depth += .04;
  float edge = distanceToBox(p, w.half_);
  if (edge > .75) return;
  // The sill and the head stand out over the wall, and the casing goes round.
  if (w.casing > 0.0) {
    raised(look, p, w.half_ + w.casing, .042, w.trim, aa);
    // A cap over the head keeps the rain off, and throws the deepest shadow.
    raised(look, p - vec2(0.0, w.half_.y + w.casing + .02), vec2(w.half_.x + w.casing + .05, .03), .10, w.trim * 1.03, aa);
    raised(look, p + vec2(0.0, w.half_.y + .03), vec2(w.half_.x + w.casing + .055, .036), .11, w.trim * 1.02, aa);
  }
  float inside_ = covered(edge, aa);
  if (inside_ < .004) return;
  float sunBefore = h_sun, openBefore = h_open;
  vec2 q = p + h_into * w.depth;
  float at = distanceToBox(q, w.half_);
  float jamb = 1.0 - covered(at, aa);
  float lit = covered(distanceToBox(q + h_toSun * w.depth, w.half_), aa + .006);
  vec2 cell = q;
  vec2 one = w.half_;
  float post = 0.0;
  if (w.units > 1.5) {
    one.x = w.half_.x / w.units;
    cell.x = (fract((q.x + w.half_.x) / (one.x * 2.0)) - .5) * one.x * 2.0;
    post = stripe(abs(abs(cell.x) - one.x), .045, aa);
  }
  float within_ = distanceToBox(cell, one);
  bool top = cell.y > 0.0;
  float rim = stripe(abs(within_ + .022), .022, aa);
  if (w.hung > .5) rim = max(rim, stripe(abs(cell.y), .022, aa));
  vec2 cuts = w.hung > .5 && !top ? w.lower : w.upper;
  vec2 size = vec2(one.x * 2.0, w.hung > .5 ? one.y : one.y * 2.0) / cuts;
  vec2 to = abs(fract((cell + vec2(one.x, w.hung > .5 ? 0.0 : one.y)) / size + .5) - .5) * size;
  float bars = max(cuts.x > 1.5 ? stripe(to.x, .010, aa) : 0.0, cuts.y > 1.5 ? stripe(to.y, .010, aa) : 0.0);
  float wood = max(max(rim, post), bars);
  h_sun = lit;
  vec3 glass = roomBehind(q, w.half_, id, aa);
  float glassSun = h_sun, glassOpen = h_open;
  vec3 frame = w.sash * (1.0 - .30 * stripe(abs(within_ + .046), .004, aa));
  // The sides of the opening: the head is dark, the sill catches the sky.
  float head = step(w.half_.y, q.y), foot = step(q.y, -w.half_.y);
  vec3 side = w.trim * mix(.80, 1.0, foot);
  vec3 found = mix(mix(glass, frame, wood), side, jamb);
  h_sun = mix(sunBefore, mix(mix(glassSun, lit, wood), foot * lit * .8, jamb), inside_);
  h_open = mix(openBefore, mix(mix(glassOpen, .82, wood), mix(.62, .45, head), jamb), inside_);
  smoothed(inside_);
  look.colour = mix(look.colour, found, inside_);
  look.gloss = max(look.gloss * (1.0 - inside_), inside_ * (1.0 - jamb) * (1.0 - wood));
  h_lamp *= inside_ * (1.0 - jamb) * (1.0 - wood);
}

vec3 doorPaint(float seed, int era) {
  float hue = fract(seed * 37.0);
  if (era == 5) return hue < .5 ? vec3(.40, .26, .16) : hue < .8 ? vec3(.13, .14, .15) : vec3(.70, .45, .16);
  if (era == 4) return hue < .7 ? vec3(.42, .26, .15) : vec3(.20, .30, .27);
  return hue < .22 ? vec3(.45, .11, .09) : hue < .40 ? vec3(.12, .20, .31) : hue < .54 ? vec3(.14, .26, .19) : hue < .72 ? vec3(.40, .25, .15) : hue < .86 ? vec3(.84, .83, .79) : vec3(.27, .26, .26);
}

void frontDoor(inout Look look, vec2 uv, float width, float seed, int era, vec3 trim, float aa) {
  vec2 p = vec2(uv.x - width * .5, uv.y - 1.04);
  vec2 half_ = vec2(.46, 1.04);
  bool flanked = era == 2 && width > 2.2 || era == 5 && width > 2.2;
  vec2 whole = half_ + (flanked ? vec2(.40, 0.0) : vec2(0.0));
  raised(look, p - vec2(0.0, .055), whole + vec2(.115, .10), .03, trim, aa);
  if (era == 2 || era == 4) raised(look, p - vec2(0.0, 1.24), vec2(whole.x + .19, .05), .09, trim, aa);
  float depth = .09;
  float inside_ = covered(distanceToBox(p, whole), aa);
  if (inside_ < .004) return;
  vec2 q = p + h_into * depth;
  float lit = covered(distanceToBox(q + h_toSun * depth, whole), aa + .008);
  float jamb = 1.0 - covered(distanceToBox(q, whole), aa);
  vec3 paint = doorPaint(seed, era), colour = paint;
  float glass = 0.0;
  smoothed(inside_);
  vec2 rest = vec2(abs(q.x), q.y);
  if (era == 5) {
    glass = covered(distanceToBox(q - vec2(.26, .05), vec2(.07, .74)), aa);
    colour *= 1.0 - .22 * stripe(abs(fract(q.y / .21) - .5) * .21, .004, aa);
  } else if (era == 4) {
    vec2 pane = vec2(abs(q.x) - .165, q.y - .66);
    glass = covered(distanceToBox(vec2(abs(pane.x - .0) - .0, pane.y), vec2(.145, .20)), aa);
    colour *= 1.0 - .30 * bevel(rest - vec2(.165, -.30), vec2(.12, .56), .010, aa);
  } else if (era == 1 || era == 3) {
    glass = covered(distanceToBox(vec2(q.x, q.y - .70), vec2(.30, .13)), aa) * (1.0 - stripe(abs(abs(q.x) - .10), .010, aa));
    colour *= 1.0 - .30 * bevel(rest - vec2(.20, -.42), vec2(.135, .42), .010, aa);
    colour *= 1.0 - .30 * bevel(rest - vec2(.20, .30), vec2(.135, .17), .010, aa);
  } else {
    // Six panels.
    colour *= 1.0 - .30 * bevel(rest - vec2(.20, -.58), vec2(.135, .30), .010, aa);
    colour *= 1.0 - .30 * bevel(rest - vec2(.20, .16), vec2(.135, .32), .010, aa);
    colour *= 1.0 - .30 * bevel(rest - vec2(.20, .75), vec2(.135, .14), .010, aa);
  }
  smoothed(glass);
  if (flanked) {
    float post = stripe(abs(abs(q.x) - .485), .028, aa);
    float light = covered(distanceToBox(vec2(abs(q.x) - .69, q.y - .14), vec2(.13, .80)), aa);
    light *= 1.0 - stripe(abs(fract(q.y / .40) - .5) * .40, .010, aa) * float(era == 2);
    float beyond = smoothstep(.46, .47, abs(q.x));
    colour = mix(colour, trim, max(post, beyond));
    glass = mix(glass, light, beyond);
  }
  colour = mix(colour, vec3(.72, .62, .38), covered(length(q - vec2(.385, -.06)) - .032, aa));
  colour = mix(colour, vec3(.45, .43, .40), covered(q.y + 1.01, aa));
  colour = mix(colour, vec3(.24, .23, .22), glass);
  colour = mix(colour, trim * .8, jamb);
  look.colour = mix(look.colour, colour, inside_);
  h_sun = mix(h_sun, lit * (1.0 - glass) * (1.0 - jamb), inside_);
  h_open = mix(h_open, mix(.80, .55, jamb), inside_);
  look.gloss = max(look.gloss * (1.0 - inside_), glass * inside_ * (1.0 - jamb));
}

void garageDoor(inout Look look, vec2 uv, float width, float seed, int era, vec3 base, vec3 trim, float aa) {
  float span = min(width * .84, 4.9), tall = 2.13;
  vec2 half_ = vec2(span, tall) * .5;
  vec2 p = vec2(uv.x - width * .5, uv.y - half_.y);
  raised(look, p - vec2(0.0, .06), half_ + vec2(.11, .07), .025, trim, aa);
  float inside_ = covered(distanceToBox(p, half_), aa);
  if (inside_ < .004) return;
  float depth = .11;
  vec2 q = p + h_into * depth;
  float jamb = 1.0 - covered(distanceToBox(q, half_), aa);
  float lit = covered(distanceToBox(q + h_toSun * depth, half_), aa + .01);
  float pick_ = fract(seed * 5.0);
  vec3 paint = era == 5 ? mix(vec3(.18, .18, .19), vec3(.46, .31, .20), step(.6, pick_)) : era == 4 ? mix(vec3(.45, .32, .22), vec3(.80, .77, .70), step(.4, pick_)) : pick_ < .66 ? vec3(.87, .86, .82) : pick_ < .85 ? vec3(.74, .68, .58) : mix(base, vec3(.8), .25);
  smoothed(inside_);
  float glass = 0.0;
  // Four sections that hinge, each with its pressed panels.
  float section = tall / 4.0, y = q.y + half_.y, row = floor(y / section);
  float across = era == 5 ? 1.0 : era == 4 ? span > 3.6 ? 6.0 : 3.0 : pick_ < .45 ? (span > 3.6 ? 8.0 : 4.0) : (span > 3.6 ? 4.0 : 2.0);
  vec2 size = vec2(span / across, section);
  vec2 cell = vec2((fract((q.x + half_.x) / size.x) - .5) * size.x, y - (row + .5) * section);
  if (era == 4) {
    paint *= 1.0 - .16 * stripe(abs(fract(q.x / .13) - .5) * .13, .003, aa);
    float rail = max(stripe(abs(abs(cell.x) - size.x * .5), .055, aa), max(stripe(abs(q.y + half_.y - .06), .06, aa), stripe(abs(q.y - half_.y * .36), .06, aa)));
    paint *= 1.0 + .10 * rail;
  } else if (era != 5) {
    paint *= 1.0 - .20 * bevel(cell, size * .5 - vec2(.075, .085), .014, aa);
    bevel(cell, size * .5 - vec2(.12, .13), .010, aa);
  }
  paint *= 1.0 - .42 * stripe(section * .5 - abs(cell.y), .004, aa) * step(row, 3.5);
  h_slope.y += .35 * stripe(section * .5 - abs(cell.y), .010, aa) * sign(cell.y);
  bool lights = era == 5 ? pick_ < .6 : era == 4 || fract(seed * 17.0) > .35;
  if (lights && row > 2.5) {
    vec2 cut = size * .5 - vec2(.085, .10);
    glass = covered(distanceToBox(cell, cut), aa);
    if (era == 4) glass *= 1.0 - stripe(abs(cell.x), .010, aa);
    paint = mix(paint, vec3(.20, .20, .20), glass);
  }
  paint = mix(paint, vec3(.10), stripe(abs(q.y + half_.y), .018, aa));
  paint = mix(paint, trim * .8, jamb);
  look.colour = mix(look.colour, paint, inside_);
  h_sun = mix(h_sun, lit * (1.0 - glass) * (1.0 - jamb), inside_);
  h_open = mix(h_open, mix(.84 - .18 * smoothstep(half_.y - .5, half_.y, q.y), .5, jamb), inside_);
  look.gloss = glass * inside_ * (1.0 - jamb);
}

Look house(vec3 base, vec2 uv, int kind, int bits, float seed, float range, float aa) {
  Look look = Look(base, 0.0, 1.0);
  int flag = bits & 7, era = bits >> 5;
  float width = v_size.x, top = v_size.y;
  bool gable = uv.y > top + .02;
  bool american = era >= 1 && era <= 5;
  // Bricks and boards run on past the seam between two pieces of the same wall.
  vec2 lay = vec2(dot(v_place.xy, h_along.xy), uv.y);
  vec3 trim = era == 5 ? mix(vec3(.13, .13, .14), vec3(.90, .89, .86), step(.55, fract(seed * 41.0)))
    : era == 4 ? mix(vec3(.90, .87, .78), vec3(.36, .28, .22), step(.72, fract(seed * 41.0)))
    : kind == 1 ? mix(base * 1.12 + .06, vec3(.92, .91, .88), .82) : vec3(.90, .88, .83);
  if (flag == 4) {
    // The foundation: a few courses of brick, or parged block.
    if (kind == 2 || american && fract(seed * 67.0) < .35) look.colour = brickwork(kind == 2 ? base * .92 : vec3(.50, .33, .26), lay, seed);
    else look.colour = rendered(vec3(.56, .55, .52), lay, seed);
    look.colour *= .90;
    return look;
  }

  float storey = max(2.4, top / max(1.0, floor(top / 2.55 + .15)));
  float level = floor(uv.y / storey);
  float y = uv.y - level * storey;
  bool plain = flag == 3 || uv.y < 0.0 || gable || flag != 0 && level < .5;

  // Where the windows of this stretch of wall sit.
  float wallId = surfaceNoise(vec2(floor(v_facing.x * 9.0 + v_facing.y * 23.0), floor(width * 3.0)) + seed * 71.0);
  float room = era == 2 ? 2.5 : era == 1 ? 3.5 : era == 5 ? 3.9 : era == 4 ? 3.3 : era == 3 ? 3.2 : 2.9;
  float count = max(1.0, floor(width / room + .30));
  float wide = width / count, slot = floor(uv.x / wide);
  float id = surfaceNoise(vec2(slot + v_facing.x * 9.0, level) + seed * 71.0);
  vec2 p = vec2((fract(uv.x / wide) - .5) * wide, 0.0);
  Window w = Window(vec2(.46, .72), 1.0, vec2(1.0), vec2(1.0), 1.0, .09, .06, trim, vec3(.92, .91, .88));
  float head = 2.10;
  if (era == 1) {
    w.half_ = vec2(.48, .62);
    if (level < .5 && id > .70 && wide > 3.0) { w.half_ = vec2(1.15, .72); w.units = 3.0; w.hung = 0.0; }
    else if (id < .22) w.half_ = vec2(.80, .42), w.units = 2.0, w.hung = 0.0;
    else if (fract(seed * 53.0) < .5) w.upper = w.lower = vec2(1.0, 2.0);
    else w.upper = w.lower = vec2(3.0, 2.0);
  } else if (era == 2) {
    w.half_ = vec2(.46, .78);
    w.upper = w.lower = vec2(3.0, 2.0);
    w.casing = .10;
  } else if (era == 3) {
    w.half_ = vec2(.52, .68);
    if (id > .55 && wide > 2.7) w.half_.x = .98, w.units = 2.0;
    if (fract(seed * 53.0) < .4) w.upper = vec2(2.0, 2.0);
  } else if (era == 4) {
    w.half_ = vec2(.48, .76);
    if (id > .40 && wide > 2.8) w.half_.x = 1.02, w.units = 2.0;
    w.upper = vec2(3.0, 1.0);
    w.casing = .125;
  } else if (era == 5) {
    w.hung = 0.0;
    w.half_ = id > .5 && wide > 3.0 ? vec2(1.25, .86) : id > .25 ? vec2(.42, .86) : vec2(1.0, .34);
    w.units = w.half_.x > .9 ? 2.0 : 1.0;
    w.casing = .045;
    w.depth = .09;
    w.sash = vec3(.12, .12, .13);
    head = 2.28;
  } else if (era == 6) {
    w.hung = 0.0;
    w.half_ = vec2(id > .35 ? .86 : .50, .60);
    w.units = w.half_.x > .6 ? 2.0 : 1.0;
    w.upper = vec2(1.0, fract(seed * 53.0) < .5 ? 1.0 : 3.0);
    w.casing = .0;
    w.depth = .11;
  } else if (era == 7) {
    w.half_ = vec2(id > .55 && wide > 2.8 ? .92 : .56, .62);
    w.units = w.half_.x > .8 ? 2.0 : 1.0;
    w.hung = 0.0;
    w.casing = .0;
    w.depth = .13;
    w.sash = mix(vec3(.88, .86, .80), vec3(.30, .23, .18), step(.6, fract(seed * 53.0)));
  } else {
    // Continental casements open inwards, two leaves in a deep wall.
    w.hung = 0.0;
    w.half_ = vec2(.52, .70);
    w.units = 2.0;
    w.upper = vec2(1.0, fract(seed * 53.0) < .5 ? 1.0 : 3.0);
    w.casing = .0;
    w.depth = .16;
    w.sash = mix(vec3(.90, .89, .86), vec3(.42, .30, .20), step(.72, fract(seed * 29.0)));
  }
  // Terraces have tall sashes under a painted lintel.
  bool terrace = era == 6 && v_extra.y == 1;
  if (terrace) {
    w.half_ = vec2(.52, .86);
    w.units = w.hung = 1.0;
    w.upper = w.lower = vec2(2.0, 1.0);
    head = 2.25;
  }
  if (kind == 2 && w.casing > 0.0) w.casing = .055;
  if (kind == 2) w.depth = max(w.depth, .09);
  // The slanted sides of a bay window are little more than glass.
  w.half_.x = min(w.half_.x, wide * .5 - (width < 1.3 ? .15 : .30));
  p.y = y - head + w.half_.y;
  bool glazed = !plain && w.half_.x > .20 && (era == 2 ? id > .03 : id > .08) && !(wallId < .30 && flag == 0 && slot > .5 && count < 3.5 && era != 2);
  // No window where a storey does not fit under the eaves.
  if ((level + 1.0) * storey > top + .5) glazed = false;

  // Split levels often have brick below, and craftsman homes a skirt of stone.
  float skirt = era == 3 && fract(seed * 19.0) < .5 && top > 4.0 ? storey : era == 4 && fract(seed * 19.0) < .3 ? .86 : 0.0;
  if (kind == 2) {
    // A row of bricks on end carries the wall over each window, and another slopes away under it.
    vec2 over = p - vec2(0.0, w.half_.y + w.casing + .10), under = p + vec2(0.0, w.half_.y + w.casing + .045);
    bool soldier = glazed && abs(over.x) < w.half_.x + .10 && abs(over.y) < .10;
    bool rowlock = glazed && abs(under.x) < w.half_.x + .10 && abs(under.y) < .055;
    if (soldier || rowlock) {
      vec2 keep = h_dx;
      h_dx = h_dx.yx;
      h_dy = h_dy.yx;
      look.colour = brickwork(base, vec2(soldier ? over.y + .10 : under.y + .055, lay.x) - seed * 3.0, seed);
      h_slope = h_slope.yx;
      h_dx = keep;
      h_dy = h_dy.yx;
      if (rowlock) h_open = 1.0, h_slope.y += .5;
    } else look.colour = brickwork(base, lay, seed);
    if (glazed) h_sun *= 1.0 - shadeOf(under, vec2(w.half_.x + .10, .055), .035, aa) * step(under.y, -.055);
    if (terrace && glazed) {
      vec3 stone = vec3(.84, .81, .73);
      raised(look, p - vec2(0.0, w.half_.y + .12), vec2(w.half_.x + .14, .12), .04, stone, aa);
      raised(look, p + vec2(0.0, w.half_.y + .05), vec2(w.half_.x + .12, .05), .09, stone, aa);
    }
  } else if (kind == 3) {
    look.colour = rendered(base, lay, seed);
    if (era == 7 && glazed) raised(look, p, w.half_ + .13, .035, base * 1.04, aa);
    if (glazed && era != 7) raised(look, p + vec2(0.0, w.half_.y + .035), vec2(w.half_.x + .08, .035), .06, vec3(.66, .64, .60), aa);
  } else if (skirt > 0.0 && uv.y < skirt) {
    look.colour = era == 3 ? brickwork(vec3(.46, .36, .315), lay, seed) : stonework(vec3(.55, .51, .45), lay, seed);
  } else if (gable && era == 4) {
    look.colour = shingles(base * .92, lay, seed);
    h_slope *= .8;
  } else if (era == 5 && fract(seed * 19.0) < .55 || gable && fract(seed * 19.0) < .2) look.colour = battens(base, lay, seed);
  else look.colour = boards(base, lay, era == 5 || era == 4 && fract(seed * 19.0) < .5 ? .178 : era == 2 ? .114 : .127, seed);
  if (h_near > .01) {
    // Weather: earth splashed up by the rain, runs down from the eaves, and a green film on walls that never see the sun.
    float splash = smoothstep(.95, .0, uv.y + (tileGrain(lay * vec2(2.1, 3.0)) - .5) * .9);
    float runs = smoothstep(.48, .80, tileGrain(vec2(lay.x * 3.4, uv.y * .22 + seed * 30.0)) * .75 + tileGrain(vec2(lay.x * 11.0, uv.y * .5)) * .25);
    float film = smoothstep(.45, .75, tileGrain(lay * vec2(.5, .9) + seed * 50.0)) * smoothstep(.2, -.3, dot(v_facing.xy, u_sun.xy));
    look.colour *= mix(vec3(1.0), vec3(.70, .64, .54), splash * .30 * h_near);
    look.colour *= 1.0 - .035 * runs * h_near;
    look.colour *= mix(vec3(1.0), vec3(.80, .86, .70), film * .35 * h_near);
  }

  // A band around the house where one floor stands on the other.
  if (kind == 1 && !gable && top > storey * 1.6 && (era >= 3 || fract(seed * 151.0) < .4) && skirt < storey - .1) raised(look, vec2(0.0, uv.y - storey + .06), vec2(999.0, .11), .035, trim, aa);
  if (kind == 1 && skirt > 0.0) raised(look, vec2(0.0, uv.y - skirt), vec2(999.0, .06), .04, trim, aa);
  if (kind == 1 && !gable) {
    // Corner boards at the true corners only, and a frieze under the eaves.
    if ((bits & 8) == 0) raised(look, vec2(uv.x, 0.0), vec2(.10, 99.0), .02, trim, aa);
    if ((bits & 16) == 0) raised(look, vec2(width - uv.x, 0.0), vec2(.10, 99.0), .02, trim, aa);
    if (era != 0) raised(look, vec2(0.0, uv.y - top), vec2(999.0, era == 2 || era == 4 ? .24 : .15), .02, trim, aa);
  }
  if (gable) {
    // The eighth bit says that another roof covers the middle of this one.
    if (width < 5.0 || (bits & 8) != 0) return look;
    vec2 vent = vec2(uv.x - width * .5, uv.y - top - max(.55, width * .085));
    if (american && era != 5) {
      if (era == 2) {
        // A half-round vent.
        float ring = max(length(vent + vec2(0.0, .25)) - .42, -vent.y - .25);
        look.colour = mix(look.colour, trim, covered(ring - .08, aa));
        look.colour = mix(look.colour, trim * (.35 + .5 * fract(vent.y / .07)), covered(ring, aa));
      } else {
        raised(look, vent, vec2(.33, .42), .025, trim, aa);
        float slats = covered(distanceToBox(vent, vec2(.25, .34)), aa);
        look.colour = mix(look.colour, trim * mix(.60, .34 + .56 * fract(vent.y / .07), 1.0 - smoothstep(.02, .06, aa)), slats);
        h_sun *= 1.0 - .6 * slats;
      }
    } else if (width > 6.0) {
      w.half_ = vec2(.45, .52);
      w.units = 1.0;
      window(look, vent - vec2(0.0, .15), w, id, aa);
    }
    return look;
  }
  if (flag == 2 && level < .5) {
    garageDoor(look, uv, width, seed, era, base, trim, aa);
    return look;
  }
  if (flag == 1 && level < .5) {
    frontDoor(look, uv, width, seed, era, trim, aa);
    return look;
  }
  if (!glazed) return look;
  float dressed = fract(seed * 23.0);
  bool shutters = (era == 2 && dressed > .25 || era == 1 && dressed > .55 || era == 0 && dressed > .6) && w.units < 2.5 && w.half_.x < .6 && wide > w.half_.x * 4.0 + .2;
  if (shutters) {
    float leaf = w.half_.x * .5;
    vec2 at = vec2(abs(p.x) - w.half_.x - w.casing - leaf - .015, p.y);
    float hue = fract(seed * 3.0);
    vec3 paint = hue < .4 ? vec3(.10, .11, .11) : hue < .6 ? vec3(.12, .20, .16) : hue < .85 ? vec3(.15, .19, .25) : vec3(.27, .13, .115);
    raised(look, at, vec2(leaf, w.half_.y + .04), .03, paint, aa);
    float slats = covered(distanceToBox(vec2(at.x, abs(at.y) - w.half_.y * .5), vec2(leaf - .045, w.half_.y * .5 - .05)), aa);
    float slat = fract(at.y / .042), clear = 1.0 - smoothstep(.008, .025, aa);
    h_slope.y += slats * .55 * clear;
    look.colour *= 1.0 - slats * mix(.18, .50 * smoothstep(.55, 1.0, slat), clear);
  }
  window(look, p, w, fract(id * 13.0 + slot * .37 + level * .61), aa);
  return look;
}

Look barn(vec3 base, vec2 uv, int flag, float seed, float range, float aa) {
  float show = .24, x = fract(uv.x / show), pixel = (abs(h_dx.x) + abs(h_dy.x)) * .6 + .0006;
  float clear = 1.0 - smoothstep(show * .2, show * .7, pixel);
  Look look = Look(base * mix(vec3(1.0), worn(SCAN_BOARDS, uv + vec2(0.0, seed * 5.0), 1.0, .3), .8), 0.0, 1.0);
  // Up close the scan has its own joints.
  clear *= 1.0 - h_skin.clear;
  look.colour *= 1.0 + (surfaceNoise(vec2(floor(uv.x / show), seed * 40.0)) - .5) * .26 * clear;
  float gap = min(x, 1.0 - x) * show;
  look.colour *= 1.0 - .55 * stripe(gap, .006, pixel) * (1.0 - h_skin.clear);
  h_slope.x += (x < .5 ? -.5 : .5) * stripe(gap, .012, pixel) * (1.0 - h_skin.clear);
  // Weather runs down the boards.
  look.colour *= .84 + .24 * tileGrain(vec2(uv.x * 9.0, uv.y * .7)) * tileGrain(vec2(uv.x * 31.0, uv.y * 1.9)) + .06;
  if (flag == 4) look.colour = stonework(vec3(.56, .53, .48), uv, seed);
  if (flag != 1) return look;
  float span = min(3.6, v_size.x * .55), tall = min(3.5, v_size.y * .85);
  vec2 door = vec2(uv.x - v_size.x * .5, uv.y - tall * .5);
  vec2 half_ = vec2(span, tall) * .5;
  vec3 trim = vec3(.86, .84, .79);
  vec3 face = look.colour * .84;
  raised(look, door, half_, .05, face, aa);
  raised(look, door - vec2(0.0, half_.y + .08), vec2(half_.x * 1.5, .05), .07, vec3(.30), aa);
  float on = covered(distanceToBox(door, half_), aa);
  if (on < .004) return look;
  vec2 leaf = vec2(abs(door.x) - half_.x * .5, door.y);
  vec2 leafHalf = vec2(half_.x * .5 - .03, half_.y);
  float rim = stripe(abs(distanceToBox(leaf, leafHalf) + .06), .06, aa);
  float middle = stripe(abs(door.y), .06, aa);
  vec2 part = vec2(leaf.x, abs(door.y) - half_.y * .5);
  vec2 way = normalize(vec2(leafHalf.x, half_.y * .5));
  float brace = stripe(abs(part.x * way.y - part.y * way.x), .055, aa);
  look.colour = mix(look.colour, trim, max(max(rim, middle), brace) * on);
  look.colour *= 1.0 - .6 * stripe(abs(door.x), .015, aa) * on;
  return look;
}

// Churches: stone, brick or white boards, with tall arched windows and a round one in the gable.
Look chapel(vec3 base, vec2 uv, int flag, float seed, float aa) {
  Look look = Look(base, 0.0, 1.0);
  float width = v_size.x, top = v_size.y;
  vec2 lay = vec2(dot(v_place.xy, h_along.xy), uv.y);
  bool bricks = base.r - base.b > .16, wood = !bricks && min(base.r, base.b) > .74;
  look.colour = bricks ? brickwork(base, lay, seed) : wood ? boards(base, lay, .127, seed) : stonework(base, lay, seed);
  vec3 trim = wood || bricks ? vec3(.91, .90, .86) : base * 1.14;
  if (uv.y < .55 && !wood) raised(look, vec2(0.0, uv.y), vec2(999.0, .5), .05, trim * .82, aa);
  if (wood) {
    raised(look, vec2(min(uv.x, width - uv.x), 0.0), vec2(.14, 99.0), .02, trim, aa);
  }
  if (top > 26.0 && uv.y > 12.0 && uv.y < top - 1.5) {
    // The towers of a great church are open to the wind and the bells: rows of tall slits, one above the other.
    float slits = max(2.0, floor(width / 2.3)), step_ = width / slits, tier = 6.4;
    vec2 q = vec2((fract(uv.x / step_) - .5) * step_, (fract((uv.y - 12.0) / tier) - .5) * tier);
    float reach = 2.15, open = length(vec2(q.x, max(abs(q.y) - reach, 0.0))) - .36;
    float fade = 1.0 - smoothstep(.5, 1.6, aa);
    look.colour = mix(look.colour * mix(.86, 1.0, fade), base * 1.12, covered(open - .16, aa) * fade);
    look.colour = mix(look.colour, vec3(.035, .032, .03), covered(open, aa) * fade * .9);
    look.colour *= 1.0 - .35 * covered(abs(q.y - tier * .5) - .1, aa) * fade - .35 * covered(abs(q.y + tier * .5) - .1, aa) * fade;
    return look;
  }
  vec2 p;
  float radius, body;
  if (uv.y > top + .02) {
    if (width < 6.0) return look;
    p = vec2(uv.x - width * .5, uv.y - top - width * .14);
    radius = min(1.1, width * .085);
    body = 0.0;
  } else {
    if (flag == 1 && abs(uv.x - width * .5) < 2.0) {
      // Double doors under an arch.
      p = vec2(uv.x - width * .5, uv.y - 2.3);
      float edge = max(p.y > 0.0 ? length(p) - 1.0 : abs(p.x) - 1.0, -p.y - 2.3);
      look.colour = mix(look.colour, trim, covered(edge - .22, aa));
      float on = covered(edge, aa);
      vec3 paint = wood ? vec3(.86, .85, .81) : vec3(.36, .20, .13);
      paint *= 1.0 - .5 * stripe(abs(p.x), .010, aa) - .25 * stripe(abs(fract(p.x / .17) - .5) * .17, .005, aa);
      look.colour = mix(look.colour, paint, on);
      smoothed(on);
      h_sun *= 1.0 - on * (1.0 - covered(length(max(vec2(abs(p.x + h_toSun.x * .25), p.y + h_toSun.y * .25), vec2(0.0))) - 1.0, .02));
      return look;
    }
    float count = max(1.0, floor(width / 3.4)), wide = width / count;
    radius = .48;
    float tall = clamp(top * .52, 1.2, 5.0);
    p = vec2((fract(uv.x / wide) - .5) * wide, uv.y - max(1.1, top * .20) - tall + radius);
    if (wide < 1.9 || top < 2.4) return look;
    body = tall - radius;
  }
  float edge = p.y > 0.0 || body == 0.0 ? length(p) - radius : max(abs(p.x) - radius, -p.y - body);
  float round_ = covered(edge - .14, aa), on = covered(edge, aa);
  if (round_ < .004) return look;
  smoothed(round_);
  look.colour = mix(look.colour, trim, round_);
  if (on < .004) return look;
  float depth = wood ? .10 : .24;
  vec2 q = p + h_into * depth;
  float deep = q.y > 0.0 || body == 0.0 ? length(q) - radius : max(abs(q.x) - radius, -q.y - body);
  float jamb = 1.0 - covered(deep, aa);
  vec2 s = q + h_toSun * depth;
  float lit = covered(s.y > 0.0 || body == 0.0 ? length(s) - radius : max(abs(s.x) - radius, -s.y - body), aa + .01);
  // Small panes in lead, each with a colour of its own that only shows as a tint from outside.
  vec2 pane = q / vec2(.19, .26);
  float lead = max(stripe(abs(fract(pane.x + .5) - .5) * .19, .009, aa), stripe(abs(fract(pane.y) - .5) * .26, .009, aa));
  float hue = surfaceNoise(floor(pane + vec2(.5, 0.0)) + seed * 31.0);
  vec3 stain = mix(vec3(.17, .18, .22), hue < .3 ? vec3(.32, .14, .13) : hue < .6 ? vec3(.13, .19, .34) : vec3(.34, .28, .14), wood ? .15 : .55);
  vec3 found = mix(mix(stain, wood ? trim : vec3(.13), lead), trim * .74, jamb);
  look.colour = mix(look.colour, found, on);
  h_sun = mix(h_sun, lit * mix(.5, .8, lead), on);
  h_open = mix(h_open, mix(.9, .5, jamb), on);
  look.gloss = on * (1.0 - jamb) * (1.0 - lead);
  return look;
}

// Trim, chimneys and pipes: the small pieces that homes-roof.js builds.
vec3 fitting(vec3 base, vec2 uv, int flag, float seed) {
  base = mix(vec3(dot(base, vec3(.3, .59, .11))), base, .74);
  if (flag == 6) return brickwork(base, uv, seed);
  if (flag == 7) return stonework(base, uv, seed);
  if (flag == 8) return base * worn(SCAN_LITTER, uv, 1.0, .35) * .72;
  return base;
}

// The painted boards under an eave, seen from below.
vec3 soffit(vec2 uv, float seed, float aa) {
  h_slope = vec2(0.0);
  h_open = .8;
  return vec3(.86, .85, .81) * (1.0 - .30 * stripe(abs(fract(uv.y / .12) - .5) * .12, .004, aa));
}

// Trees and roofs across the street, as a window shows them.
float skyline(vec3 bounce) {
  float way = atan(bounce.y, bounce.x) * 7.0;
  // Trees on the other side of the street stand high in the glass, with a ragged top.
  return .02 + .34 * tileGrain(vec2(way * .55, 3.0)) + .13 * tileGrain(vec2(way * 2.3, 9.0)) + .05 * tileGrain(vec2(way * 9.0, bounce.z * 60.0));
}
`
