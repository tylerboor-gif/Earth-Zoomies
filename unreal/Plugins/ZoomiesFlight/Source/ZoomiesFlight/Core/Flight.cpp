#include "Flight.h"

namespace zoomies {

namespace {

constexpr double kEarthRadius = 6371008.8;
constexpr double kStep = 1.0 / 120;
constexpr double kSkin = 0.01;          // gap kept from every surface
constexpr double kJog = 3.2;            // m/s, between a walk and a run
constexpr double kWalkable = 0.64;      // steepest slope he stands on, as the cosine: 50 degrees
constexpr double kStepUp = 0.45;        // curbs and steps he walks straight up
constexpr double kLaunchSeconds = 0.72;
constexpr double kClinging = 0.34;      // on foot he keeps his footing on lumps up to 70 degrees
constexpr double kClimbOut = 0.9;       // out of the water, onto a quay or a jetty
constexpr double kAfloat = 1.38;        // upright in the water: up to his chest
constexpr double kStretched = 0.95;     // swimming flat: just awash
constexpr double kUnder = 1.95;         // nothing of him shows any more
constexpr double kLook = 15000;         // how far down he looks for the ground
constexpr double kPatience = 5;           // seconds a drop waits for the ground before Space ends it
constexpr double kGroundless = 12000;   // higher than this, no ground below is no surprise
constexpr double kSteepest = 1.553;     // 89 degrees

double angleAbout(Vec from, Vec to, Vec axis) { return std::atan2(dot(cross(from, to), axis), dot(from, to)); }

/** Carries a direction round the globe: the smallest turn that takes one up to the next. */
Vec carry(Vec v, Vec oldUp, Vec newUp) {
  const Vec axis = cross(oldUp, newUp);
  const double s = length(axis);
  return s < 1e-12 ? v : turn(v, axis * (1 / s), std::atan2(s, dot(oldUp, newUp)));
}

}  // namespace

Air airAt(double seaHeight) {
  static const double table[][3] = {
      {0, 288.15, 1.225},       {11000, 216.65, 0.364},     {20000, 216.65, 0.088},   {32000, 228.65, 0.0132},
      {47000, 270.65, 0.00143}, {51000, 270.65, 0.00086},   {71000, 214.65, 6.4e-5},  {86000, 186.95, 6.96e-6},
      {100000, 195.08, 5.6e-7}, {120000, 360, 2.2e-8},      {145000, 580, 3e-9},
  };
  constexpr int last = sizeof(table) / sizeof(table[0]) - 1;
  const double h = clamp(seaHeight, 0, table[last][0]);
  int i = 0;
  while (i < last - 1 && h > table[i + 1][0]) ++i;
  const double t = (h - table[i][0]) / (table[i + 1][0] - table[i][0]);
  const double kelvin = lerp(table[i][1], table[i + 1][1], t);
  return {table[i][2] * std::pow(table[i + 1][2] / table[i][2], t), std::sqrt(1.4 * 287.05 * kelvin)};
}

double gravityAt(double seaHeight) {
  const double r = kEarthRadius / (kEarthRadius + std::max(-1000.0, seaHeight));
  return 9.80665 * r * r;
}

double shockPressure(double atOneMetre, double distance) { return atOneMetre / std::pow(std::max(1.0, distance), 0.75); }

Event& Flight::tell(What what, Vec at, Vec direction, double speed, double strength) {
  Event event{};
  event.what = what;
  event.at = at;
  event.direction = direction;
  event.speed = speed;
  event.strength = strength;
  events_.push_back(event);
  return events_.back();
}

void Flight::enter(Mode mode) {
  mode_ = mode;
  if (mode != Mode::Parachute) canopy_ = 0;
  if (mode != Mode::Flight) {
    launch_ = 0;
    yawRate_ = pitchRate_ = 0;
  }
  if (mode != Mode::Fall) opening_ = false;
  unsure_ = wet_ = 0;
  diving_ = leaping_ = false;
  dipping_ = plunging_ = wantsOut_ = false;
  if (mode == Mode::Fall || mode == Mode::Parachute) boostLetGo_ = false;  // a sprint off a ledge is not a take-off
}

void Flight::beginHeld(Mode mode, double seconds) {
  enter(mode);
  held_ = 0;
  heldFor_ = seconds;
  dazed_ = 0.35;
}

void Flight::place(Vec at, Vec heading) {
  pos_ = at;
  vel_ = {};
  up_ = world_.up(at);
  ahead_ = nose_ = unit(flatten(heading, up_), anySideways(up_));
  pitch_ = nosePitch_ = 0;
  gain_ = 0;
  rushed_ = {};
  dazed_ = 0;
  parachuteUsed_ = false;
  boomReady_ = surgeReady_ = true;
  waiting_ = false;
  depth_ = sink_ = leveling_ = inside_ = 0;
  carried_ = false;
  floor_ = kNoFloor;
  pose_ = Pose{};
  pose_.facing = ahead_;
  enter(Mode::Flight);
  height_ = world_.seaHeight(pos_);
  air_ = airAt(height_);
  gravity_ = gravityAt(height_);
  mach_ = 0;
  feelGround(true);
  if (clearance_ < 0.3 && !water_) enter(Mode::Ground);
}

void Flight::startDrop(Vec at, Vec heading, double speed) {
  // Out of a dive that ends in his own eyes, the view goes on from where it was.
  const bool goesOn = carried_ && inside_ > 0.5;
  const double pitch = pitch_, bent = pose_.flat;
  place(at, goesOn ? ahead_ : heading);
  enter(Mode::Fall);
  opening_ = true;
  fallen_ = 0;
  pitch_ = -0.32;
  if (goesOn) {
    pitch_ = pitch;
    pose_.flat = bent;
    leveling_ = 1.6;
    levelTo_ = -0.32;
  }
  vel_ = up_ * -(speed > 0 ? speed : tune.DropStartSpeed);
}

void Flight::carry(Vec at, Vec velocity, double inside) {
  if (!carried_) {
    if (mode_ == Mode::Parachute) canopy_ = 0;
    enter(Mode::Flight);
    boosting_ = waiting_ = water_ = false;
    depth_ = sink_ = leveling_ = 0;
    yawRate_ = pitchRate_ = 0;
    floor_ = kNoFloor;
    carried_ = true;
  }
  const Vec was = up_;
  pos_ = at;
  vel_ = velocity;
  inside_ = clamp(inside, 0, 1);
  up_ = world_.up(at);
  ahead_ = unit(flatten(zoomies::carry(ahead_, was, up_), up_), anySideways(up_));
  nose_ = ahead_;
  height_ = world_.seaHeight(at);
  gravity_ = gravityAt(height_);
  air_ = airAt(height_);
  mach_ = 0;
  clearance_ = std::max(0.0, height_);
}

void Flight::launch(Vec at, Vec velocity) {
  place(at, flatten(velocity, world_.up(at)));
  enter(Mode::Flight);
  vel_ = velocity;
  pitch_ = nosePitch_ = clamp(std::asin(clamp(dot(unit(velocity, ahead_), up_), -1, 1)), -kSteepest, kSteepest);
  pose_.flat = ramp(length(velocity), 12, 70);
}

void Flight::rebase(Vec newX, Vec newY, Vec newZ, Vec offset) {
  const auto turned = [&](Vec v) { return newX * v.x + newY * v.y + newZ * v.z; };
  pos_ = turned(pos_) + offset;
  vel_ = turned(vel_);
  up_ = turned(up_);
  ahead_ = turned(ahead_);
  nose_ = turned(nose_);
  rushed_ = turned(rushed_);
  pose_.facing = turned(pose_.facing);
}

void Flight::tick(double dt, const Input& input) {
  events_.clear();
  if (!(dt > 0)) return;
  dt = std::min(dt, 0.25);  // after a freeze, carry on rather than leap

  // Looking about works even while he is picking himself up.
  ahead_ = unit(turn(ahead_, up_, input.yaw), ahead_);
  pitch_ = clamp(pitch_ + input.pitch, -kSteepest, kSteepest);
  if (carried_) {
    const double speed = length(vel_), down = speed > 1 ? -dot(vel_, up_) / speed : 0;
    // Headfirst in the dive. High above the Earth he only sinks a little for his height, and lies flat over it.
    const double steep = std::max(0.0, down) * ramp(speed / std::max(clearance_, 1.0), 0.15, 0.5);
    pitch_ += (-1.25 * steep - pitch_) * closing(3, dt);
    pose_.clumsy = 0;
    gain_ = 0;
    finishPose(dt, vel_);
    return;
  }

  if (input.parachute) {
    if (mode_ == Mode::Parachute) {
      enter(Mode::Fall);
      tell(What::ParachuteCut, pos_);
    } else if (input.parachuteWorn && (mode_ == Mode::Flight || mode_ == Mode::Fall) && clearance_ > tune.ChuteLowest) {
      openParachute();
    }
  }

  if (hold(dt, input)) return;
  if (input.heroLanding) startDive();
  if (leveling_ > 0) {  // he was looking straight down at it; bring the ground ahead into view
    leveling_ -= dt;
    pitch_ += (levelTo_ - pitch_) * closing(2.6, dt);
  }
  const Vec before = vel_;
  const int steps = std::max(1, static_cast<int>(std::ceil(dt / kStep - 1e-6)));
  bool jump = input.jump;
  sinceProbe_ += dt;
  for (int i = 0; i < steps; ++i) {
    step(dt / steps, input, jump);
    jump = false;
  }
  if (sinceProbe_ > 0.1 || clearance_ < 400) feelGround(false);
  gain_ += (clamp((length(vel_) - length(before)) / dt, -190, 190) - gain_) * closing(7, dt);
  finishPose(dt, before);
}

/**
 * Keeps him where he is while the ground below him has not loaded. In flight he only stops sinking. Space sets him free;
 * in the opening fall only after a while, because the ground nearly always comes, and an early Space would end the drop.
 */
bool Flight::hold(double dt, const Input& in) {
  const bool waited = waiting_;
  waiting_ = false;
  if (!waited) waitedFor_ = 0;
  if (!waitForGround || found_ || height_ > kGroundless || mode_ == Mode::Flight || mode_ == Mode::Knockback) return false;
  feelGround(false);
  if (found_) return false;
  waitedFor_ += dt;
  if (in.jump && (!opening_ || waitedFor_ > kPatience)) {
    takeWing();
    return false;
  }
  waiting_ = true;
  gain_ -= gain_ * closing(7, dt);
  return true;
}

/** Looks straight down for the ground. */
void Flight::feelGround(bool near) {
  Hit hit;
  sinceProbe_ = 0;
  found_ = true;
  if (near && clearance_ < 40 && world_.sweep(pos_, pos_ - up_ * 60, hit)) {
    clearance_ = hit.inside ? 0 : hit.time * 60;
  } else if (world_.below(pos_, -up_, kLook, hit)) {
    clearance_ = hit.inside ? 0 : hit.time * kLook;
  } else {
    found_ = false;
  }
  if (found_) {
    water_ = hit.water;
    floor_ = height_ - clearance_;
    return;
  }
  // The best guess is the ground he last saw.
  clearance_ = waitForGround && floor_ > kNoFloor ? std::max(0.0, height_ - floor_) : 1e9;
  water_ = false;
  Vec safe;
  // Nothing below at all, low down: he may have slipped under ground that was still loading.
  if (height_ < kGroundless && world_.rescue(pos_, safe)) {
    pos_ = safe;
    found_ = true;
    vel_ = flatten(vel_, up_);
    clearance_ = 0;
  }
}

void Flight::step(double dt, const Input& in, bool jump) {
  const Vec was = up_;
  up_ = world_.up(pos_);
  height_ = world_.seaHeight(pos_);
  gravity_ = gravityAt(height_);
  air_ = airAt(height_);
  ahead_ = unit(flatten(zoomies::carry(ahead_, was, up_), up_), anySideways(up_));
  nose_ = unit(flatten(zoomies::carry(nose_, was, up_), up_), anySideways(up_));
  if (mode_ == Mode::Flight || mode_ == Mode::Ground) vel_ = zoomies::carry(vel_, was, up_);
  if (clearance_ < 40) feelGround(true);
  sinceScuff_ += dt;
  sinceThunder_ += dt;
  clock_ += dt;

  Input use = in;
  // A knock or a landing takes a moment to get over. After that a key still held counts again, or he would seem stuck.
  if (use.forward <= 0) dazed_ = 0;
  else if (dazed_ > 0) {
    use.forward = 0;
    if (mode_ != Mode::HeroLanding && mode_ != Mode::Knockback && mode_ != Mode::Skipping) dazed_ -= dt;
  }
  if (!in.boost || in.forward <= 0) boostLetGo_ = true;
  boosting_ = false;

  if (mode_ == Mode::Ground && water_) {
    if (length(vel_) > 2 * kJog) {  // at a run he skims out over it
      enter(Mode::Flight);
      nosePitch_ = 0;
    } else if ((wet_ += dt) > 0.3) {
      tell(What::Splash, pos_, up_, 1, 0.08);
      goIn(1, false);
    }
  } else {
    wet_ = 0;
  }
  if (!inWater()) depth_ = std::max(0.0, depth_ - std::max(2.5, 8 * depth_) * dt);
  if ((mode_ == Mode::Fall && !opening_) || mode_ == Mode::Parachute) {
    // Space takes him back to flying. So does a fresh Shift and forward.
    if (jump || (boostLetGo_ && use.boost && use.forward > 0)) takeWing();
  }

  switch (mode_) {
    case Mode::Ground: walk(dt, use, jump); break;
    case Mode::Fall: fall(dt, use); break;
    case Mode::Flight:
      if (diving_) dive(dt, use, jump);
      else fly(dt, use);
      break;
    case Mode::Parachute: glide(dt, use); break;
    case Mode::Swimming:
    case Mode::Underwater: swim(dt, in, jump); break;
    default: ride(dt);
  }
  if (waitForGround && !found_ && height_ < std::max(floor_ + 500, 0.0) + 500) vel_ -= up_ * std::min(0.0, dot(vel_, up_));
  shiftDown_ = in.boost;
  const Vec from = pos_;
  move(dt);
  clearance_ = std::max(0.0, clearance_ + dot(pos_ - from, up_));
  mach_ = length(vel_) / air_.sound;
  listenForBoom();
  trailShocks(from);
}

double Flight::dragArea(double speed) const { return lerp(tune.DragAreaOpen, tune.DragAreaSlick, ramp(speed, 60, 250)); }

void Flight::fly(double dt, const Input& in) {
  if (in.boost && !shiftDown_ && tune.ThunderKick > 0 && length(vel_) < tune.ThunderBelow && sinceThunder_ > tune.ThunderEvery) {
    sinceThunder_ = 0;
    vel_ += aim() * tune.ThunderKick;
    nose_ = ahead_;
    nosePitch_ = pitch_;
    tell(What::ThunderStart, pos_, aim(), length(vel_), clamp(tune.ThunderKick / 200, 0.2, 1));
  }
  const double speed = length(vel_);
  const double thin = 1 - std::exp(-std::max(0.0, height_) / 12500);
  const double grab = lerp(tune.ThinAirGrip, 1, std::sqrt(clamp(air_.density / 1.225, 0, 1)));
  const double push = 0.5 * air_.density / tune.Mass;
  practice_ += speed > 15 ? dt : 0;
  const double clumsy = (1 - ramp(speed, tune.SteadyFrom, tune.SteadyAt)) *
                        std::pow(0.5, practice_ / std::max(1.0, tune.PracticeSeconds));
  pose_.clumsy = clumsy;

  // His body follows the player's look. A turn has to be rolled into before it bites, and while
  // he is clumsy it swings past and back.
  const double ahead = dot(vel_, nose_ * std::cos(nosePitch_) + up_ * std::sin(nosePitch_));
  const double carve = in.brake ? 0 : in.strafe * ramp(ahead, 14, 80) * (0.26 + 0.84 / (1 + speed / 260));
  ahead_ = turn(ahead_, up_, carve * dt);
  const double limit = (tune.TurnRateFast + tune.TurnRateSlow / (1 + speed / tune.TurnRateFade)) * grab;
  const double eager = 2.9 + 4.6 / (1 + speed / 90);
  const double roll = closing(lerp(tune.RollIn, tune.RollInClumsy, clumsy), dt);
  yawRate_ += (clamp(angleAbout(nose_, ahead_, up_) * eager, -limit, limit) - yawRate_) * roll;
  pitchRate_ += (clamp((pitch_ - nosePitch_) * eager, -0.9 * limit, 0.9 * limit) - pitchRate_) * roll;
  nose_ = unit(turn(nose_, up_, yawRate_ * dt), nose_);
  nosePitch_ = clamp(nosePitch_ + pitchRate_ * dt, -kSteepest, kSteepest);

  const Vec nose = nose_ * std::cos(nosePitch_) + up_ * std::sin(nosePitch_);
  const Vec right = cross(up_, nose_);
  double along = dot(vel_, nose);
  Vec across = vel_ - nose * along;

  launch_ = std::max(0.0, launch_ - dt);
  const double launched = 1 - launch_ / kLaunchSeconds;
  if (in.brake) {
    along = approach(along, 0, (tune.BrakeForce + tune.BrakePerSpeed * std::fabs(along)) * dt);
  } else {
    const double top = in.boost ? tune.BoostTop + (tune.BoostTopThin - tune.BoostTop) * thin
                                : tune.Cruise + tune.CruiseClear * ramp(clearance_, 90, 2600) + tune.CruiseThin * thin;
    const double goal = in.forward * top;
    const double drag = std::min(tune.MaxDrag, push * dragArea(std::fabs(along)) * along * along);
    if (in.forward > 0 && along <= goal) {
      // His own power beats the drag. With Shift, the faster he goes the more it adds.
      const double surge = (std::max(0.0, along) + tune.BoostHeadStart) * 0.693147 / std::max(0.1, tune.BoostDoubling);
      const double steady = tune.CruiseBuild + tune.CruiseBuildMoving * (1 - std::exp(-speed / 44));
      along = std::min(goal, along + (in.boost ? surge : steady) * (0.55 + 0.45 * launched) * dt);
      boosting_ = in.boost && launched > 0.6;
    } else if (in.forward < 0) {
      along = approach(along, in.forward * tune.BackSpeed, (16 + 0.85 * std::fabs(along) + drag) * dt);
    } else {
      // Only the air slows him: a long glide at speed, gathering into a hover when slow.
      const double settle = in.forward > 0 || in.rise < 0 ? 0 : 2.4 + 10 * (1 - ramp(speed, 8, 62));
      // Still pushing forward, he carries the speed of a dive or a boost a good way further.
      const double share = in.forward > 0 ? lerp(0.3, 1, ramp(along - goal, 100, 600)) : 1;
      along = approach(along, std::max(0.0, goal), (settle + drag * share) * dt);
    }
    along -= gravity_ * tune.DivePull * std::sin(nosePitch_) * ramp(along, 20, 90) * dt;
  }

  // Straight up and down. A tap nudges, holding builds.
  const double way = in.rise > 0 ? 1 : in.rise < 0 ? -1 : 0;
  riseHeld_ = way != 0 && way * riseHeld_ >= 0 ? clamp(riseHeld_ + way * dt, -1, 1) : way * dt;
  const double build = 0.4 + 0.6 * std::max(ramp(std::fabs(riseHeld_), 0.08, 0.5), ramp(speed, 20, 60));
  double rise = in.rise * build * (way < 0 ? clamp(2.6 + 0.42 * clearance_, 3.2, 150)
                                           : tune.ClimbSlow + tune.ClimbMoving * clamp(speed / 100, 0, 1));
  if (launch_ > 0) rise = std::max(rise, 4 + 8 * std::min(1.0, launch_ / 0.38));

  // Sideways drift dies as the air and his own power catch him, and most of that speed is not lost:
  // lift pushes across his path, so it bends the path without slowing him.
  const double grip = (in.brake ? 8 : lerp(tune.GripSlow, tune.GripFast, ramp(speed, 40, 260)) * grab);
  const Vec wanted = right * (in.brake ? 0 : in.strafe * (9 + 0.16 * std::fabs(along))) + up_ * rise;
  const double drift = dot(across, across);
  across += (wanted - across) * closing(grip, dt);
  const double freed = drift - dot(across, across);
  if (!in.brake && freed > 0 && along > 15) {
    along += (std::sqrt(along * along + freed) - along) * tune.CarryThroughTurns * ramp(along, 15, 45);
  }

  // Finding his balance: a slow, irregular push that fades as he speeds up and as he learns.
  const double shake = tune.Wobble * clumsy * (in.brake ? 0.2 : 1) * ramp(clearance_, 0.5, 4);
  across += right * (shake * (std::sin(clock_ * 1.9) + 0.6 * std::sin(clock_ * 3.7 + 1)) * dt);
  across += up_ * (shake * (std::sin(clock_ * 1.4 + 2) + 0.5 * std::sin(clock_ * 4.3)) * dt);
  vel_ = nose * along + across;

  // Water pushes back. He skims and hovers on a cushion unless he really dives at it, or lowers himself in.
  dipping_ = water_ && clearance_ < 1.8 && riseHeld_ < -0.5 && speed < tune.SwimFast + 6;
  if (water_ && clearance_ < 7 && !dipping_) {
    const double sinking = dot(vel_, up_);
    if (sinking > -std::max(tune.SplashSpeed, speed * 0.17) && in.rise <= 0) {
      const double bob = speed < 8 ? 0.13 * std::sin(clock_ * 1.9) : 0;
      const double lift = clamp((tune.HoverOverWater + bob - clearance_) * 3.4, -2.6, 8);
      const bool idle = speed < 8 && in.rise == 0;
      const double goal = idle ? lift : std::max(sinking, lift);
      vel_ += up_ * ((goal - sinking) * closing(9, dt));
      const double floor = (0.5 - clearance_) * 6;
      if (dot(vel_, up_) < floor && clearance_ < 0.5) vel_ += up_ * (floor - dot(vel_, up_));
    }
  }
}

/** The superhero landing as something he does: down he goes, fists first, and meets the ground on one knee. */
void Flight::startDive() {
  if (diving_) {  // pressed again, he thinks better of it
    diving_ = leaping_ = false;
    return;
  }
  const bool afoot = mode_ == Mode::Ground;
  if (!afoot && mode_ != Mode::Flight && mode_ != Mode::Parachute && !(mode_ == Mode::Fall && !opening_)) return;
  if (mode_ == Mode::Parachute) tell(What::ParachuteCut, pos_);
  const bool low = clearance_ < tune.DiveLeap;
  enter(Mode::Flight);
  diving_ = true;
  leaping_ = low;
  nose_ = ahead_;
  nosePitch_ = 0;
  if (!low) return;
  // From where he stands he first jumps high enough for it to be worth it.
  vel_ = flatten(vel_, up_) * 0.6 + up_ * std::sqrt(2 * gravity_ * 1.8 * tune.DiveLeap);
  if (afoot) tell(What::TakeOff, pos_, up_, length(vel_), 0.6);
}

void Flight::dive(double dt, const Input& in, bool jump) {
  pose_.clumsy = 0;
  if (jump || in.brake) {
    diving_ = leaping_ = false;
    return;
  }
  nose_ = ahead_;
  yawRate_ = pitchRate_ = 0;
  if (leaping_) {
    vel_ -= up_ * (gravity_ * 1.8 * dt);
    leaping_ = dot(vel_, up_) > 1;
    return;
  }
  // To where the player looks, as long as that is steep enough to come down hard.
  nosePitch_ = std::min(pitch_, -tune.DiveSlope);
  const Vec way = ahead_ * std::cos(nosePitch_) + up_ * std::sin(nosePitch_);
  const double along = dot(vel_, way);
  const Vec across = vel_ - way * along;
  // From high up he goes faster, so that it never takes long.
  const double top = clamp(clearance_ / 3, tune.DiveSpeed, 900);
  vel_ = way * approach(along, top, tune.DiveBuild * dt) + across * std::exp(-5 * dt);
}

void Flight::fall(double dt, const Input& in) {
  pose_.clumsy = 1;
  if (opening_) fallen_ += dt;
  const double speed = length(vel_);
  const double area = opening_ ? tune.DropDragArea : tune.DragAreaSkydive;
  const double drag = std::min(tune.MaxDrag, 0.5 * air_.density * area * speed * speed / tune.Mass);
  if (speed > 1e-6) vel_ -= vel_ * (std::min(drag * dt, speed) / speed);
  vel_ -= up_ * (gravity_ * (opening_ ? tune.DropPull : 1) * dt);
  // Spread out like a skydiver he can track across the ground, or place a jump.
  const Vec right = cross(up_, ahead_);
  const Vec flat = flatten(vel_, up_);
  const double reach = opening_ ? 12 : clamp(length(flat), 3.2, 24);
  const Vec wish = ahead_ * in.forward + right * in.strafe;
  if (length(wish) > 0.05) {
    const Vec goal = wish * (reach / std::max(1.0, length(wish)));
    const Vec gap = goal - flat;
    vel_ += gap * (std::min(1.0, 7 * dt / std::max(1e-6, length(gap))));
  }
  nose_ = ahead_;
  if (opening_ && in.parachuteWorn && in.autoParachute && !parachuteUsed_ && clearance_ < tune.ChuteOpensAt) openParachute();
}

void Flight::openParachute() {
  const Vec flat = flatten(vel_, up_);
  nose_ = length(flat) > 4 ? unit(flat) : ahead_;
  leveling_ = opening_ ? 2.2 : 0;
  levelTo_ = -0.36;
  enter(Mode::Parachute);
  parachuteUsed_ = true;
  flare_ = 0;
  tell(What::ParachuteOpen, pos_, up_, length(vel_));
}

void Flight::glide(double dt, const Input& in) {
  pose_.clumsy = 0.3;
  canopy_ = std::min(1.0, canopy_ + dt / std::max(0.05, tune.ChuteInflation));
  const double full = ramp(canopy_, 0.15, 0.95);
  // The canopy swings round to where he looks, and left and right pull it round.
  ahead_ = turn(ahead_, up_, in.strafe * tune.ChuteTurn * full * dt);
  const double want = clamp(angleAbout(nose_, ahead_, up_) * 2.4, -tune.ChuteTurn, tune.ChuteTurn) * full;
  yawRate_ += (want - yawRate_) * closing(3.2, dt);
  nose_ = unit(turn(nose_, up_, yawRate_ * dt), nose_);

  const double low = 1 - ramp(clearance_, 1.5, 11);
  flare_ += (std::max(-in.forward, low) - flare_) * closing(4, dt);
  const double lever = in.forward > 0 ? 1 + (tune.ChuteDive - 1) * in.forward : 1 + (1 - tune.ChuteFlare) * in.forward;
  const double cruising = (tune.ChuteSink + tune.ChuteSinkHigh * ramp(clearance_, 350, 3500)) * lever *
                          (1 + 0.25 * std::fabs(yawRate_) / std::max(0.1, tune.ChuteTurn));
  const double sink = lerp(cruising, tune.ChuteTouchdown, low);
  double down = dot(vel_, up_);
  Vec flat = flatten(vel_, up_);
  down -= gravity_ * (1 - full) * dt;
  down += (-sink - down) * closing(3.2 * full, dt);
  if (canopy_ > 0.3) down = std::max(down, -std::sqrt(sink * sink + 110 * clearance_));  // opened late, it still catches him
  const double run = (in.forward > 0 ? lerp(tune.ChuteGlide, tune.ChuteRun, in.forward)
                                     : tune.ChuteGlide * (1 + 0.85 * in.forward)) * (1 - 0.55 * low);
  flat += (nose_ * run - flat) * closing((length(flat) > run + 12 ? 2.6 : 1.5) * full, dt);
  vel_ = flat + up_ * down;
}

void Flight::walk(double dt, const Input& in, bool jump) {
  pose_.clumsy = 0;
  const Vec right = cross(up_, ahead_);
  const Vec flat = flatten(vel_, up_);
  Vec wish = ahead_ * in.forward + right * in.strafe;
  wish = wish * (1 / std::max(1.0, length(wish)));
  const Vec goal = wish * (in.boost ? tune.Sprint : tune.Walk);
  const double speed = length(flat);
  // Quick off the mark, building to a sprint, a few steps to pull up.
  const bool gaining = length(goal) > speed && dot(goal, flat) >= 0;
  const double rate = gaining ? tune.SprintBuild + 4 * ramp(kJog - speed, 0, kJog) : 20 + 0.7 * speed;
  const Vec gap = goal - flat;
  const double size = length(gap);
  vel_ = size > 1e-9 ? flat + gap * std::min(1.0, rate * dt / size) : goal;
  nose_ = ahead_;
  if (!jump) return;
  if (in.boost && (length(wish) > 0.25 || speed > 4)) {
    takeOff();
  } else {
    enter(Mode::Fall);
    vel_ += up_ * tune.JumpSpeed;
    tell(What::TakeOff, pos_, up_, tune.JumpSpeed, 0.1);
  }
}

void Flight::takeOff() {
  enter(Mode::Flight);
  // Aim a little above the horizon so he never noses back into the ground.
  pitch_ = std::max(pitch_, 0.087);
  nose_ = ahead_;
  nosePitch_ = std::max(pitch_, 0.052);
  launch_ = kLaunchSeconds;
  const double rising = dot(vel_, up_);
  if (rising < 5.5) vel_ += up_ * (5.5 - rising);
  tell(What::TakeOff, pos_, up_, length(vel_), clamp(length(vel_) / 40, 0.2, 1));
}

/** From a fall or a parachute straight into flight. The fall becomes a swoop. */
void Flight::takeWing() {
  const double falling = std::min(0.0, dot(vel_, up_));
  const Vec flat = flatten(vel_, up_);
  enter(Mode::Flight);
  pitch_ = std::max(pitch_, 0.087);
  nose_ = ahead_;
  nosePitch_ = std::max(pitch_, 0.052);
  launch_ = kLaunchSeconds;
  const double forward = std::max({6.0, dot(flat, nose_), -falling * 0.6});
  vel_ = nose_ * forward + up_ * falling;
  tell(What::TakeOff, pos_, up_, length(vel_), clamp(length(vel_) / 40, 0.2, 1));
}

/** At the surface or below it. Water holds him up like a spring: he sinks as far as he fell hard, bobs up and floats. */
void Flight::swim(double dt, const Input& in, bool jump) {
  held_ += dt;
  pose_.clumsy = 0;
  nose_ = ahead_;
  const Vec right = cross(up_, ahead_);
  Vec wish = ahead_ * in.forward + right * in.strafe;
  wish = wish * (1 / std::max(1.0, length(wish)));
  const Vec flat = flatten(vel_, up_);
  const double speed = length(flat);
  const Vec gap = wish * (in.boost ? tune.SwimFast : tune.Swim) - flat;
  const double size = length(gap);
  vel_ = size > 1e-9 ? flat + gap * std::min(1.0, (5 + 0.9 * speed) * dt / size) : flat;

  // A second push of the jump key is not needed: from below, up he comes and straight out.
  const bool flying = in.rise > 0 || (in.boost && in.forward > 0);
  if (jump || (plunging_ && sink_ < 0 && flying) || (in.boost && in.forward > 0 && speed > 0.7 * tune.SwimFast && pitch_ > 0.4)) wantsOut_ = true;
  if (wantsOut_ && depth_ < kUnder) {
    burstOut();
    return;
  }

  const double rest = lerp(kAfloat, kStretched, ramp(speed, 0.5, 2.5)) + 0.05 * std::sin(clock_ * 1.7);
  if (wantsOut_ || (in.rise > 0 && !plunging_)) {
    sink_ += (-9 - sink_) * closing(6, dt);
  } else if (in.rise < 0) {
    const double goal = clamp((tune.DiveDeepest - depth_) * 2, -3, 3);
    sink_ += (goal - sink_) * closing(4, dt);
  } else {
    sink_ += ((rest - depth_) * 5 - 2.6 * sink_) * dt;
  }
  depth_ += sink_ * dt;
  if (depth_ > tune.DiveDeepest || depth_ < 0.5) {
    depth_ = clamp(depth_, 0.5, std::max(0.5, tune.DiveDeepest));
    sink_ = 0;
  }
  if (sink_ < 0 && depth_ < kUnder) plunging_ = false;
  const bool under = plunging_ || depth_ > (mode_ == Mode::Underwater ? kUnder - 0.2 : kUnder);
  mode_ = under ? Mode::Underwater : Mode::Swimming;
}

void Flight::goIn(double sinking, bool plunge) {
  enter(plunge ? Mode::Underwater : Mode::Swimming);
  held_ = 0;
  depth_ = std::max(depth_, 0.5);
  sink_ = sinking;
  plunging_ = plunge;
  vel_ = flatten(vel_, up_);
  water_ = true;
}

void Flight::burstOut() {
  const Vec flat = flatten(vel_, up_);
  enter(Mode::Flight);
  nose_ = ahead_;
  nosePitch_ = clamp(pitch_, 0, 0.8);
  vel_ = flat + up_ * tune.BurstOut;
  launch_ = kLaunchSeconds;
  tell(What::Splash, pos_, up_, tune.BurstOut, 0.42);
}

/** Moves the player has no say in: landings, knockbacks and skipping over water. */
void Flight::ride(double dt) {
  held_ += dt;
  pose_.clumsy = mode_ == Mode::HeroLanding ? 0 : 1;
  const Vec flat = flatten(vel_, up_);
  const double across = length(flat);
  const auto slow = [&](double rate) {
    if (across > 1e-9) vel_ -= flat * (std::min(across, rate * dt) / across);
  };
  const bool done = held_ >= heldFor_;
  if (mode_ == Mode::HeroLanding) {
    slow(34);
    pitch_ += (-0.1 - pitch_) * closing(1.6, dt);  // he fell looking down, and gets up looking ahead
    vel_ -= up_ * (gravity_ * dt);
    if (done) enter(clearance_ < 0.3 ? Mode::Ground : Mode::Fall);
  } else if (mode_ == Mode::Knockback) {
    slow(12);
    const double sinking = dot(vel_, up_);
    vel_ += up_ * ((-2 * (1 - held_ / heldFor_) - sinking) * closing(3, dt));
    if (done) {
      enter(Mode::Flight);
      nose_ = ahead_;
      nosePitch_ = 0;
      vel_ = {};
    }
  } else {
    slow(2.2);
    vel_ -= up_ * (gravity_ * dt);
  }
}

/** Moves him through the world. Every stretch is swept, so no speed takes him through a wall. */
void Flight::move(double dt) {
  double left = dt;
  for (int i = 0; i < 6 && left > 1e-9; ++i) {
    const Vec way = vel_ * left;
    const double reach = length(way);
    if (reach < 1e-7) break;
    Hit hit;
    if (!world_.sweep(pos_, pos_ + way, hit)) {
      pos_ += way;
      left = 0;
      break;
    }
    if (hit.inside) {
      pos_ += hit.normal * (hit.depth + kSkin);
      const double into = -dot(vel_ - hit.velocity, hit.normal);
      if (into > 0) vel_ += hit.normal * into;
      left *= 0.5;
      continue;
    }
    // Stop a skin's width short, measured straight out from the surface.
    const double toward = std::max(1e-3, -dot(way, hit.normal) / reach);
    // At a grazing angle that is a long way back, so only the way really gone counts as spent.
    const double gone = std::max(0.0, hit.time - kSkin / toward / reach);
    pos_ += way * gone;
    left *= 1 - gone;

    // On foot, try to walk up a curb or a step before calling it a wall. Swimming, climb out.
    const double step = inWater() ? kClimbOut : kStepUp;
    if ((mode_ == Mode::Ground || mode_ == Mode::Swimming) && hit.mass <= 0 && dot(hit.normal, up_) < kWalkable) {
      const Vec flat = flatten(vel_, up_) * left;
      const Vec lifted = pos_ + up_ * step;
      const Vec over = lifted + unit(flat, ahead_) * std::max(0.06, length(flat));
      Hit block, tread;
      if (!world_.sweep(pos_, lifted, block) && !world_.sweep(lifted, over, block) &&
          world_.sweep(over, over - up_ * (step + 0.05), tread) && !tread.inside &&
          dot(tread.normal, up_) > kWalkable) {
        pos_ = over - up_ * (tread.time * (step + 0.05) - kSkin);
        if (inWater() && !tread.water) enter(Mode::Ground);
        break;
      }
    }
    if (!strike(hit)) break;
  }

  if (mode_ != Mode::Ground && !inWater()) return;
  // Keep his boots on the ground, or him on the water, down slopes and off curbs. Over an edge, he falls.
  const auto stand = [&](Vec from, Hit& floor) {
    const double drop = 0.5;
    if (!world_.sweep(from, from - up_ * drop, floor) || floor.inside || dot(floor.normal, up_) <= kClinging) return false;
    pos_ = from - up_ * std::max(0.0, floor.time * drop - kSkin);
    vel_ = flatten(vel_, up_);
    unsure_ = 0;
    return true;
  };
  Hit floor, block;
  if (stand(pos_, floor)) {
    if (inWater() && !floor.water) enter(Mode::Ground);  // the shore
    return;
  }
  if (floor.inside) return;
  if (floor.time < 1) {
    // He is brushing a wall and that is what the look down found. Step off it and look again.
    const Vec aside = pos_ + unit(flatten(floor.normal, up_), ahead_) * 0.08;
    if (!world_.sweep(pos_, aside, block) && stand(aside, block)) return;
    unsure_ += dt;
    if (unsure_ < 0.15) return;
  }
  enter(Mode::Fall);
}

/** He has touched something. False if the rest of this step is spent. */
bool Flight::strike(const Hit& hit) {
  const Vec n = hit.normal;
  const double into = -dot(vel_ - hit.velocity, n);
  if (into <= 1e-6) return true;
  const double level = dot(n, up_);
  if (hit.water && level > kClinging && (mode_ == Mode::Ground || inWater())) {  // along the waves
    const Vec flat = flatten(vel_, up_);
    vel_ = flat - up_ * (dot(flat, n) / level);
    return true;
  }
  if (hit.water && !inWater()) {
    meetWater(into);
    return !inWater();
  }
  if (inWater() && level > kWalkable && hit.mass <= 0) {  // the shore
    const Vec flat = flatten(vel_, up_);
    enter(Mode::Ground);
    vel_ = flat - up_ * (dot(flat, n) / level);
    return true;
  }

  if (hit.mass > 0 && !(level > kWalkable && into < 6)) {
    // Loose: both of them change speed, by the lighter one's share. He carries on.
    const double shared = 1 / (1 / std::max(1.0, tune.ImpactMass) + 1 / hit.mass);
    const double kick = (1 + clamp(tune.Bounciness, 0, 1)) * into * shared;
    vel_ += n * (kick / std::max(1.0, tune.ImpactMass));
    Event& e = tell(What::Shove, hit.point, n, into, clamp(into / 60, 0, 1));
    e.impulse = n * -kick;
    e.energy = 0.5 * shared * into * into / 1000;
    e.id = hit.id;
    world_.ignore(hit.id);
    return true;
  }

  const double energy = 0.5 * tune.ImpactMass * into * into / 1000;
  if (hit.breakEnergy >= 0 && into > 12 && energy > hit.breakEnergy) {
    // Straight through, slower by what it took.
    const double after = std::sqrt(into * into - 2000 * hit.breakEnergy / tune.ImpactMass);
    vel_ += n * (into - after);
    Event& e = tell(What::Smash, hit.point, n, into, clamp(into / 120, 0.2, 1));
    e.impulse = n * (-tune.ImpactMass * into * 0.5);
    e.energy = energy;
    e.id = hit.id;
    world_.ignore(hit.id);
    return true;
  }

  if (level > kWalkable || (diving_ && !leaping_ && level > 0.35)) {
    meetGround(into, hit);
    return mode_ == Mode::Flight || mode_ == Mode::Ground;
  }

  const double whole = length(vel_);
  if (mode_ == Mode::Flight &&
      (into >= tune.WallKnockbackAlways || (into >= tune.WallKnockback && into >= whole * 0.57))) {
    Event& e = tell(What::Knockback, hit.point, n, into, clamp((into - 4.5) / 32, 0, 1));
    e.energy = energy;
    vel_ = unit(flatten(n, up_), n) * clamp(into * tune.KnockbackSpeed, 4.5, 16) +
           up_ * clamp(dot(vel_, up_) * 0.55, -16, 4);
    beginHeld(Mode::Knockback, 1.1);
    return false;
  }
  if (into > 4.5) {
    Event& e = tell(What::WallHit, hit.point, n, into, clamp((into - 4.5) / 32, 0, 1));
    e.energy = energy;
  }
  vel_ += n * into;  // slide along it
  return true;
}

void Flight::meetGround(double into, const Hit& hit) {
  const Vec flat = flatten(vel_, up_);
  const double across = length(flat);
  if (mode_ == Mode::Ground) {  // walking up a slope, no slower for it
    vel_ = flat - up_ * (dot(flat, hit.normal) / dot(hit.normal, up_));
    return;
  }
  if (mode_ == Mode::HeroLanding || mode_ == Mode::Knockback) {
    vel_ += hit.normal * into;
    return;
  }
  clearance_ = 0;
  const bool soft = mode_ == Mode::Parachute;
  // Rising ground met at a shallow angle turns him along it. Only coming down at it stops him.
  const bool glancing = mode_ == Mode::Flight && into < 0.4 * length(vel_) && across > tune.Sprint;
  const bool hard = opening_ || (diving_ && !leaping_) || into >= (mode_ == Mode::Fall ? tune.FallLanding : tune.HardLanding);
  if (!soft && hard && (diving_ || !glancing)) {
    // Down on one knee and one fist, skidding if he came in fast.
    const double strength = clamp((into - 7) / 60, 0.35, 1);
    Event& e = tell(What::HeroLanding, hit.point, hit.normal, into, strength);
    e.energy = 0.5 * tune.ImpactMass * into * into / 1000;
    e.pressure = tune.LandingShock * strength;
    vel_ = across > 1e-6 ? flat * (clamp(across * 0.2, 0, tune.HeroSlide) / across) : Vec{};
    beginHeld(Mode::HeroLanding, lerp(1.28, 1.9, ramp(strength, 0.35, 1)));
    return;
  }
  if (glancing) {
    // Too fast to put his feet down: his boots scuff the ground and he skims on.
    vel_ += hit.normal * (into * 1.3 + 1.4);
    nosePitch_ = std::max(nosePitch_, std::asin(clamp(dot(unit(vel_), up_), -1, 1)));
    pitchRate_ = std::max(0.0, pitchRate_);
    if (sinceScuff_ > 0.12) {
      vel_ = vel_ * 0.94;
      tell(What::Scuff, hit.point, hit.normal, into, clamp(across / 200, 0.1, 1));
    }
    sinceScuff_ = 0;
    return;
  }
  // Lands running, whichever way he was going.
  tell(What::Touchdown, hit.point, hit.normal, into, clamp(into / tune.HardLanding, 0, 1));
  enter(Mode::Ground);
  vel_ = flat * std::min(1.0, tune.Sprint / std::max(1e-6, across));
}

void Flight::meetWater(double into) {
  const Vec flat = flatten(vel_, up_);
  const double across = length(flat);
  clearance_ = 0;
  water_ = true;
  if (mode_ == Mode::Parachute || into < tune.SplashSpeed) {
    if (mode_ == Mode::Skipping) {
      if (across > 17 && skips_ < 8) {
        ++skips_;
        vel_ = flat * 0.64 + up_ * clamp(into * 0.74, 2.2, 7);
        tell(What::Splash, pos_, up_, into, clamp(0.14 + across / 260, 0, 1));
        return;
      }
    } else {
      // Gentle enough: the water holds him up.
      if (mode_ != Mode::Flight || dipping_) {
        tell(What::Splash, pos_, up_, into, clamp(into / 40, 0.08, 1));
        vel_ = flat * 0.6;
        goIn(1 + 0.4 * into, false);
        return;
      }
      if (into > 5) tell(What::Splash, pos_, up_, into, clamp(into / 60, 0.05, 1));
      vel_ = flat + up_ * std::max(2.4, into * 0.25);
      return;
    }
  } else if (mode_ != Mode::Skipping && across > tune.SkipSpeed && across > into * 1.7) {
    // Fast and flat: he skips like a stone.
    tell(What::Splash, pos_, up_, into, clamp(0.3 + into / 130, 0, 1));
    skips_ = 0;
    vel_ = flat * (std::min(across * 0.62, 150.0) / across) + up_ * clamp(into * 0.15 + across * 0.014, 4, 7.5);
    beginHeld(Mode::Skipping, 1e9);
    return;
  }
  tell(What::Splash, pos_, up_, into, clamp(0.3 + into / 90, 0, 1));
  vel_ = across > 1e-6 ? flat * (std::min(0.3 * across, 12.0) / across) : Vec{};
  goIn(clamp(4 + into * 0.08, 5, 12), true);
}

/** One boom each time he passes the speed of sound, wherever there is air to carry it. */
void Flight::listenForBoom() {
  if (mach_ < 0.92) boomReady_ = true;
  if (mach_ < 2.9) surgeReady_ = true;
  if (air_.density < 0.015) return;
  if (boomReady_ && mach_ >= 1) {
    boomReady_ = false;
    Event& e = tell(What::SonicBoom, pos_, unit(vel_), length(vel_), 1);
    e.pressure = tune.BoomStrength * std::pow(air_.density / 1.225, 0.5);
  }
  if (surgeReady_ && mach_ >= 3.2) {
    surgeReady_ = false;
    tell(What::HypersonicSurge, pos_, unit(vel_), length(vel_), 1);
  }
}

/** The boom is not only the moment he breaks the barrier. While he is supersonic the cone drags
    along the ground behind him, and each place hears it once, later the higher he is. */
void Flight::trailShocks(Vec from) {
  if (mach_ <= 1.02 || clearance_ > tune.TrailCeiling || air_.density < 0.015) {
    sinceTrail_ = 0;
    return;
  }
  sinceTrail_ += length(pos_ - from);
  if (sinceTrail_ < tune.TrailSpacing) return;
  sinceTrail_ = 0;
  const double lean = std::sqrt(mach_ * mach_ - 1);
  Event& e = tell(What::GroundShock, pos_ - up_ * clearance_, up_, length(vel_), 1);
  e.delay = clearance_ * lean / length(vel_);
  e.pressure = tune.BoomStrength * std::pow(air_.density / 1.225, 0.5) * std::min(1.5, std::pow(lean, 0.25));
}

void Flight::finishPose(double dt, Vec before) {
  const double speed = length(vel_);
  const Vec felt = (vel_ - before) * (1 / dt) + up_ * gravity_;
  rushed_ += (felt - rushed_) * closing(9, dt);
  pose_.load = length(rushed_) / 9.80665;
  const bool flying = mode_ == Mode::Flight, wet = inWater();

  // He leans until the push he feels runs straight up through his body, as any flyer in a clean turn does.
  const Vec right = cross(up_, nose_);
  const double lean = flying ? std::atan2(dot(rushed_, right), std::max(4.0, dot(rushed_, up_))) * ramp(speed, 6, 40) : 0;
  pose_.bank += (carried_ ? 0.0 - pose_.bank : clamp(lean, -1.4, 1.4) - pose_.bank) * closing(6, dt);

  Vec goal = ahead_;
  const Vec flat = flatten(vel_, up_);
  if (flying || mode_ == Mode::Parachute) goal = nose_;
  if ((flying || wet || mode_ == Mode::Ground || mode_ == Mode::Fall) && length(flat) > 1 && dot(flat, goal) > 0) {
    goal = unit(goal + (unit(flat) - goal) * (wet ? ramp(length(flat), 0.3, 1.5) : ramp(length(flat), 2, 20)), goal);
  }
  const double off = angleAbout(unit(flatten(pose_.facing, up_), goal), goal, up_);
  pose_.facing = turn(unit(flatten(pose_.facing, up_), goal), up_, off * closing(11, dt));

  // Carried high above the Earth he lies flat over it, see tick.
  const double hurry = carried_ ? ramp(speed / std::max(clearance_, 1.0), 0.15, 0.5) : 1;
  const double slope = wet ? (mode_ == Mode::Underwater ? std::atan2(-sink_, std::max(1.5, speed)) : 0.0) : speed > 1 ? std::asin(clamp(dot(vel_, up_) / speed, -1, 1)) : 0;
  pose_.climb += (slope * hurry * (wet ? 1.0 : ramp(speed, 4, 25)) - pose_.climb) * closing(8, dt);
  // Head first in a dive, and round onto his feet just in time.
  if (diving_) pose_.flat += ((!leaping_ && !feetDown() ? 1.0 : 0.0) - pose_.flat) * closing(leaping_ ? 5 : 9, dt);
  else pose_.flat += ((flying ? ramp(speed, 12, 70) : wet ? ramp(std::max(speed, 0.8 * std::fabs(sink_)), 0.5, 2.5) : opening_ ? 1.0 : 0.0) - pose_.flat) * closing(4, dt);
  // Spread out in a long fall, and feet down again in time for the ground. The animation blends over the same speeds.
  const double down = -dot(vel_, up_);
  const bool skydiving = mode_ == Mode::Fall && !opening_ && down > 9;
  const double belly = skydiving ? ramp(down, 9, 20) * ramp(clearance_ / down, 0.45, 1.1) : 0;
  pose_.belly += (belly - pose_.belly) * closing(8, dt);
  // The landing begins upright. Whatever is left of the fall would lay him on his face in the middle of it.
  if (mode_ == Mode::HeroLanding) pose_.flat = pose_.climb = pose_.bank = pose_.belly = 0;
  pose_.canopy = mode_ == Mode::Parachute ? canopy_ : 0;
  pose_.depth = depth_;
  pose_.progress = mode_ == Mode::HeroLanding || mode_ == Mode::Knockback ? clamp(held_ / heldFor_, 0, 1) : 0;
}

}  // namespace zoomies
