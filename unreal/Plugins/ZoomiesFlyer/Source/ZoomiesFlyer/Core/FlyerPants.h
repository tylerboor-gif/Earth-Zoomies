#pragma once
// Harem pants: a cage of cloth that hangs from the waistband and the two cuffs. The same model as
// src/flyer/pants.js in the browser game. Metres and seconds, right-handed axes. No Unreal types.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <set>
#include <utility>
#include <vector>

#include "FlyerPantsCage.h"
#include "FlyerPoint.h"

namespace flyermodel {

/** Where a bone is, and where its three axes point. */
struct Bone {
  Point at;
  Point axis[3]{{1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
  Point place(Point p) const { return at + axis[0] * p.x + axis[1] * p.y + axis[2] * p.z; }
};

/** A point of the cloth with its directions: down the leg and away from it, both of length one and square to each other. */
struct Swatch {
  Point at, down, out;
};

class Pants {
 public:
  using Body = Bone[CageBones];  // in the order of CageBoneNames, axes as they are turned from the files' rest pose

  Pants() {
    sew();
    weave();
    for (int i = 0; i < count_; i++) spot_[i].at = rest_[i];
    face(&Knot::at, &Knot::out);
  }

  /** The cloth at a crossing of the cage. */
  Swatch swatch(int leg, int row, int column) const { return around(&Knot::shown, leg, row, column); }
  static Swatch resting(int leg, int row, int column) {
    static const Pants laid;
    return laid.around(&Knot::at, leg, row, column);
  }
  /** Crossings with the same number are one point: the seams. */
  int knot(int leg, int row, int column) const { return spots_[slot(leg, row, column)]; }
  void forget() { settled_ = false; }

  /**
   * @param wind what blows past him, m/s
   * @param floor how high the ground is, measured along `up`
   * @param wet 1 in the water: the cloth floats, and goes slowly wherever the water goes
   */
  void update(double dt, const Body& body, Point wind, Point up, double floor, double wet = 0) {
    read(body);
    const Point first = spot_[0].goal;
    if (!settled_ || size(first - spot_[0].before) > 0.9) {
      reset();
      // Let it fall into its folds before anyone sees it.
      for (int k = 0; k < 90; k++) {
        if (k % 2 == 0) face(&Knot::at, &Knot::out);
        step(body[0], wind, up, floor, 1, wet);
      }
      for (Knot& k : spot_) k.old = k.at;
      left_ = 0;
    } else if (dt > 0) {
      left_ = std::min(left_ + dt, 0.05);
      const int steps = static_cast<int>(left_ / Step + 1e-6);
      left_ = std::max(0.0, left_ - steps * Step);
      for (int k = 1; k <= steps; k++) {
        clock_ += Step;
        for (Knot& knot : spot_) knot.old = knot.at;
        if (k % 2) face(&Knot::at, &Knot::out);
        step(body[0], wind, up, floor, static_cast<double>(k) / steps, wet);
      }
      if (steps)
        for (Knot& k : spot_) k.before = k.goal;
      double sum = 0;
      for (const Knot& k : spot_) sum += k.at.x;
      if (!std::isfinite(sum)) reset();
    }
    const double ahead = left_ / Step;
    for (Knot& k : spot_) k.shown = k.held ? k.goal : k.at + (k.at - k.old) * ahead;
  }

 private:
  static constexpr double Step = 1.0 / 120;
  static constexpr int Passes = 5;
  static constexpr double Reach = 0.05;  // farthest a point may move in one step
  static constexpr double Calm = 0.30;   // share of a correction that does not turn into speed
  static constexpr int Wide = CageColumns + 1;

  struct Knot {
    Point at, was, goal, before, old, shown;
    Point out;      // away from the leg
    Point outward;  // the same for the resting cloth
    double sink = 1e9;  // how far it may sink in round the hips, where the gathers keep it standing
    bool held = false;
    int leg = -1;  // -1 on the seams that both legs share
    int slot = 0;
  };
  struct Thread {
    int a, b;
    double length, stretch, squeeze;
  };

  std::vector<int> spots_;
  std::vector<Point> rest_;
  std::vector<Knot> spot_;
  std::vector<Thread> threads_;
  int count_ = 0;
  bool settled_ = false;
  double left_ = 0, clock_ = 0;

  // What the cloth lies on: from bone, to bone, and the radius at each. A little more than his legs.
  struct Solid {
    int from, to;
    double thick0, thick1;
  };
  static constexpr Solid Solids[5] = {{1, 2, .112, .086}, {2, 3, .086, .058}, {4, 5, .112, .086}, {5, 6, .086, .058}, {1, 4, .125, .125}};

  static int slot(int leg, int row, int column) { return (leg * CageRows + row) * Wide + column; }

  /** The knot beside, above or below another, also across a seam. */
  int beside(int leg, int row, int column) const {
    row = std::clamp(row, 0, CageRows - 1);
    if (column >= 0 && column <= CageColumns) return spots_[slot(leg, row, column)];
    const bool joined = row <= CageCrotch;
    const int other = joined ? 1 - leg : leg;
    return spots_[slot(other, row, (column < 0) == joined ? 1 : CageColumns - 1)];
  }

  void sew() {
    spots_.resize(2 * CageRows * Wide);
    for (int leg = 0; leg < 2; leg++)
      for (int row = 0; row < CageRows; row++)
        for (int column = 0; column < Wide; column++) {
          const int at = slot(leg, row, column);
          const bool edge = column == 0 || column == CageColumns;
          if (row == CageCrotch && edge) spots_[at] = leg || column ? spots_[row * Wide] : count_++;
          else if (row < CageCrotch && edge && leg) spots_[at] = spots_[slot(0, row, column)];
          else if (row > CageCrotch && column == CageColumns) spots_[at] = spots_[slot(leg, row, 0)];
          else spots_[at] = count_++;
        }
    rest_.resize(count_);
    spot_.resize(count_);
    for (int leg = 0; leg < 2; leg++)
      for (int row = 0; row < CageRows; row++)
        for (int column = 0; column < Wide; column++) {
          const int at = slot(leg, row, column);
          Knot& knot = spot_[spots_[at]];
          const CagePoint& from = Cage[at];
          rest_[spots_[at]] = {from.x * 1e-4, from.y * 1e-4, from.z * 1e-4};
          knot.slot = at;
          if (row < CageWaist || row >= CageRows - CageCuff) knot.held = true;
          if (row >= CageWaist && row <= CageCrotch + 1) knot.sink = (.008 + .014 * (row - CageWaist)) * CageScale + .22 * (1 - fullness(row));
          if (row > CageCrotch || (column && column < CageColumns)) knot.leg = leg;
        }
  }

  /** How much of the cage's width the cloth has in this row. The cage was cut so wide that it stood round him like a balloon. */
  static double fullness(int row) {
    const double t = std::clamp((row - CageWaist) / 6.0, 0.0, 1.0);
    return 1 - .27 * t * t * (3 - 2 * t);
  }

  /** Threads along and across hold their length but fold freely; diagonals and longer spans only soften the folds. */
  void weave() {
    std::set<std::pair<int, int>> known;
    const auto tie = [&](int a, int b, double stretch, double squeeze, double spare = 1) {
      if (a == b || (spot_[a].held && spot_[b].held) || !known.insert({std::min(a, b), std::max(a, b)}).second) return;
      threads_.push_back({a, b, size(rest_[a] - rest_[b]) * spare, stretch, squeeze});
    };
    for (const bool soft : {false, true})
      for (int leg = 0; leg < 2; leg++)
        for (int row = 0; row < CageRows; row++)
          for (int column = 0; column < Wide; column++) {
            const auto at = [&](int c, int r) { return spots_[slot(leg, row + r, column + c)]; };
            const bool below = row + 1 < CageRows, right = column < CageColumns;
            if (!soft) {
              if (below) tie(at(0, 0), at(0, 1), .85, .09, 1.05);
              if (right) tie(at(0, 0), at(1, 0), .75, .09, fullness(row));
              continue;
            }
            if (!right) continue;
            const double full = fullness(row);
            if (below) tie(at(0, 0), at(1, 1), .12, .03, .4 + .6 * full);
            if (below) tie(at(1, 0), at(0, 1), .12, .03, .4 + .6 * full);
            if (row + 2 < CageRows) tie(at(0, 0), at(0, 2), .10, .045);
            if (column + 2 <= CageColumns) tie(at(0, 0), at(2, 0), .10, .045, full);
          }
  }

  Swatch around(Point Knot::*place, int leg, int row, int column) const {
    const auto at = [&](int r, int c) { return spot_[beside(leg, r, c)].*place; };
    const Point across = at(row, column + 1) - at(row, column - 1), down = at(row + 1, column) - at(row - 1, column);
    Swatch result{spot_[beside(leg, row, column)].*place, {}, {}};
    result.out = unit(cross(down, across) * (leg ? -1.0 : 1.0), {1, 0, 0});
    result.down = unit(down - result.out * dot(down, result.out));
    return result;
  }

  void face(Point Knot::*place, Point Knot::*out) {
    for (Knot& k : spot_) k.*out = {};
    for (int leg = 0; leg < 2; leg++)
      for (int row = 0; row < CageRows; row++)
        for (int column = 0; column < Wide; column++) {
          const Point across = spot_[beside(leg, row, column + 1)].*place - spot_[beside(leg, row, column - 1)].*place;
          const Point down = spot_[beside(leg, row + 1, column)].*place - spot_[beside(leg, row - 1, column)].*place;
          Knot& k = spot_[beside(leg, row, column)];
          k.*out = k.*out + cross(down, across) * (leg ? -1.0 : 1.0);
        }
    for (Knot& k : spot_) k.*out = unit(k.*out, {1, 0, 0});
  }

  void read(const Body& body) {
    for (int i = 0; i < count_; i++) {
      Knot& k = spot_[i];
      const CagePoint& from = Cage[k.slot];
      k.goal = {};
      for (int n = 0; n < 3; n++) {
        if (!from.share[n]) continue;
        const Point p = rest_[i] - Point{CageStand[from.bone[n]][0], CageStand[from.bone[n]][1], CageStand[from.bone[n]][2]};
        const double* t = CageTurn[from.bone[n]];
        const Point seen{t[0] * p.x + t[1] * p.y + t[2] * p.z, t[3] * p.x + t[4] * p.y + t[5] * p.z, t[6] * p.x + t[7] * p.y + t[8] * p.z};
        k.goal = k.goal + body[from.bone[n]].place(seen) * (from.share[n] * 1e-3);
      }
    }
    face(&Knot::goal, &Knot::outward);
    for (int i = 0; i < 5; i++) {
      from_[i] = body[Solids[i].from].at;
      line_[i] = body[Solids[i].to].at - from_[i];
    }
  }
  Point from_[5], line_[5];

  void reset() {
    for (Knot& k : spot_) k.at = k.was = k.before = k.old = k.goal;
    settled_ = true;
  }

  static Point limited(Point p) { return {std::clamp(p.x, -Reach, Reach), std::clamp(p.y, -Reach, Reach), std::clamp(p.z, -Reach, Reach)}; }

  void step(const Bone& hips, Point wind, Point up, double floor, double blend, double wet) {
    const double speed = size(wind), flutter = std::clamp(speed / 10, 0.0, 1.0);
    const double puff = .3 + 15 * std::clamp(speed / 20, 0.0, 1.0);  // air caught inside
    const double thick = (1 + 2 * wet) / (1 + speed / 14), drag = 3.4 * thick, along = .9 * thick, weight = 9.8 * (1 - .96 * wet);
    for (int i = 0; i < count_; i++) {
      Knot& k = spot_[i];
      const Point goal = mix(k.before, k.goal, blend);
      if (k.held) {
        k.at = k.was = goal;
        continue;
      }
      const Point past = wind - (k.at - k.was) * (1 / Step);
      // Waves run down the cloth, faster in faster air.
      const Point& r = rest_[i];
      const double beat = clock_ * (6 + speed * 1.1) * (1 - .6 * wet), far = r.y * 13, round = r.x * 9 + r.z * 11;
      const double wave = flutter * (3 + speed * .95) * (std::sin(beat + far + round) + .6 * std::sin(beat * 1.7 + far * 1.9 - round * 1.6));
      // Cloth catches the air that meets it square on, and lets most of the rest slide by.
      const Point pull = k.out * (dot(past, k.out) * drag + puff + wave) + past * along - up * weight;
      const Point now = k.at;
      k.at = now + limited((now - k.was) * .985 + pull * (Step * Step));
      k.was = now;
      k.at = k.at + (goal - k.at) * .004;
    }
    for (int pass = 0; pass < Passes; pass++)
      for (const Thread& t : threads_) {
        Knot &a = spot_[t.a], &b = spot_[t.b];
        const Point line = b.at - a.at;
        const double far = size(line) + 1e-9, fa = a.held ? 0 : 1, fb = b.held ? 0 : 1;
        const Point pull = line * ((far - t.length) / far * (far > t.length ? t.stretch : t.squeeze) / (fa + fb));
        a.at = a.at + pull * fa;
        b.at = b.at - pull * fb;
        a.was = a.was + pull * (fa * Calm);
        b.was = b.was - pull * (fb * Calm);
      }
    for (Knot& k : spot_)
      if (!k.held) keep(k, hips, up, floor);
  }

  /** Off his legs, off the ground, and each leg on its own side. */
  void keep(Knot& k, const Bone& hips, Point up, double floor) const {
    Point p = k.at;
    bool touched = false;
    if (k.leg >= 0) {
      const double side = dot(p - hips.at, hips.axis[0]), over = k.leg ? side + .003 : .003 - side;
      if (over > 0) p = p + hips.axis[0] * ((k.leg ? -over : over) * .5);
    }
    for (int i = 0; i < 5; i++) {
      if (k.leg >= 0 && i < 4 && (i >= 2) != (k.leg == 1)) continue;
      const double t = std::clamp(dot(p - from_[i], line_[i]) / (dot(line_[i], line_[i]) + 1e-9), 0.0, 1.0);
      const Point base = from_[i] + line_[i] * t, away = p - base;
      const double thick = (Solids[i].thick0 + (Solids[i].thick1 - Solids[i].thick0) * t) * CageScale, far = size(away);
      if (far >= thick || far < 1e-6) continue;
      p = base + away * (thick / far);
      touched = true;
    }
    if (k.sink < 1) {
      // Slack cloth under the waistband folds outward, never into a hollow.
      const double under = -dot(p - k.goal, k.outward) - k.sink;
      if (under > 0) {
        p = p + k.outward * (under * .4);
        touched = true;
      }
    }
    const double low = floor - dot(p, up);
    if (low > 0) {
      p = p + up * low;
      touched = true;
    }
    k.at = p;
    if (touched) k.was = k.was + (p - k.was) * .25;
  }
};

}  // namespace flyermodel
