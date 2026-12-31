#pragma once
// How he flies, falls, lands, runs and hits things. Plain C++, no Unreal, so it can be tested
// anywhere: see Tests/. Metres, kilograms, seconds. Position is the middle of his capsule.
#include <vector>

#include "Tuning.h"
#include "Vec.h"

namespace zoomies {

/** What a sweep of his capsule ran into. */
struct Hit {
  double time = 1;       // how far along the sweep, from 0 to 1
  Vec point;             // where they touch
  Vec normal;            // out of the surface, towards him
  bool inside = false;   // he was already in it at the start
  double depth = 0;      // and this deep
  bool water = false;
  double mass = 0;       // kg, if it can be pushed. 0 is fixed
  Vec velocity;          // of the thing itself
  double breakEnergy = -1;  // kilojoules to burst through it. Below 0 it can't be
  int id = 0;            // to name it to World::ignore
};

/** The world as the flight model sees it. Unreal answers in the game, simple shapes answer in the tests. */
class World {
 public:
  virtual ~World() = default;
  virtual Vec up(Vec at) const = 0;
  virtual double seaHeight(Vec at) const = 0;
  /** Sweeps his capsule. False if nothing is in the way. */
  virtual bool sweep(Vec from, Vec to, Hit& hit) = 0;
  /** Looks straight down from the middle of him for the ground. Only has to be exact close by. */
  virtual bool below(Vec from, Vec down, double reach, Hit& hit) { return sweep(from, from + down * reach, hit); }
  /** Stop colliding with this for a moment: he has just pushed it away or burst through it. */
  virtual void ignore(int id) = 0;
  /** If he has slipped under the ground, a safe place on top of it. */
  virtual bool rescue(Vec from, Vec& to) { (void)from; (void)to; return false; }
};

/** Everything the player asks for. Held state each tick, except the three presses. */
struct Input {
  double yaw = 0;     // look, radians since the last tick, right is positive
  double pitch = 0;   // up is positive
  double forward = 0; // -1 to 1
  double strafe = 0;  // right is positive
  double rise = 0;    // up is positive
  bool boost = false;
  bool brake = false;
  bool jump = false;      // pressed since the last tick
  bool parachute = false; // pressed since the last tick
  bool heroLanding = false; // pressed since the last tick: come down hard, right there
  bool parachuteWorn = false;  // without one, pressing for it does nothing
  bool autoParachute = false;  // it opens by itself near the end of the opening fall
};

enum class Mode { Ground, Fall, Flight, Parachute, HeroLanding, Knockback, Skipping, Underwater, Swimming };

enum class What {
  TakeOff, Touchdown, HeroLanding, Scuff, WallHit, Knockback, Smash, Shove,
  Splash, ParachuteOpen, ParachuteCut, SonicBoom, HypersonicSurge, GroundShock, ThunderStart,
};

struct Event {
  What what;
  Vec at;
  Vec direction;        // surface normal, or his line of travel for a boom
  double speed = 0;     // m/s: into the surface, or through the air
  double strength = 0;  // 0 to 1, for sound and camera
  Vec impulse;          // kg m/s to give the thing he hit (Shove, Smash)
  double energy = 0;    // kilojoules lost to it (Smash) or delivered (Shove, WallHit)
  double pressure = 0;  // pascals one metre away (booms and landings)
  double delay = 0;     // seconds before a shock reaches the ground (GroundShock)
  int id = 0;
};

struct Air {
  double density;  // kg per cubic metre
  double sound;    // speed of sound, m/s
};
/** Standard atmosphere up to 145 km. */
Air airAt(double seaHeight);
/** Real gravity at a height. */
double gravityAt(double seaHeight);
/** Overpressure of a shock this far away, given its pressure at one metre. */
double shockPressure(double atOneMetre, double distance);

/** What the character, camera and sounds need to know. Angles in radians. */
struct Pose {
  Vec facing{1, 0, 0};   // which way his body points: along his travel at speed
  double bank = 0;       // right wing down is positive
  double climb = 0;      // slope of his travel
  double flat = 0;       // 0 upright, 1 stretched out along his travel
  double belly = 0;      // 1 falling spread out, belly to the ground, whichever way he drifts
  double clumsy = 1;     // 1 flailing, 0 steady
  double load = 1;       // g he feels
  double canopy = 0;     // how far the parachute is open
  double progress = 0;   // through a landing or knockback, 0 to 1
  double depth = 0;      // metres his body hangs below his capsule, which stays on the water
  /** How far his head tips forward from upright: along his travel in flight, level in a skydive. */
  double tip() const { return lerp(flat * (1.5707963267948966 - climb), 1.5707963267948966, belly); }
};

class Flight {
 public:
  explicit Flight(World& world) : world_(world) {}

  Tuning tune;
  /** For a world that loads as he goes: with no ground known below, he waits in the air instead of falling. */
  bool waitForGround = false;

  /** Puts him in the air, falling towards the ground. The opening of the game. Speed is in m/s, 0 for the usual start. */
  void startDrop(Vec at, Vec heading, double speed = 0);
  /** Something else moves him, frame by frame, until the next startDrop or place. Inside slides the view into his eyes. */
  void carry(Vec at, Vec velocity, double inside);
  /** Puts him somewhere at rest: hovering, or standing if the ground is right there. */
  void place(Vec at, Vec heading);
  /** Puts him in the air, already flying at this speed. */
  void launch(Vec at, Vec velocity);
  /** The world's origin or axes moved. Turn is a pure rotation given by the new axes. */
  void rebase(Vec newX, Vec newY, Vec newZ, Vec offset);

  void tick(double dt, const Input& input);

  Mode mode() const { return mode_; }
  Vec position() const { return pos_; }
  Vec velocity() const { return vel_; }
  Vec up() const { return up_; }
  double speed() const { return length(vel_); }
  double mach() const { return mach_; }
  double clearance() const { return clearance_; }  // feet above the ground, if any is below
  bool waiting() const { return waiting_; }  // held up until the ground is there
  bool overWater() const { return water_; }
  bool inWater() const { return mode_ == Mode::Swimming || mode_ == Mode::Underwater; }
  bool boosting() const { return boosting_; }
  bool openingFall() const { return mode_ == Mode::Fall && opening_; }
  double acceleration() const { return gain_; }
  double yawRate() const { return yawRate_; }
  bool carried() const { return carried_; }
  double inside() const { return inside_; }
  bool diving() const { return diving_; }  // on his way down to a superhero landing he asked for
  /** In that dive he has begun to turn round, feet to the ground. */
  bool feetDown() const { return diving_ && !leaping_ && clearance_ < 0.45 * -dot(vel_, up_); }
  double heldFor() const { return heldFor_; }  // how long this landing or knockback lasts, in seconds
  double fallen() const { return fallen_; }  // seconds since the opening fall began, waiting left out
  Vec aim() const { return ahead_ * std::cos(pitch_) + up_ * std::sin(pitch_); }
  Vec aimAhead() const { return ahead_; }
  double aimPitch() const { return pitch_; }
  const Pose& pose() const { return pose_; }
  double practice() const { return practice_; }
  void setPractice(double seconds) { practice_ = std::max(0.0, seconds); }
  /** What happened during the last tick. */
  const std::vector<Event>& events() const { return events_; }

 private:
  static constexpr double kNoFloor = -1e9;
  bool hold(double dt, const Input& in);
  void step(double dt, const Input& in, bool jump);
  void feelGround(bool near);
  void fly(double dt, const Input& in);
  void startDive();
  void dive(double dt, const Input& in, bool jump);
  void fall(double dt, const Input& in);
  void glide(double dt, const Input& in);
  void walk(double dt, const Input& in, bool jump);
  void swim(double dt, const Input& in, bool jump);
  void ride(double dt);
  void move(double dt);
  bool strike(const Hit& hit);
  void meetGround(double into, const Hit& hit);
  void meetWater(double into);
  void goIn(double sinking, bool plunge);
  void burstOut();
  void takeOff();
  void takeWing();
  void openParachute();
  void enter(Mode mode);
  void beginHeld(Mode mode, double seconds);
  void finishPose(double dt, Vec before);
  void listenForBoom();
  void trailShocks(Vec from);
  Event& tell(What what, Vec at, Vec direction = {}, double speed = 0, double strength = 0);
  double dragArea(double speed) const;

  World& world_;
  Mode mode_ = Mode::Flight;
  Vec pos_, vel_, up_{0, 0, 1};
  Vec ahead_{1, 0, 0};  // where the player looks, level
  double pitch_ = 0;
  Vec nose_{1, 0, 0};   // where his body is steering, level: follows the look
  double nosePitch_ = 0;
  double yawRate_ = 0, pitchRate_ = 0;
  Air air_{1.225, 340};
  double height_ = 0, gravity_ = 9.81;
  double mach_ = 0;
  double clearance_ = 1e9;
  bool water_ = false;
  bool found_ = true, waiting_ = false;
  double waitedFor_ = 0;    // seconds, this time
  double floor_ = kNoFloor;  // height above the sea of the last ground seen below
  bool boosting_ = false, opening_ = false, parachuteUsed_ = false;
  bool boomReady_ = true, surgeReady_ = true;
  double launch_ = 0;      // seconds left of a take-off
  double riseHeld_ = 0;
  bool diving_ = false, leaping_ = false;  // leaping: too low to come down hard, so up first
  bool carried_ = false;
  double inside_ = 0;
  double fallen_ = 0;
  double leveling_ = 0, levelTo_ = 0;  // for so many seconds his view is brought to this pitch
  double canopy_ = 0, flare_ = 0;
  double held_ = 0, heldFor_ = 1;  // a landing, knockback or ducking
  double dazed_ = 0;       // seconds after a hard knock in which a throttle still held does nothing
  bool boostLetGo_ = false;
  double unsure_ = 0;      // seconds on foot with nothing but a wall below
  int skips_ = 0;
  // In the water his capsule stays on the surface, so shores, boats and piers still stop him. Only his body goes down.
  double depth_ = 0, sink_ = 0;
  double wet_ = 0;         // seconds on foot with water below
  bool plunging_ = false, wantsOut_ = false;
  bool shiftDown_ = false;
  double sinceThunder_ = 1e9;
  bool dipping_ = false;   // hovering, he is lowering himself in
  double sinceScuff_ = 1, sinceProbe_ = 1, sinceTrail_ = 0;
  double practice_ = 0, clock_ = 0, gain_ = 0;
  Vec rushed_;             // acceleration he feels
  Pose pose_;
  std::vector<Event> events_;
};

}  // namespace zoomies
