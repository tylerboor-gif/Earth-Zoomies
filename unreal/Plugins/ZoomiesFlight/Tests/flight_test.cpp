// Tests of the flight model without Unreal. Build and run: Tests/run.sh
#include <cstdio>
#include <functional>
#include <map>
#include <string>

#include "../Source/ZoomiesFlight/Core/EyeCamera.h"

using namespace zoomies;

static int failures = 0;
#define EXPECT(cond, ...) do { if (!(cond)) { ++failures; std::printf("  FAIL line %d: %s  ", __LINE__, #cond); std::printf(__VA_ARGS__); std::printf("\n"); } } while (0)

constexpr double kHalf = 0.92, kRadius = 0.35, kEarth = 6371008.8;

/** Boxes on flat ground, or a bare globe. The capsule is a box here except against slopes and the globe. */
struct TestWorld : World {
  struct Box { Vec low, high; double mass = 0, breakEnergy = -1; Vec velocity; bool water = false; };
  std::vector<Box> boxes;
  std::map<int, bool> ignored;
  bool globe = false, ground = true, water = false;
  double sea = 0;
  Vec slope{0, 0, 1};
  int sweeps = 0;

  Vec up(Vec at) const override { return globe ? unit(at) : Vec{0, 0, 1}; }
  double seaHeight(Vec at) const override { return globe ? length(at) - kEarth : at.z + sea; }
  void ignore(int id) override { ignored[id] = true; }

  static bool plane(Vec from, Vec to, Vec n, double reach, Hit& hit) {
    const double a = dot(from, n) - reach, b = dot(to, n) - reach;
    if (a < 0) { hit.inside = true; hit.depth = -a; hit.time = 0; hit.normal = n; return true; }
    if (b >= 0) return false;
    hit.time = a / (a - b); hit.normal = n;
    return true;
  }
  bool sweep(Vec from, Vec to, Hit& best) override {
    ++sweeps;
    bool any = false;
    best = {};
    const auto keep = [&](Hit h) { if (!any || h.time < best.time) best = h; any = true; };
    Hit h;
    if (globe) {
      // Nearest approach first: a long straight sweep can pass through the horizon and out again.
      const double reach = kEarth + kHalf;
      const Vec d = to - from;
      const double a = dot(d, d), b = dot(from, d), c = (length(from) - reach) * (length(from) + reach);
      if (c < 0) { h.inside = true; h.depth = reach - length(from); h.time = 0; h.normal = unit(from); h.water = water; keep(h); }
      else if (const double q = b * b - a * c; a > 0 && q >= 0 && b < 0) {
        const double t = c / (-b + std::sqrt(q));
        if (t <= 1) { h.time = t; h.normal = unit(from + d * t); h.point = from + d * t; h.water = water; keep(h); }
      }
    } else if (ground && plane(from, to, slope, kRadius + (kHalf - kRadius) * slope.z, h)) { h.water = water; h.point = from + (to - from) * h.time; keep(h); }
    int id = 0;
    for (const Box& box : boxes) {
      ++id;
      if (ignored[id]) continue;
      const double lo[3] = {box.low.x - kRadius, box.low.y - kRadius, box.low.z - kHalf};
      const double hi[3] = {box.high.x + kRadius, box.high.y + kRadius, box.high.z + kHalf};
      const double f[3] = {from.x, from.y, from.z}, d[3] = {to.x - from.x, to.y - from.y, to.z - from.z};
      double enter = -1e30, leave = 1e30; int axis = 0; bool miss = false;
      for (int i = 0; i < 3; ++i) {
        if (std::fabs(d[i]) < 1e-12) { if (f[i] <= lo[i] || f[i] >= hi[i]) miss = true; continue; }
        double t0 = (lo[i] - f[i]) / d[i], t1 = (hi[i] - f[i]) / d[i];
        if (t0 > t1) std::swap(t0, t1);
        if (t0 > enter) { enter = t0; axis = i; }
        leave = std::min(leave, t1);
      }
      if (miss || enter > leave || leave <= 0 || enter > 1) continue;
      Hit b; b.id = id; b.mass = box.mass; b.breakEnergy = box.breakEnergy; b.velocity = box.velocity; b.water = box.water;
      if (enter < 0) {
        double least = 1e30;
        for (int i = 0; i < 3; ++i) for (int side = 0; side < 2; ++side) {
          const double out = side ? hi[i] - f[i] : f[i] - lo[i];
          if (out < least) { least = out; double n[3] = {0, 0, 0}; n[i] = side ? 1 : -1; b.normal = {n[0], n[1], n[2]}; }
        }
        b.inside = true; b.depth = least; b.time = 0;
      } else {
        double n[3] = {0, 0, 0}; n[axis] = d[axis] > 0 ? -1 : 1;
        b.normal = {n[0], n[1], n[2]}; b.time = enter; b.point = from + (to - from) * enter;
      }
      keep(b);
    }
    return any;
  }
};

struct Run {
  TestWorld world;
  Flight him{world};
  Input in;
  double fps = 60, time = 0;
  std::map<What, int> heard;
  std::vector<Event> all;
  void go(double seconds, std::function<bool()> until = [] { return false; }) {
    const int frames = static_cast<int>(std::lround(seconds * fps));
    for (int i = 0; i < frames; ++i) {
      him.tick(1 / fps, in);
      in.jump = in.parachute = in.heroLanding = false; in.yaw = in.pitch = 0;
      time += 1 / fps;
      for (const Event& e : him.events()) { ++heard[e.what]; all.push_back(e); }
      const Vec p = him.position(), v = him.velocity();
      if (!(std::isfinite(p.x + p.y + p.z + v.x + v.y + v.z))) { EXPECT(false, "not a number at %.2f s", time); return; }
      if (until()) return;
    }
  }
  const Event* last(What w) const { for (size_t i = all.size(); i--;) if (all[i].what == w) return &all[i]; return nullptr; }
};

static void hovering(Run& r, double height, Vec heading = {1, 0, 0}) { r.him.place({0, 0, height}, heading); }

static void speeds() {
  for (double fps : {20.0, 60.0, 144.0}) {
    Run r; r.fps = fps; hovering(r, 60);
    r.in.forward = 1;
    r.go(12);
    EXPECT(std::fabs(r.him.speed() - 75) < 3, "low cruise %.1f at %.0f fps", r.him.speed(), fps);
    Run b; b.fps = fps; hovering(b, 1500); b.him.setPractice(1e6);
    b.in.forward = 1; b.in.boost = true;
    double at100 = 0, mach1 = 0, mach2 = 0, top = 0;
    b.go(25, [&] {
      if (!at100 && b.him.speed() > 100) at100 = b.time;
      if (!mach1 && b.him.mach() >= 1) mach1 = b.time;
      if (!mach2 && b.him.mach() >= 2) mach2 = b.time;
      if (!top && b.him.speed() > 2120) top = b.time;
      return false;
    });
    std::printf("  %3.0f fps: 100 m/s at %.1f s, Mach 1 at %.1f, Mach 2 at %.1f, 2120 m/s at %.1f, then %.0f m/s; hum %.0f m up\n",
                fps, at100, mach1, mach2, top, b.him.speed(), b.him.position().z);
    EXPECT(mach1 > 5 && mach1 < 7, "Mach 1 at %.2f", mach1);
    EXPECT(top > 10.5 && top < 13.5, "top at %.2f", top);
    EXPECT(b.heard[What::SonicBoom] == 1, "%d booms", b.heard[What::SonicBoom]);
  }
}

static void hoverAndBrake() {
  Run r; hovering(r, 50); double sway = 0; r.go(20, [&] { sway = std::max(sway, length(r.him.position() - Vec{0, 0, 50})); return false; });
  std::printf("  hovering 20 s: sways up to %.2f m\n", sway);
  EXPECT(length(r.him.position() - Vec{0, 0, 50}) < 4, "drift");
  r.in.forward = 1; r.go(10); r.in.forward = 0; r.in.brake = true;
  const Vec from = r.him.position(); r.go(5);
  std::printf("  braking from cruise: %.0f m\n", length(r.him.position() - from));
  EXPECT(r.him.speed() < 1, "still %.2f", r.him.speed());
  Run g; hovering(g, 500); g.him.setPractice(1e6); g.in.forward = 1; g.in.boost = true;
  g.go(20, [&] { return g.him.speed() > 340; });
  g.in = {}; double to100 = 0, stop = 0; const double t0 = g.time; const Vec p0 = g.him.position();
  g.go(90, [&] { if (!to100 && g.him.speed() < 100) to100 = g.time - t0; if (g.him.speed() < 3) stop = g.time - t0; return stop > 0; });
  std::printf("  letting go at Mach 1: 100 m/s after %.1f s, hover after %.1f s and %.0f m\n", to100, stop, length(g.him.position() - p0));
  EXPECT(stop > 6 && stop < 30, "glide %.1f", stop);
}

static void turning() {
  for (double v : {30.0, 75.0, 340.0}) {
    Run r; hovering(r, 2000); r.him.setPractice(v < 50 ? 0 : 1e6);
    r.him.tune.CruiseClear = r.him.tune.CruiseThin = 0;
    r.in.forward = 1; r.in.boost = true; r.go(20, [&] { return r.him.speed() >= v; });
    r.in.boost = false; if (v < 60) r.in.forward = 0.1;
    const double before = r.him.speed();
    r.in.yaw = 1.5708;
    double most = 0, over = 0, bank = 0, t90 = 0; const double t0 = r.time;
    r.go(6, [&] {
      const Vec d = unit(flatten(r.him.velocity(), {0, 0, 1}));
      const double a = std::atan2(d.y, d.x);
      if (!t90 && a > 1.4) t90 = r.time - t0;
      over = std::max(over, a - 1.5708); most = std::max(most, r.him.pose().load); bank = std::max(bank, r.him.pose().bank);
      return false;
    });
    std::printf("  90 degree turn at %3.0f m/s: %.1f s, leans %.0f degrees, %.1f g, swings %.0f degrees past, keeps %.0f%% of speed\n",
                before, t90, bank * 57.3, most, over * 57.3, 100 * r.him.speed() / before);
    EXPECT(t90 > 0.2 && t90 < 4, "turn took %.2f", t90);
    EXPECT(bank > 0.3, "bank to the right is positive, got %.2f", bank);
  }
}

static void thinAir() {
  const auto coast = [](double sea) {
    Run r; r.world.ground = false; r.world.sea = sea; r.him.place({0, 0, 0}, {1, 0, 0}); r.him.setPractice(1e6);
    r.in.forward = 1; r.in.boost = true; r.go(20, [&] { return r.him.speed() > 600; });
    r.in = {}; r.go(4); return r.him.speed();
  };
  const double low = coast(100), high = coast(30000);
  std::printf("  4 s after letting go at 600 m/s: %.0f m/s near the sea, %.0f at 30 km\n", low, high);
  EXPECT(high > low * 1.5, "thin air should slow him less");
  EXPECT(airAt(0).density > 1.2 && std::fabs(airAt(0).sound - 340.3) < 1, "air at sea level");
  Run r; r.world.sea = 40000; r.world.ground = false; r.him.place({0, 0, 0}, {1, 0, 0}); r.in.forward = 1; r.in.boost = true; r.go(25);
  EXPECT(r.him.speed() > 7000, "high top speed %.0f", r.him.speed());
}

static void diving() {
  Run d; hovering(d, 3000); d.him.setPractice(1e6); d.in.forward = 1; d.go(20);
  const double level = d.him.speed();
  d.in.pitch = -1.0; d.go(5); const double dive = d.him.speed();
  d.in.pitch = 1.8; d.go(5); const double climb = d.him.speed();
  std::printf("  level %.0f, after a 5 s dive %.0f, after 5 s climbing out %.0f m/s\n", level, dive, climb);
  EXPECT(dive > level + 5 && climb < dive - 10, "dives gain, climbs cost");
}

static void openingDrop() {
  for (double fps : {20.0, 60.0}) {
    Run r; r.fps = fps; r.him.startDrop({0, 0, 1500}, {1, 0, 0});
    double fastest = 0, at3 = 0;
    r.go(40, [&] { fastest = std::max(fastest, r.him.speed()); if (!at3 && r.time > 3) at3 = r.him.speed(); return r.him.mode() == Mode::HeroLanding; });
    std::printf("  no parachute, %2.0f fps: %.1f s, %.0f m/s after 3 s, %.0f at the ground, lands %.2f m from the mark\n", fps, r.time, at3, fastest, length(flatten(r.him.position(), {0, 0, 1})));
    EXPECT(r.him.mode() == Mode::HeroLanding, "superhero landing"); EXPECT(r.time > 10 && r.time < 16, "%.1f s", r.time);
    r.go(3); EXPECT(r.him.mode() == Mode::Ground, "on his feet"); EXPECT(r.heard[What::HeroLanding] == 1, "one landing");
  }
  // Nothing the player does ends it, unless he wears a parachute.
  Run n; n.him.startDrop({0, 0, 1500}, {1, 0, 0}); int left = 0;
  n.go(40, [&] {
    const int beat = static_cast<int>(n.time * 60) % 20;
    n.in.jump = beat == 0; n.in.parachute = beat == 5; n.in.heroLanding = beat == 10; n.in.boost = beat > 10; n.in.brake = beat == 15; n.in.forward = beat > 8; n.in.rise = beat % 3 - 1;
    left += !n.him.openingFall() && n.him.mode() != Mode::HeroLanding; return n.him.mode() == Mode::HeroLanding;
  });
  EXPECT(left == 0 && n.him.mode() == Mode::HeroLanding && n.heard[What::ParachuteOpen] == 0, "cannot be cancelled: %d", left);

  Run c; c.him.startDrop({0, 0, 1500}, {1, 0, 0}); c.in.parachuteWorn = c.in.autoParachute = true;
  double opened = 0;
  c.go(120, [&] { if (!opened && c.him.mode() == Mode::Parachute) opened = c.him.clearance(); return c.him.mode() == Mode::Ground; });
  std::printf("  parachute opens at %.0f m, down after %.1f s, touching at %.1f m/s\n", opened, c.time, c.last(What::Touchdown) ? c.last(What::Touchdown)->speed : -1);
  EXPECT(c.him.mode() == Mode::Ground && c.heard[What::HeroLanding] == 0, "soft landing");
  EXPECT(c.last(What::Touchdown) && c.last(What::Touchdown)->speed < 4, "gentle");

  Run k; k.him.startDrop({0, 0, 1500}, {1, 0, 0}); k.in.parachuteWorn = k.in.autoParachute = true;
  k.go(60, [&] { return k.him.mode() == Mode::Parachute; }); k.go(2);
  k.in.parachute = true; k.go(1); EXPECT(k.him.mode() == Mode::Fall, "cut away");
  k.in.parachute = true; k.go(1); EXPECT(k.him.mode() == Mode::Parachute, "open again");
  k.in.parachute = true; k.go(0.1); k.go(20, [&] { return k.him.mode() == Mode::HeroLanding; });
  EXPECT(k.heard[What::HeroLanding] == 1, "cut low: superhero landing"); EXPECT(k.heard[What::ParachuteOpen] == 2 && k.heard[What::ParachuteCut] == 2, "counts");

  Run f; f.him.startDrop({0, 0, 1500}, {1, 0, 0}); f.in.parachuteWorn = f.in.autoParachute = true; f.go(60, [&] { return f.him.mode() == Mode::Parachute; }); f.go(1);
  f.in.jump = true; f.go(3); EXPECT(f.him.mode() == Mode::Flight && f.him.position().z > 20, "flies out of the parachute");
}

static void heroLandings() {
  for (double fps : {20.0, 60.0, 120.0}) for (double height : {0.0, 3.0, 40.0, 400.0, 8000.0}) {
    Run r; r.fps = fps; r.him.place({0, 0, height ? height : kHalf + 0.01}, {1, 0, 0}); r.go(0.5);
    r.in.heroLanding = true; double highest = 0, headFirst = 0, feet = 9;
    r.go(60, [&] { highest = std::max(highest, r.him.position().z); if (r.him.diving()) { headFirst = std::max(headFirst, r.him.pose().tip()); feet = r.him.pose().tip(); } return r.him.mode() == Mode::HeroLanding; });
    const double took = r.time - 0.5;
    if (fps == 60) std::printf("  from %4.0f m: %4.1f s, up to %4.0f m, meets the ground at %3.0f m/s, stays down %.2f s\n", height, took, highest, r.last(What::HeroLanding) ? r.last(What::HeroLanding)->speed : -1, r.him.heldFor());
    EXPECT(r.him.mode() == Mode::HeroLanding && r.last(What::HeroLanding)->speed > 26, "from %.0f m at %.0f fps", height, fps);
    EXPECT(took < 22 && r.him.position().z >= kHalf - 0.001, "%.1f s", took);
    EXPECT(headFirst > 1.4 || height < 20, "head first: %.2f", headFirst); EXPECT(feet < 0.8, "feet down: %.2f from %.0f m at %.0f fps", feet, height, fps);
    r.go(3); EXPECT(r.him.mode() == Mode::Ground && r.heard[What::HeroLanding] == 1, "gets up");
  }
  // On a pitched roof, out of a dive he thinks better of, out of fast flight, and into water.
  Run roof; roof.world.slope = unit({0.7, 0, 1}); hovering(roof, 200); roof.in.heroLanding = true; roof.go(20, [&] { return roof.him.mode() == Mode::HeroLanding; });
  EXPECT(roof.him.mode() == Mode::HeroLanding, "on a slope");
  Run off; hovering(off, 600); off.in.heroLanding = true; off.go(1.5); off.in.jump = true; off.go(6);
  EXPECT(off.him.mode() == Mode::Flight && !off.him.diving() && off.him.position().z > 50, "called off");
  Run fast; hovering(fast, 500); fast.in.forward = 1; fast.in.boost = true; fast.go(5); fast.in.heroLanding = true; fast.go(30, [&] { return fast.him.mode() == Mode::HeroLanding; });
  EXPECT(fast.him.mode() == Mode::HeroLanding, "out of fast flight");
  Run sea; sea.world.water = true; hovering(sea, 200); sea.in.heroLanding = true; sea.go(20, [&] { return sea.him.inWater(); });
  EXPECT(sea.him.mode() == Mode::Underwater, "into water: a cannonball");
}

static void ownEyes() {
  // The view through the first fall: goes right over once, never jumps, and has the ground in the middle at the end.
  for (double motion : {1.0, 0.0}) for (double fps : {30.0, 120.0}) {
    Run r; r.fps = fps; r.him.startDrop({0, 0, 1500}, {1, 0, 0}); EyeCamera eyes; Vec last; double most = 0, upside = 1, sky = -1, end = 0; bool first = true;
    r.go(40, [&] {
      if (r.him.mode() == Mode::HeroLanding) return true;
      const CameraShot s = eyes.frame(r.him, 1 / r.fps, motion);
      if (!first) most = std::max(most, std::acos(clamp(dot(last, s.look), -1, 1)) * r.fps);
      first = false; last = s.look; upside = std::min(upside, s.up.z); sky = std::max(sky, s.look.z); end = s.look.z;
      EXPECT(std::fabs(length(s.look) - 1) < 1e-6 && std::fabs(dot(s.look, s.up)) < 1e-6 && s.view < 115, "a proper view"); return false;
    });
    if (fps == 120) std::printf("  own eyes, motion %.0f: turns at most %.0f degrees a second, up points %.2f at the least, looks %.2f to %.2f\n", motion, most * 57.3, upside, sky, end);
    EXPECT(motion ? upside < -0.8 && most < 6 : upside > 0.6 && most < 0.5, "tumbling"); EXPECT(end < -0.55, "sees the ground coming: %.2f", end);
  }
}

static void travelling() {
  // Up from the ground, round, and down again into the first fall. The picture must never jump, and nothing but the trip may move him.
  Run r; r.him.place({0, 0, kHalf + 0.01}, {1, 0, 0}); r.go(0.5); Views views; CameraShot was = views.frame(r.him, 1.0 / 60); Vec from = r.him.position();
  double turnsMost = 0, away = 0, t = 0; int events = 0, cuts = 0; bool seen = false; Vec at = from, v;
  const auto look = [&] {
    const CameraShot s = views.frame(r.him, 1.0 / 60); cuts += views.cut();
    if (seen) turnsMost = std::max(turnsMost, std::acos(clamp(dot(was.look, s.look), -1, 1)) * 60);
    seen = true; was = s; away = std::max(away, length(s.eye - r.him.position()));
  };
  for (; t < 11; t += 1.0 / 60) {
    const double high = 1.5e6;
    if (t < 3.5) v = {0, 0, 40 * std::exp(t * 2.9)}; else if (t < 7) v = {3e6, 0, 0}; else v = {0, 0, -(100 + (at.z - 1500) * 2.2)};
    at = at + v * (1.0 / 60); at.z = std::min(at.z, high);
    r.in.forward = 1; r.in.jump = true; r.in.boost = true;
    r.him.carry(at, v, t < 10 ? 0 : t - 10); r.go(1.0 / 60); events += static_cast<int>(r.him.events().size()); look();
    EXPECT(length(r.him.position() - at) < 1e-6 && r.him.carried(), "only the trip moves him");
  }
  const double arrived = at.z; r.in = Input{}; r.him.startDrop(at, {0, 1, 0}, 100); const double began = r.time;
  r.go(30, [&] { if (r.him.mode() != Mode::HeroLanding) look(); return r.him.mode() == Mode::HeroLanding; });
  std::printf("  a trip: camera at most %.0f m away and turning %.0f degrees a second; %.1f s of falling from %.0f m at 100 m/s\n", away, turnsMost * 57.3, r.time - began, arrived);
  EXPECT(events == 0 && cuts == 0 && views.firstPerson() && turnsMost < 7, "%d events, %d cuts, %.1f", events, cuts, turnsMost);
  for (double height : {1500.0, 2000.0, 2500.0}) for (double speed : {14.0, 60.0, 100.0}) {
    Run d; d.him.startDrop({0, 0, height}, {1, 0, 0}, speed); d.go(40, [&] { return d.him.mode() == Mode::HeroLanding; });
    std::printf("  %.0f m at %.0f m/s: %.1f s%s", height, speed, d.time, speed == 100 ? "\n" : ";");
  }
}

static void skydiving() {
  Run r; r.world.boxes.push_back({{-5, -5, 0}, {5, 5, 400}}); r.him.place({0, 0, 400 + kHalf + 0.02}, {1, 0, 0}); r.in.jump = true;
  double hop = 0; r.go(0.9, [&] { hop = std::max(hop, r.him.pose().tip()); return false; });
  r.in.forward = 1; r.go(6); const double lying = r.him.pose().tip(), clumsyBank = std::fabs(r.him.pose().bank);
  double last = 0; r.go(20, [&] { if (r.him.mode() == Mode::Fall) last = r.him.pose().tip(); return r.him.mode() != Mode::Fall; });
  std::printf("  off a roof: tips %.0f degrees in the hop, %.0f in the long fall, %.0f as he meets the ground\n", hop * 57.3, lying * 57.3, last * 57.3);
  EXPECT(hop < 0.1 && std::fabs(lying - 1.5708) < 0.1 && last < 0.35 && clumsyBank < 0.1, "upright, belly down, upright");
}

static void walls() {
  for (double v : {20.0, 60.0, 200.0, 2000.0}) for (double fps : {15.0, 60.0}) {
    Run r; r.fps = fps; r.world.boxes.push_back({{6000, -500, 0}, {6000.2, 500, 5000}});
    hovering(r, 300); r.him.setPractice(1e6); r.him.tune.BoostTop = v; r.him.tune.BoostTopThin = v; r.him.tune.Cruise = std::min(v, 75.0); r.him.tune.CruiseClear = r.him.tune.CruiseThin = 0;
    r.in.forward = 1; r.in.boost = true;
    double furthest = 0; r.go(320, [&] { furthest = std::max(furthest, r.him.position().x); return r.heard[What::Knockback] + r.heard[What::WallHit] > 0; });
    r.go(3, [&] { furthest = std::max(furthest, r.him.position().x); return false; });
    EXPECT(furthest <= 6000 - kRadius + 1e-3, "through a 20 cm wall at %.0f m/s, %.0f fps: %.2f", v, fps, furthest);
    EXPECT(furthest > 5900, "reached the wall %.1f", furthest);
    EXPECT((v < 64) == (r.heard[What::Knockback] == 0), "knocked back at %.0f", v);
  }
  Run s; s.world.boxes.push_back({{100, -500, 0}, {120, 5000, 500}}); hovering(s, 100, {1, 1, 0}); s.in.forward = 1; s.go(8);
  std::printf("  slides along a wall at %.0f m/s\n", s.him.speed()); EXPECT(s.him.position().y > 150 && s.him.position().x < 100, "slide");
  Run g; hovering(g, 3000); g.him.setPractice(1e6); g.in.pitch = -1.5; g.in.forward = 1; g.in.boost = true; g.go(30, [&] { return g.heard[What::HeroLanding] > 0; });
  std::printf("  dives into the ground at %.0f m/s: superhero landing, feet at %.2f m\n", g.last(What::HeroLanding) ? g.last(What::HeroLanding)->speed : -1, g.him.position().z - kHalf);
  EXPECT(g.heard[What::HeroLanding] == 1 && g.him.position().z >= kHalf - 0.001, "on top of the ground");
}

static void thingsThatMove() {
  Run r; r.world.boxes.push_back({{400, -2, 49}, {404, 2, 51.5}, 1500}); hovering(r, 50); r.him.setPractice(1e6); r.in.forward = 1;
  r.go(12, [&] { return r.heard[What::Shove] > 0; });
  const Event* e = r.last(What::Shove);
  EXPECT(e, "hit the car"); if (!e) return;
  std::printf("  hits a 1,500 kg car at %.0f m/s: it leaves at %.0f, he keeps %.0f\n", e->speed, length(e->impulse) / 1500, r.him.speed());
  EXPECT(e->impulse.x > 0, "pushed away"); EXPECT(r.him.speed() > 15, "carries on");
  EXPECT(std::fabs((e->speed - r.him.velocity().x) * r.him.tune.ImpactMass - e->impulse.x) < 0.05 * e->impulse.x, "momentum is kept");
  Run c; c.world.boxes.push_back({{400, -.3, 50}, {400.6, .3, 51}, 40}); hovering(c, 50); c.him.setPractice(1e6); c.in.forward = 1; c.go(12, [&] { return c.heard[What::Shove] > 0; });
  EXPECT(c.heard[What::Shove] == 1 && c.him.speed() > 65, "rubble barely slows him: %.0f", c.him.speed());
  Run w; w.world.boxes.push_back({{400, -20, 0}, {400.3, 20, 90}, 0, 400}); hovering(w, 50); w.him.setPractice(1e6); w.in.forward = 1; w.go(12);
  const Event* s = w.last(What::Smash); std::printf("  bursts through a 400 kJ wall: %.0f kJ of impact\n", s ? s->energy : -1);
  EXPECT(s && w.him.position().x > 420, "through");
  Run n; n.world.boxes.push_back({{400, -20, 0}, {400.3, 20, 90}, 0, 9000}); hovering(n, 50); n.him.setPractice(1e6); n.in.forward = 1; n.go(12);
  EXPECT(n.heard[What::Smash] == 0 && n.him.position().x < 400, "a stronger wall holds");
}

static void onFoot() {
  Run r; r.him.place({0, 0, kHalf + 0.02}, {1, 0, 0}); EXPECT(r.him.mode() == Mode::Ground, "standing");
  r.in.forward = 1; r.go(3); EXPECT(std::fabs(r.him.speed() - 1.9) < 0.05, "walk %.2f", r.him.speed());
  r.in.boost = true; r.go(3); EXPECT(std::fabs(r.him.speed() - 21.6) < 0.1, "sprint %.2f", r.him.speed());
  const double x = r.him.position().x; r.world.boxes.push_back({{x + 30, -9, 0}, {x + 60, 9, 0.15}}); r.world.boxes.push_back({{x + 45, -9, 0}, {x + 60, 9, 0.5}});
  r.go(1.75); std::printf("  sprints at %.1f m/s over a curb and a step, standing %.2f m up\n", r.him.speed(), r.him.position().z - kHalf);
  EXPECT(r.him.mode() == Mode::Ground && r.him.position().z - kHalf > 0.1 && r.him.speed() > 20, "over the curb");
  r.go(3); EXPECT(r.him.position().z - kHalf < 0.05, "down again %.2f", r.him.position().z - kHalf);
  r.in.jump = true; r.go(0.2); EXPECT(r.him.mode() == Mode::Flight, "running jump flies");
  Run j; j.him.place({0, 0, kHalf + 0.02}, {1, 0, 0}); j.in.jump = true; double high = 0; j.go(2, [&] { high = std::max(high, j.him.position().z - kHalf); return false; });
  std::printf("  jumps %.2f m\n", high); EXPECT(high > 1.2 && high < 1.8 && j.him.mode() == Mode::Ground, "jump");
  Run h; h.world.slope = unit({-0.35, 0, 1}); h.him.place({0, 0, 1.05}, {1, 0, 0}); h.in.forward = 1; h.go(4);
  EXPECT(h.him.mode() == Mode::Ground && h.him.position().z > 3, "walks up a slope: %.2f", h.him.position().z);
  Run gentle; gentle.world.slope = unit({-0.03, 0, 1}); gentle.him.place({0, 0, 0.95}, {1, 0, 0}); gentle.in.forward = 1; gentle.in.boost = true; gentle.go(6);
  EXPECT(gentle.him.position().x > 100, "a gentle rise does not slow him: %.0f m", gentle.him.position().x);
  h.in.yaw = 3.14159; h.go(4); EXPECT(h.him.mode() == Mode::Ground && h.him.position().z < 2.5, "and down: %.2f", h.him.position().z);
}

static void landings() {
  Run r; hovering(r, 30); r.in.rise = -1; r.go(20, [&] { return r.him.mode() == Mode::Ground; });
  EXPECT(r.him.mode() == Mode::Ground && r.heard[What::HeroLanding] == 0, "sinks gently to his feet");
  Run s; hovering(s, 12); s.him.setPractice(1e6); s.in.forward = 1; s.go(6); s.in.pitch = -0.12; s.go(4);
  std::printf("  shallow and fast: %d scuffs, still %.0f m/s, %s\n", s.heard[What::Scuff], s.him.speed(), s.him.mode() == Mode::Flight ? "flying" : "not flying");
  EXPECT(s.heard[What::Scuff] > 0 && s.him.mode() == Mode::Flight, "skims on");
  Run h; h.world.slope = unit({-0.35, 0, 1}); h.him.place({0, 0, 100}, {1, 0, 0}); h.him.setPractice(1e6); h.in.forward = 1; h.go(25);
  std::printf("  flying level at a hillside: skims up it at %.0f m/s, %.0f m above the slope\n", h.him.speed(), dot(h.him.position(), h.world.slope));
  EXPECT(h.heard[What::HeroLanding] == 0 && h.him.mode() == Mode::Flight && h.him.speed() > 25, "a hill is not a wall");
}

static void water() {
  Run r; r.world.water = true; hovering(r, 20); r.in.rise = -1; r.go(20, [&] { return r.him.clearance() < 2.5; }); r.in.rise = 0; double low = 99, high = 0;
  r.go(8); r.go(6, [&] { const double z = r.him.position().z - kHalf; low = std::min(low, z); high = std::max(high, z); return false; });
  std::printf("  hovers %.2f to %.2f m over water\n", low, high); EXPECT(r.him.mode() == Mode::Flight && low > 0.6 && high < 1.8, "hover");
  Run d; d.world.water = true; d.him.startDrop({0, 0, 600}, {1, 0, 0}); d.go(30, [&] { return d.him.mode() == Mode::Underwater; });
  EXPECT(d.him.mode() == Mode::Underwater, "goes under"); 
  double deep = 0; d.go(4, [&] { deep = std::max(deep, d.him.pose().depth); return false; });
  std::printf("  falls in: %.1f m deep, then floats at %.2f m\n", deep, d.him.pose().depth);
  EXPECT(d.him.mode() == Mode::Swimming && deep > 2 && std::fabs(d.him.pose().depth - 1.38) < 0.12, "comes up and floats");
  d.in.forward = 1; d.go(3); EXPECT(d.him.mode() == Mode::Swimming && std::fabs(d.him.speed() - 4) < 0.3 && d.him.pose().depth < 1.05 && d.him.pose().flat > 0.9, "swims flat, %.2f m/s", d.him.speed());
  d.in.boost = true; d.go(3); EXPECT(d.him.mode() == Mode::Swimming && std::fabs(d.him.speed() - 14) < 0.5, "swims fast, %.2f m/s", d.him.speed()); d.in.boost = false; d.in.forward = 0;
  d.in.rise = -1; d.go(6); EXPECT(d.him.mode() == Mode::Underwater && d.him.pose().depth > 3.5 && d.him.pose().depth < 4.01, "holds a dive at %.2f m", d.him.pose().depth);
  d.in.rise = 0; d.go(5); EXPECT(d.him.mode() == Mode::Swimming, "comes up by itself");
  const int before = d.heard[What::Splash]; d.in.jump = true; double top = 0; d.go(1, [&] { top = std::max(top, d.him.position().z - kHalf); return false; }); std::printf("  bursts out %.1f m high\n", top); EXPECT(d.him.mode() == Mode::Flight && top > 2 && d.heard[What::Splash] == before + 1, "bursts out");
  d.go(1); EXPECT(d.him.pose().depth == 0, "dry again");
  Run g; g.world.water = true; g.him.startDrop({0, 0, 600}, {1, 0, 0}); g.go(30, [&] { return g.him.mode() == Mode::Underwater; });
  g.in.forward = 1; g.in.boost = true; g.go(3); EXPECT(g.him.mode() == Mode::Flight, "still pushing, he comes out flying");
  Run e; e.world.water = true; hovering(e, 8); e.in.rise = -1; e.go(5); EXPECT(e.him.inWater(), "lowers himself in"); e.in.rise = 0; e.go(4); EXPECT(e.him.mode() == Mode::Swimming, "and floats");
  // Land to the left of x = 0, water to the right, and a quay with its edge 0.7 m above the water at x = 60.
  Run s; s.world.boxes.push_back({{0, -500, -5}, {60, 500, 0.02}}); s.world.boxes.back().water = true; s.world.boxes.push_back({{60, -500, -5}, {200, 500, 0.7}});
  s.him.place({-5, 0, kHalf + 0.02}, {1, 0, 0}); EXPECT(s.him.mode() == Mode::Ground, "on the beach"); s.in.forward = 1; s.go(4);
  EXPECT(s.him.mode() == Mode::Swimming && s.heard[What::Splash] == 1, "wades in and swims"); int turns = 0; Mode was = s.him.mode();
  s.go(25, [&] { turns += s.him.mode() != was; was = s.him.mode(); return false; });
  EXPECT(s.him.mode() == Mode::Ground && s.him.position().x > 61 && turns == 1, "climbs onto the quay, x %.1f, %d changes", s.him.position().x, turns);
  Run u; u.world.boxes = s.world.boxes; u.him.place({5, 0, kHalf + 0.1}, {-1, 0, 0}); u.in.rise = -1; u.go(2); u.in.rise = 0; EXPECT(u.him.inWater(), "in by the beach"); u.in.forward = 1; u.go(6);
  EXPECT(u.him.mode() == Mode::Ground && u.him.position().x < -3, "walks out onto the beach, x %.1f", u.him.position().x);
  Run w; w.world.water = true; w.him.startDrop({0, 0, 400}, {1, 0, 0}); w.go(90, [&] { return w.him.inWater(); }); w.go(3); EXPECT(w.him.mode() == Mode::Swimming, "parachutes in and floats");

  Run k; k.world.water = true; hovering(k, 200); k.him.setPractice(1e6); k.in.forward = 1; k.in.boost = true; k.go(5); k.in.pitch = -0.3; k.go(12, [&] { return k.him.mode() == Mode::Skipping; });
  k.go(20, [&] { return k.him.mode() == Mode::Flight; });
  std::printf("  flat and fast into water: %d splashes, then flying again\n", k.heard[What::Splash]); EXPECT(k.heard[What::Splash] >= 3, "skips");
}

static void upgrades() {
  Run r; hovering(r, 300); r.in.boost = true; r.go(0.1); EXPECT(!r.heard[What::ThunderStart], "nobody has it at first");
  Run t; t.him.tune.ThunderKick = 140; hovering(t, 300); t.in.pitch = 0.3; t.go(0.1); t.in.boost = true; t.go(0.1);
  std::printf("  thunder start: %.0f m/s at once\n", t.him.speed()); EXPECT(t.heard[What::ThunderStart] == 1 && t.him.speed() > 125, "thunder start");
  for (int i = 0; i < 20; ++i) { t.in.boost = i % 2; t.in.brake = true; t.go(0.1); } EXPECT(t.heard[What::ThunderStart] == 1, "not again so soon");
  Run l; l.him.launch({0, 0, 500}, {300, 0, 300}); EXPECT(l.him.mode() == Mode::Flight && std::fabs(l.him.speed() - 424) < 1 && std::fabs(l.him.aimPitch() - 0.785) < 0.01, "thrown");
  l.go(1); EXPECT(l.him.position().z > 700, "and flies on");
  Tuning tune; EXPECT(numberNamed(tune, "BoostTop") == &tune.BoostTop && !numberNamed(tune, "Nonsense"), "numbers by name");
}

static void roundTheGlobe() {
  Run r; r.world.globe = true; r.fps = 30;
  r.him.place({kEarth + 12000, 0, 0}, {0, 0.3, 1}); r.him.setPractice(1e6);
  r.in.forward = 1; r.in.boost = true;
  double low = 1e9, high = 0, travelled = 0; Vec was = r.him.position(); bool flipped = false; Vec ahead = r.him.aimAhead();
  r.go(9000, [&] {
    const double h = length(r.him.position()) - kEarth; low = std::min(low, h); high = std::max(high, h);
    travelled += length(r.him.position() - was); was = r.him.position();
    if (dot(ahead, r.him.aimAhead()) < 0.99) flipped = true;
    ahead = r.him.aimAhead();
    return travelled > 2 * 3.14159265 * (kEarth + 12000);
  });
  const Vec start{kEarth + 12000, 0, 0};
  std::printf("  right round the globe over the pole in %.0f min: height %.0f to %.0f m, back within %.1f km\n", r.time / 60, low, high, length(r.him.position() - start) / 1000);
  EXPECT(low > 11000 && high < 13000, "holds his height"); EXPECT(!flipped, "never spins"); EXPECT(length(r.him.position() - start) < 60000, "a great circle");
  Run d; d.world.globe = true; const Vec south = unit({0.3, -0.2, -0.9}); d.him.startDrop(south * (kEarth + 1500), {1, 0, 0});
  d.go(30, [&] { return d.him.mode() == Mode::HeroLanding; }); const double off = length(unit(d.him.position()) - south) * kEarth;
  std::printf("  drops in the far south: lands %.2f m from the mark after %.1f s\n", off, d.time); EXPECT(d.him.mode() == Mode::HeroLanding && off < 1, "straight down");
}

static void movingTheOrigin() {
  // The same flight with and without the world being turned and moved half way.
  Run a, b; for (Run* r : {&a, &b}) { r->world.globe = true; r->him.place(unit({1, 0.2, 0.3}) * (kEarth + 3000), {0, 1, 0}); r->in.forward = 1; r->in.boost = true; r->go(7); }
  const Vec x{0, 1, 0}, y{0, 0, 1}, z{1, 0, 0}; b.him.rebase(x, y, z, {});
  for (Run* r : {&a, &b}) { r->in.yaw = 0.7; r->go(3); }
  const Vec p = a.him.position(), q = x * p.x + y * p.y + z * p.z;
  std::printf("  origin moved in mid-flight: %.4f m apart after 3 s at %.0f m/s\n", length(q - b.him.position()), a.him.speed());
  EXPECT(length(q - b.him.position()) < 0.01, "no jolt");
}

static void booms() {
  Run r; hovering(r, 80); r.him.setPractice(1e6); r.in.forward = 1; r.in.boost = true; r.go(9);
  const Event* e = r.last(What::GroundShock);
  EXPECT(r.heard[What::SonicBoom] == 1 && e, "one boom, then shocks along the ground"); if (!e) return;
  std::printf("  low at Mach %.1f: %d shocks along the ground, each %.2f s behind him, %.0f Pa at 80 m\n", r.him.mach(), r.heard[What::GroundShock], e->delay, shockPressure(e->pressure, 80));
  EXPECT(e->delay > 0.1 && e->delay < 0.3, "arrives late");
  r.in = {}; r.go(20, [&] { return r.him.mach() < 0.8; }); r.in.forward = 1; r.in.boost = true; r.go(8);
  EXPECT(r.heard[What::SonicBoom] == 2, "booms again next time: %d", r.heard[What::SonicBoom]);
}

static void sameAtAnyFrameRate() {
  Vec end[4]; int i = 0;
  for (double fps : {20.0, 50.0, 144.0, 120.0}) {
    Run r; r.fps = fps; hovering(r, 800); r.him.setPractice(1e6); r.in.forward = 1; r.go(3); r.in.yaw = 1; r.go(3); r.in.pitch = -0.3; r.in.boost = true; r.go(2); r.in = {}; r.go(4); end[i++] = r.him.position();
  }
  for (i = 0; i < 3; ++i) { const double off = length(end[i] - end[3]); std::printf("  12 s of flying ends %.2f m from the 120 fps run\n", off); EXPECT(off < 8, "frame rate changes the flight"); }
}

/** The landing is played by somebody who stands upright, so nothing of the fall may be left in how he lies. */
static void landsUpright() {
  double worst = 0; int seen = 0;
  const auto watch = [&](Run& r) { return [&] {
    const Pose& p = r.him.pose();
    if (r.him.mode() == Mode::HeroLanding) { ++seen; worst = std::max({worst, std::fabs(p.flat), std::fabs(p.climb), std::fabs(p.bank), std::fabs(p.belly)}); }
    return false; }; };
  Run a; a.him.startDrop({0, 0, 1500}, {1, 0, 0}); a.go(16, watch(a));
  Run b; hovering(b, 120); b.in.heroLanding = true; b.go(8, watch(b));
  std::printf("  lands upright: %d frames of landing, at most %.2f off\n", seen, worst);
  EXPECT(seen > 100 && worst < 1e-9, "he lies down in the landing");
}

/** At the end of a trip the view slides into his eyes. On the way it must not lead through him. */
static void roundHim() {
  double closest = 9, steepest = 0; bool in = false;
  Run r; Views views; const double dt = 1.0 / 60;
  for (double t = 0; t < 8; t += dt) {
    // Fast for his height, so that he dives head first.
    const double high = 60000 * std::exp(-0.6 * t); const Vec v{0.15 * high, 0, -0.6 * high};
    steepest = std::max(steepest, r.him.pose().tip());
    r.him.carry(Vec{0, 0, high}, v, clamp((t - 4) / 2, 0, 1)); r.go(dt);
    const CameraShot s = views.frame(r.him, dt, 1);
    if (t < 4) continue;
    const Pose& p = r.him.pose(); const Vec up = r.him.up();
    const Vec axis = up * std::cos(p.tip()) + p.facing * std::sin(p.tip()), from = s.eye - r.him.position();
    const double along = clamp(dot(from, axis), -0.95, 0.75);  // boots to head
    if (dot(from, axis) < 0.75 && r.him.inside() < 0.95) closest = std::min(closest, length(from - axis * along));
    in = r.him.inside() >= 1;
  }
  std::printf("  into his eyes: never nearer to his body than %.2f m\n", closest);
  EXPECT(in && steepest > 2.3 && closest > 0.6, "the view goes through him");
}

static void camera() {
  Run r; r.him.startDrop({0, 0, 1500}, {1, 0, 0}); ChaseCamera cam; Vec was; double widest = 0, jump = 0; bool first = true;
  const auto watch = [&] {
    const CameraShot s = cam.frame(r.him, 1 / r.fps); const Vec rel = s.eye - r.him.position();
    widest = std::max(widest, length(rel)); if (!first) jump = std::max(jump, length(rel - was)); was = rel; first = false; return false; };
  r.go(14, watch); r.go(30, watch); r.in.jump = true; r.in.forward = 1; r.go(4, watch); r.in.boost = true; r.go(8, watch); r.in = {}; r.go(10, watch);
  std::printf("  camera stays within %.1f m, and moves at most %.2f m a frame beside him\n", widest, jump);
  EXPECT(widest < 20 && jump < 0.6, "camera steady");
}

static void lateGround() {
  for (double fps : {20.0, 60.0}) {
    // The ground is missing at first, comes, goes again under his feet, and comes back a metre higher.
    Run r; r.fps = fps; r.him.waitForGround = true; r.world.ground = false;
    r.him.startDrop({0, 0, 1500}, {1, 0, 0}); r.go(5);
    EXPECT(r.him.waiting() && r.him.position().z > 1490, "waits: %.0f", r.him.position().z);
    r.in.yaw = 1; r.go(0.1); EXPECT(r.him.aimAhead().y > 0.8, "can look about while he waits");
    r.world.ground = true; r.go(3); EXPECT(!r.him.waiting() && r.him.position().z < 1400, "falls");
    r.world.ground = false; r.go(2); const double z = r.him.position().z; r.go(2); EXPECT(r.him.waiting() && r.him.position().z == z, "waits again");
    r.world.ground = true; r.go(90, [&] { return r.him.mode() == Mode::Ground; }); EXPECT(r.him.mode() == Mode::Ground, "lands");
    r.world.ground = false; r.go(3); EXPECT(r.him.position().z > -1, "does not drop out of the world: %.2f", r.him.position().z);
    r.world.boxes.push_back({{-900, -900, -1}, {900, 900, 1}}); r.world.ground = true; r.go(1);
    EXPECT(r.him.mode() == Mode::Ground && r.him.position().z > 1, "stands on the new ground: %.2f", r.him.position().z);
    // Ground that never comes must not hold him for ever: Space lets him fly off, though not in the first moments of a drop.
    Run s; s.fps = fps; s.him.waitForGround = true; s.world.ground = false; s.him.startDrop({0, 0, 1500}, {1, 0, 0});
    s.go(2); s.in.jump = true; s.go(0.1); EXPECT(s.him.waiting() && s.him.openingFall(), "an early Space keeps the drop");
    s.in.jump = false; s.go(5); s.in.jump = true; s.go(0.1); s.in.jump = false; s.in.forward = 1; s.go(4);
    EXPECT(s.him.mode() == Mode::Flight && s.him.speed() > 20, "Space frees him: %.0f m/s", s.him.speed());
    // Flying low, losing the ground stops him sinking and nothing else.
    Run f; f.fps = fps; f.him.waitForGround = true; hovering(f, 60); f.in.forward = 1; f.go(5); f.world.ground = false; f.in.pitch = -0.8; f.go(6);
    EXPECT(f.him.position().z > 20 && f.him.speed() > 25, "flies on: %.0f m up at %.0f", f.him.position().z, f.him.speed());
  }
  std::printf("  waits for late ground, and keeps flying over gaps\n");
}

static void abuse() {
  // Random input in a tight street at an uneven frame rate. He must never be inside anything.
  unsigned seed = 7; const auto roll = [&] { seed = seed * 1664525u + 1013904223u; return (seed >> 8) / 16777216.0; };
  Run r; std::vector<TestWorld::Box>& b = r.world.boxes;
  for (int i = 0; i < 12; ++i) for (int s = 0; s < 2; ++s) b.push_back({{i * 25.0 - 150, s ? 12.0 : -30.0, 0}, {i * 25.0 - 130, s ? 30.0 : -12.0, 10.0 + 5 * (i % 4)}});
  b.push_back({{-200, -60, 0}, {-190, 60, 400}}); b.push_back({{190, -60, 0}, {200, 60, 400}}); b.push_back({{-200, -60, 0}, {200, -50, 400}}); b.push_back({{-200, 50, 0}, {200, 60, 400}}); b.push_back({{-200, -60, 390}, {200, 60, 400}});
  hovering(r, 30); double deepest = 0; int modes[8] = {};
  for (int i = 0; i < 60000; ++i) {
    r.fps = 15 + 120 * roll();
    if (i % 20 == 0) { r.in.forward = roll() < 0.7 ? 1 : roll() * 2 - 1; r.in.strafe = roll() < 0.6 ? 0 : roll() * 2 - 1; r.in.rise = roll() < 0.6 ? 0 : roll() < 0.5 ? 1 : -1; r.in.boost = roll() < 0.5; r.in.brake = roll() < 0.1; }
    r.in.yaw = (roll() - 0.5) * 0.4; r.in.pitch = (roll() - 0.5) * 0.3; r.in.jump = roll() < 0.02; r.in.parachute = roll() < 0.01;
    r.him.tick(1 / r.fps, r.in); ++modes[static_cast<int>(r.him.mode())];
    Hit h; if (r.world.sweep(r.him.position(), r.him.position(), h) && h.inside) deepest = std::max(deepest, h.depth);
  }
  const Vec p = r.him.position();
  std::printf("  60,000 random frames in a closed street: deepest %.4f m; frames per move", deepest); for (int m : modes) std::printf(" %d", m); std::printf("\n");
  EXPECT(deepest < 0.02, "never inside a wall"); EXPECT(std::fabs(p.x) < 200 && std::fabs(p.y) < 60 && p.z > 0 && p.z < 400, "never escapes");
  EXPECT(modes[6] + modes[7] == 0, "no water here");
}

/** Whoever keeps the key down after a crash wants to go on. In number 5 he hung in the air until it was let go. */
static void goesOnAfterwards() {
  Run r; hovering(r, 60); r.him.setPractice(1e6);
  r.world.boxes.push_back({{900, -200, 0}, {940, 200, 200}});
  r.in.forward = 1; r.in.boost = true;
  r.go(30, [&] { return r.heard[What::Knockback] > 0; });
  EXPECT(r.heard[What::Knockback] == 1, "flew into the wall");
  r.in.boost = false; r.go(1.3); const Vec from = r.him.position(); r.in.yaw = 1.5708; r.go(5);
  std::printf("  after a crash with W held: %.0f m further in 5 s\n", length(r.him.position() - from));
  EXPECT(length(r.him.position() - from) > 60, "he hangs there at %.1f m/s", r.him.speed());
  Run h; h.him.startDrop({0, 0, 1500}, {1, 0, 0}); h.in.forward = 1;
  h.go(30, [&] { return h.him.mode() == Mode::Ground; });
  const Vec at = h.him.position(); h.go(3);
  EXPECT(length(h.him.position() - at) > 2.4 * Tuning{}.Walk, "he walks on after a landing, went %.1f m", length(h.him.position() - at));
}

int main() {
  const std::pair<const char*, void (*)()> tests[] = {
      {"Speeds", speeds}, {"Hover, brake, glide", hoverAndBrake}, {"Turning", turning}, {"Thin air", thinAir}, {"Diving", diving},
      {"Opening fall and parachute", openingDrop}, {"Superhero landings", heroLandings}, {"Through his own eyes", ownEyes}, {"Between two places", travelling}, {"Skydiving", skydiving}, {"Walls", walls}, {"Going on after a crash", goesOnAfterwards}, {"Things that move and break", thingsThatMove}, {"On foot", onFoot},
      {"Landings", landings}, {"Water", water}, {"Upgrades", upgrades}, {"Round the globe", roundTheGlobe}, {"Moving the origin", movingTheOrigin},
      {"Booms", booms}, {"Frame rate", sameAtAnyFrameRate}, {"Lands upright", landsUpright}, {"Round him", roundHim}, {"Camera", camera}, {"Late ground", lateGround}, {"Abuse", abuse}};
  for (const auto& [name, test] : tests) { std::printf("%s\n", name); test(); }
  std::printf(failures ? "\n%d checks FAILED\n" : "\nAll checks passed\n", failures);
  return failures ? 1 : 0;
}
