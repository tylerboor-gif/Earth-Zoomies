#include "WaterFx.h"

namespace zoomies {

namespace {
constexpr double kTurn = 6.283185307179586;
constexpr double kAcrossAt[WaterFx::kAcross] = {-1, -0.72, -0.36, 0, 0.36, 0.72, 1};
}  // namespace

void WaterFx::clear() {
  for (Drop& drop : drops_) drop.life = 0;
  for (Ring& ring : rings_) ring.strength = 0;
  wake_.clear();
  push_ = churn_ = loud_ = 0;
  alive_ = 0;
  wakeShows_ = ringsShow_ = false;
}

void WaterFx::rebase(Vec newX, Vec newY, Vec newZ, Vec offset) {
  const auto turned = [&](Vec v) { return newX * v.x + newY * v.y + newZ * v.z; };
  origin_ = turned(origin_) + offset;
  eye_ = turned(eye_) + offset;
  for (Vec* v : {&up_, &x_, &along_, &velocity_}) *v = turned(*v);
  for (Drop& drop : drops_) { drop.at = turned(drop.at) + offset; drop.velocity = turned(drop.velocity); }
  for (Ring& ring : rings_) ring.at = turned(ring.at) + offset;
  for (Point& point : wake_) { point.at = turned(point.at) + offset; point.side = turned(point.side); }
}

void WaterFx::emit(Vec at, Vec velocity, double size, double life, double alpha, double drag) {
  Drop& drop = drops_[static_cast<size_t>(nextDrop_)];
  nextDrop_ = (nextDrop_ + 1) % kDrops;
  drop = {at, velocity, 0, life, size, alpha, drag, chance()};
}

void WaterFx::ring(Vec at, double strength, double grow, double life) {
  Ring& ring = rings_[static_cast<size_t>(nextRing_)];
  nextRing_ = (nextRing_ + 1) % kRings;
  ring = {at, 0, life, grow, strength, chance()};
}

void WaterFx::splash(double strength) {
  strength = clamp(strength, 0, 1);
  const Vec carried = flatten(velocity_, up_);
  const double tall = std::sqrt(strength);
  const int count = static_cast<int>(40 + 1050 * strength);
  for (int i = 0; i < count; ++i) {
    const Vec way = round(chance() * kTurn);
    const bool column = i % 3 == 0;
    const double out = (column ? between(0, 1.6) : between(3, 10)) * tall;
    const double rise = (column ? between(7, 21) : between(4, 12)) * tall;
    const double start = column ? between(0, 0.5) : between(0.4, 1.3) * (1 + strength);
    emit(origin_ + way * start + up_ * 0.1, way * out + carried * between(0.15, 0.55) + up_ * rise,
         bead(0.016, 0.14) * (1 + 0.9 * strength), between(0.9, 1.5) + 1.3 * strength, between(0.45, 0.9), 0.55);
  }
  for (int i = 0; i < 34 * strength; ++i) {  // mist
    const Vec way = round(chance() * kTurn);
    emit(origin_ + up_ * between(0.2, 1.5), way * between(1, 5) + up_ * (between(0.5, 5) * tall), between(0.6, 1.4) * tall, between(0.6, 1.3), 0.08, 2.2);
  }
  ring(origin_, 0.55 + 0.35 * strength, 2 + 4.5 * strength, 2.2 + 2 * strength);
  if (strength > 0.3) ring(origin_, 0.8, 1.2 + 2 * strength, 3);
}

void WaterFx::update(double dt, const WaterLook& look) {
  eye_ = look.eye;
  velocity_ = look.velocity;
  const Vec was = origin_;
  up_ = look.up;
  x_ = unit(flatten(x_, up_), anySideways(up_));
  origin_ = look.surface;
  const Vec moved = origin_ - was;
  if (!started_ || length(moved) > 2500) {
    clear();
    started_ = true;
  } else {
    // The foam's pattern stays where it is on the water while the patch goes along with him.
    driftX_ = std::fmod(driftX_ - dot(moved, x_), 4096);
    driftY_ = std::fmod(driftY_ - dot(moved, y()), 4096);
  }
  if (!(dt > 0)) return;
  dt = std::min(dt, 0.1);
  clock_ += dt;

  const Vec flat = flatten(look.velocity, up_);
  const double speed = length(flat);
  if (speed > 1) along_ = flat * (1 / speed);
  along_ = unit(flatten(along_, up_), x_);
  const Vec side = cross(up_, along_);
  const double big = ramp(speed, 120, 500);  // near the speed of sound the water feels him from further up
  const double near = look.over ? 1 - ramp(look.clearance, 1.6, 13 + 27 * big) : 0;
  fast_ = ramp(speed, 12, 110);
  const double pushing = look.under ? 0 : look.in ? 0.12 : near * lerp(0.85, 1, fast_);
  push_ += (pushing - push_) * closing(7, dt);
  const double churning = look.under ? 1 : look.in ? 0.25 + 0.45 * ramp(speed, 1, 12) : near * 0.35 * (1 - fast_);
  churn_ += (churning - churn_) * closing(look.under ? 9 : 2, dt);
  loud_ = look.in ? std::max(look.under ? 0.5 : 0.0, 0.1 + 0.3 * ramp(speed, 1, 14)) : near * (0.22 + 0.5 * fast_);

  if (near > 0.02 && !look.in) {
    // Downwash throws mist outwards. At speed it becomes two sheets peeling off either side.
    sprayDue_ += dt * near * near * lerp(300, 1150, fast_);
    const double step = speed * dt;
    for (; sprayDue_ >= 1; --sprayDue_) {
      if (chance() > fast_) {
        const Vec way = round(chance() * kTurn);
        emit(origin_ + way * between(1.2, 2.3) + up_ * 0.06, way * (between(2.5, 6) * (0.5 + near)) + flat * 0.8 + up_ * (between(0.5, 2.3) * near),
             bead(0.012, 0.11), between(0.4, 0.95), between(0.4, 0.9), 2.4);
      } else {
        const double hand = chance() < 0.5 ? -1 : 1;
        emit(origin_ + along_ * (between(-1.2, 0.8) - chance() * step) + side * (hand * between(0.5, 1.5)) + up_ * 0.08,
             flat * between(0.72 - 0.35 * big, 0.97 - 0.2 * big) + side * (hand * between(2, 9) * (0.6 + fast_ * 0.7)) +
                 up_ * (between(2, 8.5) * (0.4 + 0.6 * fast_) * near * (1 + big)),
             bead(0.018, 0.20) * (1 + 2.5 * big), between(0.5, 1.2) * (1 + 0.6 * big), between(0.4, 0.9), 0.35);
      }
    }
    ringDue_ -= dt;
    if (ringDue_ <= 0 && speed < 14) {
      ring(origin_, 0.34 * near, 3.4, 2);
      ringDue_ = 0.42;
    }
  }
  if (look.in && !look.under) {
    // Floating, rings go out from his chest. Swimming, his feet kick up water behind him.
    const double kicking = ramp(speed, 0.6, 13);
    ringDue_ -= dt;
    if (ringDue_ <= 0) {
      ring(origin_ + look.facing * (speed > 0.8 ? 0.7 : 0.0), 0.22 + 0.25 * kicking, 1.3 + kicking, 2.4);
      ringDue_ = speed > 0.8 ? 0.55 : 1.3;
    }
    if (speed > 0.6) {
      kickDue_ += dt * lerp(40, 420, kicking) * (0.55 + 0.45 * std::sin(clock_ * 13));
      for (; kickDue_ >= 1; --kickDue_) {
        const Vec way = round(chance() * kTurn);
        emit(origin_ - look.facing * between(0.7, 1.1) + side * between(-0.25, 0.25) + up_ * 0.03,
             way * between(0.2, 1.4) - look.facing * between(0, 1.5) + flat * (0.5 * kicking) + up_ * (between(0.8, 2.6) * (1 + 1.3 * kicking)),
             bead(0.010, 0.07), between(0.35, 0.8), between(0.3, 0.7), 0.8);
      }
    }
  }
  if (look.under && chance() < dt * 70) {  // bubbles break the surface
    const Vec way = round(chance() * kTurn);
    emit(origin_ + way * (chance() * 1.1), round(chance() * kTurn) * between(0, 0.6) + up_ * between(1, 3.2), between(0.10, 0.26), between(0.35, 0.7), 0.7, 0.8);
  }

  layWake(dt, look.in ? (look.under ? 0.0 : 0.75 * ramp(speed, 1.5, 12)) : near * ramp(speed, 5, 30), speed);

  alive_ = 0;
  for (Drop& drop : drops_) {
    if (drop.life <= 0) continue;
    drop.age += dt;
    const double rising = dot(drop.velocity, up_);
    drop.velocity = flatten(drop.velocity, up_) * std::exp(-dt * drop.drag) + up_ * (rising * std::exp(-dt * drop.drag * 0.5) - 9.8 * dt);
    drop.at += drop.velocity * dt;
    if (drop.age >= drop.life || dot(drop.at - origin_, up_) < -0.25 - 4e-4 * length(drop.at - origin_)) drop.life = 0;
    else ++alive_;
  }
  ringsShow_ = false;
  for (Ring& ring : rings_) {
    if (ring.strength <= 0) continue;
    ring.age += dt;
    if (ring.age >= ring.life) ring.strength = 0;
    else ringsShow_ = true;
  }
}

void WaterFx::layWake(double dt, double strength, double speed) {
  for (Point& point : wake_) point.age += dt / kWakeLife;
  while (!wake_.empty() && wake_.back().age >= 1) wake_.pop_back();
  // The first point goes along with him. A new one is dropped once it has gone far enough from the last.
  const double apart = wake_.size() > 1 ? length(wake_[1].at - origin_) : 1e9;
  if (wake_.empty() || apart > std::max(1.2, speed * kWakeLife / (kWake - 8))) wake_.insert(wake_.begin(), Point{});
  wake_[0] = {origin_, cross(up_, along_), 0, strength, speed};
  if (wake_.size() > kWake) wake_.resize(kWake);
  wakeShows_ = false;
  for (const Point& point : wake_) wakeShows_ = wakeShows_ || point.strength > 0.01;
  wakeShows_ = wakeShows_ && wake_.size() > 1;
}

void WaterFx::patch(std::vector<FxCorner>& out, std::vector<int>& triangles) const {
  out.clear();
  triangles.clear();
  for (int i = 0; i <= kPatchRings; ++i) {
    const double r = kPatchReach * std::pow(static_cast<double>(i) / kPatchRings, 1.35);
    for (int j = 0; j < kPatchSpokes; ++j) {
      const double angle = j * kTurn / kPatchSpokes;
      FxCorner corner;
      corner.at = {std::cos(angle) * r, std::sin(angle) * r, 0};
      corner.uv[0] = static_cast<float>(corner.at.x);
      corner.uv[1] = static_cast<float>(corner.at.y);
      out.push_back(corner);
      if (!i) continue;
      const int a = (i - 1) * kPatchSpokes + j, b = (i - 1) * kPatchSpokes + (j + 1) % kPatchSpokes;
      for (const int k : {a, b, a + kPatchSpokes, b, b + kPatchSpokes, a + kPatchSpokes}) triangles.push_back(k);
    }
  }
}

// Clockwise from above, or from the camera: Unreal lights the back of a triangle as if it lay upside down, which is black.
std::vector<int> WaterFx::wakeTriangles() {
  std::vector<int> out;
  for (int i = 1; i < kWake; ++i) for (int j = 1; j < kAcross; ++j) {
    const int a = (i - 1) * kAcross + j - 1;
    for (const int k : {a, a + kAcross, a + 1, a + 1, a + kAcross, a + kAcross + 1}) out.push_back(k);
  }
  return out;
}

std::vector<int> WaterFx::quads(int count) {
  std::vector<int> out;
  for (int i = 0; i < count; ++i) for (const int k : {0, 2, 1, 0, 3, 2}) out.push_back(i * 4 + k);
  return out;
}

// uv: nothing; -1 to 1 across and age; strength.
void WaterFx::wake(std::vector<FxCorner>& out) const {
  out.assign(kWake * kAcross, FxCorner{});
  if (wake_.empty()) return;
  for (size_t i = 0; i < kWake; ++i) {
    const Point& point = wake_[std::min(i, wake_.size() - 1)];
    const double half = 0.7 + std::min(1.6, point.speed * 0.008) + point.age * kWakeLife * (1.1 + std::min(3.4, point.speed * 0.02));
    for (size_t j = 0; j < kAcross; ++j) {
      FxCorner& corner = out[i * kAcross + j];
      corner.at = local(point.at + point.side * (kAcrossAt[j] * half));
      corner.at.z += 0.015;
      corner.uv = {0, 0, static_cast<float>(kAcrossAt[j]),
                   static_cast<float>(point.age), static_cast<float>(point.strength), 0, 0, 0};
    }
  }
}

// uv: -1 to 1 across the ring; age and strength; size in metres and seed.
void WaterFx::rings(std::vector<FxCorner>& out) const {
  out.assign(kRings * 4, FxCorner{});
  constexpr double cx[4] = {-1, 1, 1, -1}, cy[4] = {-1, -1, 1, 1};
  for (size_t i = 0; i < kRings; ++i) {
    const Ring& ring = rings_[i];
    if (ring.strength <= 0) continue;
    const double size = 0.5 + ring.grow * std::sqrt(ring.age) * 1.25;
    const Vec middle = local(ring.at);
    for (size_t j = 0; j < 4; ++j) {
      FxCorner& corner = out[i * 4 + j];
      corner.at = {middle.x + cx[j] * size, middle.y + cy[j] * size, middle.z + 0.02};
      corner.uv = {static_cast<float>(cx[j]), static_cast<float>(cy[j]), static_cast<float>(std::min(1.0, ring.age / ring.life)),
                   static_cast<float>(ring.strength), static_cast<float>(size), static_cast<float>(ring.seed), 0, 0};
    }
  }
}

// uv: -1 to 1 across the drop; seed and strength. Fast ones stretch along their path, seen from the camera.
void WaterFx::spray(std::vector<FxCorner>& out) const {
  out.assign(kDrops * 4, FxCorner{});
  constexpr double cx[4] = {-1, 1, 1, -1}, cy[4] = {-1, -1, 1, 1};
  size_t shown = 0;
  for (const Drop& drop : drops_) {
    if (drop.life <= 0) continue;
    const double t = drop.age / drop.life, size = drop.size * (0.7 + 1.5 * t);
    const Vec toEye = eye_ - drop.at;
    const double far = length(toEye);
    const Vec look = unit(toEye, up_);
    const Vec path = flatten(drop.velocity * 0.018, look);
    const double run = length(path);
    const Vec along = unit(path, unit(flatten(up_, look), anySideways(look))), across = cross(along, look);
    const double tall = size + std::min(run, size * 4.5);
    const double strength = drop.alpha * std::min(1.0, t * 14) * std::pow(1 - t, 1.3) * ramp(far, 0.7, 2.6);
    for (size_t j = 0; j < 4; ++j) {
      FxCorner& corner = out[shown * 4 + j];
      corner.at = local(drop.at + along * (cy[j] * tall) + across * (cx[j] * size));
      corner.uv = {static_cast<float>(cx[j]), static_cast<float>(cy[j]), static_cast<float>(drop.seed), static_cast<float>(strength), 0, 0, 0, 0};
    }
    ++shown;
  }
}

}  // namespace zoomies
