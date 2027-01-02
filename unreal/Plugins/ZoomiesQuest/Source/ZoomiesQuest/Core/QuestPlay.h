#pragma once
#include <string>
#include <vector>

#include "QuestList.h"

namespace zquest {

/** What the quest asks about the world while he is on Earth. */
struct World {
  virtual ~World() = default;
  virtual Vec up(Vec at) const = 0;
  /** Metres from here down to the ground, negative inside a hill. A very large number if nobody knows. */
  virtual double height(Vec at) const = 0;
};

/** What is so in this frame. Metres and seconds. Positions are the world's on Earth, and from the wonder's middle inside it. */
struct Senses {
  Vec at;
  Vec velocity;
  Vec facing = {1, 0, 0};
  bool playing = false;       // he flies, walks or swims by himself: no menu, no trip, no first fall
  bool flying = false;        // in the air under his own power, so that rings ahead of him make sense
  bool falling = false;       // under the parachute, or held in the air until the ground is there
  bool busy = false;          // a panel is open over the flight: nothing new begins
  bool elsewhere = false;     // inside another wonder
  bool inside = false;        // inside this quest's wonder
  Vec gate;                   // on Earth: the wonder's nearest gate
  Vec wayOut;                 // inside: the gate back
  bool beam = false;          // laser eyes
  Vec beamFrom, beamWay;
  double beamReach = 0;       // to the first solid thing they meet
};

enum class Stage { Rest, Rings, Gate, Lock, Prize, Escape, Home, Done };

enum class What {
  Called, RingsLaid, RingPassed, Dozed, Thrown, Arrived, SignLit, Wrong, SignsOut, Refused, Unlocked, Taken, Strike, Escaped, Finished,
};
struct Event {
  What what;
  int index = 0;
  Vec at;
};

struct Ring {
  Vec at, way;
  double radius = 30;
};

/** What is known of a quest from an evening before. */
struct Before {
  bool heard = false; // Hermes has told him about it
  int lit = 0;        // signs that burn
};

/**
 * One quest being played. Tell it what is so in each frame with tick(), then look at events() and the rest.
 *
 * Nothing in it can be lost or locked away: whoever doesn't follow the rings is left in peace until he calls wake(), whoever goes
 * away is called once more and finds the signs burning as he left them, and after some mistakes the lock forgives every other one.
 */
class Play {
public:
  explicit Play(const Quest& quest, World& world, unsigned seed = 1, Before before = {})
    : quest(quest), world(world), dice(seed), heardOf(before.heard), lit(std::clamp(before.lit, 0, static_cast<int>(quest.signs.size()))) {}

  void tick(double seconds, const Senses& now);
  /** The Earth's origin moved: everything kept in world places moves along. */
  template <typename Move, typename Turn> void rebase(Move move, Turn turnWay) {
    for (Ring& ring : laid) { ring.at = move(ring.at); ring.way = turnWay(ring.way); }
    hasLast = false;
  }
  /** The player asks for it, by a key or in the menu: it begins, or goes on after it was put away. */
  void wake();
  /** Hermes has given up calling, until wake(). */
  bool isAsleep() const { return asleep; }

  const Quest& facts() const { return quest; }
  Stage stage() const { return at; }
  const std::vector<Event>& events() const { return heard; }

  const std::vector<Ring>& rings() const { return laid; }
  int nextRing() const { return ringsDone; }
  /** How many signs burn. They always burn in order, so it is the first ones of the list. They go on burning when he goes away. */
  int signsLit() const { return lit; }
  bool isHinting() const { return hinting; }

  /** What Hermes is saying, or nothing. */
  const char* words() const { return saying.empty() || breath > 0 ? "" : saying.front(); }
  /** 0 to 1, for fading the words in and out. */
  double wordsShown() const;
  /** What to do now, in a few words. Nothing before the call and after the end. */
  std::string task() const;
  /** The riddle, while it matters. */
  const char* note() const { return at == Stage::Lock && wasInside ? quest.note : ""; }
  /** The prize was just won: tell the player what it does. */
  bool showsGift() const { return giftLeft > 0; }
  /** Where the marker points. False for nowhere. */
  bool target(Vec& to) const;

private:
  void go(Stage next);
  void tell(What what, int index = 0, Vec where = {}) { heard.push_back({what, index, where}); }
  void say(const std::vector<const char*>& lines);
  void say(const char* line) { say(std::vector<const char*>{line}); }
  /** After whatever is being said. */
  void add(const char* line) { saying.push_back(line); }
  void talk(double seconds);
  void call(const Senses& now);
  void doze();
  void lay(const Senses& now);
  void followRings(double seconds, const Senses& now);
  void turnLock(double seconds, const Senses& now);
  void light(int sign);
  void flee(double seconds, const Senses& now);
  double chance(double low, double high);

  const Quest& quest;
  World& world;
  unsigned dice;

  Stage at = Stage::Rest;
  std::vector<Event> heard;
  std::vector<const char*> saying;
  double said = 0;          // seconds the first of them has been up
  double breath = 0;        // seconds before he begins

  double patience = 25;     // seconds of flying before the call
  bool heardOf = false;
  bool asked = false;       // he wants it now
  bool asleep = false;
  int calls = 0;            // without being asked
  std::vector<Ring> laid;
  bool layAgain = false;
  double ignored = 0;       // seconds since the last ring
  int strays = 0;           // times the rings had to come to him since the call
  bool caughtAny = false;
  int ringsDone = 0;
  double lostFrom = 0;      // metres to the next ring at which he counts as lost
  double lost = 0;          // seconds he has been
  double grace = 0;         // seconds in which being far away means nothing

  int lit = 0;
  int tries = 0;            // mistakes since the last right one
  int mistakes = 0;         // all of them
  int touching = -1;        // the sign he is at, so that it counts once
  int aimed = -1;
  double aimedFor = 0;
  double deaf = 0;
  double stuck = 0;
  bool hinting = false;
  bool knocking = false;    // he is at the prize, and it is still locked

  double atGate = 0;        // seconds beside the gate without going in
  bool toldGate = false;
  double toGateFor = 0;     // seconds since he was sent there

  double fled = 0;
  bool calm = false;        // Zeus has given up
  double nextStrike = 0;
  int strikes = 0;
  size_t taunts = 0;
  size_t outs = 0; // how often the signs went out
  double giftLeft = 0;

  bool wasInside = false;
  bool hasLast = false;
  Vec last;
  Senses latest;
};

/** Seconds a line stays up. */
double readingTime(const char* line);

/** Where a sign's middle hangs over its bowl. */
Vec middleOf(const Sign& sign);

}  // namespace zquest
