#include "QuestPlay.h"

#include <cstring>

namespace zquest {

namespace {
// The rings: how far on and how far up each is from the one before, and its size. Metres.
struct Step { double on, rise, radius; };
constexpr Step Steps[] = {{600, 40, 32}, {800, 180, 40}, {1000, 300, 70}};
constexpr double Cruising = 90;        // m/s; the rings lie further apart for whoever flies faster
constexpr double SharpestTurn = 0.9;   // radians between one ring and the next
constexpr double OverGround = 60;      // metres from the ground to the lowest edge of a ring
constexpr double TooFar = 60000;       // from the gate: he dropped in somewhere else
constexpr double AlreadyThere = 12000; // from the gate: no need for rings
constexpr double Jump = 1500;          // metres in one frame: he was put there, he didn't fly

constexpr double AimSeconds = 0.3;     // the beams must rest on a sign this long, so that sweeping past one doesn't count
constexpr double StuckSeconds = 70;
constexpr int StuckTries = 2;
constexpr double PrizeReach = 7;       // metres
constexpr double GiftSeconds = 9;      // to read in peace what it does
constexpr double GiftGlimpse = 4;      // and at the moment he takes it
constexpr double Touch = 1.5;          // metres around a sign that still count as flying through it
}  // namespace

double readingTime(const char* line) { return 1.8 + 0.052 * static_cast<double>(std::strlen(line)); }

Vec middleOf(const Sign& sign) { return sign.foot + Vec{0, 0, 3 + sign.size * 0.62}; }

double Play::chance(double low, double high) {
  dice = dice * 1664525u + 1013904223u;
  return low + (high - low) * ((dice >> 8) & 0xffff) / 65535.0;
}

void Play::say(const std::vector<const char*>& lines) {
  // What is new matters more than what is left over from before.
  saying = lines;
  said = 0;
}

void Play::talk(double seconds) {
  if (saying.empty()) return;
  said += seconds;
  if (said < readingTime(saying.front())) return;
  saying.erase(saying.begin());
  said = 0;
}

double Play::wordsShown() const {
  if (saying.empty()) return 0;
  return std::clamp(std::min(said, readingTime(saying.front()) - said) / 0.25, 0.0, 1.0);
}

void Play::go(Stage next) {
  at = next;
  lost = 0;
}

std::string Play::task() const {
  switch (at) {
    case Stage::Rings: return "Follow the gold rings";
    case Stage::Gate: return std::string("Fly into ") + quest.place;
    case Stage::Lock: return wasInside ? "Light the signs in the right order" : std::string("Go back into ") + quest.place;
    case Stage::Prize: return wasInside ? "Take the flame" : std::string("Go back into ") + quest.place;
    case Stage::Escape: return "Get out through the gate!";
    default: return "";
  }
}

bool Play::target(Vec& to) const {
  if (latest.elsewhere) return false;
  switch (at) {
    case Stage::Rings: to = laid[ringsDone].at; return true;
    case Stage::Gate: to = latest.gate; return true;
    case Stage::Lock:
      if (wasInside && !hinting) return false;
      to = wasInside ? middleOf(quest.signs[lit]) : latest.gate;
      return true;
    case Stage::Prize: to = wasInside ? quest.prize : latest.gate; return true;
    case Stage::Escape: to = latest.wayOut; return true;
    default: return false;
  }
}

void Play::tick(double seconds, const Senses& now) {
  heard.clear();
  latest = now;
  if (!now.playing || now.elsewhere) { hasLast = false; return; }
  if (now.inside != wasInside) hasLast = false; // two worlds, two ways to say where he is
  if (!hasLast || away(last, now.at) > Jump) last = now.at;
  hasLast = true;
  const bool cameIn = now.inside && !wasInside, wentOut = !now.inside && wasInside;
  wasInside = now.inside;

  talk(seconds);
  deaf = std::max(0.0, deaf - seconds);
  grace = std::max(0.0, grace - seconds);
  giftLeft = std::max(0.0, giftLeft - seconds);

  // However he came in, by the rings or by himself, the lock is next.
  if (cameIn && (at == Stage::Rest || at == Stage::Rings || at == Stage::Gate)) {
    laid.clear();
    go(Stage::Lock);
    tell(What::Arrived);
    say(quest.inside);
    stuck = 0;
  }

  const double toGate = away(now.at, now.gate);
  switch (at) {
    case Stage::Rest:
      if (now.falling) break;
      patience -= seconds;
      if (patience > 0) break;
      tell(What::Called);
      if (toGate < AlreadyThere) {
        std::vector<const char*> lines(quest.call.begin(), quest.call.end() - 1);
        lines.insert(lines.end(), quest.arrived.begin(), quest.arrived.end());
        say(lines);
        go(Stage::Gate);
      } else {
        say(quest.call);
        go(Stage::Rings);
        lay(now);
      }
      break;

    case Stage::Rings: followRings(seconds, now); break;

    case Stage::Gate:
    case Stage::Lock:
    case Stage::Prize:
      if (now.inside) {
        if (at == Stage::Lock) turnLock(seconds, now);
        else if (at == Stage::Prize && closest(quest.prize, last, now.at) < PrizeReach) {
          go(Stage::Escape);
          say(quest.taken);
          giftLeft = GiftGlimpse;
          nextStrike = 0.8;
          strikes = 0;
          tell(What::Taken, 0, quest.prize);
        }
        break;
      }
      // A new drop on the other side of the world: the rings come to him again.
      lost = toGate > TooFar && grace <= 0 ? lost + seconds : 0;
      if (lost > 3) {
        go(Stage::Rest);
        patience = 6;
      }
      break;

    case Stage::Escape:
      if (wentOut || !now.inside) {
        go(Stage::Home);
        giftLeft = GiftSeconds;
        say(quest.home);
        tell(What::Escaped);
      } else flee(seconds, now);
      break;

    case Stage::Home:
      if (giftLeft > 2) flee(seconds, now); // his temper reaches this far
      if (!saying.empty() || giftLeft > 0) break;
      go(Stage::Done);
      tell(What::Finished);
      break;

    case Stage::Done: break;
  }
  last = now.at;
}

/** Three rings: the first where he is heading, so that he sees it, and the others curving round towards the wonder and up. */
void Play::lay(const Senses& now) {
  Vec up = world.up(now.at);
  const double speed = length(now.velocity), scale = std::max(1.0, speed / Cruising);
  Vec way = speed > 5 ? flatten(now.velocity, up) : flatten(now.facing, up);
  way = unit(length(way) > 1e-3 ? way : flatten(now.facing, up), unit(flatten({0, -1, 0}, up)));
  Vec place = now.at;
  laid.clear();
  for (const Step& step : Steps) {
    up = world.up(place);
    way = unit(flatten(way, up), way);
    if (!laid.empty()) {
      const Vec goal = unit(flatten(now.gate - place, up), way);
      const double angle = std::atan2(dot(cross(way, goal), up), dot(way, goal));
      way = turn(way, up, std::clamp(angle, -SharpestTurn, SharpestTurn));
    }
    Ring ring;
    ring.radius = step.radius * std::min(scale, 4.0);
    ring.at = place + way * (step.on * scale) + up * step.rise;
    const double lowest = OverGround + ring.radius, height = world.height(ring.at);
    if (height < lowest) ring.at = ring.at + up * (lowest - height);
    ring.way = unit(ring.at - place, way);
    place = ring.at;
    laid.push_back(ring);
  }
  ringsDone = 0;
  lost = 0;
  lostFrom = away(now.at, laid[0].at) * 1.8 + 1500;
  tell(What::RingsLaid);
}

void Play::followRings(double seconds, const Senses& now) {
  const Ring ring = laid[ringsDone];
  // Anywhere through the ring's own size counts, from any side: this is an invitation, not an exam.
  if (closest(ring.at, last, now.at) < ring.radius) {
    tell(What::RingPassed, ringsDone, ring.at);
    if (ringsDone + 1 == static_cast<int>(laid.size())) {
      std::vector<const char*> lines = quest.thrown;
      lines.insert(lines.end(), quest.arrived.begin(), quest.arrived.end());
      say(lines);
      laid.clear();
      go(Stage::Gate);
      grace = 10; // the way there takes a moment
      hasLast = false;
      tell(What::Thrown);
      return;
    }
    // The story goes first.
    if (saying.empty() && ringsDone < static_cast<int>(quest.rings.size())) say(quest.rings[ringsDone]);
    ++ringsDone;
    lostFrom = away(now.at, laid[ringsDone].at) * 1.8 + 1500;
    lost = 0;
    return;
  }
  lost = away(now.at, ring.at) > lostFrom ? lost + seconds : 0;
  if (lost > 3 && !now.falling) lay(now);
}

void Play::turnLock(double seconds, const Senses& now) {
  stuck += seconds;
  const bool atPrize = closest(quest.prize, last, now.at) < PrizeReach + 3;
  if (atPrize && !knocking) {
    tell(What::Refused, 0, quest.prize);
    if (saying.empty()) say("Locked. The note says how.");
  }
  knocking = atPrize;
  if (!hinting && (stuck > StuckSeconds || tries >= StuckTries)) {
    hinting = true;
    say(quest.signs[lit].hint);
  }

  int touched = -1, seen = -1;
  double nearest = 1e9;
  for (int i = 0; i < static_cast<int>(quest.signs.size()); ++i) {
    const Sign& sign = quest.signs[i];
    const Vec middle = middleOf(sign);
    // Once touched, it counts again only after he has really left it.
    const double reach = sign.size * 0.5 + Touch;
    if (closest(middle, last, now.at) < (i == touching ? reach * 1.6 : reach)) touched = i;
    if (!now.beam) continue;
    const double along = dot(middle - now.beamFrom, now.beamWay);
    if (along < 0 || along > nearest || along > now.beamReach + sign.size) continue;
    if (away(middle, now.beamFrom + now.beamWay * along) > sign.size * 0.55) continue;
    nearest = along;
    seen = i;
  }

  aimedFor = seen >= 0 && seen == aimed ? aimedFor + seconds : 0;
  aimed = seen;
  const bool newTouch = touched >= 0 && touched != touching;
  touching = touched;
  if (deaf > 0) { aimedFor = std::min(aimedFor, 0.0); return; }
  if (newTouch) light(touched);
  else if (aimedFor > AimSeconds) {
    aimedFor = -1e9; // once for each time he looks at it
    light(seen);
  }
}

void Play::light(int sign) {
  if (sign < lit) return; // it burns already
  if (sign == lit) {
    say(quest.signs[sign].lit);
    ++lit;
    stuck = 0;
    tries = 0;
    hinting = false;
    tell(What::SignLit, sign, middleOf(quest.signs[sign]));
    if (lit < static_cast<int>(quest.signs.size())) return;
    std::vector<const char*> lines = {quest.signs[sign].lit, quest.open};
    say(lines);
    go(Stage::Prize);
    tell(What::Unlocked, 0, quest.prize);
    return;
  }
  say(quest.wrong[tries % quest.wrong.size()]);
  ++tries;
  lit = 0;
  hinting = false;
  deaf = 1.5;
  tell(What::SignsOut, sign, middleOf(quest.signs[sign]));
}

void Play::flee(double seconds, const Senses& now) {
  nextStrike -= seconds;
  if (nextStrike > 0) return;
  nextStrike = chance(0.4, 1.2);
  // Beside where he will be in a moment, never on him.
  const Vec up = now.inside ? Vec{0, 0, 1} : world.up(now.at), ahead = unit(flatten(now.velocity, up), now.facing);
  const Vec side = cross(up, ahead) * (chance(0, 1) < 0.5 ? -1 : 1);
  tell(What::Strike, strikes, now.at + now.velocity * 0.7 + ahead * chance(10, 45) + side * chance(16, 48));
  if (at == Stage::Escape && strikes % 3 == 2 && saying.empty() && !quest.chase.empty()) say(quest.chase[(strikes / 3) % quest.chase.size()]);
  ++strikes;
}

}  // namespace zquest
