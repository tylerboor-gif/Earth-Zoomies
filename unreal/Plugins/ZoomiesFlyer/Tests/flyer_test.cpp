// Tests of what he shows and how his hair swings. Needs only a C++ compiler: see run.sh.
#include <cstdio>
#include <cstdlib>

#include "../Source/ZoomiesFlyer/Core/FlyerChute.h"
#include "../Source/ZoomiesFlyer/Core/FlyerHair.h"
#include "../Source/ZoomiesFlyer/Core/FlyerMoves.h"
#include "../Source/ZoomiesFlyer/Core/FlyerPants.h"

using namespace flyermodel;
static int failed = 0;
#define CHECK(what) do { if (!(what)) { std::printf("FAILED line %d: %s\n", __LINE__, #what); failed++; } } while (0)

static Moves fresh() {
  Moves m;
  m.length = {10, .92, .72, .43, 8, 6, 7, 5, 4, 5, 4, 3, 1.5, 1, 2, 1, 8, 1.5, 1.6, 1.5, .9, 2, 1.1};
  return m;
}
static void run(Moves& m, Now now, double seconds, double dt = 1 / 60.0) {
  for (double t = 0; t < seconds; t += dt) {
    m.update(dt, now);
    double sum = 0;
    for (int i = 0; i < ClipCount; i++) {
      sum += m.weight(i);
      if (!(m.weight(i) >= 0 && m.time(i) >= 0 && m.time(i) <= m.length[i])) { CHECK(!"weight or time out of range"); return; }
    }
    if (std::fabs(sum - 1) > 1e-9) { CHECK(!"weights do not add up"); return; }
  }
}
static Now doing(Doing d, double speed = 0, double clumsy = 0) { Now n; n.doing = d; n.speed = speed; n.clumsy = clumsy; return n; }

static void moves(double dt) {
  Moves m = fresh();
  run(m, doing(Doing::Ground), 2, dt); CHECK(m.weight(Idle) > .98);
  run(m, doing(Doing::Ground, 1.9), 1.5, dt); CHECK(m.weight(Walk) > .98);
  run(m, doing(Doing::Ground, 3.2), 1.5, dt); CHECK(m.weight(Jog) > .98);
  run(m, doing(Doing::Ground, 21.6), 1.5, dt); CHECK(m.weight(Sprint) > .98);
  // Take-off from a run plays the launch, then gives way.
  run(m, doing(Doing::Flight, 25), .3, dt); CHECK(m.weight(Launch) > .8);
  run(m, doing(Doing::Flight, 25), 3, dt); CHECK(m.weight(Launch) == 0); CHECK(m.weight(SlowSteady) > .8);
  run(m, doing(Doing::Flight, 35, 1), 2, dt); CHECK(m.weight(SlowClumsy) > .95);
  // Hanging still he is calm, however new to it.
  run(m, doing(Doing::Flight, 1, 1), 3, dt); CHECK(m.weight(Hover) > .95);
  Now boost = doing(Doing::Flight, 600); boost.boosting = true;
  run(m, boost, 2, dt); CHECK(m.weight(Boost) > .95);
  // Braking shows while he slows, and not after.
  Now slow = doing(Doing::Flight, 600);
  while (slow.speed > 200) { slow.speed -= 120 * dt; m.update(dt, slow); }
  CHECK(m.weight(Brake) > .7);
  run(m, doing(Doing::Flight, 0), 3, dt); CHECK(m.weight(Hover) > .95);
  Now land = doing(Doing::HeroLanding);
  land.progress = .1; run(m, land, .1, dt); CHECK(m.weight(Landing) > .9); CHECK(std::fabs(m.time(Landing) - .2) < 1e-9);
  run(m, doing(Doing::Ground), 1, dt); CHECK(m.weight(Idle) > .95);
  // A hop stays a hop; a long fall turns into falling.
  Now hop = doing(Doing::Fall, 5); hop.climbing = 4;
  run(m, hop, .4, dt); CHECK(m.weight(Jump) > .9);
  hop.climbing = -30; hop.speed = 30; run(m, hop, 1, dt); CHECK(m.weight(Fall) > .95);
  hop.clearance = 10; run(m, hop, .3, dt); CHECK(m.weight(Jump) > .9);
  run(m, doing(Doing::Parachute, 8), 1.5, dt); CHECK(m.weight(Parachute) > .95);
  Now drop = doing(Doing::Fall, 60, 1); drop.climbing = -60; drop.openingFall = true;
  run(m, drop, 1.5, dt); CHECK(m.weight(FallEyes) > .95); CHECK(m.weight(Fall) < .01);
  double shut = 0;
  for (double t = 0; t < 8; t += dt) { m.update(dt, drop); shut = std::max(shut, m.fist()); }
  CHECK(shut > .8);
  // A dive: fists ahead, then feet first, and into the landing from its first moment.
  Now plunge = doing(Doing::Flight, 200); plunge.climbing = -200; plunge.diving = true; 
  run(m, plunge, 1.5, dt); CHECK(m.weight(Dive) > .95); CHECK(m.fist() > .95);
  plunge.feetDown = true; run(m, plunge, .35, dt); CHECK(m.weight(Landing) > .85); CHECK(m.time(Landing) == 0);
  run(m, land, .2, dt); CHECK(m.weight(Landing) > .98);
  run(m, doing(Doing::Ground), 1, dt); CHECK(m.weight(Idle) > .95);
  // In the water: afloat, crawling, kicking; under it the breaststroke and the dolphin kick.
  run(m, doing(Doing::Swimming), 2, dt); CHECK(m.weight(Tread) > .98);
  run(m, doing(Doing::Swimming, 3), 2, dt); CHECK(m.weight(Crawl) > .98);
  run(m, doing(Doing::Swimming, 14), 2, dt); CHECK(m.weight(Kick) > .98);
  run(m, doing(Doing::Underwater, 3), 2, dt); CHECK(m.weight(Breast) > .98);
  run(m, doing(Doing::Underwater, 14), 2, dt); CHECK(m.weight(Dolphin) > .98);
  run(m, doing(Doing::Flight, 40), .1, dt); CHECK(m.weight(Launch) < .01);
  // Knocked off a wall and back into the air: no launch.
  run(m, doing(Doing::Knockback), .3, dt); CHECK(m.weight(Knockback) > .9);
  run(m, doing(Doing::Flight), .3, dt); CHECK(m.weight(Launch) < .01);
}

// A head at the origin, Z up, facing X. Hair hangs 0.25 m down behind and beside it.
static std::vector<Hair::Chain> combed(double lift = 0) {
  std::vector<Hair::Chain> all;
  for (int c = 0; c < 16; c++) {
    const double a = 1.2 + c / 15.0 * 3.9;
    Hair::Chain chain;
    for (int j = 0; j < Hair::Joints; j++) chain[j] = {.105 * std::cos(a), .092 * std::sin(a), .06 - j * .06 + lift};
    all.push_back(chain);
  }
  return all;
}
static Point swing(double fps, Point air, bool afoot, double bob, double& worst, double wet = 0) {
  Hair hair;
  Skull skull;
  skull.radius[0] = .095; skull.radius[1] = .078; skull.radius[2] = .105;
  const std::vector<Limb> limbs{{{0, 0, -.30}, {0, 0, -.05}, .09, .058}};
  Point tips;
  worst = 0;
  double t = 0;
  for (int k = 0; k < fps * 4; k++) {
    t += 1 / fps;
    const auto held = combed(bob * std::sin(t * 20));
    hair.update(1 / fps, held, air, {0, 0, 1}, afoot, skull, limbs, wet);
    tips = {};
    for (size_t c = 0; c < held.size(); c++) {
      const auto& chain = hair.chains()[c];
      for (int j = 1; j < Hair::Joints; j++) worst = std::max(worst, std::fabs(size(chain[j] - chain[j - 1]) - .06));
      tips = tips + (chain[4] - chain[0]) * (1.0 / held.size());
    }
  }
  return tips;
}

static void box(const Canopy& c, Point& low, Point& high) {
  low = high = c.points[0];
  for (const Point& p : c.points) {
    CHECK(std::isfinite(p.x + p.y + p.z));
    low = {std::min(low.x, p.x), std::min(low.y, p.y), std::min(low.z, p.z)};
    high = {std::max(high.x, p.x), std::max(high.y, p.y), std::max(high.z, p.z)};
  }
  for (const Point& n : c.normals) if (std::fabs(size(n) - 1) > 1e-6) { CHECK(!"a normal is not one long"); break; }
}
static void parachute(double dt) {
  Canopy c;
  Point low, high;
  c.ends = {{{-.18, 0, 0}, {.18, 0, 0}, {-.3, .5, -.1}, {.3, .5, -.1}}};
  CHECK(!c.shown());
  c.open(.3);
  c.hang(dt, 0, 0, 0, {0, -60, 0});
  box(c, low, high); CHECK(high.x - low.x < 2);
  for (double t = 0; t < 8; t += dt) c.hang(dt, std::min(1.0, t / 2), 0, 0, {0, -5, -9});
  box(c, low, high);
  CHECK(high.x - low.x > 6.5 && high.x - low.x < 9); CHECK(high.y > 5.5 && high.y < 8); CHECK(low.y > -.1);
  // A right turn swings it to the left, over the inside of the turn it leans right.
  for (double t = 0; t < 4; t += dt) c.hang(dt, 1, .6, 0, {0, -5, -9});
  box(c, low, high); CHECK(high.x + low.x > .5);
  Canopy cut = c;
  cut.letGo({0, -5, -9}, false);
  Point went;
  for (double t = 0; t < 6; t += dt) went = went + cut.drift(dt);
  box(cut, low, high); CHECK(went.y < -15); CHECK(high.x - low.x < 7); CHECK(cut.shown());
  for (double t = 0; t < 4; t += dt) cut.drift(dt);
  CHECK(!cut.shown());
  c.letGo({0, -2, -4}, true);
  c.floor = -1.4;
  for (double t = 0; t < 6; t += dt) c.drift(dt);
  box(c, low, high); CHECK(low.y > c.floor - .12); CHECK(high.y < c.floor + 1.2);
}

// He stands straight, or swings his legs from the hips. Y up, facing Z.
static void posed(Pants::Body& body, double swing) {
  for (int i = 0; i < CageBones; i++) {
    const double turn = i >= 1 && i <= 6 ? (i <= 3 ? swing : -swing) : 0, c = std::cos(turn), s = std::sin(turn);
    const auto about = [&](Point p) { return Point{p.x, p.y * c - p.z * s, p.y * s + p.z * c}; };
    const auto stand = [](int n) { return Point{CageStand[n][0], CageStand[n][1], CageStand[n][2]}; };
    const Point hip = stand(i <= 3 ? 1 : 4);
    body[i].at = turn == 0 ? stand(i) : hip + about(stand(i) - hip);
    // The files' rest pose is turned a little: undo it.
    const double* t = CageTurn[i];
    for (int k = 0; k < 3; k++) body[i].axis[k] = about({t[k * 3], t[k * 3 + 1], t[k * 3 + 2]});
  }
}
static Point dressed(double fps, double seconds, Point wind, double swing, double floor, double& moved) {
  Pants pants;
  Pants::Body body;
  Point last, mean;
  for (int frame = 1; frame <= std::lround(seconds * fps); frame++) {
    posed(body, swing * std::sin(frame / fps * 9));
    pants.update(1 / fps, body, wind, {0, 1, 0}, floor);
    const Point now = pants.swatch(0, 12, 10).at;
    moved = size(now - last);
    last = now;
  }
  int count = 0;
  for (int leg = 0; leg < 2; leg++)
    for (int row = 0; row < CageRows; row++)
      for (int column = 0; column <= CageColumns; column++) {
        const Swatch s = pants.swatch(leg, row, column);
        if (!std::isfinite(size(s.at)) || std::fabs(size(s.out) - 1) > 1e-6 || std::fabs(size(s.down) - 1) > 1e-6 || std::fabs(dot(s.out, s.down)) > 1e-6) { CHECK(!"a broken swatch"); return {}; }
        if (s.at.y < floor - .02 || size(s.at - Pants::resting(leg, row, column).at) > .9) { CHECK(!"cloth out of place"); return {}; }
        mean = mean + s.at;
        count++;
      }
  return mean * (1.0 / count);
}
static void pants() {
  Pants cloth;
  Pants::Body body;
  posed(body, 0);
  cloth.update(1 / 60.0, body, {}, {0, 1, 0}, 0);
  // The waistband and cuffs are held exactly where the files have them.
  for (const int row : {0, 2, 18}) CHECK(size(cloth.swatch(1, row, 5).at - Pants::resting(1, row, 5).at) < .003);
  CHECK(dot(Pants::resting(0, 10, 10).out, {1, 0, 0}) > .8); CHECK(dot(Pants::resting(1, 10, 10).out, {-1, 0, 0}) > .8);
  CHECK(cloth.knot(0, 3, 0) == cloth.knot(1, 3, 0)); CHECK(cloth.knot(0, 12, 0) == cloth.knot(0, 12, 20)); CHECK(cloth.knot(0, 12, 0) != cloth.knot(1, 12, 0));
  double moved;
  const Point still = dressed(60, 4, {}, 0, 0, moved);
  CHECK(moved < .001);
  const Point usual = dressed(60, 4, {0, 0, -14}, .7, -9, moved);
  const Point blown = dressed(60, 4, {0, 0, -30}, 0, -9, moved);
  std::printf("pants in the wind: %.3f m back\n", still.z - blown.z);
  CHECK(blown.z < still.z - .02);
  for (const double fps : {20.0, 30.0, 144.0}) CHECK(size(dressed(fps, 4, {0, 0, -14}, .7, -9, moved) - usual) < .03);
  dressed(60, 3, {0, 0, -900}, .1, -1e9, moved);
}

int main() {
  pants();
  for (double fps : {13.0, 60.0, 144.0}) parachute(1 / fps);
  for (double fps : {20.0, 60.0, 144.0}) moves(1 / fps);
  for (double fps : {13.0, 30.0, 60.0, 144.0}) {
    double worst;
    const Point still = swing(fps, {}, true, 0, worst);
    CHECK(still.z < -.20); CHECK(worst < .02);
    const Point running = swing(fps, {-21.6, 0, 0}, true, .03, worst);
    std::printf("%3.0f fps  running: back %.2f, down %.2f m", fps, -running.x, -running.z);
    CHECK(running.x < -.06); CHECK(running.z < 0); CHECK(worst < .03);
    const Point flying = swing(fps, {-300, 0, 0}, false, 0, worst);
    std::printf("   flying: back %.2f, down %.2f m\n", -flying.x, -flying.z);
    CHECK(flying.x < -.15); CHECK(worst < .03);
    const Point falling = swing(fps, {0, 0, 60}, false, 0, worst);
    CHECK(falling.z > 0);
    // Under water it floats up when he is still, and trails behind him when he swims.
    const Point afloat = swing(fps, {}, false, 0, worst, 1);
    CHECK(afloat.z > still.z + .02); CHECK(worst < .03);
    const Point trailing = swing(fps, {-4, 0, 0}, false, 0, worst, 1);
    std::printf("          under water: still down %.2f, swimming back %.2f m\n", -afloat.z, -trailing.x);
    CHECK(trailing.x < -.10); CHECK(worst < .03);
  }
  std::printf(failed ? "%d checks failed\n" : "all passed\n", failed);
  return failed ? EXIT_FAILURE : EXIT_SUCCESS;
}
