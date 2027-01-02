// Plays the quests without Unreal: the real flight model, steered by a simple pilot. Build and run: Tests/run.sh
// With a file of boxes (see boxes.mjs) the wonder's walls are there too.
#include <cstdio>
#include <cstring>
#include <fstream>
#include <map>
#include <set>
#include <string>

#include "../../ZoomiesFlight/Source/ZoomiesFlight/Core/Flight.h"
#include "../Source/ZoomiesQuest/Core/QuestPlay.h"
#include "../Source/ZoomiesQuest/Core/QuestShapes.h"

using namespace zquest;

static int failures = 0;
#define EXPECT(cond, ...) do { if (!(cond)) { ++failures; std::printf("  FAIL line %d: %s  ", __LINE__, #cond); std::printf(__VA_ARGS__); std::printf("\n"); } } while (0)

static Vec same(zoomies::Vec v) { return {v.x, v.y, v.z}; }
static zoomies::Vec same(Vec v) { return {v.x, v.y, v.z}; }

/** Flat ground, and boxes as thick as he is wide. */
struct Scene : zoomies::World, zquest::World {
  struct Box { double low[3], high[3]; };
  std::vector<Box> boxes;
  double hill = 0; // height of the ground, for the rings

  zoomies::Vec up(zoomies::Vec) const override { return {0, 0, 1}; }
  double seaHeight(zoomies::Vec at) const override { return at.z; }
  void ignore(int) override {}
  Vec up(Vec) const override { return {0, 0, 1}; }
  double height(Vec at) const override { return at.z - hill; }

  bool ray(Vec from, Vec to, double wide, double tall, double& time, zoomies::Vec& normal) const {
    bool any = false;
    time = 1;
    const double f[3] = {from.x, from.y, from.z}, d[3] = {to.x - from.x, to.y - from.y, to.z - from.z};
    const auto meet = [&](const Box& box) {
      double enter = -1e30, leave = 1e30;
      int axis = 0;
      for (int i = 0; i < 3; ++i) {
        const double fat = i == 2 ? tall : wide, low = box.low[i] - fat, high = box.high[i] + fat;
        if (std::fabs(d[i]) < 1e-12) { if (f[i] <= low || f[i] >= high) return; continue; }
        double a = (low - f[i]) / d[i], b = (high - f[i]) / d[i];
        if (a > b) std::swap(a, b);
        if (a > enter) { enter = a; axis = i; }
        leave = std::min(leave, b);
      }
      if (enter > leave || leave <= 0 || enter > time || enter < 0) return;
      any = true;
      time = enter;
      double n[3] = {0, 0, 0};
      n[axis] = d[axis] > 0 ? -1 : 1;
      normal = {n[0], n[1], n[2]};
    };
    meet({{-1e6, -1e6, -100}, {1e6, 1e6, 0}});
    for (const Box& box : boxes) meet(box);
    return any;
  }
  bool sweep(zoomies::Vec from, zoomies::Vec to, zoomies::Hit& hit) override {
    hit = {};
    if (!ray(same(from), same(to), .35, .92, hit.time, hit.normal)) return false;
    hit.point = from + (to - from) * hit.time;
    return true;
  }
};

/** Flies like someone who has played for some minutes: turns towards the marker, slows down when it is close and off to the side. */
struct Pilot {
  double hands = 2.4; // radians a second at most
  Vec was;
  double since = 0, climb = 0;
  zoomies::Input steer(const zoomies::Flight& him, Vec goal, double dt) {
    zoomies::Input in;
    in.forward = 1;
    const Vec aim = same(him.aim()), to = goal - same(him.position()), up = {0, 0, 1};
    const Vec flatAim = unit(flatten(aim, up)), flatTo = unit(flatten(to, up), flatAim);
    const double yaw = std::atan2(dot(cross(flatAim, flatTo), up), dot(flatAim, flatTo));
    const double pitch = std::asin(std::clamp(unit(to).z, -1.0, 1.0)) - std::asin(std::clamp(aim.z, -1.0, 1.0));
    in.yaw = std::clamp(yaw * 6 * dt, -hands * dt, hands * dt);
    in.pitch = std::clamp(pitch * 6 * dt, -hands * dt, hands * dt);
    const double off = std::acos(std::clamp(dot(unit(same(him.velocity())), unit(to)), -1.0, 1.0));
    if (off > .5 && length(to) < him.speed() * 2.5 && him.speed() > 25) { in.brake = true; in.forward = 0; }
    // Against a wall: up and over it.
    if ((since += dt) > 1.5) {
      if (away(was, same(him.position())) < 12) climb = 2;
      was = same(him.position());
      since = 0;
    }
    if ((climb -= dt) > 0) { in.brake = false; in.forward = -.3; in.rise = 1; }
    return in;
  }
};

struct Heard { std::map<What, int> count; std::vector<std::string> lines; };

static void hear(const Play& play, Heard& heard) {
  for (const Event& event : play.events()) ++heard.count[event.what];
  const std::string line = play.words();
  if (!line.empty() && (heard.lines.empty() || heard.lines.back() != line)) heard.lines.push_back(line);
}

/** From somewhere on Earth to the last word. How: 0 flies through the signs, 1 uses the laser from where he comes in, 2 gets it wrong first. */
static void wholeQuest(const Quest& quest, const std::vector<Scene::Box>& walls, int how, double facing, bool loud) {
  std::printf("%s, way %d\n", quest.title, how);
  Scene earth, wonder;
  earth.hill = 120;
  wonder.boxes = walls;
  Play play(quest, earth);
  zoomies::Flight him(earth), inHim(wonder);
  him.setPractice(120);
  him.place({0, 0, 400}, {std::cos(facing), std::sin(facing), 0});
  zoomies::Flight* now = &him;
  const Vec gateFar = {-3e6, 9e6, 0}, gateNear = {0, 3500, 200};
  Vec gate = gateFar;
  const Vec entry = {0, 111, 54}, wayOut = {0, 163, 76};
  Heard heard;
  double clock = 0, started = -1, thrown = -1, cameIn = -1, taken = -1, out = -1;
  Pilot pilot;
  std::vector<int> wrongFirst = how == 2 ? std::vector<int>{2, 3, 1} : std::vector<int>{};
  const double dt = 1 / 60.0;
  bool inside = false;
  Vec before = same(now->position());
  for (; clock < 900 && play.stage() != Stage::Done; clock += dt) {
    Senses s;
    s.playing = true;
    s.flying = true;
    s.inside = inside;
    s.at = same(now->position());
    s.velocity = same(now->velocity());
    s.facing = same(now->pose().facing);
    s.gate = gate;
    s.wayOut = wayOut;
    Vec goal = s.at + unit(s.velocity) * 1000;
    if (play.stage() == Stage::Lock && inside) {
      const int next = wrongFirst.empty() ? play.signsLit() : wrongFirst.front();
      const Vec middle = middleOf(quest.signs[next]);
      if (how == 1) {
        // Hangs in the air and looks at the sign.
        s.beam = true;
        s.beamFrom = entry;
        s.beamWay = unit(middle - entry);
        double time;
        zoomies::Vec normal;
        wonder.ray(entry, entry + s.beamWay * 3000, 0, 0, time, normal);
        s.beamReach = time * 3000;
        if (heard.count[What::SignLit] == 0 && s.beamReach < away(middle, entry) - quest.signs[next].size)
          EXPECT(false, "sign %d can't be seen from the entry: a wall at %.0f of %.0f m", next, s.beamReach, away(middle, entry));
      } else goal = middle;
    } else play.target(goal);
    play.tick(dt, s);
    hear(play, heard);
    for (const Event& event : play.events()) {
      if (event.what == What::Called) started = clock;
      if (event.what == What::RingsLaid && loud) for (const Ring& ring : play.rings())
        std::printf("  ring at %.0f %.0f %.0f, radius %.0f\n", ring.at.x, ring.at.y, ring.at.z, ring.radius);
      if (event.what == What::RingsLaid) for (const Ring& ring : play.rings()) EXPECT(earth.height(ring.at) - ring.radius > 55, "a ring in the ground");
      if (event.what == What::RingPassed && loud) std::printf("  ring %d after %.1f s at %.0f m/s\n", event.index + 1, clock - started, now->speed());
      if (event.what == What::Thrown) { thrown = clock; gate = gateNear; him.place({0, 0, 1100}, {0, 1, 0}); }
      if (event.what == What::SignLit && loud) std::printf("  sign %d after %.1f s\n", event.index + 1, clock - cameIn);
      if (event.what == What::Wrong && !wrongFirst.empty()) wrongFirst.erase(wrongFirst.begin());
      if (event.what == What::Taken) taken = clock;
      if (event.what == What::Strike) EXPECT(away(event.at, s.at) > 12, "a bolt %.0f m from him", away(event.at, s.at));
    }
    zoomies::Input in = pilot.steer(*now, goal, dt);
    if (how == 1 && play.stage() == Stage::Lock) { in = {}; in.brake = true; }
    if (play.stage() == Stage::Escape) in.boost = now->speed() < 120;
    now->tick(dt, in);
    const Vec after = same(now->position());
    if (!inside && thrown >= 0 && cameIn < 0 && closest(gate, before, after) < 45) {
      inside = true;
      cameIn = clock;
      inHim.setPractice(200);
      inHim.place(same(entry), {0, -1, 0});
      now = &inHim;
    } else if (inside && play.stage() == Stage::Escape && closest(wayOut, before, after) < 30) {
      inside = false;
      out = clock;
      him.place({0, 3600, 200}, {0, 1, 0});
      now = &him;
    }
    before = same(now->position());
  }
  EXPECT(play.stage() == Stage::Done, "stopped at stage %d after %.0f s, %d signs", static_cast<int>(play.stage()), clock, play.signsLit());
  EXPECT(heard.count[What::RingPassed] == 3 && heard.count[What::Thrown] == 1 && heard.count[What::Taken] == 1 && heard.count[What::Escaped] == 1 && heard.count[What::Finished] == 1, "events");
  EXPECT(heard.count[What::Wrong] == (how == 2 ? 3 : 0), "%d wrong", heard.count[What::Wrong]);
  std::printf("  rings %.0f s, to the gate %.0f s, lock %.0f s, out %.0f s, all of it %.0f s\n", thrown - started, cameIn - thrown, taken - cameIn, out - taken, clock - started);
  if (loud) for (const std::string& line : heard.lines) std::printf("  \"%s\"\n", line.c_str());
}

/** A play and the senses that go with it, for short scenes without a flight. */
struct Scenes {
  Scene earth;
  Play play;
  Senses s;
  std::map<What, int> count;
  std::set<std::string> lines;
  std::map<std::string, int> told; // how often each began
  std::string last;
  static constexpr double dt = 1 / 30.0;

  explicit Scenes(const Quest& quest, Before before = {}) : play(quest, earth, 1, before) {
    s.playing = s.flying = true;
    s.gate = {5e6, 0, 0};
    s.wayOut = {0, 163, 76};
    s.at = {0, 0, 300};
    s.velocity = {60, 0, 0};
  }
  void run(double seconds) {
    for (double t = 0; t < seconds; t += dt) {
      play.tick(dt, s);
      for (const Event& event : play.events()) ++count[event.what];
      if (*play.words()) lines.insert(play.words());
      if (last != play.words() && *play.words()) ++told[play.words()];
      last = play.words();
      Vec to;
      if (play.target(to)) EXPECT(std::isfinite(to.x + to.y + to.z), "a marker nowhere");
      play.task(); // and no crash
    }
  }
  /** As fast as he likes, in a straight line. */
  void fly(Vec by, double seconds) {
    s.velocity = by;
    for (double t = 0; t < seconds; t += dt) { s.at = s.at + by * dt; run(dt * .5); }
  }
  void through(Vec middle) { s.at = middle + Vec{0, -60, 0}; run(.05); s.at = middle + Vec{0, 60, 0}; run(.05); s.at = {0, 111, 54}; run(2); }
  void passRings() { for (int i = 0; i < 3; ++i) { const Ring ring = play.rings()[play.nextRing()]; s.at = ring.at - ring.way * 100; run(.05); s.at = ring.at + ring.way * 100; run(.05); } }
  void goIn() { s.inside = true; s.at = {0, 111, 54}; s.velocity = {0, -20, 0}; run(.1); }
  void goFar() { s.inside = false; s.gate = {5e6, 0, 0}; s.at = {0, 0, 300}; s.velocity = {60, 0, 0}; }
  void goNear() { s.inside = false; s.gate = {0, 0, 200}; s.at = {0, -900, 300}; s.velocity = {0, 20, 0}; }
};

static void logic(const Quest& quest) {
  std::printf("rules\n");
  {
    Scenes one(quest);
    Play& play = one.play;
    Senses& s = one.s;
    s.playing = false;
    one.run(100);
    EXPECT(play.stage() == Stage::Rest, "it began behind the menu, on a trip or in the first fall");
    s.playing = true;
    s.falling = true;
    one.run(100);
    EXPECT(play.stage() == Stage::Rest, "it began under the parachute");
    s.falling = false;
    s.elsewhere = true;
    one.run(100);
    EXPECT(play.stage() == Stage::Rest, "it began in another wonder");
    s.elsewhere = false;
    s.flying = false;
    one.run(100);
    EXPECT(play.stage() == Stage::Rest, "it began while he stands");
    s.flying = true;
    s.busy = true;
    one.run(100);
    EXPECT(play.stage() == Stage::Rest, "it began behind a panel");
    s.busy = false;
    one.run(30);
    EXPECT(play.stage() == Stage::Rings, "it did not begin");
    // The Earth's origin moves.
    const Vec was = play.rings()[1].at;
    play.rebase([](Vec p) { return p + Vec{100, 0, 0}; }, [](Vec d) { return d; });
    EXPECT(std::fabs(play.rings()[1].at.x - was.x - 100) < 1e-9, "rebase");
    // Straight into the wonder by the menu.
    one.goIn();
    EXPECT(play.stage() == Stage::Lock && play.rings().empty(), "entering skips the rings");
    // The prize is locked.
    s.at = quest.prize;
    one.run(.1);
    EXPECT(play.stage() == Stage::Lock, "took the locked prize");
  }
  {
    // The gate itself says where he is when he comes in. Hermes lets it finish, but never holds back what he did.
    Scenes one(quest);
    one.goIn();
    EXPECT(!*one.play.words() && one.play.wordsShown() == 0, "Hermes talks over the gate's words");
    EXPECT(*one.play.note() && !one.play.task().empty(), "nothing tells him what to do meanwhile");
    one.run(7);
    EXPECT(!*one.play.words(), "Hermes talks over the gate's words, later");
    one.run(4);
    EXPECT(one.play.words() == quest.inside.front(), "Hermes has forgotten what he wanted to say");

    Scenes two(quest);
    two.goIn();
    two.s.at = quest.prize;
    two.run(.1);
    EXPECT(*two.play.words() && two.play.words() != quest.inside.front(), "the locked flame says nothing");

    Scenes three(quest);
    three.goIn();
    three.through(middleOf(quest.signs[0]));
    EXPECT(three.told.count(quest.signs[0].lit), "the first sign says nothing");
  }
  {
    // Near the gate already: no rings. He waits outside: Hermes says how to go in, once.
    Scenes one(quest);
    Play& play = one.play;
    Senses& s = one.s;
    play.wake();
    one.goNear();
    one.run(.1);
    EXPECT(play.stage() == Stage::Gate, "stage %d near the gate", static_cast<int>(play.stage()));
    one.run(200);
    EXPECT(one.lines.count(quest.through) == 1 && play.stage() == Stage::Gate, "no help at the gate");
    // Staying on a wrong sign counts once, and so does staring at one.
    one.goIn();
    s.beam = true;
    s.beamFrom = s.at;
    s.beamWay = unit(middleOf(quest.signs[2]) - s.at);
    s.beamReach = 3000;
    one.run(10);
    EXPECT(one.count[What::Wrong] == 1, "%d times wrong by staring", one.count[What::Wrong]);
    s.beam = false;
    s.at = middleOf(quest.signs[3]);
    one.run(10);
    EXPECT(one.count[What::Wrong] == 2, "%d times wrong by staying", one.count[What::Wrong]);
    // Twice wrong: what was wrong is said first, then help, and a marker on the right one.
    Vec to;
    EXPECT(play.isHinting() && play.target(to) && away(to, middleOf(quest.signs[0])) < .01, "no help after two mistakes");
    EXPECT(one.lines.count(quest.early) && one.lines.count(quest.signs[0].hint), "the help came over the words before it");
    EXPECT(!one.lines.count(quest.wrong[0]), "\"%s\" before any was lit", quest.wrong[0]);
    // A wall in the way of the beam.
    s.at = {0, 111, 54};
    s.beam = true;
    s.beamWay = unit(middleOf(quest.signs[0]) - s.at);
    s.beamReach = 50;
    one.run(3);
    EXPECT(play.signsLit() == 0, "lit through a wall");
  }
}

/** Everything a player can do other than what Hermes wants. After each of them the quest must be quiet or still winnable. */
static void wayward(const Quest& quest) {
  std::printf("wayward\n");
  const int all = static_cast<int>(quest.signs.size());
  {
    // He doesn't care, and flies off: the rings come after him once. Then he is left in peace, until he asks.
    Scenes one(quest);
    one.run(30);
    const Vec first = one.play.rings()[0].at;
    one.fly({0, 300, 0}, 25);
    EXPECT(one.count[What::RingsLaid] == 2 && away(one.play.rings()[0].at, first) > 100, "the rings did not follow him");
    one.fly({0, 300, 0}, 240); // straight on, which takes him through the first one each time
    EXPECT(one.play.isAsleep() && one.count[What::Dozed] == 1 && one.play.rings().empty(), "it goes on and on");
    EXPECT(one.play.task().empty(), "the task stays up: %s", one.play.task().c_str());
    one.fly({0, 60, 0}, 2000);
    EXPECT(one.play.isAsleep() && !*one.play.words() && one.count[What::Called] == 1, "he called again");
    one.play.wake();
    one.run(1);
    EXPECT(one.play.stage() == Stage::Rings, "it did not come back");
    one.passRings();
    EXPECT(one.play.stage() == Stage::Gate && one.count[What::Thrown] == 1, "the rings after all");
  }
  {
    // He stands about beside the rings.
    Scenes one(quest);
    one.run(30);
    one.s.flying = false;
    one.s.velocity = {};
    one.run(200);
    EXPECT(one.play.isAsleep(), "the rings stay for ever");
  }
  {
    // Thrown, but he goes somewhere else on the way: called once more, and then no more.
    Scenes one(quest);
    one.run(30);
    one.passRings();
    one.run(60);
    EXPECT(one.play.stage() == Stage::Rings && one.count[What::Called] == 2 && one.lines.count(quest.again[0]), "not called again");
    one.passRings();
    one.run(100);
    EXPECT(one.play.isAsleep() && one.count[What::Called] == 2, "called three times");
    // By himself to the gate, as from the list of places.
    one.goNear();
    one.goIn();
    EXPECT(one.play.stage() == Stage::Lock && !one.play.isAsleep(), "the wonder doesn't wake it");
  }
  {
    // The gate never opens, or he doesn't want to go in: in peace, until he asks or goes in after all.
    Scenes one(quest);
    one.goNear();
    one.run(300);
    EXPECT(one.play.isAsleep() && one.play.task().empty(), "he must go in for ever");
    one.play.wake();
    one.run(1);
    EXPECT(one.play.stage() == Stage::Gate, "stage %d, asked again at the gate", static_cast<int>(one.play.stage()));
    one.run(300);
    one.goIn();
    EXPECT(one.play.stage() == Stage::Lock && !one.play.isAsleep(), "stage %d, in after all", static_cast<int>(one.play.stage()));
  }
  {
    // To the wonder by the list of places while the rings hang over Kansas: no rings at the gate.
    Scenes one(quest);
    one.run(30);
    EXPECT(one.play.stage() == Stage::Rings, "stage %d", static_cast<int>(one.play.stage()));
    one.goNear();
    one.run(1);
    EXPECT(one.play.stage() == Stage::Gate && one.play.rings().empty() && one.lines.count(quest.arrived[0]), "stage %d, by himself at the gate", static_cast<int>(one.play.stage()));
  }
  // Out of the wonder after each sign, far away, and back.
  for (int lit = 0; lit <= all; ++lit) {
    Scenes one(quest);
    one.goNear();
    one.goIn();
    for (int i = 0; i < lit; ++i) one.through(middleOf(quest.signs[i]));
    EXPECT(one.play.signsLit() == lit, "%d of %d lit", one.play.signsLit(), lit);
    one.goFar();
    one.run(300);
    EXPECT(one.play.signsLit() == lit, "they went out");
    one.play.wake();
    one.run(1);
    EXPECT(one.play.stage() == Stage::Rings, "stage %d after %d signs and a trip", static_cast<int>(one.play.stage()), lit);
    one.passRings();
    one.goNear();
    one.run(1);
    one.goIn();
    EXPECT(one.play.stage() == (lit == all ? Stage::Prize : Stage::Lock), "stage %d back with %d signs", static_cast<int>(one.play.stage()), lit);
    for (int i = lit; i < all; ++i) one.through(middleOf(quest.signs[i]));
    one.s.at = quest.prize;
    one.run(.1);
    EXPECT(one.play.stage() == Stage::Escape && one.count[What::Taken] == 1, "no prize after a trip with %d signs", lit);
  }
  // The same over an evening: the game was closed after each sign.
  for (int lit = 0; lit <= all; ++lit) {
    Scenes one(quest, {true, lit});
    one.run(30);
    EXPECT(one.lines.count(quest.again[0]) && !one.lines.count(quest.call[1]), "he tells it all again");
    one.passRings();
    one.goNear();
    one.goIn();
    for (int i = lit; i < all; ++i) one.through(middleOf(quest.signs[i]));
    one.s.at = quest.prize;
    one.run(.1);
    EXPECT(one.count[What::Taken] == 1, "no prize the next evening with %d signs", lit);
  }
  {
    // Put away in the middle and taken up in another place: it is where it was, or the rings lie here.
    Scenes one(quest);
    one.run(30);
    one.s.at = {3e5, 0, 300};
    one.play.wake();
    one.run(.1);
    EXPECT(away(one.play.rings()[0].at, one.s.at) < 5000, "the rings are %.0f km away", away(one.play.rings()[0].at, one.s.at) / 1000);
    one.goNear();
    one.goIn();
    one.through(middleOf(quest.signs[0]));
    one.goFar();
    one.play.wake();
    one.run(5);
    EXPECT(one.play.stage() == Stage::Rings, "stage %d, taken up far from the wonder", static_cast<int>(one.play.stage()));
  }
  {
    // All wrong, all the time: in the end it opens even for him who flies through everything in any order.
    Scenes one(quest);
    one.goNear();
    one.goIn();
    unsigned dice = 7;
    int tries = 0;
    for (; one.play.stage() == Stage::Lock && tries < 200; ++tries) { dice = dice * 1103515245u + 12345u; one.through(middleOf(quest.signs[(dice >> 16) % all])); }
    EXPECT(one.play.stage() == Stage::Prize && tries < 40, "%d signs later it is still locked", tries);
    EXPECT(one.lines.count(quest.held), "nobody holds the signs for him");
    std::printf("  opens after %d signs at random\n", tries);
  }
  {
    // He takes it and stays. Zeus gives up, and the prize is his.
    Scenes one(quest);
    one.goNear();
    one.goIn();
    for (const Sign& sign : quest.signs) one.through(middleOf(sign));
    one.s.at = quest.prize;
    one.run(70);
    const int strikes = one.count[What::Strike];
    EXPECT(strikes > 20 && one.play.stage() == Stage::Escape, "%d bolts, stage %d", strikes, static_cast<int>(one.play.stage()));
    one.run(60);
    EXPECT(one.play.stage() == Stage::Done && one.count[What::Finished] == 1 && one.lines.count(quest.calm), "stage %d, he throws for ever", static_cast<int>(one.play.stage()));
    EXPECT(one.count[What::Strike] < strikes + 15, "%d bolts after he gave up", one.count[What::Strike] - strikes);
    for (const char* line : quest.chase) EXPECT(one.told[line] == 1, "\"%s\" %d times, a joke is told once", line, one.told[line]);
  }
  {
    // He takes it and goes to the other side of the Earth: no lightning there.
    Scenes one(quest);
    one.goNear();
    one.goIn();
    for (const Sign& sign : quest.signs) one.through(middleOf(sign));
    one.s.at = quest.prize;
    one.run(5);
    const int strikes = one.count[What::Strike];
    one.s.playing = false;
    one.run(20);
    one.goFar();
    one.s.playing = true;
    one.run(40);
    EXPECT(one.play.stage() == Stage::Done && one.count[What::Strike] == strikes, "stage %d, %d bolts far away", static_cast<int>(one.play.stage()), one.count[What::Strike] - strikes);
  }
}

static void shapes() {
  std::printf("shapes\n");
  const auto check = [](const char* name, const Mesh& mesh) {
    int wrong = 0;
    for (std::size_t i = 0; i < mesh.corners.size(); i += 3) {
      const int a = mesh.corners[i], b = mesh.corners[i + 1], c = mesh.corners[i + 2];
      if (dot(cross(mesh.at[b] - mesh.at[a], mesh.at[c] - mesh.at[a]), mesh.normal[a] + mesh.normal[b] + mesh.normal[c]) >= 0) ++wrong;
    }
    for (const Vec& p : mesh.at) if (!std::isfinite(p.x + p.y + p.z)) ++wrong;
    for (const Vec& n : mesh.normal) if (std::fabs(length(n) - 1) > 1e-6) ++wrong;
    EXPECT(wrong == 0 && !mesh.corners.empty(), "%s: %d of %zu", name, wrong, mesh.corners.size() / 3);
  };
  check("ring", ringShape(30, 1));
  check("disc", discShape(5));
  check("bowl", bowlShape());
  check("flame", flameShape());
  check("ball", ballShape(1));
  check("shaft", shaftShape(8, 100));
  for (unsigned seed = 1; seed < 40; ++seed) {
    const std::vector<Stroke> bolt = boltPath({0, 0, 300}, {20, 5, 0}, .16, seed * 7919);
    check("lightning", boltShape(bolt));
    check("its glow", boltShape(bolt, 14, true));
    // It ends where it strikes, is thin there, and nothing of it is as broad as a door is high.
    double low = 1e9, near = 1e9, widest = 0;
    for (const Stroke& one : bolt) {
      if (away(one.b, {20, 5, 0}) < near) { near = away(one.b, {20, 5, 0}); low = one.wideB; }
      widest = std::max({widest, one.wideA, one.wideB});
    }
    EXPECT(near < 1e-6 && low < .2 && widest < 1.3, "a bolt ends %.2f m away, %.2f m wide, %.2f at most", near, low, widest);
  }
  for (const Shape shape : {Shape::Sun, Shape::Moon, Shape::Star, Shape::Bolt}) {
    check("sign", signShape(shape, 10, 1));
    check("frame", frameShape(shape, 10, 1));
    // The cut stone covers its outline once, no more and no less.
    double stone = 0, outline = 0;
    for (const Facet& one : facets(shape, .1)) stone += std::fabs((one.b.x - one.a.x) * (one.c.y - one.a.y) - (one.b.y - one.a.y) * (one.c.x - one.a.x)) / 2;
    for (const Outline& piece : outlines(shape)) {
      double twice = 0;
      for (std::size_t i = 0; i < piece.size(); ++i) { const auto a = piece[i], b = piece[(i + 1) % piece.size()]; twice += a.first * b.second - b.first * a.second; }
      outline += std::fabs(twice) / 2;
    }
    EXPECT(std::fabs(stone / outline - 1) < .03, "sign %d: %.4f of stone in %.4f", static_cast<int>(shape), stone, outline);
    // No dents, and all pieces run the same way round or the other: a fan covers them.
    for (const Outline& piece : outlines(shape)) {
      int left = 0, right = 0;
      for (std::size_t i = 0; i < piece.size(); ++i) {
        const auto a = piece[i], b = piece[(i + 1) % piece.size()], c = piece[(i + 2) % piece.size()];
        const double bend = (b.first - a.first) * (c.second - b.second) - (b.second - a.second) * (c.first - b.first);
        if (bend > 1e-7) ++left;
        if (bend < -1e-7) ++right;
      }
      if (shape != Shape::Moon) EXPECT(left == 0 || right == 0, "a dent in sign %d", static_cast<int>(shape));
    }
  }
}

static void data() {
  std::printf("data\n");
  // The names that ZoomiesFlight knows, out of its own file.
  std::ifstream file(std::string(TESTS) + "/../../ZoomiesFlight/Source/ZoomiesFlight/Core/Tuning.h");
  const std::string tuning((std::istreambuf_iterator<char>(file)), {});
  std::set<std::string> ids;
  for (const Quest& quest : allQuests()) {
    EXPECT(ids.insert(quest.id).second, "%s twice", quest.id);
    for (const auto* list : {&quest.times, &quest.plus}) for (const Change& change : *list)
      EXPECT(tuning.find(std::string("double ") + change.number + " =") != std::string::npos, "ZoomiesFlight has no number called %s", change.number);
    std::vector<const char*> all = {quest.note, quest.open, quest.gift, quest.over, quest.later, quest.thrown, quest.through, quest.held, quest.early, quest.calm};
    for (const auto* lines : {&quest.call, &quest.again, &quest.rings, &quest.arrived, &quest.inside, &quest.back, &quest.wrong, &quest.taken, &quest.chase, &quest.home}) {
      EXPECT(!lines->empty(), "nothing to say");
      all.insert(all.end(), lines->begin(), lines->end());
    }
    for (const Sign& sign : quest.signs) { all.push_back(sign.lit); all.push_back(sign.hint); }
    for (const char* line : all) for (const char* c = line; *c; ++c) EXPECT(*c == '\n' || (*c >= 32 && *c < 127), "not ASCII: %s", line);
    for (std::size_t i = 0; i < quest.signs.size(); ++i) for (std::size_t k = 0; k < i; ++k)
      EXPECT(away(middleOf(quest.signs[i]), middleOf(quest.signs[k])) > 60, "signs %zu and %zu are too close", i, k);
  }
}

int main(int count, char** words) {
  std::vector<Scene::Box> walls;
  if (count > 1) {
    std::ifstream file(words[1]);
    Scene::Box box;
    while (file >> box.low[0] >> box.high[0] >> box.low[1] >> box.high[1] >> box.low[2] >> box.high[2]) walls.push_back(box);
    std::printf("%zu walls\n", walls.size());
  }
  const Quest& quest = allQuests().front();
  data();
  shapes();
  logic(quest);
  wayward(quest);
  wholeQuest(quest, walls, 0, 0, true);
  wholeQuest(quest, walls, 1, 2.5, false);
  wholeQuest(quest, walls, 2, -2, false);
  std::printf(failures ? "%d FAILED\n" : "all passed\n", failures);
  return failures != 0;
}
