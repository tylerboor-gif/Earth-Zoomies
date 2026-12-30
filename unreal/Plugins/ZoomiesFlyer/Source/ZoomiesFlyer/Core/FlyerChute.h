#pragma once
// His parachute, after src/flyer/parachute.js in the browser game: nine cells of cloth on four groups of
// lines. The whole shape is worked out again every frame from a few dials, so it can open, breathe,
// be cut away and settle on the ground. Metres; x to the right, y up, z back. No Unreal types.
#include <algorithm>
#include <array>
#include <cmath>
#include <vector>

#include "FlyerPoint.h"

namespace flyermodel {

/** A turn, kept as where it puts the three axes. */
struct Turn {
  Point x{1, 0, 0}, y{0, 1, 0}, z{0, 0, 1};
  Point of(Point p) const { return x * p.x + y * p.y + z * p.z; }
  Turn after(const Turn& first) const { return {of(first.x), of(first.y), of(first.z)}; }
  static Turn about(Point axis, double angle) {
    const double c = std::cos(angle), s = std::sin(angle);
    const auto spin = [&](Point v) { return v * c + cross(axis, v) * s + axis * (dot(axis, v) * (1 - c)); };
    return {spin({1, 0, 0}), spin({0, 1, 0}), spin({0, 0, 1})};
  }
  /** The shortest turn that takes straight up to this direction. */
  static Turn upTo(Point way) {
    const Point axis = cross({0, 1, 0}, way);
    return size(axis) < 1e-6 ? (way.y > 0 ? Turn{} : about({0, 0, 1}, 3.14159265358979)) : about(unit(axis), std::acos(std::clamp(way.y, -1.0, 1.0)));
  }
  static Turn tilted(double aboutX, double aboutY, double aboutZ) {
    return about({1, 0, 0}, aboutX).after(about({0, 1, 0}, aboutY)).after(about({0, 0, 1}, aboutZ));
  }
};

class Canopy {
 public:
  static constexpr int Cells = 9;
  static constexpr double CutLife = 9, LandedLife = 14;  // seconds until it is gone
  enum Part { Top, Low, Rib, Slider, Drogue, Strap, Cord };

  /** The drawing. Points are measured from root(). Across: cell + 20 * part, along: front 0 to back 1. */
  std::vector<Point> points, normals;
  std::vector<std::array<double, 2>> marks;
  std::vector<int> triangles;

  /** How far each end of his straps is from root(): shoulders left and right, then hands. */
  std::array<Point, 4> ends{};
  /** Where the viewer is, from root(). Lines are never drawn thinner than they can be seen. */
  Point eye{0, 0, 10};
  /** The ground, measured up from root(). Far below while unknown. */
  double floor = -1000;

  Canopy() { lay(); }

  bool shown() const { return shown_; }
  bool hanging() const { return shown_ && !loose_; }
  bool landed() const { return landed_; }
  double age() const { return gone_; }
  /** 0 whole, 1 faded away. */
  double fray() const { return loose_ ? ramp(life() - 2.2, life(), gone_) : 0; }
  void hide() { shown_ = false; }

  void open(double seed) {
    shown_ = true;
    loose_ = landed_ = false;
    time_ = gone_ = slump_ = settled_ = fill_ = run_ = 0;
    brakes_ = {0, 0};
    floor = -1000;
    gust_ = seed * 40;
    side_ = ahead_ = 0;
    sideSpeed_ = (seed - 0.5) * 1.6;
    aheadSpeed_ = 1.5;
  }

  /**
   * Over his head.
   * @param opened 0 to 1
   * @param turning radians a second, right is positive
   * @param velocity his own, m/s
   */
  void hang(double dt, double opened, double turning, double braking, Point velocity) {
    time_ += dt;
    fill_ = opened;
    run_ = ramp(0, 0.24, opened);
    for (int s = 0; s < 2; s++) {
      const double goal = std::clamp(braking + std::max(0.0, s ? turning : -turning) * 0.7, 0.0, 1.0);
      brakes_[s] += (goal - brakes_[s]) * (1 - std::exp(-dt * 6));
    }
    // It trails straight behind his path at first, then swings to its place over his head and a little past it.
    const Point behind = size(velocity) < 1 ? Point{0, 1, 0} : unit(velocity * -1);
    const Point way = unit(mix(behind, {0, 1, 0}, ramp(0.2, 0.8, opened)));
    const double goalSide = -turning * 0.30, goalAhead = std::clamp(-velocity.z * 0.012 - braking * 0.12, -0.2, 0.25);
    const int steps = std::max(1, static_cast<int>(std::ceil(dt * 90)));
    const double h = dt / steps;
    for (int i = 0; i < steps; i++) {
      sideSpeed_ += ((goalSide - side_) * 9 - sideSpeed_ * 2.3) * h;
      aheadSpeed_ += ((goalAhead - ahead_) * 9 - aheadSpeed_ * 2.1) * h;
      side_ += sideSpeed_ * h;
      ahead_ += aheadSpeed_ * h;
    }
    turn_ = Turn::upTo(way).after(Turn::tilted(-ahead_, 0, side_));
    build();
  }

  void letGo(Point velocity, bool onGround) {
    loose_ = true;
    landed_ = onGround;
    gone_ = 0;
    held_ = turn_;
    fillLeft_ = fill_;
    speed_ = size(velocity) > 40 ? unit(velocity) * 40 : velocity;
    const double course = side_ < 0 ? -0.62 : 0.62;
    away_ = {std::sin(course), 0, -std::cos(course)};
  }

  /** On its own. @returns how far root() moves in this time. */
  Point drift(double dt) {
    gone_ += dt;
    time_ += dt;
    if (gone_ > life()) {
      shown_ = false;
      return {};
    }
    const double calm = 1 - std::exp(-dt * 1.6);
    Point moved{};
    if (landed_) {
      // It topples ahead of him and to one side, and the air goes out of it.
      slump_ = ramp(0.1, 2.3, gone_);
      settled_ = ramp(0.7, 2.6, gone_);
      speed_ = speed_ * (1 - calm);
      turn_ = Turn::about({away_.z, 0, -away_.x}, 1.5 * ramp(0.05, 1.9, gone_)).after(held_);
      moved = away_ * (dt * 1.1 * (ramp(0, 0.6, gone_) - ramp(1.4, 2.4, gone_)));
    } else {
      // Without his weight it folds up, tumbles and sinks away.
      fill_ = fillLeft_ * (1 - 0.58 * ramp(0, 1.1, gone_));
      speed_.x += (1.5 - speed_.x) * calm;
      speed_.y += (-4 - speed_.y) * (1 - std::exp(-dt * 2.6));
      speed_.z += (0.8 - speed_.z) * calm;
      turn_ = held_.after(Turn::tilted(1.1 * std::sin(gone_ * 0.9) * ramp(0, 2, gone_), 0.5 * gone_ * ramp(0, 1.5, gone_), 0.5 * std::sin(gone_ * 1.4)));
    }
    moved = moved + speed_ * dt;
    if (grounded()) {
      const double low = floor - moved.y;
      const double rest = landed_ ? (low + 0.08) * ramp(0.1, 0.9, gone_) : 0;
      moved.y += std::max(landed_ ? rest : 0.0, low + 0.05);
      floor -= moved.y;
    }
    // The loose ends hang from the straps.
    for (int i = 0; i < 4; i++) ends[i] = turn_.of({i % 2 ? 0.25 : -0.25, landed_ ? 0.1 : -0.25, 0.1});
    build();
    return moved;
  }

 private:
  static constexpr double Reach = 6.1, HalfSpan = 4.3, Chord = 3.0;
  struct Spot { Part part; double cell, along, extra; };
  /** Where a line ends: on the cloth, where lines meet, at a strap, a shoulder, a hand or the little drogue. */
  struct End {
    enum Kind { Cloth, Knot, AtStrap, AtShoulder, AtHand, AtDrogue } kind = Cloth;
    int index = 0;  // which strap, shoulder or hand
    double high = 0;
    std::vector<std::array<double, 2>> on;  // rib and place along it
    bool toHand = false;
  };
  struct Line { End from, to; double width; };

  std::vector<Spot> spots_;
  std::vector<Line> lines_;
  Turn turn_, held_;
  std::array<Point, 4> straps_{};
  std::array<double, 2> brakes_{};
  Point drogue_, speed_, away_;
  double time_ = 0, gone_ = 0, fill_ = 0, run_ = 0, slump_ = 0, settled_ = 0, gust_ = 0, fillLeft_ = 0;
  double side_ = 0, ahead_ = 0, sideSpeed_ = 0, aheadSpeed_ = 0;
  bool shown_ = false, loose_ = false, landed_ = false;
  size_t clothTriangles_ = 0;

  static double ramp(double from, double to, double v) {
    const double t = std::clamp((v - from) / (to - from), 0.0, 1.0);
    return t * t * (3 - 2 * t);
  }
  static double lerp(double a, double b, double t) { return a + (b - a) * t; }
  double life() const { return landed_ ? LandedLife : CutLife; }
  bool grounded() const { return floor > -500; }

  void sheet(int rows, int columns, auto make) {
    const int start = static_cast<int>(spots_.size());
    for (int r = 0; r <= rows; r++)
      for (int c = 0; c <= columns; c++) spots_.push_back(make(static_cast<double>(r) / rows, static_cast<double>(c) / columns));
    for (int r = 0; r < rows; r++)
      for (int c = 0; c < columns; c++) {
        const int a = start + r * (columns + 1) + c, b = a + columns + 1;
        triangles.insert(triangles.end(), {a, b, a + 1, a + 1, b, b + 1});
      }
  }

  void lay() {
    sheet(10, Cells * 4, [](double v, double u) { return Spot{Top, u * Cells, std::pow(v, 1.5), 0}; });
    sheet(7, Cells * 4, [](double v, double u) { return Spot{Low, u * Cells, 0.035 + 0.965 * v, 0}; });
    for (int rib = 0; rib <= Cells; rib++)
      sheet(6, 1, [rib](double v, double s) { return Spot{Rib, static_cast<double>(rib), std::pow(v, 1.4), s}; });
    sheet(2, 2, [](double v, double u) { return Spot{Slider, u, v, 0}; });
    sheet(2, 10, [](double v, double u) { return Spot{Drogue, u, v, 0}; });
    clothTriangles_ = triangles.size();
    for (const Spot& s : spots_) marks.push_back({std::min(s.cell, Cells - 0.001) + 20.0 * int(s.part), s.along});

    // Four rows of lines come together in pairs, then run to a front and a rear strap on each shoulder.
    const auto cloth = [](double rib, double along) { return End{End::Cloth, 0, 0, {{rib, along}}, false}; };
    const auto at = [](End::Kind kind, int index) { return End{kind, index, 0, {}, false}; };
    constexpr double thin = 0.0045;
    for (int rib = 0; rib <= Cells; rib++)
      for (int rear = 0; rear < 2; rear++) {
        const double front = rear ? 0.56 : 0.05, back = rear ? 0.80 : 0.30;
        const int strap = (rib * 2 < Cells ? 0 : 2) + rear;
        const End knot{End::Knot, strap, 0.46, {{static_cast<double>(rib), front}, {static_cast<double>(rib), back}}, false};
        lines_.push_back({cloth(rib, front), knot, thin});
        lines_.push_back({cloth(rib, back), knot, thin});
        lines_.push_back({knot, at(End::AtStrap, strap), thin});
      }
    constexpr double steering[2][4] = {{0, 1, 2.5, 4}, {5, 6.5, 8, 9}};
    for (int hand = 0; hand < 2; hand++) {
      End knot{End::Knot, hand, 0.3, {}, true};
      for (double rib : steering[hand]) knot.on.push_back({rib, 1});
      for (double rib : steering[hand]) lines_.push_back({cloth(rib, 1), knot, thin});
      lines_.push_back({knot, at(End::AtHand, hand), thin});
    }
    for (int strap = 0; strap < 4; strap++) lines_.push_back({at(End::AtStrap, strap), at(End::AtShoulder, strap), 0.034});
    lines_.push_back({cloth(4.5, 0.3), at(End::AtDrogue, 0), 0.012});
    for (const Line& line : lines_) {
      const int a = static_cast<int>(marks.size());
      const double part = line.width > 0.01 ? 20.0 * int(Strap) : 20.0 * int(Cord);
      for (int k = 0; k < 4; k++) marks.push_back({part + (k % 2), k / 2 * 1.0});
      triangles.insert(triangles.end(), {a, a + 2, a + 1, a + 1, a + 2, a + 3});
    }
    points.resize(marks.size());
    normals.resize(marks.size());
  }

  /** A point of the cloth before it hangs from anything: x along the span, y away from him, -z ahead. */
  Point shape(Part part, double cell, double along, double extra) const {
    const double u = cell / Cells * 2 - 1, wide = std::fabs(u);
    // The middle cells catch the air first.
    const double spread = lerp(0.05, 1, ramp(0.10 + 0.22 * wide, 0.62 + 0.30 * wide, fill_)) * (1 - slump_ * 0.3);
    const double chord = lerp(0.12, 1, ramp(0.10, 0.5, fill_)) * (1 - slump_ * 0.16);
    const double air = ramp(0.35, 0.95, fill_) * (1 - slump_), idle = 1 - air;
    const double rise = std::pow(std::max(0.0, 1 - along), 0.62), bulge = std::fabs(std::sin(cell * Pi));
    double lift;
    if (part == Top || (part == Rib && extra > 0.5))
      lift = Chord * (0.055 + 0.085 * std::sin(Pi * std::pow(along, 0.55))) * rise * lerp(0.15, 1, air) + bulge * 0.17 * (1 - 0.6 * along) * air;
    else
      lift = -Chord * 0.03 * rise * lerp(0.3, 1, air) - bulge * 0.075 * (1 - along) * air;
    lift -= brakes_[u < 0 ? 0 : 1] * wide * 0.75 * std::pow(std::max(0.0, along - 0.62), 1.4) * 2.4;
    // Cloth is never still: a shiver over the full canopy, wild flapping while it is not.
    lift += (0.012 + 0.16 * idle) * (0.35 + along) * std::sin(along * 9 - time_ * (13 + 9 * idle) + cell * 2.3 + gust_);
    const double angle = u * HalfSpan / Reach, r = Reach * lerp(0.1, 1, run_) + lift;
    const double flap = idle * 0.22 * std::sin(cell * 4.1 + time_ * 17 + along * 5);
    return {r * std::sin(angle) * spread + flap * 0.7, lerp(r, r * std::cos(angle), spread) + (1 - chord) * along * Chord * 0.85 + flap * 0.4,
            ((along - 0.34) * Chord - bulge * 0.10 * std::pow(1 - along, 6) * air) * chord + idle * 0.24 * std::sin(cell * Pi * 2) + flap * 0.5};
  }

  /** Hangs it, and lays it down on the ground when it gets there. */
  Point place(Point p, double seed) const {
    p = turn_.of(p);
    if (!grounded()) return p;
    const double height = p.y - floor;
    const double crumple = 0.03 + 0.15 * (0.5 + 0.5 * std::sin(seed * 12.9 + p.x * 3.1)) * (0.5 + 0.5 * std::sin(seed * 4.3 + p.z * 2.7));
    p.y = floor + std::max(std::min(height, crumple), lerp(height, crumple + std::max(0.0, height) * 0.05, slump_ * settled_));
    if (p.y < floor + 0.015) p.y = floor + crumple;
    return p;
  }
  /** Everything but the cloth: never below the ground, and lying on it in the end. */
  Point above(Point p, double gap) const {
    if (grounded()) p.y = floor + std::max(gap, (p.y - floor) * (1 - settled_));
    return p;
  }

  Point end(const End& at) const {
    switch (at.kind) {
      case End::Cloth: return place(shape(Low, at.on[0][0], at.on[0][1], 0), at.on[0][0]);
      case End::Knot: {
        Point middle;
        for (const auto& one : at.on) middle = middle + place(shape(Low, one[0], one[1], 0), one[0]);
        return mix(middle * (1.0 / static_cast<double>(at.on.size())), at.toHand ? ends[2 + at.index] : straps_[at.index], at.high);
      }
      case End::AtStrap: return straps_[at.index];
      case End::AtShoulder: return ends[at.index / 2] + turn_.of({at.index / 2 ? 0.02 : -0.02, 0, at.index % 2 ? 0.04 : -0.04});
      case End::AtHand: return ends[2 + at.index];
      default: return drogue_;
    }
  }

  void build() {
    for (int i = 0; i < 4; i++)
      straps_[i] = above(turn_.of({(i / 2 ? 1 : -1) * lerp(0.10, 0.30, ramp(0.2, 0.8, fill_)), 0.62 * lerp(0.3, 1, run_), i % 2 ? 0.10 : -0.10}), 0.03);
    drogue_ = above(turn_.of({0.2 * std::sin(time_ * 5), 0.9, 2.1}) * lerp(1, 0.5, slump_) + place(shape(Low, 4.5, 0.3, 0), 4.5), 0.08);

    for (size_t i = 0; i < spots_.size(); i++) {
      const Spot& s = spots_[i];
      if (s.part == Slider) {
        // It keeps the lines together at first, and slides down them as the canopy fills.
        const double slid = ramp(0.25, 0.95, fill_), wide = lerp(0.16, 0.40, slid);
        points[i] = above(turn_.of({(s.cell - 0.5) * wide * 1.5, lerp(Reach * 0.92 * lerp(0.1, 1, run_), 0.72, slid) + 0.05 * std::sin(time_ * 21 + s.along * 5), (s.along - 0.5) * wide}), 0.04);
      } else if (s.part == Drogue) {
        const double round = s.cell * Pi * 2, r = 0.36 * std::sin(s.along * Pi * 0.55);
        points[i] = turn_.of({std::cos(round) * r, 0.26 * std::cos(s.along * Pi * 0.5), std::sin(round) * r}) * lerp(1, 0.3, settled_) + drogue_;
      } else {
        points[i] = place(shape(s.part, s.cell, s.along, s.extra), s.cell + s.along * 1.7);
      }
    }
    std::fill(normals.begin(), normals.end(), Point{});
    for (size_t i = 0; i < clothTriangles_; i += 3) {
      const int a = triangles[i], b = triangles[i + 1], c = triangles[i + 2];
      const Point n = cross(points[b] - points[a], points[c] - points[a]);
      for (int k : {a, b, c}) normals[k] = normals[k] + n;
    }
    for (size_t i = 0; i < spots_.size(); i++) normals[i] = unit(normals[i]);

    size_t v = spots_.size();
    for (const Line& line : lines_) {
      const Point a = above(end(line.from), 0.03), b = above(end(line.to), 0.03);
      for (const Point& p : {a, b}) {
        const Point look = eye - p;
        const double width = std::max(line.width, size(look) * 0.0009);
        const Point across = unit(cross(b - a, look), {1, 0, 0}) * (width * 0.5);
        for (double s : {-1.0, 1.0}) {
          points[v] = p + across * s;
          normals[v++] = unit(look);
        }
      }
    }
  }

  static constexpr double Pi = 3.14159265358979323846;
};

}  // namespace flyermodel
