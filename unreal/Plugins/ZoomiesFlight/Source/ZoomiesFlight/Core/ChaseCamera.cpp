#include "ChaseCamera.h"

namespace zoomies {

CameraShot ChaseCamera::frame(const Flight& flight, double dt) {
  const Tuning& tune = flight.tune;
  dt = clamp(dt, 1e-4, 0.1);
  clock_ += dt;
  const double speed = flight.speed();
  const Vec up = flight.up();
  const double climbing = dot(flight.velocity(), up);
  const bool chute = flight.mode() == Mode::Parachute;
  const bool falling = flight.openingFall();
  if (!started_) {
    started_ = true;
    climb_ = climbing;
    fast_ = ramp(speed, 55, 260);
    drop_ = falling ? 1 : 0;
  }

  if (flight.boosting() && !boosting_) surge_ = std::max(surge_, lerp(0.12, 0.75, ramp(speed, 20, 300)));
  boosting_ = flight.boosting();
  for (const Event& e : flight.events()) {
    if (e.what == What::SonicBoom) { surge_ = 1.5; shake_ = std::max(shake_, 0.7); }
    if (e.what == What::HypersonicSurge) surge_ = 1.5;
    if (e.what == What::HeroLanding || e.what == What::Knockback || e.what == What::Smash) shake_ = std::max(shake_, e.strength);
    if (e.what == What::Shove || e.what == What::WallHit) shake_ = std::max(shake_, 0.5 * e.strength);
  }
  surge_ *= std::exp(-1.7 * dt);
  shake_ *= std::exp(-4.5 * dt);
  lag_ += (clamp(flight.acceleration() / 160, -0.4, 0.38) + surge_ - lag_) * closing(4.5, dt);
  swing_ += (clamp(flight.yawRate() * ramp(speed, 10, 120), -1.2, 1.2) * 0.62 - swing_) * closing(3.2, dt);
  climb_ += (climbing - climb_) * closing(2.2, dt);
  heave_ += (clamp((climbing - climb_) * 0.016, -0.55, 0.55) - heave_) * closing(7, dt);
  fast_ += (ramp(speed, 55, 260) - fast_) * closing(5, dt);
  wide_ += ((chute ? flight.pose().canopy * lerp(0.42, 1, ramp(flight.clearance(), 2, 30)) : 0) - wide_) * closing(3, dt);
  drop_ += ((falling ? 1 : 0) - drop_) * closing(2.5, dt);
  low_ += (clamp(flight.pose().depth / 1.4, 0, 1) - low_) * closing(5, dt);
  roll_ += (flight.pose().bank * lerp(0.12, 0.28, fast_) - roll_) * closing(4, dt);

  // Close to the ground, speed should be frightening.
  const double rush = ramp(speed, 30, 190) * (1 - ramp(flight.clearance(), 8, 110));

  CameraShot shot;
  const Vec ahead = flight.aimAhead();
  const Vec right = cross(up, ahead);
  shot.look = flight.aim();
  const Vec above = unit(cross(shot.look, right), up);
  shot.up = unit(turn(above, shot.look, -roll_), above);
  // View widens with speed, and the camera comes in so he stays the same size.
  shot.view = lerp(tune.CameraView, tune.CameraViewFast, fast_) + 6 * surge_ + 5 * rush;
  const double lens = std::tan(tune.CameraView * 0.0087266) / std::tan(std::min(150.0, shot.view) * 0.0087266);
  const double distance = lerp((lerp(tune.CameraDistance, tune.CameraDistanceFast, fast_) + 1.35 * lag_) * lerp(1, lens, 0.6) + 1.2 * drop_, 14.5, wide_);
  const double height = lerp(tune.CameraHeight, tune.CameraHeightFast, fast_) - 0.34 * rush - heave_;
  const double shoulder = lerp(0.34, 0.12, fast_) * (1 - wide_) - swing_;
  shot.pivot = flight.position() + up * (lerp(0.35, 3.2, wide_) - 0.5 * low_);  // low over the water with him
  shot.eye = shot.pivot - shot.look * std::max(1.8, distance) + above * height + right * shoulder;

  // The shake is a few slow sines, not noise, so it stays smooth at any frame rate.
  const double jolt = tune.CameraShake * (0.10 * shake_ + 0.012 * rush);
  shot.eye += above * (jolt * std::sin(clock_ * 41)) + right * (jolt * std::sin(clock_ * 33 + 1));
  return shot;
}

}  // namespace zoomies
