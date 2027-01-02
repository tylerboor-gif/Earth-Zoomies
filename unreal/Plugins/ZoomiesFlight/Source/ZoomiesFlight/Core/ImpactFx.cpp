#include "ImpactFx.h"

namespace zoomies {

namespace {
constexpr double kPi = 3.141592653589793;
constexpr double kCorner[4][2] = {{-1, -1}, {1, -1}, {1, 1}, {-1, 1}};
}

void ImpactFx::frame(Vec at, Vec out) {
  // Everything keeps its place in the world, so the frame may move at any time.
  origin_ = at;
  up_ = unit(out, up_);
  x_ = unit(flatten(x_, up_), anySideways(up_));
  stonesMoved_ = true;
}

void ImpactFx::puff(Vec at, Vec velocity, double size, double grow, double life, double alpha, double earth) {
  Puff& p = puffs_[static_cast<size_t>(nextPuff_)];
  nextPuff_ = (nextPuff_ + 1) % kPuffs;
  p = {at, velocity, 0, life, size, grow, alpha, earth, chance()};
}

// Smooth noise in space, from -1 to 1.
static double clodNoise(Vec p) {
  const Vec i{std::floor(p.x), std::floor(p.y), std::floor(p.z)}, f = p - i;
  const auto at = [&](double x, double y, double z) {
    const auto whole = [](double v) { return static_cast<std::uint32_t>(static_cast<std::int32_t>(v)); };
    std::uint32_t h = whole(i.x + x) * 73856093u ^ whole(i.y + y) * 19349663u ^ whole(i.z + z) * 83492791u;
    h = (h ^ h >> 15) * 2246822519u;
    h = (h ^ h >> 13) * 3266489917u;
    return static_cast<double>(h ^ h >> 16) / 2147483647.5 - 1;
  };
  const auto soft = [](double t) { return t * t * (3 - 2 * t); };
  const double u = soft(f.x), v = soft(f.y), w = soft(f.z);
  const auto row = [&](double y, double z) { return lerp(at(0, y, z), at(1, y, z), u); };
  return lerp(lerp(row(0, 0), row(1, 0), v), lerp(row(0, 1), row(1, 1), v), w);
}

// Where a spot on the side of a cube ends up, as a share of the stone's own size.
Vec ImpactFx::shaped(const Stone& b, Vec pick) {
  const Vec own{b.seed * 91, b.seed * 57 + 7, b.seed * 173};
  const int kind = static_cast<int>(b.seed * 997) % 4;
  if ((b.soil || b.rock) && b.rise > 0) {  // torn turf: no edge straight, level where the grass is, hanging roots and crumbs below
    const double wide = std::max(std::fabs(pick.x), std::fabs(pick.y)), far = std::hypot(pick.x, pick.y);
    const Vec way = far > 0 ? Vec{pick.x / far, pick.y / far, 0} : Vec{};
    const double low = (1 - pick.z) / 2;
    double reach = lerp(far, wide, 0.45) * (0.9 + 0.34 * clodNoise(way * 1.5 + own) + 0.16 * clodNoise(way * 3.7 + own));
    reach *= 1 - low * (0.38 + 0.25 * clodNoise(way * 2.3 + own + Vec{0, 0, 5}));
    const double hang = 0.95 + 0.6 * clodNoise(pick * 1.6 + own);
    const double z = pick.z > 0 ? pick.z * (0.85 + 0.22 * clodNoise(pick * 1.9 + own) - 0.4 * std::pow(wide, 4)) : pick.z * hang;
    return {way.x * reach, way.y * reach, z};
  }
  if (b.soil || b.rock) {  // a clod: round at heart, corners pushed in and out, broken through on one side
    const Vec way = unit(pick, {0, 0, 1});
    double far = lerp(length(pick), 1.15, 0.7) * (0.82 + 0.33 * clodNoise(way * 1.4 + own) + 0.2 * clodNoise(way * 3.3 + own));
    const Vec broken = unit({std::sin(b.seed * 400), std::cos(b.seed * 400), kind == 1 ? 0.2 : -0.7}, {0, 0, 1});
    const double over = dot(way, broken) * far;
    Vec p = way * far;
    if (over > 0.42) p -= broken * ((over - 0.42) * 0.85);
    if (b.turf) p.z = std::min(p.z, 0.42 + 0.1 * clodNoise(pick * 2.1 + own));  // here it was the lawn
    if (kind == 1) p.z *= 0.5;
    if (kind == 2) { p.x *= 1.3; p.y *= 0.72; }
    if (kind == 3) p.x *= 1 - 0.45 * ramp(p.y, -0.6, 0.9);
    return p;
  }
  if (b.sheet) {  // as it was cut, but torn at the edges, and bent
    const Vec rim{pick.x, pick.y, 0};
    const double bite = 1 - 0.16 * (1 + clodNoise(rim * 1.7 + own));
    return {pick.x * bite, pick.y * (1 - 0.12 * (1 + clodNoise(rim * 2.3 + own))), pick.z + (1 + 4 * b.seed) * (pick.x * pick.x - 0.4) * (kind == 0 ? -1 : 1)};
  }
  if (b.wood) {  // straight, and splintered at both ends
    const double end = std::fabs(pick.x) > 0.99 ? 1 - std::min(0.3, 1.4 * b.size.y / b.size.x) * (1 + clodNoise(Vec{pick.x, pick.y * 1.4, 0} + own)) : 1;
    return {pick.x * end, pick.y, pick.z};
  }
  // Paving breaks flat: eight corners, and what lies between them is straight.
  const auto cornerAt = [&](double px, double py, double pz) {
    const auto chip = [&](int which) {
      const double wave = std::sin((b.seed * 191 + which * 17.3 + px * 3.1 + py * 7.7 + pz * 13.3) * 5.3) * 437.5;
      return wave - std::floor(wave);
    };
    Vec by{px, py, pz};
    if (b.rise > 0) {  // the outline of a slab is broken, its thickness is not
      const double cut = 0.72 + 0.28 * std::fabs(std::sin((b.seed * 91 + px * 3.1 + py * 7.7) * 5.3));
      by.x *= cut;
      by.y *= cut;
      return by;
    }
    by = {px * (0.62 + 0.38 * chip(0)), py * (0.62 + 0.38 * chip(1)), pz * (0.62 + 0.38 * chip(2))};
    if (kind == 0 && pz > 0) { by.y = py * 0.09 + 0.4 * (b.seed > 0.5 ? 1 : -1); by.z = 0.75 + 0.2 * px; }  // a wedge, its edge to one side
    if (kind == 1 && px > 0) by = {1.4, py * 0.13, pz * 0.15 - 0.3};  // a shard
    if (kind == 2) by.z *= 0.42;
    if (kind == 3 && px * py > 0 && pz > 0) by.z *= 0.35;  // a lump with two corners knocked off
    return by;
  };
  const double u = (pick.x + 1) / 2, v = (pick.y + 1) / 2, w = (pick.z + 1) / 2;
  const auto row = [&](double y, double z) { return cornerAt(-1, y, z) * (1 - u) + cornerAt(1, y, z) * u; };
  Vec p = (row(-1, -1) * (1 - v) + row(1, -1) * v) * (1 - w) + (row(-1, 1) * (1 - v) + row(1, 1) * v) * w;
  // Small bites out of its outline.
  const double rim = std::max(std::fabs(pick.x), std::fabs(pick.y));
  if (rim > 0.99) {
    const double bite = 1 - 0.07 * (1 + clodNoise(Vec{pick.x, pick.y, 0} * 3.3 + own));
    p.x *= bite;
    p.y *= bite;
  }
  return p;
}

// Works out the form of a stone once, when it breaks off. Later it only moves and turns.
void ImpactFx::form(size_t index) {
  const Stone& b = stones_[index];
  const size_t first = index * kStoneCorners;
  // Corners of different sides at the same spot of the cube, found once.
  static const std::vector<Vec> cube = [] {
    std::vector<Vec> out;
    for (int side = 0; side < 6; ++side) for (int j = 0; j <= kCuts; ++j) for (int i = 0; i <= kCuts; ++i) {
      const int k = side / 2;
      const double sign = side % 2 ? -1 : 1;
      double pick[3];
      pick[k] = sign;
      pick[(k + 1) % 3] = (2.0 * i / kCuts - 1) * sign;
      pick[(k + 2) % 3] = 2.0 * j / kCuts - 1;
      out.push_back({pick[0], pick[1], pick[2]});
    }
    return out;
  }();
  static const std::vector<int> twin = [] {  // the first corner at the same spot
    std::vector<int> out;
    for (size_t i = 0; i < cube.size(); ++i) {
      size_t j = 0;
      while (length(cube[i] - cube[j]) > 1e-6) ++j;
      out.push_back(static_cast<int>(j));
    }
    return out;
  }();
  for (size_t i = 0; i < cube.size(); ++i) {
    const size_t same = static_cast<size_t>(twin[i]);
    const Vec p = same < i ? Vec{} : shaped(b, cube[i]);
    shape_[first + i] = same < i ? shape_[first + same] : Vec{p.x * b.size.x, p.y * b.size.y, p.z * b.size.z};
    turned_[first + i] = {};
  }
  const std::vector<int>& three = oneStone();
  for (size_t t = 0; t < three.size(); t += 3) {
    const size_t a = first + static_cast<size_t>(three[t]), c = first + static_cast<size_t>(three[t + 1]), d = first + static_cast<size_t>(three[t + 2]);
    const Vec way = cross(shape_[d] - shape_[a], shape_[c] - shape_[a]);
    for (const size_t one : {a, c, d}) turned_[one] += way;
  }
  // Paving has sharp edges and even sides, rock sharp edges and uneven sides. Soil is soft all round, but for the rim of its grass.
  Vec sum[2][kStoneCorners];  // [1]: the top of soil, by spot; paving: by side
  const auto shared = [&](int i) -> Vec& { const int side = i / kSideCorners; return b.rock ? sum[0][i] : b.soil ? sum[side == 4][twin[static_cast<size_t>(i)]] : sum[0][side]; };
  for (int i = 0; i < kStoneCorners; ++i) shared(i) += turned_[first + static_cast<size_t>(i)];
  for (int i = 0; i < kStoneCorners; ++i) turned_[first + static_cast<size_t>(i)] = unit(shared(i), cube[static_cast<size_t>(i)]);
}

ImpactFx::Stone& ImpactFx::fresh(size_t& index, Vec tint) {
  index = static_cast<size_t>(nextStone_);
  nextStone_ = (nextStone_ + 1) % kStones;
  Stone& b = stones_[index];
  b = Stone{};
  b.tint = tint;
  b.seed = chance();
  b.out = b.up = up_;
  return b;
}

// Where does it come down? Beside a ridge or an eave that is not where he stands.
void ImpactFx::aim(Stone& b, Vec from, const Ground& ground) const {
  b.floor = from;
  if (!ground) return;
  const double lift = dot(b.velocity, up_);
  const Vec level = b.velocity - up_ * lift;
  double time = 2 * lift / 9.81;
  for (int again = 0; again < 2; ++again) {
    Vec spot, facing;
    if (!ground(b.at + level * time + up_ * 1.5, 32, spot, facing)) { b.lands = 1e9; return; }
    b.floor = spot;
    b.out = facing;
    const double was = time;
    time = (lift + std::sqrt(std::max(0.0, lift * lift + 2 * 9.81 * dot(b.at - spot, up_)))) / 9.81;
    if (std::fabs(time - was) < 0.05) break;
  }
  b.lands = time * 0.85;
}

// A roof: its skin comes off in small pieces, and what carries it splinters. Nothing is thicker than a hand.
void ImpactFx::tear(Vec at, double s, bool deck, Vec tint, const Ground& ground) {
  const double big = lerp(0.7, 1.2, s);
  const int skins = static_cast<int>(lerp(30, 66, s)), sticks = deck ? 0 : static_cast<int>(lerp(8, 18, s));
  for (int i = 0; i < skins + sticks; ++i) {
    const bool wood = i >= skins;
    const Vec way = round(between(0, 2 * kPi));
    Vec spot = at + way * ((wood ? between(0.45, 1.0) : between(0.6, 2.1)) * big), facing = up_;
    if (ground && !ground(spot + up_ * 1.0, 3.5, spot, facing)) continue;
    size_t index;
    Stone& b = fresh(index, tint);
    b.wood = wood;
    b.sheet = !wood;
    b.size = wood ? Vec{between(0.2, 0.5), between(0.02, 0.045), between(0.01, 0.02)} : Vec{between(0.08, 0.2), between(0.07, 0.15), between(0.004, 0.008)};
    b.rise = wood ? between(0.2, 0.9) : between(0.04, 0.6);
    b.out = facing;
    b.floor = spot + facing * 0.02;
    b.long_ = unit(flatten(way, facing), anySideways(facing));
    b.flat = turn(cross(facing, b.long_), b.long_, between(-0.3, 0.3));
    b.axis = b.flat;
    b.life = kSlabLife * between(0.8, 1);
    form(index);
  }
  for (int i = 0; i < static_cast<int>(lerp(45, 120, s)); ++i) {
    const Vec way = round(between(0, 2 * kPi));
    const double lift = between(0.4, 1.35);
    size_t index;
    Stone& b = fresh(index, tint);
    b.wood = !deck && chance() < 0.35;
    b.sheet = !b.wood;
    b.size = b.wood ? Vec{between(0.05, 0.28), between(0.008, 0.03), between(0.006, 0.015)} : Vec{between(0.03, 0.17), between(0.03, 0.13), between(0.003, 0.007)};
    b.at = at + way * between(0.3, 1.0) + up_ * 0.15;
    b.velocity = (way * std::cos(lift) + up_ * std::sin(lift)) * between(3, 10) * big;
    b.long_ = way;
    b.flat = cross(up_, way);
    b.axis = unit(cross(up_, way) + up_ * between(-0.8, 0.8));
    b.spin = between(5, 18);
    b.life = between(6, 14);
    aim(b, at, ground);
    form(index);
  }
}

void ImpactFx::slam(Vec at, Vec out, double strength, Footing footing, Vec tint, const Ground& ground) {
  frame(at, out);
  const bool roof = footing == Footing::Roof || footing == Footing::Deck;
  const bool turf = footing == Footing::Turf, rock = footing == Footing::Rock, soil = turf || footing == Footing::Earth, wild = soil || rock;
  const double s = clamp(strength, 0, 1), big = lerp(0.65, 1.35, s);
  // A wall of dust that rolls outwards along the ground, and a cloud that hangs where he is.
  // Damp soil under grass gives little dust, and that is brown. Dry earth gives the most.
  const double thick = roof ? 0.4 : turf ? 0.6 : soil ? 1.15 : 1, brown = soil ? 0.85 : 0;
  const int ring = static_cast<int>(lerp(70, 170, s));
  for (int i = 0; i < ring; ++i) {
    const Vec way = round(2 * kPi * (i + chance()) / ring);
    const double fast = between(0.55, 1.0) * lerp(9, 24, s);
    puff(at + way * between(0.8, 1.5) + up_ * between(0.05, 0.3), way * fast + up_ * between(0.2, 2.2) * big,
         between(0.25, 0.5) * big, between(1.0, 2.1) * big, between(1.6, 3.8), between(0.18, 0.40) * thick, std::max(brown, between(0.3, 1)));
  }
  for (int i = 0; i < static_cast<int>(lerp(12, 28, s)); ++i) {
    puff(at + round(between(0, 2 * kPi)) * between(0.2, 1.4) * big, up_ * between(1, 6.5) * big + round(between(0, 2 * kPi)) * between(0.3, 3),
         between(0.2, 0.45) * big, between(0.5, 1.1) * big, between(1.2, 2.8), between(0.10, 0.24) * thick, std::max(brown, between(0.5, 1)));
  }
  if (roof) return tear(at, s, footing == Footing::Deck, tint, ground);
  // Slabs of the ground, broken and tipped up in two rough rings around him.
  // Paving breaks as asphalt and curbs do, into pieces of 0.3 to 0.8 m. Turf tears into more and smaller ones, and they are as thick as its roots.
  const int slabs = static_cast<int>(lerp(14, 34, s) * (turf ? 2.7 : wild ? 2.2 : 1.7));
  for (int i = 0; i < slabs; ++i) {
    const bool outer = i % 3 == 0;
    const double away = (outer ? between(1.9, 2.7) : between(1.05, 1.6)) * big;
    const Vec way = round(2 * kPi * (i + between(0.1, 0.9)) / slabs);
    Vec spot = at + way * away, facing = up_;
    if (ground && !ground(spot + up_ * 1.0, 3.5, spot, facing)) continue;
    size_t index;
    Stone& b = fresh(index, tint);
    b.soil = soil;
    b.turf = turf;
    b.rock = rock;
    b.bare = soil && !turf;
    b.size = {between(0.12, 0.29) * big, between(0.14, 0.31) * big, between(0.035, 0.065) * big};
    if (wild) {
      b.size = {between(0.18, 0.42) * big, between(0.22, 0.5) * big, between(0.05, 0.10) * big};
      const double part = lerp(0.22, turf ? 0.75 : rock ? 0.8 : 0.55, std::pow(chance(), turf ? 1.6 : 2.2));  // a few large ones among many small ones
      b.size = {b.size.x * part, b.size.y * part * between(0.7, 1), b.size.z * lerp(0.7, 1.1, part) * (turf ? 1 : 1.25)};
    }
    b.rise = (outer ? between(0.12, 0.35) : between(0.35, 0.85));
    b.out = facing;
    b.floor = spot;
    b.long_ = unit(flatten(way, facing), anySideways(facing));
    b.flat = turn(cross(facing, b.long_), b.long_, between(-0.25, 0.25));
    b.axis = b.flat;
    b.life = kSlabLife * between(0.8, 1);
    form(index);
  }
  // Stones: most of them low and wide, a few high up.
  for (int i = 0; i < static_cast<int>(lerp(20, 64, s) * (wild ? 3.2 : 1)); ++i) {
    const Vec way = round(between(0, 2 * kPi));
    const double lift = between(0.25, 1.25);
    size_t index;
    Stone& b = fresh(index, tint);
    const double size = lerp(wild ? 0.01 : 0.025, rock ? 0.13 : soil ? 0.095 : 0.11, std::pow(chance(), wild ? 5 : 3)) * big;
    b.soil = soil;
    b.turf = turf && size > 0.03 && chance() < 0.45;
    b.rock = rock;
    b.bare = soil && !turf;
    b.size = {size * between(0.8, 1.9), size * between(0.7, 1.2), size * between(0.45, 1.0)};
    b.at = at + way * between(0.4, 1.2) + up_ * 0.15;
    b.velocity = (way * std::cos(lift) + up_ * std::sin(lift)) * between(4, 13) * big;
    b.long_ = way;
    b.flat = cross(up_, way);
    b.axis = unit(cross(up_, way) + up_ * between(-0.6, 0.6));
    b.spin = between(4, 16);
    b.life = between(4, 9);
    aim(b, at, ground);
    form(index);
  }
}

void ImpactFx::kick(Vec at, Vec out, Vec along, double strength) {
  frame(at, out);
  const double s = clamp(strength, 0, 1);
  const Vec flat = flatten(along, up_);
  for (int i = 0; i < static_cast<int>(lerp(5, 40, s)); ++i) {
    const Vec way = round(between(0, 2 * kPi));
    puff(at + way * between(0, 0.35), way * between(0.6, 5) * (0.4 + s) + flat * between(0.05, 0.3) + up_ * between(0.2, 1.6), between(0.08, 0.2) * (0.7 + s),
         between(0.35, 0.8) * (0.6 + s), between(0.6, 1.7), between(0.14, 0.34), between(0.3, 0.9));
  }
}

void ImpactFx::update(double dt, Vec eye) {
  eye_ = eye;
  puffsAlive_ = stonesAlive_ = 0;
  for (Puff& p : puffs_) {
    if (p.life <= 0) continue;
    p.age += dt;
    if (p.age >= p.life) {
      p = Puff{};
      continue;
    }
    ++puffsAlive_;
    p.velocity = p.velocity * std::exp(-2.7 * dt);
    p.at += (p.velocity + up_ * 0.16) * dt;
  }
  for (Stone& b : stones_) {
    if (b.life <= 0) continue;
    b.age += dt;
    if (b.rise > 0 ? b.age < 1 || b.age > b.life - 3.1 : b.spin != 0 || b.age > b.life - 0.9) stonesMoved_ = true;
    if (b.age >= b.life) {
      b = Stone{};
      continue;
    }
    ++stonesAlive_;
    if (b.rise > 0 || b.spin == 0) continue;
    b.velocity -= b.up * (9.81 * dt);
    b.at += b.velocity * dt;
    b.long_ = unit(turn(b.long_, b.axis, b.spin * dt), b.long_);
    b.flat = unit(turn(b.flat, b.axis, b.spin * dt), b.flat);
    if (b.age < b.lands) continue;
    const double high = dot(b.at - b.floor, b.out) - 0.6 * b.size.z, fall = dot(b.velocity, b.out);
    if (high < 0) {
      b.at -= b.out * high;
      if (fall < 0) {
        const Vec level = flatten(b.velocity, b.out);
        b.velocity = level * 0.55 - b.out * (fall * 0.32);
        b.spin *= 0.6;
        if (-fall < 0.9 || b.sheet || b.wood || dot(b.out, b.up) < 0.9) {  // it stays, lying flat
          b.velocity = {};
          b.spin = 0;
          b.long_ = unit(flatten(b.long_, b.out), anySideways(b.out));
          b.flat = cross(b.out, b.long_);
        }
      }
    }
  }
}

void ImpactFx::clear() {
  puffs_.assign(kPuffs, Puff{});
  stones_.assign(kStones, Stone{});
  puffsAlive_ = stonesAlive_ = 0;
  stonesMoved_ = true;
}

void ImpactFx::rebase(Vec newX, Vec newY, Vec newZ, Vec offset) {
  const auto turned = [&](Vec v) { return newX * v.x + newY * v.y + newZ * v.z; };
  origin_ = turned(origin_) + offset;
  up_ = turned(up_);
  x_ = turned(x_);
  eye_ = turned(eye_) + offset;
  for (Puff& p : puffs_) {
    p.at = turned(p.at) + offset;
    p.velocity = turned(p.velocity);
  }
  for (Stone& b : stones_) {
    b.at = turned(b.at) + offset;
    b.floor = turned(b.floor) + offset;
    for (Vec* v : {&b.velocity, &b.out, &b.up, &b.long_, &b.flat, &b.axis}) *v = turned(*v);
  }
}

void ImpactFx::dust(std::vector<FxCorner>& out) const {
  out.assign(static_cast<size_t>(kPuffs) * 4, FxCorner{});
  size_t at = 0;
  for (const Puff& p : puffs_) {
    if (p.life > 0) {
      const double t = p.age / p.life;
      const Vec to = unit(eye_ - p.at, up_);
      const double spin = p.seed * 40 + p.age * (p.seed - 0.5) * 0.7;
      const Vec side = turn(unit(cross(up_, to), x_), to, spin), above = cross(to, side);
      const double size = p.size + p.grow * (1 - std::exp(-2.2 * p.age)) + 0.12 * p.age;
      // Right in front of the camera a puff would only be a brown pane.
      const double near = ramp(length(eye_ - p.at), 0.6 * size, 1.6 * size + 0.4);
      const double left = p.alpha * ramp(p.age, -0.02, 0.07) * std::pow(1 - t, 1.6) * near;
      for (int i = 0; i < 4; ++i) {
        FxCorner& c = out[at + static_cast<size_t>(i)];
        c.at = local(p.at + (side * kCorner[i][0] + above * kCorner[i][1]) * size - origin_);
        c.uv = {static_cast<float>(kCorner[i][0]), static_cast<float>(kCorner[i][1]), static_cast<float>(p.seed), static_cast<float>(left), static_cast<float>(p.earth), static_cast<float>(p.age), 0, 0};
      }
    }
    at += 4;
  }
}

void ImpactFx::stones(std::vector<FxCorner>& out, std::vector<Vec>& facing) const {
  out.assign(static_cast<size_t>(kStones) * kStoneCorners, FxCorner{});
  facing.assign(out.size(), Vec{0, 0, 1});
  for (size_t index = 0; index < stones_.size(); ++index) {
    const Stone& b = stones_[index];
    if (b.life <= 0) continue;
    Vec a = b.long_, middle = b.at;
    double size = 1 - ramp(b.age, b.life - 0.8, b.life);
    if (b.rise > 0) {  // up at once, with a little too much swing, and in the end back into the ground
      const double swing = 1 - std::exp(-22 * b.age) * std::cos(30 * b.age), sink = ramp(b.age, b.life - 3, b.life);
      const double tilt = b.rise * swing * (1 - sink);
      a = turn(a, b.flat, -tilt);
      middle = b.floor + b.out * (std::sin(tilt) * b.size.x * 0.75 - b.size.z * (0.6 + 1.6 * sink));
      size = 1;
    }
    const Vec centre = local(middle - origin_), ax = local(a), ay = local(b.flat), az = cross(ax, ay);
    const double half[3] = {b.size.x * size, b.size.y * size, b.size.z * size};
    const float kind = b.wood ? -2.f : b.sheet ? -1.f : !b.soil ? 0.f : b.bare ? 2.f : 1.f;
    const auto placed = [&](Vec v) { return ax * v.x + ay * v.y + az * v.z; };
    for (int i = 0; i < kStoneCorners; ++i) {
      const size_t to = index * kStoneCorners + static_cast<size_t>(i);
      const int side = i / kSideCorners, k = side / 2, across = i % (kCuts + 1), up = i % kSideCorners / (kCuts + 1);
      const double p = (2.0 * across / kCuts - 1) * (side % 2 ? -1 : 1), q = 2.0 * up / kCuts - 1;
      out[to].at = centre + placed(shape_[to]) * size;
      facing[to] = placed(turned_[to]);
      // Grass ends a little before the rim of the top.
      const double top = side != 4 || b.rock || (b.soil && !b.turf) ? 0 : b.soil && std::max(std::fabs(p), std::fabs(q)) > 0.99 ? 0.45 : 1;
      out[to].uv = {static_cast<float>(half[(k + 1) % 3] * p), static_cast<float>(half[(k + 2) % 3] * q), static_cast<float>(b.seed), static_cast<float>(top), kind, static_cast<float>(b.tint.x), static_cast<float>(b.tint.y), static_cast<float>(b.tint.z)};
    }
  }
}

const std::vector<int>& ImpactFx::oneStone() {
  static const std::vector<int> made = [] {
    std::vector<int> out;
    for (int side = 0; side < 6; ++side) for (int j = 0; j < kCuts; ++j) for (int i = 0; i < kCuts; ++i) {
      const int at = (side * (kCuts + 1) + j) * (kCuts + 1) + i;
      const int corner[4] = {at, at + 1, at + kCuts + 2, at + kCuts + 1};
      for (const int k : {0, 2, 1, 0, 3, 2}) out.push_back(corner[k]);
    }
    return out;
  }();
  return made;
}

// Unreal shows a triangle from the side it runs clockwise on.
std::vector<int> ImpactFx::stoneTriangles() {
  std::vector<int> out;
  for (int i = 0; i < kStones; ++i) for (const int k : oneStone()) out.push_back(i * kStoneCorners + k);
  return out;
}

}  // namespace zoomies
