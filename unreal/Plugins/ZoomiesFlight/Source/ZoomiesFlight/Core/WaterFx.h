#pragma once
// What water does around him: a pressed-down patch under a hover, sheets of spray and a foaming wake when he
// skims, a crown and a column when he goes in. As in the browser game's src/flyer/water.js. Plain C++, metres.
// Everything on the water is kept in world places, and drawn round a frame that lies on the surface under him.
#include <array>
#include <cstdint>
#include <vector>

#include "Vec.h"

namespace zoomies {

struct WaterLook {
  bool over = false;      // water is what lies below him
  Vec surface;            // the spot on it straight below him
  Vec up{0, 0, 1};
  Vec velocity;
  Vec facing{1, 0, 0};
  double clearance = 1e9; // from his boots to it
  bool in = false;        // swimming or floating
  bool under = false;     // out of sight below
  Vec eye;                // the camera
};

/** A corner. uv holds four pairs, whose meaning differs by sheet: see Content/Python/zoomiesflight_setup.py. */
struct FxCorner {
  Vec at;  // in the frame: x, y along the water, z up
  std::array<float, 8> uv{};
};

class WaterFx {
 public:
  static constexpr int kDrops = 2200, kRings = 16, kWake = 96, kAcross = 7;
  static constexpr int kPatchRings = 44, kPatchSpokes = 72;
  static constexpr double kPatchReach = 15, kWakeLife = 5;

  WaterFx() : drops_(kDrops), rings_(kRings) {}

  void update(double dt, const WaterLook& look);
  /** A crown, a column and spreading rings where he is. Strength runs from 0 to 1. */
  void splash(double strength);
  void clear();
  void rebase(Vec newX, Vec newY, Vec newZ, Vec offset);

  // The frame.
  Vec origin() const { return origin_; }
  Vec x() const { return x_; }
  Vec y() const { return cross(up_, x_); }
  Vec up() const { return up_; }

  // Drawing. Sheets always have the same number of corners: what isn't there has no size.
  void patch(std::vector<FxCorner>& out, std::vector<int>& triangles) const;  // never changes
  void wake(std::vector<FxCorner>& out) const;
  void rings(std::vector<FxCorner>& out) const;
  void spray(std::vector<FxCorner>& out) const;
  static std::vector<int> wakeTriangles();
  static std::vector<int> quads(int count);

  bool showsPatch() const { return push_ > 0.01 || churn_ > 0.01; }
  bool showsWake() const { return wakeShows_; }
  bool showsRings() const { return ringsShow_; }
  int drops() const { return alive_; }
  double push() const { return push_; }
  double churn() const { return churn_; }
  double fast() const { return fast_; }
  double clock() const { return clock_; }
  double driftX() const { return driftX_; }
  double driftY() const { return driftY_; }
  double alongX() const { return dot(along_, x_); }
  double alongY() const { return dot(along_, y()); }
  /** 0 to 1, for sound: how much water he is throwing about. */
  double loudness() const { return loud_; }

 private:
  struct Drop { Vec at, velocity; double age = 0, life = 0, size = 0, alpha = 0, drag = 0, seed = 0; };
  struct Ring { Vec at; double age = 0, life = 1, grow = 1, strength = 0, seed = 0; };
  struct Point { Vec at, side; double age = 0, strength = 0, speed = 0; };

  double chance() { seed_ ^= seed_ << 13; seed_ ^= seed_ >> 17; seed_ ^= seed_ << 5; return seed_ / 4294967296.0; }
  double between(double low, double high) { return low + (high - low) * chance(); }
  /** Mostly fine droplets, with a few heavy ones. */
  double bead(double fine, double heavy) { return fine + (heavy - fine) * std::pow(chance(), 5); }
  Vec round(double angle) const { return x_ * std::cos(angle) + y() * std::sin(angle); }
  void emit(Vec at, Vec velocity, double size, double life, double alpha, double drag = 1.2);
  void ring(Vec at, double strength, double grow, double life);
  Vec local(Vec at) const { const Vec d = at - origin_; return {dot(d, x_), dot(d, y()), dot(d, up_)}; }
  void layWake(double dt, double strength, double speed);

  std::vector<Drop> drops_;
  std::vector<Ring> rings_;
  std::vector<Point> wake_;  // newest first
  Vec origin_, up_{0, 0, 1}, x_{1, 0, 0}, along_{1, 0, 0}, velocity_, eye_;
  std::uint32_t seed_ = 2463534242u;
  int nextDrop_ = 0, nextRing_ = 0, alive_ = 0;
  bool started_ = false, wakeShows_ = false, ringsShow_ = false;
  double push_ = 0, churn_ = 0, fast_ = 0, clock_ = 0, driftX_ = 0, driftY_ = 0, loud_ = 0;
  double sprayDue_ = 0, ringDue_ = 0, kickDue_ = 0;
};

}  // namespace zoomies
