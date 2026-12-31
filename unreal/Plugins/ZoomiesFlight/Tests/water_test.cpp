// The water's reaction on its own: checks that it stays sound, and with a folder as argument writes scenes for water_look.mjs.
#include <cstdio>
#include <functional>
#include <string>

#include "../Source/ZoomiesFlight/Core/WaterFx.h"

using namespace zoomies;
static int failures = 0;
#define EXPECT(ok, what) do { if (!(ok)) { ++failures; std::printf("  FAIL line %d: %s\n", __LINE__, what); } } while (0)

struct Scene {
  WaterFx fx;
  WaterLook look;
  Vec camera{-5, 0.8, 1.9};  // from the spot on the water below him
  double most = 0;
  void go(double seconds, std::function<void(double)> each = [](double) {}) {
    for (int i = 0; i < seconds * 60; ++i) {
      each(i / 60.0);
      look.surface += flatten(look.velocity, look.up) * (1 / 60.0);
      look.eye = look.surface + camera;
      fx.update(1 / 60.0, look);
      std::vector<FxCorner> out;
      fx.wake(out); fx.rings(out); fx.spray(out);
      for (const FxCorner& c : out) {
        if (!std::isfinite(c.at.x + c.at.y + c.at.z)) { EXPECT(false, "not a number"); return; }
        most = std::max(most, c.at.z);
      }
      // Unreal lights the back of a card from below: every sheet must show its front to whoever looks down on it.
      std::vector<int> three;
      const auto faces = [&](const char* name) {
        for (size_t k = 0; k + 2 < three.size(); k += 3) {
          const Vec a = out[static_cast<size_t>(three[k])].at, b = out[static_cast<size_t>(three[k + 1])].at, c = out[static_cast<size_t>(three[k + 2])].at;
          if (cross(c - a, b - a).z < -1e-6) { EXPECT(false, name); return; }
        }
      };
      fx.patch(out, three); faces("the water below him shows its back");
      fx.wake(out); three = WaterFx::wakeTriangles(); faces("the wake shows its back");
      fx.rings(out); three = WaterFx::quads(WaterFx::kRings); faces("a ring shows its back");
      fx.spray(out); three = WaterFx::quads(WaterFx::kDrops);
      for (size_t k = 0; look.up.z > 0.99 && k + 2 < three.size(); k += 3) {  // the camera is given in the first axes
        const Vec a = out[static_cast<size_t>(three[k])].at, b = out[static_cast<size_t>(three[k + 1])].at, c = out[static_cast<size_t>(three[k + 2])].at;
        if (dot(cross(c - a, b - a), camera - a) < -1e-6) { EXPECT(false, "a drop shows its back"); break; }
      }
    }
  }
};

static void sheet(FILE* f, const char* name, const std::vector<FxCorner>& corners, const std::vector<int>& triangles) {
  std::fprintf(f, "\"%s\":{\"corners\":[", name);
  for (size_t i = 0; i < corners.size(); ++i) {
    const FxCorner& c = corners[i];
    std::fprintf(f, "%s%.3f,%.3f,%.3f", i ? "," : "", c.at.x, c.at.y, c.at.z);
    for (int k = 0; k < 6; ++k) std::fprintf(f, ",%.3f", static_cast<double>(c.uv[static_cast<size_t>(k)]));
  }
  std::fprintf(f, "],\"triangles\":[");
  for (size_t i = 0; i < triangles.size(); ++i) std::fprintf(f, "%s%d", i ? "," : "", triangles[i]);
  std::fprintf(f, "]},");
}

static void save(const char* folder, const char* name, const Scene& s, double lower, double flat) {
  if (!folder) return;
  FILE* f = std::fopen((std::string(folder) + "/" + name + ".json").c_str(), "w");
  if (!f) { EXPECT(false, "could not write"); return; }
  std::fprintf(f, "{");
  std::vector<FxCorner> corners; std::vector<int> triangles;
  s.fx.patch(corners, triangles); sheet(f, "patch", corners, triangles);
  s.fx.wake(corners); sheet(f, "wake", corners, WaterFx::wakeTriangles());
  s.fx.rings(corners); sheet(f, "rings", corners, WaterFx::quads(WaterFx::kRings));
  s.fx.spray(corners); sheet(f, "spray", corners, WaterFx::quads(WaterFx::kDrops));
  std::fprintf(f, "\"Push\":%f,\"Churn\":%f,\"Fast\":%f,\"Clock\":%f,\"Drift\":[%f,%f],\"Along\":[%f,%f],\"eye\":[%f,%f,%f],\"boots\":%f,\"flat\":%f}\n",
               s.fx.push(), s.fx.churn(), s.fx.fast(), s.fx.clock(), s.fx.driftX(), s.fx.driftY(), s.fx.alongX(), s.fx.alongY(), s.camera.x, s.camera.y, s.camera.z, lower, flat);
  std::fclose(f);
}

int main(int count, char** words) {
  const char* folder = count > 1 ? words[1] : nullptr;
  Scene h; h.look.over = true; h.look.clearance = 1.15; h.go(4); save(folder, "hover", h, 1.15, 0);
  EXPECT(h.fx.push() > 0.8 && h.fx.drops() > 100 && h.fx.showsRings() && !h.fx.showsWake(), "a hover presses the water down");
  Scene s; s.look.over = true; s.look.clearance = 1.2; s.look.velocity = {40, 0, 0}; s.go(4); save(folder, "skim", s, 1.2, 1);
  EXPECT(s.fx.showsWake() && s.fx.drops() > 150, "skimming leaves a wake"); std::printf("  skimming at 40 m/s: %d drops, %.1f m high\n", s.fx.drops(), s.most);
  Scene b = s; b.camera = {-9, 2, 5}; b.look.clearance = 8; b.look.velocity = {345, 0, 0}; b.go(4); save(folder, "mach1", b, 8, 1);
  EXPECT(b.fx.showsWake() && b.fx.drops() > 300, "so does a fast pass 8 m up"); std::printf("  Mach 1 at 8 m: %d drops, %.1f m high\n", b.fx.drops(), b.most);
  b.look.clearance = 300; b.look.over = true; b.go(6); EXPECT(!b.fx.showsWake() && !b.fx.showsPatch() && b.fx.drops() == 0, "high up it all goes quiet");
  Scene p; p.camera = {-9, 1, 3}; p.look.in = p.look.under = true; p.look.over = true; p.look.clearance = 0; p.go(0.02); p.fx.splash(0.9); p.go(0.35); save(folder, "splash-early", p, -3, 0);
  p.go(0.5); save(folder, "splash-late", p, -3, 0); std::printf("  hard splash: %d drops, %.1f m high\n", p.fx.drops(), p.most); EXPECT(p.fx.drops() > 500 && p.most > 8, "a hard splash");
  Scene w; w.look.in = w.look.over = true; w.look.clearance = 0; w.go(4); save(folder, "float", w, -1.38, 0);
  w.look.velocity = {4, 0, 0}; w.go(4); save(folder, "swim", w, -0.95, 1); EXPECT(w.fx.showsRings() && w.fx.drops() > 5, "swimming stirs the water");
  w.look.velocity = {14, 0, 0}; w.go(4); save(folder, "swim-fast", w, -0.95, 1); EXPECT(w.fx.showsWake(), "swimming fast leaves a wake");
  // The origin and the axes move: nothing changes in his own frame.
  Scene a = s, c = s; const Vec x{0, 1, 0}, y{0, 0, 1}, z{1, 0, 0}, off{100, -50, 20};
  const auto turned = [&](Vec v) { return x * v.x + y * v.y + z * v.z; };
  c.fx.rebase(x, y, z, off); c.look.up = turned(c.look.up); c.look.velocity = turned(c.look.velocity); c.look.facing = turned(c.look.facing);
  c.look.surface = turned(c.look.surface) + off; c.camera = turned(c.camera); a.go(1); c.go(1);
  std::vector<FxCorner> one, two; a.fx.spray(one); c.fx.spray(two); double apart = 0; for (size_t i = 0; i < one.size(); ++i) apart = std::max(apart, length(one[i].at - two[i].at));
  EXPECT(apart < 1e-6 && a.fx.drops() == c.fx.drops(), "moving the origin changes nothing");
  h.look.surface += Vec{9000, 0, 0}; h.go(0.02); EXPECT(h.fx.drops() < 40, "nothing follows him to another place");
  std::printf(failures ? "%d water checks FAILED\n" : "All water checks passed\n", failures);
  return failures ? 1 : 0;
}
