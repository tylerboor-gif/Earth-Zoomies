#pragma once
// What a landing does to the ground: slabs that break and tip up around him, stones that fly and bounce, and dust that
// rolls outwards. The cracks themselves are a decal, see ZoomiesImpactFxComponent. Plain C++, metres.
#include <cstdint>
#include <vector>

#include "WaterFx.h"

namespace zoomies {

/** What he lands on. Paving also stands for roofs and for all that nobody knows. */
enum class Footing : std::uint8_t { Paving, Turf, Earth, Rock };

class ImpactFx {
 public:
  static constexpr int kPuffs = 420, kStones = 300;
  static constexpr int kCuts = 3, kSideCorners = (kCuts + 1) * (kCuts + 1), kStoneCorners = 6 * kSideCorners;
  static constexpr double kSlabLife = 30;

  ImpactFx() : puffs_(kPuffs), stones_(kStones), shape_(static_cast<size_t>(kStones) * kStoneCorners), turned_(shape_.size()) {}

  void update(double dt, Vec eye);
  /** He comes down hard: at is on the ground, out points away from it. Strength from 0 to 1. Tint: the colour of turf, earth or rock there, linear, or nothing. */
  void slam(Vec at, Vec out, double strength, Footing footing = Footing::Paving, Vec tint = {});
  /** A little dust: a take-off, a touchdown, boots that scuff. Along is the way he goes. */
  void kick(Vec at, Vec out, Vec along, double strength);
  void clear();
  void rebase(Vec newX, Vec newY, Vec newZ, Vec offset);

  // The frame in which the corners are given. It lies where he last touched the ground.
  Vec origin() const { return origin_; }
  Vec x() const { return x_; }
  Vec y() const { return cross(up_, x_); }
  Vec up() const { return up_; }

  // Drawing. Always the same number of corners: what isn't there has no size.
  /** uv: place in the puff, then seed and how much of it is left, then how much of it is earth. */
  void dust(std::vector<FxCorner>& out) const;
  /** Six sides each, cut into small squares, with the way each corner faces. uv: place on the side, then seed and whether it was the top, then what it is: 0 hard, 1 soil under turf, 2 bare earth. The last three: its tint. */
  void stones(std::vector<FxCorner>& out, std::vector<Vec>& facing) const;
  static std::vector<int> stoneTriangles();
  /** Did any stone move since the last call? If not, what was drawn is still right. */
  bool takeStonesMoved() { const bool was = stonesMoved_; stonesMoved_ = false; return was; }
  int puffs() const { return puffsAlive_; }
  int stonesLeft() const { return stonesAlive_; }

 private:
  struct Puff { Vec at, velocity; double age = 0, life = 0, size = 0, grow = 0, alpha = 0, earth = 0, seed = 0; };
  struct Stone {
    Vec at, velocity, floor, out, size, long_, flat;  // long_ and flat are two of its own axes, floor a spot on the ground below
    Vec axis;
    double spin = 0, age = 0, life = 0, seed = 0, rise = 0;  // rise: a slab, which only tips up
    bool soil = false, turf = false, rock = false, bare = false;  // turf: soil with grass on its top; bare: earth where no grass grows
    Vec tint;
  };
  double chance() { seed_ ^= seed_ << 13; seed_ ^= seed_ >> 17; seed_ ^= seed_ << 5; return seed_ / 4294967296.0; }
  double between(double low, double high) { return low + (high - low) * chance(); }
  void puff(Vec at, Vec velocity, double size, double grow, double life, double alpha, double earth);
  void frame(Vec at, Vec out);
  void form(size_t index);
  static Vec shaped(const Stone& b, Vec pick);
  static const std::vector<int>& oneStone();
  Vec round(double angle) const { return x_ * std::cos(angle) + y() * std::sin(angle); }
  Vec local(Vec v) const { return {dot(v, x_), dot(v, y()), dot(v, up_)}; }

  std::vector<Puff> puffs_;
  std::vector<Stone> stones_;
  std::vector<Vec> shape_, turned_;  // of every corner of every stone, in its own axes: where it is, and which way it faces
  bool stonesMoved_ = true;
  Vec origin_, up_{0, 0, 1}, x_{1, 0, 0}, eye_;
  std::uint32_t seed_ = 88675123u;
  int nextPuff_ = 0, nextStone_ = 0, puffsAlive_ = 0, stonesAlive_ = 0;
};

}  // namespace zoomies
