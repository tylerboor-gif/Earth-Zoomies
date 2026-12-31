#pragma once
// Swings the chains of bones in his hair. The same model as src/flyer/hair.js in the browser game,
// with fewer strands. Metres and seconds, any axes. No Unreal types.
#include <algorithm>
#include <array>
#include <cmath>
#include <vector>

#include "FlyerPoint.h"

namespace flyermodel {

/** A round limb between two points. */
struct Limb {
  Point from, to;
  double thick0 = 0, thick1 = 0;
};

/** The head: an ellipsoid with its own axes. */
struct Skull {
  Point center;
  Point axis[3]{{1, 0, 0}, {0, 1, 0}, {0, 0, 1}};  // the last one toward the crown
  double radius[3]{0.1, 0.1, 0.1};
};

class Hair {
 public:
  static constexpr int Joints = 5;  // four bones and the tip of the last
  using Chain = std::array<Point, Joints>;

  /** Where the hair is now. The first joint is always where the head holds it. */
  const std::vector<Chain>& chains() const { return now_; }
  void forget() { now_.clear(); }

  /**
   * @param held where each joint would be if the hair were combed and stiff
   * @param air what blows past him, m/s
   * @param up away from the ground
   * @param wet 1 under water: it floats, and goes slowly wherever the water goes
   */
  void update(double dt, const std::vector<Chain>& held, Point air, Point up, bool afoot, const Skull& skull, std::vector<Limb> limbs, double wet = 0) {
    if (now_.size() != held.size() || held.empty() || size(held[0][0] - goal_[0][0]) > 0.9 || !std::isfinite(now_.back().back().x)) {
      now_ = before_ = goal_ = held;
      fit(limbs);
      left_ = 0;
      return;
    }
    if (dt <= 0) return;
    for (size_t i = 0; i < limbs.size() && i < room_.size(); i++) {
      limbs[i].thick0 *= room_[i];
      limbs[i].thick1 *= room_[i];
    }
    top_ += ((afoot ? 7.0 : 22.0) - top_) * (1 - std::exp(-dt * 3));
    left_ = std::min(left_ + dt, 0.05);
    const int steps = static_cast<int>(left_ / Step);
    if (!steps) return;
    left_ -= steps * Step;
    const std::vector<Chain> from = goal_;
    for (int k = 1; k <= steps; k++) {
      clock_ += Step;
      const double t = static_cast<double>(k) / steps;
      for (size_t c = 0; c < held.size(); c++)
        for (int j = 0; j < Joints; j++) goal_[c][j] = from[c][j] + (held[c][j] - from[c][j]) * t;
      step(air, up, skull, limbs, wet);
    }
  }

 private:
  static constexpr double Step = 1.0 / 120;
  static constexpr double Carry = 0.85;  // share of the head's bobbing that the hair simply goes along with
  static constexpr double Calm = 0.85;   // share of a length correction that must not turn into speed, or the ends whip up
  std::vector<Chain> now_, before_, goal_;
  std::vector<double> room_;
  double left_ = 0, clock_ = 0, top_ = 8;

  /** The combed hair may lie closer than these round shapes. Never push it off its place. */
  void fit(const std::vector<Limb>& limbs) {
    room_.assign(limbs.size(), 1);
    for (size_t i = 0; i < limbs.size(); i++) {
      for (const Chain& chain : now_)
        for (int j = 1; j < Joints; j++) {
          double thick;
          const Point away = chain[j] - nearest(limbs[i], chain[j], thick);
          room_[i] = std::min(room_[i], size(away) / thick);
        }
      room_[i] = std::max(0.6, room_[i] * 0.99);
    }
  }

  static Point nearest(const Limb& limb, Point p, double& thick) {
    const Point line = limb.to - limb.from;
    const double t = std::clamp(dot(p - limb.from, line) / (dot(line, line) + 1e-9), 0.0, 1.0);
    thick = limb.thick0 + (limb.thick1 - limb.thick0) * t;
    return limb.from + line * t;
  }

  void step(Point air, Point up, const Skull& skull, const std::vector<Limb>& limbs, double wet) {
    // On foot the hair streams at a slant; in flight it lies along his back.
    const double blowing = size(air), slowed = top_ / (top_ + blowing);
    const Point wind = air * slowed;
    const double speed = blowing * slowed, flutter = std::clamp(speed / 12, 0.0, 1.0) + 0.12 * wet;
    const double weight = 9.8 * (1 - 1.35 * wet), thick = 1 + 3 * wet;  // more lift than real hair has, or nobody would see it
    const Point force = wind * (2.6 * thick) - up * weight;
    const Point way = force * (1 / (size(force) + 1e-9));
    const double taut = 0.35 * std::clamp(speed / 6, 0.0, 1.0);

    for (size_t c = 0; c < now_.size(); c++) {
      Chain &now = now_[c], &before = before_[c];
      const Chain& goal = goal_[c];
      const Point lift = (goal[0] - now[0]) * Carry;
      for (int j = 0; j < Joints; j++) {
        now[j] = now[j] + lift;
        before[j] = before[j] + lift;
      }
      now[0] = before[0] = goal[0];
      const double own = c * 0.9;
      for (int j = 1; j < Joints; j++) {
        const double v = 0.22 + 0.78 * j / (Joints - 1.0);
        const Point pace = (now[j] - before[j]) * (1 / Step);
        const double drag = 2.6 * thick * (0.25 + 0.75 * std::min(1.0, v * 1.8));
        const double beat = clock_ * (5 + speed * 0.9) * (1 - 0.7 * wet) - v * 6.5, swirl = flutter * v * (2.5 + speed * 0.55);
        const Point eddy{std::sin(beat + own) + 0.5 * std::sin(beat * 1.9 + own * 3.1), 0.8 * std::sin(beat * 1.13 + own * 1.7), 0.8 * std::sin(beat * 0.87 + own * 2.3)};
        // It was combed while it hung, so its own set carries its weight while he holds his head up; the ends hang free.
        const Point set = skull.axis[2] * (std::max(weight, 0.0) * (1 - 0.7 * v));
        const Point pull = (wind - pace) * drag - up * weight + set + eddy * swirl;
        const Point was = now[j];
        Point move = (now[j] - before[j]) * 0.975 + pull * (Step * Step);
        const double far = size(move);
        if (far > 0.05) move = move * (0.05 / far);
        now[j] = now[j] + move;
        before[j] = was;
        // It remembers how it was combed, most of all at the roots.
        now[j] = now[j] + (goal[j] - now[j]) * (0.16 * std::pow(1 - v, 4) + 0.006 * (1 - 0.8 * wet));
        if (taut > 0 && j > 1) {
          const double link = size(goal[j] - goal[j - 1]);
          const Point bend = now[j - 1] - now[j - 2];
          const Point straight = now[j - 1] + bend * (0.4 * link / (size(bend) + 1e-9)) + way * (0.6 * link);
          now[j] = now[j] + (straight - now[j]) * (taut * v);
        }
      }
      for (int pass = 0; pass < 3; pass++)
        for (int j = 1; j < Joints; j++) {
          const Point line = now[j] - now[j - 1];
          const double pull = size(goal[j] - goal[j - 1]) / (size(line) + 1e-9);
          before[j] = before[j] + line * ((pull - 1) * Calm);
          Point p = now[j - 1] + line * pull;
          p = clear(p, skull, limbs, before[j]);
          now[j] = p;
        }
    }
  }

  static Point clear(Point p, const Skull& skull, const std::vector<Limb>& limbs, Point& before) {
    bool touched = false;
    const Point from = p - skull.center;
    double local[3], inside = 0;
    for (int a = 0; a < 3; a++) {
      local[a] = dot(from, skull.axis[a]) / skull.radius[a];
      inside += local[a] * local[a];
    }
    inside = std::sqrt(inside);
    if (inside < 1 && inside > 1e-6) {
      p = skull.center;
      for (int a = 0; a < 3; a++) p = p + skull.axis[a] * (local[a] / inside * skull.radius[a]);
      touched = true;
    }
    for (const Limb& limb : limbs) {
      double thick;
      const Point base = nearest(limb, p, thick), away = p - base;
      const double far = size(away);
      if (far >= thick || far < 1e-6) continue;
      p = base + away * (thick / far);
      touched = true;
    }
    if (touched) before = before + (p - before) * 0.08;
    return p;
  }
};

/**
 * A strand of hair in a fall, for a camera at his eyes: now and then a gust whips it into the edge of the picture.
 * Even numbers hang on his left, odd ones on his right. Metres from the eyes: x to his left, y ahead, z up.
 */
constexpr int LooseLocks = 6;

inline std::array<Point, Hair::Joints> looseLock(double clock, int number) {
  constexpr double Link = 0.078;
  const double side = number % 2 ? -1.0 : 1.0;
  const int row = number / 2;  // 0 hangs at his temple, the next ones nearer the parting
  const double seed = number * 13.7, haste = 1.0 + 0.13 * row;
  // Each lock blows on its own, and most of the time not at all.
  const auto gust = [seed, haste](double t) {
    const double v = std::sin(t * 2.3 * haste + seed) * 0.6 + std::sin(t * 3.7 * haste + seed * 2) * 0.4;
    const double s = std::clamp((v - 0.25) / 0.45, 0.0, 1.0);
    return s * s * (3 - 2 * s);
  };
  std::array<Point, Hair::Joints> lock;
  lock[0] = {side * (0.15 - 0.035 * row), -0.02, 0.085 + 0.02 * row};
  for (int j = 1; j < Hair::Joints; j++) {
    // The tip follows late, and flutters most.
    const double late = clock - j * 0.07, blown = gust(late);
    const double turn = (1 - blown) * -1.9 + blown * (0.04 + (0.07 - 0.03 * row) * j);  // 0 is straight ahead, more is inward
    const double lift = 0.75 * (1 - blown) - (0.12 - 0.06 * row) * blown + 0.09 * j * std::sin(late * (21 + 3 * row) + seed);
    lock[j] = lock[j - 1] + Point{-side * std::sin(turn) * std::cos(lift), std::cos(turn) * std::cos(lift), std::sin(lift)} * Link;
  }
  return lock;
}

}  // namespace flyermodel
