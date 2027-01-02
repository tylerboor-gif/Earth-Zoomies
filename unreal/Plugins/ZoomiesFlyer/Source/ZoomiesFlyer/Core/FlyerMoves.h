#pragma once
// Which of the recorded moves he shows, how much of each, and where in it he is.
// Plain C++, no Unreal types: this folder compiles and is tested on its own.
#include <algorithm>
#include <array>
#include <cmath>

namespace flyermodel {

enum Clip {
  Idle, Walk, Jog, Sprint, Hover, SlowClumsy, SlowSteady, Fast, Boost, Fall, Parachute,
  Tread, Crawl, Kick, Breast, Dolphin,                                                   // in the water
  FallEyes, Dive,                                                                         // the first fall through his own eyes; all of these go round
  Launch, Brake, Jump, Landing, Knockback,                                               // these play once
  ClipCount
};
constexpr int LoopingClips = Launch;
/** The speeds his walk, easy run and sprint were made for, in m/s. At these his feet don't slide. */
constexpr double kPace[3] = {1.9, 3.2, 21.6};

/** Asset names, in the order above. */
constexpr const char* ClipNames[ClipCount] = {
    "Idle", "Walk", "Jog", "Sprint", "Hover", "FlySlowClumsy", "FlySlowSteady", "FlyFast", "Boost", "OpeningFall", "Parachute",
    "TreadWater", "SwimCrawl", "SwimSprint", "SwimBreast", "SwimDolphin", "FirstFallEyes", "Dive",
    "Launch", "Brake", "Jump", "SuperheroLanding", "Knockback"};

enum class Doing { Ground, Fall, Flight, Parachute, HeroLanding, Knockback, Skipping, Underwater, Swimming };

struct Now {
  Doing doing = Doing::Flight;
  double speed = 0;       // m/s
  double climbing = 0;    // m/s upwards
  double clearance = 1e6; // metres to whatever is below
  double clumsy = 0;      // 1 still finding his balance, 0 steady
  double progress = 0;    // through a landing or knockback
  bool boosting = false;
  bool openingFall = false;
  bool ownEyes = false;   // the camera is at his eyes
  bool diving = false;    // straight up or down on purpose, headfirst
  bool feetDown = false;  // the last moment of a dive
};

inline double clamp01(double v) { return std::clamp(v, 0.0, 1.0); }
inline double ease(double v, double low, double high) {
  const double t = clamp01((v - low) / (high - low));
  return t * t * (3 - 2 * t);
}
inline double closing(double rate, double dt) { return 1 - std::exp(-rate * dt); }

class Moves {
 public:
  /** Seconds in each move. */
  std::array<double, ClipCount> length{};

  Moves() { length.fill(1); weights_[Hover] = wanted_[Hover] = 1; }

  double weight(int clip) const { return weights_[clip]; }
  /** How far his fists are shut, 0 to 1. */
  double fist() const {
    // In the first fall he grabs at the air.
    const double t = times_[FallEyes], grab = ease(t, 2.1, 2.5) * (1 - ease(t, 3.4, 3.7));
    // Otherwise his hands are loose, a little curled, more so when he runs.
    const double loose = 0.2 * (1 - weights_[FallEyes]) + 0.2 * weights_[Jog] + 0.4 * weights_[Sprint];
    return clamp01(loose + weights_[Dive] + weights_[Boost] + weights_[Landing] + weights_[FallEyes] * grab * (0.5 - 0.5 * std::cos(t * 7.85)));
  }
  /** Seconds into the move. */
  double time(int clip) const { return times_[clip]; }

  void update(double dt, const Now& now) {
    dt = std::clamp(dt, 0.0, 0.1);
    const bool aloft = now.doing == Doing::Flight || now.doing == Doing::Skipping;
    if (now.doing != before_) begin(now, aloft);
    before_ = now.doing;
    if (dt > 0) slowing_ += ((last_ - now.speed) / dt - slowing_) * closing(8, dt);
    last_ = now.speed;
    since_ += dt;

    std::array<double, ClipCount> goal{};
    double quick = 6;  // how fast the blend follows, per second
    switch (now.doing) {
      case Doing::Ground: onFoot(goal, now.speed); quick = weights_[Landing] > 0.05 ? 5 : 9; break;
      case Doing::Fall: {
        // A hop keeps its own pose until he is really falling. He gets his feet under him in the last
        // second. The flight tilts his body by the same two measures.
        const double down = std::max(0.1, -now.climbing);
        const double falling = now.openingFall ? 1 : ease(down, 9, 20) * ease(now.clearance / down, 0.45, 1.1);
        goal[now.openingFall ? FallEyes : Fall] = falling;  // he panics once, and never again
        goal[Jump] = 1 - falling;
        quick = jumped_ ? 10 : 6;
        break;
      }
      case Doing::Parachute: goal[Parachute] = 1; quick = 5; break;
      case Doing::HeroLanding: goal[Landing] = 1; quick = 40; break;
      case Doing::Knockback: goal[Knockback] = 1; quick = 30; break;
      case Doing::Swimming:
      case Doing::Underwater: inWater(goal, now); quick = 5; break;
      default: now.diving ? inDive(goal, now) : inFlight(goal, now);
    }
    if (launching_ && aloft) {
      const double left = 1 - ease(since_, length[Launch] * 0.45, length[Launch] * 0.95);
      for (double& g : goal) g *= 1 - left;
      goal[Launch] += left;
      quick = since_ < 0.3 ? 11 : quick;
      if (left <= 0) launching_ = false;
    }
    // In two steps, so that no change of pose starts with a jerk.
    const double share = closing(quick * 2, dt);
    double sum = 0;
    for (int i = 0; i < ClipCount; i++) {
      wanted_[i] += (goal[i] - wanted_[i]) * share;
      weights_[i] += (wanted_[i] - weights_[i]) * share;
      if (weights_[i] < 0.002 && goal[i] == 0) weights_[i] = wanted_[i] = 0;
      sum += weights_[i];
    }
    for (double& w : weights_) w /= sum;
    advance(dt, now);
  }

 private:
  std::array<double, ClipCount> weights_{}, wanted_{}, times_{};
  Doing before_ = Doing::Flight;
  double since_ = 10, last_ = 0, slowing_ = 0, stride_ = 0;
  bool jumped_ = false, launching_ = false;

  void begin(const Now& now, bool aloft) {
    since_ = 0;
    jumped_ = before_ == Doing::Ground && now.doing == Doing::Fall;
    launching_ = aloft && (before_ == Doing::Ground || (before_ == Doing::Fall && times_[Jump] < length[Jump] && weights_[Jump] > 0.3));
    if (jumped_) times_[Jump] = 0;
    if (launching_) times_[Launch] = 0;
  }

  static void onFoot(std::array<double, ClipCount>& goal, double speed) {
    constexpr double pace[4] = {0, kPace[0], kPace[1], kPace[2]};
    for (int i = 0; i < 3; i++) {
      if (speed > pace[i + 1] && i < 2) continue;
      const double t = clamp01((speed - pace[i]) / (pace[i + 1] - pace[i]));
      goal[Idle + i] = 1 - t;
      goal[Idle + i + 1] = t;
      return;
    }
  }

  void inFlight(std::array<double, ClipCount>& goal, const Now& now) {
    const double moving = ease(now.speed, 5, 30), fast = ease(now.speed, 60, 170);
    const double clumsy = clamp01(now.clumsy) * (1 - fast);
    goal[Hover] = 1 - moving;
    goal[SlowClumsy] = clumsy * moving;
    goal[SlowSteady] = moving * (1 - fast) * (1 - clumsy);
    const double pushing = now.boosting ? ease(now.speed, 90, 260) : 0;
    goal[Fast] = moving * fast * (1 - pushing);
    goal[Boost] = moving * fast * pushing;
    // Braking hard he sits back into the air.
    const double brake = now.boosting ? 0 : ease(slowing_, 25, 70) * ease(now.speed, 4, 20);
    for (double& g : goal) g *= 1 - brake;
    if (brake > 0.05 && weights_[Brake] < 0.02) times_[Brake] = 0;
    goal[Brake] = brake;
  }

  /** Fists ahead, and at the end feet first, as the landing begins. */
  void inDive(std::array<double, ClipCount>& goal, const Now& now) {
    if (now.feetDown && weights_[Landing] < 0.02) times_[Landing] = 0;
    goal[now.feetDown ? Landing : Dive] = 1;
  }

  /** At the surface he crawls, below it he swims the breaststroke. In a hurry he kicks, above with his arms at his sides. */
  static void inWater(std::array<double, ClipCount>& goal, const Now& now) {
    const double moving = ease(now.speed, 0.4, 1.8), hurried = ease(now.speed, 4.5, 9);
    const bool under = now.doing == Doing::Underwater;
    goal[Tread] = 1 - moving;
    goal[under ? Breast : Crawl] = moving * (1 - hurried);
    goal[under ? Dolphin : Kick] = moving * hurried;
  }

  void advance(double dt, const Now& now) {
    // The three gaits share one stride, so feet land together while they blend.
    const double w = weights_[Walk], j = weights_[Jog], s = weights_[Sprint], all = w + j + s;
    if (all > 0.001) {
      const double natural = (w * kPace[0] + j * kPace[1] + s * kPace[2]) / all;
      const double lasts = (w * length[Walk] + j * length[Jog] + s * length[Sprint]) / all;
      const double rate = now.doing == Doing::Ground ? std::clamp(now.speed / natural, 0.55, 1.3) : 1;
      stride_ = std::fmod(stride_ + dt * rate / lasts, 1.0);
    }
    for (int i = 0; i < LoopingClips; i++) {
      // Strokes quicken with his speed.
      const double rate = i == Crawl || i == Breast ? std::clamp(0.6 + now.speed * 0.13, 0.7, 1.2) : i == Kick || i == Dolphin ? std::clamp(0.5 + now.speed / 28, 0.7, 1.15) : 1;
      times_[i] = i >= Walk && i <= Sprint ? stride_ * length[i] : std::fmod(times_[i] + dt * rate, length[i]);
    }
    for (int i : {Launch, Brake, Jump}) times_[i] = std::min(times_[i] + dt, length[i]);
    // These two follow the flight's own clock.
    if (now.doing == Doing::HeroLanding) times_[Landing] = clamp01(now.progress) * length[Landing];
    if (now.doing == Doing::Knockback) times_[Knockback] = std::min(clamp01(now.progress) * 1.1, length[Knockback]);
  }
};

}  // namespace flyermodel
