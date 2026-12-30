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
  bool playing = false;       // not in the menu, nor watching from space
  bool falling = false;       // the opening fall, or the parachute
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
  Called, RingsLaid, RingPassed, Thrown, Arrived, SignLit, SignsOut, Refused, Unlocked, Taken, Strike, Escaped, Finished,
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

/** One quest being played. Tell it what is so in each frame with tick(), then look at events() and the rest. */
class Play {
public:
  explicit Play(const Quest& quest, World& world, unsigned seed = 1) : quest(quest), world(world), dice(seed) {}

  void tick(double seconds, const Senses& now);
  /** The Earth's origin moved: everything kept in world places moves along. */
  template <typename Move, typename Turn> void rebase(Move move, Turn turnWay) {
    for (Ring& ring : laid) { ring.at = move(ring.at); ring.way = turnWay(ring.way); }
    hasLast = false;
  }
  /** Starts sooner, for a player who asked for it. */
  void hurry() { if (stage() == Stage::Rest) patience = 0; }

  const Quest& facts() const { return quest; }
  Stage stage() const { return at; }
  const std::vector<Event>& events() const { return heard; }

  const std::vector<Ring>& rings() const { return laid; }
  int nextRing() const { return ringsDone; }
  /** How many signs burn. They always burn in order, so it is the first ones of the list. */
  int signsLit() const { return lit; }
  bool isHinting() const { return hinting; }

  /** What Hermes is saying, or nothing. */
  const char* words() const { return saying.empty() ? "" : saying.front(); }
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
  void talk(double seconds);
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

  double patience = 14;     // seconds of flying before the call
  std::vector<Ring> laid;
  int ringsDone = 0;
  double lostFrom = 0;      // metres to the next ring at which he counts as lost
  double lost = 0;          // seconds he has been
  double grace = 0;         // seconds in which being far away means nothing

  int lit = 0;
  int tries = 0;
  int touching = -1;        // the sign he is at, so that it counts once
  int aimed = -1;
  double aimedFor = 0;
  double deaf = 0;
  double stuck = 0;
  bool hinting = false;
  bool knocking = false;    // he is at the prize, and it is still locked

  double nextStrike = 0;
  int strikes = 0;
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
