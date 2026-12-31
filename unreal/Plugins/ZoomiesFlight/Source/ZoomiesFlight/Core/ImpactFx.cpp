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
}

void ImpactFx::puff(Vec at, Vec velocity, double size, double grow, double life, double alpha, double earth) {
  Puff& p = puffs_[static_cast<size_t>(nextPuff_)];
  nextPuff_ = (nextPuff_ + 1) % kPuffs;
  p = {at, velocity, 0, life, size, grow, alpha, earth, chance()};
}

void ImpactFx::slam(Vec at, Vec out, double strength, bool soil) {
  frame(at, out);
  const double s = clamp(strength, 0, 1), big = lerp(0.65, 1.35, s);
  // A wall of dust that rolls outwards along the ground, and a cloud that hangs where he is.
  // Damp soil gives little dust, and that is brown.
  const double thick = soil ? 0.6 : 1, brown = soil ? 0.85 : 0;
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
  // Slabs of the ground, broken and tipped up in two rough rings around him.
  // Turf tears into more and smaller pieces than paving, and they are as thick as its roots.
  const int slabs = static_cast<int>(lerp(14, 34, s) * (soil ? 3.2 : 1));
  for (int i = 0; i < slabs; ++i) {
    const bool outer = i % 3 == 0;
    const double away = (outer ? between(1.9, 2.7) : between(1.05, 1.6)) * big;
    const Vec way = round(2 * kPi * (i + between(0.1, 0.9)) / slabs);
    Stone& b = stones_[static_cast<size_t>(nextStone_)];
    nextStone_ = (nextStone_ + 1) % kStones;
    b = Stone{};
    b.soil = soil;
    b.size = {between(0.18, 0.42) * big, between(0.22, 0.5) * big, between(0.05, 0.10) * big};
    if (soil) {
      const double part = lerp(0.22, 0.75, std::pow(chance(), 1.6));  // a few large ones among many small ones
      b.size = {b.size.x * part, b.size.y * part * between(0.7, 1), b.size.z * lerp(0.7, 1.1, part)};
    }
    b.rise = (outer ? between(0.12, 0.35) : between(0.35, 0.85));
    b.out = up_;
    b.floor = at + way * away;
    b.at = b.floor - up_ * b.size.z;
    b.long_ = way;
    b.flat = turn(cross(up_, way), way, between(-0.25, 0.25));
    b.axis = b.flat;
    b.life = kSlabLife * between(0.8, 1);
    b.seed = chance();
  }
  // Stones: most of them low and wide, a few high up.
  for (int i = 0; i < static_cast<int>(lerp(20, 64, s) * (soil ? 2.2 : 1)); ++i) {
    const Vec way = round(between(0, 2 * kPi));
    const double lift = between(0.25, 1.25);
    Stone& b = stones_[static_cast<size_t>(nextStone_)];
    nextStone_ = (nextStone_ + 1) % kStones;
    b = Stone{};
    const double size = lerp(soil ? 0.012 : 0.025, soil ? 0.085 : 0.15, std::pow(chance(), 3)) * big;
    b.soil = soil;
    b.size = {size * between(0.8, 1.9), size * between(0.7, 1.2), size * between(0.45, 1.0)};
    b.out = up_;
    b.floor = at;
    b.at = at + way * between(0.4, 1.2) + up_ * 0.15;
    b.velocity = (way * std::cos(lift) + up_ * std::sin(lift)) * between(4, 13) * big;
    b.long_ = way;
    b.flat = cross(up_, way);
    b.axis = unit(cross(up_, way) + up_ * between(-0.6, 0.6));
    b.spin = between(4, 16);
    b.life = between(4, 9);
    b.seed = chance();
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
    if (b.age >= b.life) {
      b = Stone{};
      continue;
    }
    ++stonesAlive_;
    if (b.rise > 0 || b.spin == 0) continue;
    b.velocity -= b.out * (9.81 * dt);
    b.at += b.velocity * dt;
    b.long_ = unit(turn(b.long_, b.axis, b.spin * dt), b.long_);
    b.flat = unit(turn(b.flat, b.axis, b.spin * dt), b.flat);
    const double high = dot(b.at - b.floor, b.out) - 0.6 * b.size.z, fall = dot(b.velocity, b.out);
    if (high < 0) {
      b.at -= b.out * high;
      if (fall < 0) {
        const Vec level = flatten(b.velocity, b.out);
        b.velocity = level * 0.55 - b.out * (fall * 0.32);
        b.spin *= 0.6;
        if (-fall < 0.9) {  // it stays, lying flat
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
    for (Vec* v : {&b.velocity, &b.out, &b.long_, &b.flat, &b.axis}) *v = turned(*v);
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
  out.assign(static_cast<size_t>(kStones) * 24, FxCorner{});
  facing.assign(out.size(), Vec{0, 0, 1});
  size_t at = 0;
  for (const Stone& b : stones_) {
    if (b.life > 0) {
      Vec a = b.long_, c = b.flat, middle = b.at;
      double size = 1 - ramp(b.age, b.life - 0.8, b.life);
      if (b.rise > 0) {  // up at once, with a little too much swing, and in the end back into the ground
        const double swing = 1 - std::exp(-22 * b.age) * std::cos(30 * b.age), sink = ramp(b.age, b.life - 3, b.life);
        const double tilt = b.rise * swing * (1 - sink);
        a = turn(a, c, -tilt);
        middle = b.floor + b.out * (std::sin(tilt) * b.size.x * 0.75 - b.size.z * (0.6 + 1.6 * sink));
        size = 1;
      }
      const Vec n = cross(a, c);
      const Vec axes[3] = {a, c, n};
      const double half[3] = {b.size.x * size, b.size.y * size, b.size.z * size};
      // What flies is broken off, and no two pieces alike: wedges, shards that run out to a point, flat chips and lumps.
      const int kind = b.soil ? 3 : static_cast<int>(b.seed * 997) % 4;
      const auto cornerAt = [&](const double* pick) {
        double by[3] = {pick[0], pick[1], pick[2]};
        const auto chip = [&](int which) {
          const double wave = std::sin((b.seed * 191 + which * 17.3 + pick[0] * 3.1 + pick[1] * 7.7 + pick[2] * 13.3) * 5.3) * 437.5;
          return wave - std::floor(wave);
        };
        if (b.rise > 0) {  // the outline of a slab is broken, its thickness is not
          const double cut = 0.72 + 0.28 * std::fabs(std::sin((b.seed * 91 + pick[0] * 3.1 + pick[1] * 7.7) * 5.3));
          by[0] *= cut;
          by[1] *= cut;
          if (b.soil) {  // torn, not cut: narrower below, and no edge straight
            const double low = pick[2] < 0 ? 0.3 : 0.65;
            by[0] *= low + 0.5 * chip(0);
            by[1] *= low + 0.5 * chip(1);
            by[2] *= 0.45 + 0.7 * chip(2);
          }
        } else {
          for (int n3 = 0; n3 < 3; ++n3) by[n3] *= 0.62 + 0.38 * chip(n3);
          if (kind == 0 && pick[2] > 0) { by[1] = pick[1] * 0.09 + 0.4 * (b.seed > 0.5 ? 1 : -1); by[2] = 0.75 + 0.2 * pick[0]; }  // a wedge, its edge to one side
          if (kind == 1 && pick[0] > 0) { by[0] = 1.4; by[1] = pick[1] * 0.13; by[2] = pick[2] * 0.15 - 0.3; }  // a shard
          if (kind == 2) by[2] *= 0.42;
          if (kind == 3 && pick[0] * pick[1] > 0 && pick[2] > 0) by[2] *= 0.35;  // a lump with two corners knocked off
        }
        return axes[0] * (half[0] * by[0]) + axes[1] * (half[1] * by[1]) + axes[2] * (half[2] * by[2]);
      };
      for (int side = 0; side < 6; ++side) {
        const int k = side / 2, u = (k + 1) % 3, v = (k + 2) % 3;
        const double sign = side % 2 ? -1 : 1;
        for (int i = 0; i < 4; ++i) {
          const size_t to = at + static_cast<size_t>(side * 4 + i);
          const double p = kCorner[i][0] * sign, q = kCorner[i][1];
          double pick[3];
          pick[k] = sign;
          pick[u] = p;
          pick[v] = q;
          out[to].at = local(middle + cornerAt(pick) - origin_);
          out[to].uv = {static_cast<float>(half[u] * p), static_cast<float>(half[v] * q), static_cast<float>(b.seed), static_cast<float>(k == 2 && sign > 0 ? 1 : 0), static_cast<float>(b.soil ? 1 : 0), 0, 0, 0};
        }
        const FxCorner* f = &out[at + static_cast<size_t>(side * 4)];
        const Vec way = unit(cross(f[3].at - f[1].at, f[2].at - f[0].at) * -1, local(axes[k] * sign));
        // A clod has no sharp edges: it is lit as if it were round.
        for (size_t i = 0; i < 4; ++i) facing[at + static_cast<size_t>(side * 4) + i] = b.soil ? unit(way + unit(f[i].at - local(middle - origin_), way) * 0.9, way) : way;
      }
    }
    at += 24;
  }
}

// Unreal shows a triangle from the side it runs clockwise on.
std::vector<int> ImpactFx::stoneTriangles() {
  std::vector<int> out;
  for (int i = 0; i < kStones * 6; ++i) for (const int k : {0, 2, 1, 0, 3, 2}) out.push_back(i * 4 + k);
  return out;
}

}  // namespace zoomies
