#pragma once
// What he sees himself. In the opening fall nothing is in his hands: he goes right over, gets thrown about
// by the wind, and only near the end can he keep his eyes on what is coming.
#include "ChaseCamera.h"

namespace zoomies {

class EyeCamera {
 public:
  static constexpr double kEyes = 0.70;   // metres above the middle of him, standing
  static constexpr double kAhead = 0.10;  // and in front of it

  void reset() { *this = EyeCamera{}; }
  /** Motion is how much the view may tumble and shake: 1 as meant, 0 not at all. The eye is where it wants to be, the pivot is safe. */
  CameraShot frame(const Flight& flight, double dt, double motion);
  /** 0 calm, 1 thrown about, for arms, hair and sound. */
  double panic() const { return panic_; }

 private:
  double clock_ = 0, panic_ = 0, wide_ = 0, fast_ = 0, roll_ = 0, jolt_ = 0;
  bool started_ = false;
};

/** From behind or through his eyes: which of the two, and the way between them. */
class Views {
 public:
  bool chosen = false;  // the player wants to see through his eyes. The opening fall and the landings decide for themselves

  void reset() { chase_.reset(); eyes_.reset(); before_ = -1; }
  CameraShot frame(const Flight& flight, double dt, double motion = 1);
  bool firstPerson() const { return before_ > 0.85; }
  /** The picture has just jumped from one to the other. */
  bool cut() const { return cut_; }
  double panic() const { return firstPerson() ? eyes_.panic() : 0; }

 private:
  ChaseCamera chase_;
  EyeCamera eyes_;
  double before_ = -1;
  bool carried_ = false, cut_ = false;
};

}  // namespace zoomies
