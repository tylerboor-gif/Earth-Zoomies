// What a landing does to the ground, on its own: checks that it stays sound, and with a folder as argument writes scenes for impact_look.mjs.
#include <cstdio>
#include <string>

#include "../Source/ZoomiesFlight/Core/ImpactFx.h"

using namespace zoomies;
static int failures = 0;
#define EXPECT(ok, what) do { if (!(ok)) { ++failures; std::printf("  FAIL line %d: %s\n", __LINE__, what); } } while (0)

static void sheet(FILE* f, const char* name, const std::vector<FxCorner>& corners, const std::vector<Vec>& facing, const std::vector<int>& triangles) {
  std::fprintf(f, "\"%s\":{\"corners\":[", name);
  for (size_t i = 0; i < corners.size(); ++i) {
    const FxCorner& c = corners[i];
    const Vec n = facing.empty() ? Vec{0, 0, 1} : facing[i];
    std::fprintf(f, "%s%.3f,%.3f,%.3f", i ? "," : "", c.at.x, c.at.y, c.at.z);
    for (int k = 0; k < 8; ++k) std::fprintf(f, ",%.3f", static_cast<double>(c.uv[static_cast<size_t>(k)]));
    std::fprintf(f, ",%.3f,%.3f,%.3f", n.x, n.y, n.z);
  }
  std::fprintf(f, "],\"triangles\":[");
  for (size_t i = 0; i < triangles.size(); ++i) std::fprintf(f, "%s%d", i ? "," : "", triangles[i]);
  std::fprintf(f, "]},");
}

static void save(const char* folder, const std::string& name, const ImpactFx& fx, Vec eye, double age, double strength, bool cracked, int soil = 0, Vec tint = {}) {
  if (!folder) return;
  FILE* f = std::fopen((std::string(folder) + "/impact-" + name + ".json").c_str(), "w");
  if (!f) { EXPECT(false, "could not write"); return; }
  std::fprintf(f, "{");
  std::vector<FxCorner> corners; std::vector<Vec> facing;
  fx.dust(corners); sheet(f, "dust", corners, {}, WaterFx::quads(ImpactFx::kPuffs));
  fx.stones(corners, facing); sheet(f, "stones", corners, facing, ImpactFx::stoneTriangles());
  // As in ZoomiesImpactFxComponent.
  const double open = clamp(age / 0.16, 0, 1);
  std::fprintf(f, "\"Size\":%f,\"Reach\":%f,\"Seed\":0.37,\"Soil\":%d,\"Fade\":%d,\"Tint\":[%f,%f,%f],\"eye\":[%f,%f,%f]}\n", lerp(3.2, 8.5, strength), 1 - (1 - open) * (1 - open), soil, cracked, tint.x, tint.y, tint.z, eye.x, eye.y, eye.z);
  std::fclose(f);
}

int main(int count, char** words) {
  const char* folder = count > 1 ? words[1] : nullptr;
  const Vec eye{-6.5, 2.2, 1.7}, up{0, 0, 1};
  const struct { Footing footing; const char* name; int soil; Vec tint; } grounds[] = {{Footing::Paving, "", 0, {}}, {Footing::Turf, "lawn-", 1, {}}, {Footing::Turf, "dry-", 1, {0.16, 0.14, 0.06}}, {Footing::Earth, "earth-", 2, {0.34, 0.24, 0.15}}, {Footing::Rock, "rock-", 0, {0.36, 0.2, 0.12}}, {Footing::Roof, "roof-", -1, {0.15, 0.12, 0.1}}, {Footing::Deck, "deck-", -2, {0.3, 0.3, 0.29}}};
  for (const auto& ground : grounds) for (const double strength : {0.35, 1.0}) {
    ImpactFx fx;
    fx.slam({}, up, strength, ground.footing, ground.tint);
    double t = 0, high = 0, wide = 0, foldest = 0;
    size_t shot = 0;
    const double shots[] = {0.05, 0.2, 0.6, 1.5, 5};
    std::vector<FxCorner> out; std::vector<Vec> facing;
    const std::vector<int> three = ImpactFx::stoneTriangles();
    for (int i = 0; i < 60 * 40; ++i) {
      fx.update(1 / 60.0, eye);
      t += 1 / 60.0;
      if (i == 3) { EXPECT(fx.puffs() > 80 && fx.stonesLeft() > 30, "dust and stones"); }
      if (i % 10 == 0) {
        fx.stones(out, facing);
        // Every stone shows its outside. A fold in a clod may turn a small square or two away from its light.
        const size_t each = three.size() / ImpactFx::kStones;
        size_t folds = 0, sides = 0;
        for (size_t k = 0; k < three.size(); k += each) {
          const Vec heart = out[static_cast<size_t>(three[k])].at;
          double volume = 0, skin = 0;
          for (size_t m = k; m < k + each; m += 3) {
            const size_t a = static_cast<size_t>(three[m]), b = static_cast<size_t>(three[m + 1]), c = static_cast<size_t>(three[m + 2]);
            const Vec face = cross(out[c].at - out[a].at, out[b].at - out[a].at);
            volume += dot(face, out[a].at - heart);
            skin += length(face);
            if (length(face) > 1e-12) { ++sides; folds += dot(face, facing[a] + facing[b] + facing[c]) < 0; }
          }
          if (skin > 0 && volume <= 0) { EXPECT(false, "a stone is inside out"); break; }
        }
        if (sides) foldest = std::max(foldest, static_cast<double>(folds) / static_cast<double>(sides));
        for (const FxCorner& c : out) {
          if (!std::isfinite(c.at.x + c.at.y + c.at.z)) { EXPECT(false, "not a number"); break; }
          high = std::max(high, c.at.z);
          if (c.at.z < -0.75) { EXPECT(false, "a stone fell through the ground"); break; }
        }
        fx.dust(out);
        // Unreal lights the back of a card from below: every puff must show the camera its front.
        const std::vector<int> cards = WaterFx::quads(static_cast<int>(out.size() / 4));
        for (size_t k = 0; k + 2 < cards.size(); k += 3) {
          const Vec a = out[static_cast<size_t>(cards[k])].at, b = out[static_cast<size_t>(cards[k + 1])].at, c = out[static_cast<size_t>(cards[k + 2])].at;
          if (dot(cross(c - a, b - a), eye - a) < -1e-9) { EXPECT(false, "a puff shows its back"); break; }
        }
        for (const FxCorner& c : out) wide = std::max(wide, std::hypot(c.at.x, c.at.y));
      }
      if (shot < 5 && t >= shots[shot]) {
        save(folder, std::string(ground.name) + (strength < 0.5 ? "small-" : "hard-") + std::to_string(shot), fx, eye, t, strength, true, ground.soil, ground.tint);
        ++shot;
      }
    }
    std::printf("  landing of strength %.2f: stones %.1f m high, dust %.1f m wide, %.1f%% folds\n", strength, high, wide, foldest * 100);
    EXPECT(foldest < 0.03, "stones are folded");
    EXPECT(fx.puffs() == 0 && fx.stonesLeft() == 0, "in the end it is all gone");
  }
  {
    ImpactFx fx;
    fx.kick({}, up, {20, 0, 0}, 1);
    for (int i = 0; i < 18; ++i) fx.update(1 / 60.0, eye);
    save(folder, "takeoff", fx, eye, 1, 0, false);
    EXPECT(fx.puffs() > 20 && fx.stonesLeft() == 0, "a take-off only raises dust");
  }
  // On a roof beside its ridge: what comes off lies on either slope or on the lawn, and nothing hangs in the air.
  for (const Footing footing : {Footing::Roof, Footing::Paving}) {
    const double fall = std::tan(0.55), side = 1;
    const auto height = [&](Vec v) { return std::fabs(v.y) > 5 || std::fabs(v.x) > 7 ? -6.0 : -std::fabs(v.y - side) * fall; };
    ImpactFx fx;
    const Vec out = unit({0, -std::sin(0.55), std::cos(0.55)}, up), at{0, 0, height({0, 0, 0})};
    fx.slam(at, out, 1, footing, {}, [&](Vec spot, double deep, Vec& found, Vec& facing) {
      for (double d = 0; d < deep; d += 0.005) {
        const Vec v = spot - out * d;
        if (v.z > height(v)) continue;
        found = v;
        facing = height(v) < -5.9 ? up : unit({0, (v.y > side ? 1 : -1) * std::sin(0.55), std::cos(0.55)}, up);
        return true;
      }
      return false;
    });
    for (int i = 0; i < 60 * 15; ++i) fx.update(1 / 60.0, eye);
    std::vector<FxCorner> corners; std::vector<Vec> facing;
    fx.stones(corners, facing);
    int lying = 0, astray = 0;
    for (size_t k = 0; k < corners.size(); k += ImpactFx::kStoneCorners) {
      Vec low{}, high{};
      double least = 1e9, most = -1e9;
      for (size_t i = k; i < k + ImpactFx::kStoneCorners; ++i) {
        const Vec v = fx.origin() + fx.x() * corners[i].at.x + fx.y() * corners[i].at.y + fx.up() * corners[i].at.z;
        const double above = v.z - height(v);
        if (above < least) least = above, low = v;
        if (above > most) most = above, high = v;
      }
      if (length(high - low) < 1e-6) continue;
      ++lying;
      if (least > 0.2) ++astray;
    }
    std::printf("  on a ridge: %d pieces lie there, %d of them in the air\n", lying, astray);
    EXPECT(lying > 20 && astray * 20 <= lying, "pieces lie on the roof");
  }
  // The origin and the axes move: nothing changes in its own frame.
  ImpactFx a, b;
  a.slam({5, 6, 7}, up, 0.7); b.slam({5, 6, 7}, up, 0.7);
  const Vec x{0, 1, 0}, y{0, 0, 1}, z{1, 0, 0}, off{100, -50, 20};
  const auto moved = [&](Vec v) { return x * v.x + y * v.y + z * v.z + off; };
  for (int i = 0; i < 60; ++i) {
    a.update(1 / 60.0, eye);
    if (i == 30) b.rebase(x, y, z, off);
    b.update(1 / 60.0, i >= 30 ? moved(eye) : eye);
  }
  std::vector<FxCorner> one, two; std::vector<Vec> n, m;
  double apart = 0;
  a.stones(one, n); b.stones(two, m);
  for (size_t i = 0; i < one.size(); ++i) apart = std::max(apart, length(one[i].at - two[i].at));
  a.dust(one); b.dust(two);
  for (size_t i = 0; i < one.size(); ++i) apart = std::max(apart, length(one[i].at - two[i].at));
  EXPECT(apart < 1e-6, "a moved origin changes nothing");
  std::printf(failures ? "%d impact checks failed\n" : "all impact checks passed\n", failures);
  return failures ? 1 : 0;
}
