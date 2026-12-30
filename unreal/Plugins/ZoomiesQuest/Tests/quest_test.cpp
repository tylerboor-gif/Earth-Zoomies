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
      if (event.what == What::SignsOut && !wrongFirst.empty()) wrongFirst.erase(wrongFirst.begin());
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
  EXPECT(heard.count[What::SignsOut] == (how == 2 ? 3 : 0), "%d wrong", heard.count[What::SignsOut]);
  std::printf("  rings %.0f s, to the gate %.0f s, lock %.0f s, out %.0f s, all of it %.0f s\n", thrown - started, cameIn - thrown, taken - cameIn, out - taken, clock - started);
  if (loud) for (const std::string& line : heard.lines) std::printf("  \"%s\"\n", line.c_str());
}

static void logic(const Quest& quest) {
  std::printf("rules\n");
  Scene earth;
  const double dt = 1 / 30.0;
  Senses s;
  s.gate = {5e6, 0, 0};
  s.at = {0, 0, 300};
  s.velocity = {60, 0, 0};
  {
    Play play(quest, earth);
    s.playing = false;
    for (int i = 0; i < 3000; ++i) play.tick(dt, s);
    EXPECT(play.stage() == Stage::Rest, "it began behind the menu");
    s.playing = true;
    s.falling = true;
    for (int i = 0; i < 3000; ++i) play.tick(dt, s);
    EXPECT(play.stage() == Stage::Rest, "it began in the opening fall");
    s.falling = false;
    s.elsewhere = true;
    for (int i = 0; i < 3000; ++i) play.tick(dt, s);
    EXPECT(play.stage() == Stage::Rest, "it began in another wonder");
    s.elsewhere = false;
    for (int i = 0; i < 600; ++i) play.tick(dt, s);
    EXPECT(play.stage() == Stage::Rings, "it did not begin");
    // He ignores them and flies off: new rings, ahead of him again.
    const Vec first = play.rings()[0].at;
    for (int i = 0; i < 900 && away(play.rings()[0].at, first) < 1; ++i) { s.at = s.at + Vec{0, 10, 0}; s.velocity = {0, 300, 0}; play.tick(dt, s); }
    EXPECT(play.rings()[0].at.y > s.at.y, "the rings did not follow him");
    // The Earth's origin moves.
    const Vec was = play.rings()[1].at;
    play.rebase([](Vec p) { return p + Vec{100, 0, 0}; }, [](Vec d) { return d; });
    EXPECT(std::fabs(play.rings()[1].at.x - was.x - 100) < 1e-9, "rebase");
    // Straight into the wonder by the menu.
    s.inside = true;
    s.at = {0, 111, 54};
    play.tick(dt, s);
    EXPECT(play.stage() == Stage::Lock && play.rings().empty(), "entering skips the rings");
    // The prize is locked.
    s.at = quest.prize;
    play.tick(dt, s);
    EXPECT(play.stage() == Stage::Lock, "took the locked prize");
    // Out again, and a new drop far away: the call comes again, and what burnt still burns.
    s.at = middleOf(quest.signs[0]);
    play.tick(dt, s);
    EXPECT(play.signsLit() == 1, "%d lit", play.signsLit());
    s.inside = false;
    s.at = {0, 0, 300};
    for (int i = 0; i < 30 * 30; ++i) play.tick(dt, s);
    EXPECT(play.stage() == Stage::Rings, "stage %d after a new drop", static_cast<int>(play.stage()));
  }
  {
    // Near the gate already: no rings.
    Play play(quest, earth);
    play.hurry();
    s.gate = {3000, 0, 0};
    play.tick(dt, s);
    EXPECT(play.stage() == Stage::Gate, "stage %d near the gate", static_cast<int>(play.stage()));
    // Staying on a wrong sign counts once, and so does staring at one.
    s.inside = true;
    s.at = {0, 111, 54};
    play.tick(dt, s);
    int wrong = 0;
    s.beam = true;
    s.beamFrom = s.at;
    s.beamWay = unit(middleOf(quest.signs[2]) - s.at);
    s.beamReach = 3000;
    for (int i = 0; i < 300; ++i) { play.tick(dt, s); for (const Event& event : play.events()) wrong += event.what == What::SignsOut; }
    EXPECT(wrong == 1, "%d times wrong by staring", wrong);
    s.beam = false;
    s.at = middleOf(quest.signs[3]);
    for (int i = 0; i < 300; ++i) { play.tick(dt, s); for (const Event& event : play.events()) wrong += event.what == What::SignsOut; }
    EXPECT(wrong == 2, "%d times wrong by staying", wrong);
    // Twice wrong: help, and a marker on the right one.
    Vec to;
    EXPECT(play.isHinting() && play.target(to) && away(to, middleOf(quest.signs[0])) < .01, "no help after two mistakes");
    // A wall in the way of the beam.
    s.at = {0, 111, 54};
    s.beam = true;
    s.beamWay = unit(middleOf(quest.signs[0]) - s.at);
    s.beamReach = 50;
    for (int i = 0; i < 90; ++i) play.tick(dt, s);
    EXPECT(play.signsLit() == 0, "lit through a wall");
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
  check("lightning", boltShape({0, 0, 300}, {20, 5, 0}, 2, 7));
  for (const Shape shape : {Shape::Sun, Shape::Moon, Shape::Star, Shape::Bolt}) {
    check("sign", signShape(shape, 10, 1));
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
    std::vector<const char*> all = {quest.note, quest.open, quest.gift};
    for (const auto* lines : {&quest.call, &quest.rings, &quest.thrown, &quest.arrived, &quest.inside, &quest.wrong, &quest.taken, &quest.chase, &quest.home}) {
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
  wholeQuest(quest, walls, 0, 0, true);
  wholeQuest(quest, walls, 1, 2.5, false);
  wholeQuest(quest, walls, 2, -2, false);
  std::printf(failures ? "%d FAILED\n" : "all passed\n", failures);
  return failures != 0;
}
