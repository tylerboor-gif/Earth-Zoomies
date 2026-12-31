#pragma once
// Where the camera sits. It has weight: it falls behind when he surges, lets him slide across the
// view in a turn, and catches up. It never has to be told about frame rate.
#include "Flight.h"

namespace zoomies {

struct CameraShot {
  Vec eye;       // where it wants to be. The Unreal side pulls it in when a wall is in the way
  Vec pivot;     // the point beside him it swings about
  Vec look;      // unit
  Vec up;
  double view = 75;  // width in degrees
};

class ChaseCamera {
 public:
  void reset() { *this = ChaseCamera{}; }
  /** The world's axes turned: only the framing is kept, so there is nothing to carry over. */
  CameraShot frame(const Flight& flight, double dt, double motion = 1);

 private:
  double surge_ = 0, lag_ = 0, swing_ = 0, heave_ = 0, climb_ = 0, roll_ = 0;
  double wide_ = 0, fast_ = 0, drop_ = 0, shake_ = 0, clock_ = 0, low_ = 0, hero_ = 0, front_ = 0, goal_ = 0, carry_ = 0, level_ = 0;
  bool started_ = false, boosting_ = false;
};

}  // namespace zoomies
