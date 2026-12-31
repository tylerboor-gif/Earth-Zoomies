#include "EyeCamera.h"

namespace zoomies {

namespace {
constexpr double kRound = 6.283185307179586;
}

CameraShot EyeCamera::frame(const Flight& flight, double dt, double motion) {
  dt = clamp(dt, 1e-4, 0.1);
  const Tuning& tune = flight.tune;
  const Pose& pose = flight.pose();
  const Vec up = flight.up(), ahead = flight.aimAhead();
  const double speed = flight.speed();
  if (!flight.waiting()) clock_ += dt;

  double yaw = 0, pitch = 0, roll = 0, wide = 0, whole = 0;
  panic_ = 0;
  if (flight.openingFall()) {
    // The numbers of the browser game, which had this right: one whole roll, slow swings, and the ground at last.
    const double t = flight.fallen(), height = flight.clearance();
    const double reveal = 1 - ramp(height, 140, 720);
    const double wind = ramp(speed, 25, 130);
    // Every few seconds a gust gets hold of him.
    const double gust = std::pow(std::max(0.0, std::sin(t * 1.27 - 1.1)), 6) * ramp(t, 3, 5);
    panic_ = (0.62 + 0.38 * std::max(gust, 1 - ramp(t, 3, 6))) * (1 - 0.78 * reveal) * ramp(t, -0.2, 0.7);
    yaw = panic_ * (0.21 * std::sin(t * 2.3) + 0.09 * std::sin(t * 5.7) + 0.30 * gust * std::sin(t * 3.1));
    pitch = -0.40 * reveal + panic_ * (0.24 * std::sin(t * 2.5 + 0.8) + 0.10 * std::sin(t * 6.1));
    whole = kRound * ramp(t, 0.35, 5.4);
    roll = panic_ * (0.42 * std::sin(t * 3.4) + 0.11 * std::sin(t * 7.9) + 0.55 * gust * std::sin(t * 2.2));
    // The air hammers at him harder the faster he falls.
    const double hammer = wind * (0.55 + 0.45 * std::sin(t * 1.9)) * (0.6 + 0.8 * gust);
    pitch += 0.012 * hammer * (std::sin(t * 43) + 0.6 * std::sin(t * 71 + 1));
    yaw += 0.009 * hammer * (std::sin(t * 37 + 2) + 0.6 * std::sin(t * 64));
    roll += 0.012 * hammer * std::sin(t * 51 + 1);
    wide = 12.6 * (1 - ramp(height, 60, 1420)) + 4 * gust;
    // With the tumbling turned off he still ends up looking at the ground. Half a roll would leave him upside down.
    yaw *= motion;
    roll = whole * (motion < 0.5 ? 0 : 1) + roll * motion;
    pitch = lerp(-0.40 * reveal, pitch, motion);
    wide *= motion;
  }

  for (const Event& e : flight.events()) {
    if (e.what == What::SonicBoom || e.what == What::Shove || e.what == What::WallHit || e.what == What::Smash || e.what == What::Splash || e.what == What::Touchdown) {
      jolt_ = std::max(jolt_, (e.what == What::SonicBoom ? 0.6 : 0.8 * e.strength) * motion);
    }
  }
  jolt_ *= std::exp(-5 * dt);
  const double fast = ramp(speed, 55, 260) * motion;
  if (!started_) {
    started_ = true;
    fast_ = fast;
    wide_ = wide;
  }
  fast_ += (fast - fast_) * closing(5, dt);
  wide_ += (wide - wide_) * closing(9, dt);
  roll_ += (0.6 * pose.bank * motion - roll_) * closing(5, dt);

  // Where his head is, however he lies in the air. Bent back a little, or lying flat he would look into his own chest.
  const double tip = flight.openingFall() ? 0 : pose.tip();
  const Vec head = up * std::cos(tip) + pose.facing * std::sin(tip);

  CameraShot shot;
  const Vec right = cross(up, ahead);
  const double tilt = clamp(flight.aimPitch() + pitch, -1.55, 1.55);
  const Vec level = turn(ahead, up, yaw);
  const Vec side = turn(right, up, yaw);
  shot.look = unit(level * std::cos(tilt) + up * std::sin(tilt), ahead);
  shot.look = unit(shot.look + side * (0.02 * jolt_ * std::sin(clock_ * 33 + 1)) + up * (0.03 * jolt_ * std::sin(clock_ * 41)), shot.look);
  const Vec above = unit(cross(shot.look, side), up);
  shot.up = unit(turn(above, shot.look, -(roll + roll_)), above);
  shot.view = std::max(tune.CameraView, 82.0) + 14 * fast_ + wide_;
  shot.pivot = flight.position() - up * pose.depth;
  shot.eye = shot.pivot + head * kEyes + shot.look * kAhead;
  return shot;
}

CameraShot Views::frame(const Flight& flight, double dt, double motion) {
  // A landing or a knock is something to see.
  const bool outside = flight.mode() == Mode::HeroLanding || flight.mode() == Mode::Knockback || flight.diving();
  const double inside = flight.carried() ? flight.inside() : flight.openingFall() || (chosen && !outside) ? 1 : 0;
  cut_ = before_ >= 0 && std::fabs(inside - before_) > 0.5;
  if (cut_ || before_ < 0) {
    if (inside < 0.5) chase_.reset();
    else eyes_.reset();
  }
  before_ = inside;
  if (inside >= 1) return eyes_.frame(flight, dt, motion);
  const CameraShot out = chase_.frame(flight, dt, motion);
  if (inside <= 0) {
    eyes_.reset();
    return out;
  }
  const CameraShot in = eyes_.frame(flight, dt, motion);
  const double share = ramp(inside, 0, 1);
  CameraShot shot;
  shot.pivot = out.pivot + (in.pivot - out.pivot) * share;
  // The straight way into his eyes leads through his boots and his back. So it goes over him, past his head, and
  // comes back into his eyes from the front, with all of him behind the camera.
  const Vec before = in.eye + in.look * 0.8;
  shot.eye = out.eye + (before - out.eye) * ramp(share, 0, 0.8) + (in.eye - before) * ramp(share, 0.8, 1);
  shot.eye += unit(flatten(out.up, in.look), out.up) * (1.4 * ramp(share, 0, 0.3) * (1 - ramp(dot(shot.eye - in.eye, in.look), 0.05, 0.75)) * (1 - ramp(share, 0.8, 0.85)));
  shot.look = unit(out.look + (in.look - out.look) * share, in.look);
  shot.up = unit(flatten(out.up + (in.up - out.up) * share, shot.look), in.up);
  shot.view = lerp(out.view, in.view, share);
  return shot;
}

}  // namespace zoomies
