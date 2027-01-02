// Written by Tools/tuning.py. Change the numbers there, not here.
#pragma once
#include <string_view>

namespace zoomies {

struct Tuning {
  // Speed
  double Walk = 1.9; // Walking, in m/s. The stride of his walk is made for this
  double Sprint = 21.6; // Sprinting, in m/s (21.6 is 48 mph)
  double SprintBuild = 18.0; // Speed gained each second on the way to a sprint, in m/s
  double JumpSpeed = 5.5; // Speed off the ground in a jump, in m/s
  double Cruise = 75.0; // Flying without Shift, low down, in m/s (75 is about 170 mph)
  double CruiseClear = 195.0; // Added to that well clear of the ground, in m/s
  double CruiseThin = 140.0; // Added to that in thin air, in m/s
  double CruiseBuild = 15.0; // Speed gained each second from a hover, in m/s
  double CruiseBuildMoving = 13.0; // How much more once he is moving, in m/s
  double BoostTop = 2120.0; // Top speed with Shift in thick air, in m/s
  double BoostTopThin = 9000.0; // Top speed with Shift where there is almost no air, in m/s
  double BoostDoubling = 2.0; // With Shift held, the speed he gains doubles every this many seconds
  double BoostHeadStart = 45.0; // How hard Shift bites at the very start. Lower is gentler
  double BackSpeed = 12.0; // Backing up, in m/s
  // Handling
  double TurnRateFast = 0.46; // Turn rate left at extreme speed, in radians a second
  double TurnRateSlow = 2.9; // Turn rate added when slow, in radians a second
  double TurnRateFade = 130.0; // The speed at which half of that has gone, in m/s
  double RollIn = 13.0; // How quickly a turn bites once he is confident. Lower is looser
  double RollInClumsy = 2.2; // The same while he is clumsy. Lower overshoots more
  double GripSlow = 2.6; // How quickly sideways drift dies when slow, per second
  double GripFast = 5.8; // How quickly it dies at speed, per second
  double ThinAirGrip = 0.45; // Share of his grip and turning left where there is almost no air
  double CarryThroughTurns = 0.92; // Share of his speed kept when the air swings his course round
  double Wobble = 2.6; // Unsteadiness while slow and clumsy, in m/s of push each second. 0 for none
  double SteadyFrom = 20.0; // He begins to steady above this speed, in m/s
  double SteadyAt = 150.0; // He is fully steady at this speed, in m/s
  double PracticeSeconds = 600.0; // Flying time after which half of the clumsiness has gone for good, in seconds
  double ClimbSlow = 22.0; // Rising straight up from a hover, in m/s
  double ClimbMoving = 42.0; // How much more when moving, in m/s
  double BrakeForce = 24.0; // Braking when slow, in m/s lost each second
  double BrakePerSpeed = 1.3; // Extra braking for each m/s he is doing
  // Air and gravity
  double Mass = 84.0; // His mass in kg, for drag and gravity
  double DragAreaSlick = 0.037; // Drag area stretched out at high speed, in square metres. Lower glides further
  double DragAreaOpen = 0.25; // Drag area when slow and letting go, in square metres
  double DragAreaSkydive = 0.7; // Drag area falling spread out, in square metres
  double MaxDrag = 150.0; // The most the air may slow him, in m/s lost each second
  double DivePull = 1.5; // How strongly dives gain speed and climbs cost it. 1 is real gravity
  // Opening fall
  double DropPull = 1.84; // Gravity in the opening fall. 1 is real gravity
  double DropDragArea = 0.036; // Drag area in the opening fall, in square metres
  double DropStartSpeed = 14.0; // Speed at the start of the fall, in m/s
  // Parachute
  double ChuteOpensAt = 300.0; // Height above the ground where it opens by itself, in metres
  double ChuteLowest = 12.0; // Too low for it to be any use below this, in metres
  double ChuteInflation = 1.15; // Time to fill, in seconds
  double ChuteSink = 8.0; // Sinking hands off, in m/s
  double ChuteSinkHigh = 26.0; // How much faster from far up, in m/s
  double ChuteDive = 1.45; // Forward: this many times faster down, for speed ahead
  double ChuteFlare = 0.5; // Back: this share of the sinking speed
  double ChuteTouchdown = 2.6; // Sinking speed over the last few metres, in m/s
  double ChuteGlide = 4.0; // Speed ahead hands off, in m/s
  double ChuteRun = 16.0; // Speed ahead with Forward held, in m/s
  double ChuteTurn = 1.15; // Turn rate, in radians a second
  // Landing and hitting things
  double HardLanding = 26.0; // Flying into the ground faster than this is a superhero landing, in m/s
  double FallLanding = 18.0; // Falling onto it faster than this is one too, in m/s
  double DiveSpeed = 130.0; // The dive for a superhero landing, in m/s. Faster from high up
  double DiveBuild = 95.0; // Speed gained each second in that dive, in m/s
  double DiveSlope = 0.96; // How steeply it goes down at least, in radians. Looking down makes it steeper
  double DiveLeap = 14.0; // Lower than this he jumps this high first, in metres
  double HeroSlide = 14.0; // The most speed he skids on with after one, in m/s
  double WallKnockback = 64.0; // Hitting a wall squarely faster than this throws him back, in m/s
  double WallKnockbackAlways = 150.0; // Hitting a wall at any angle faster than this throws him back, in m/s
  double KnockbackSpeed = 0.09; // Share of the impact speed he is thrown back with
  double ImpactMass = 1200.0; // His mass when he hits things, in kg. Higher keeps more speed
  double Bounciness = 0.15; // How much loose things bounce off him, from 0 to 1
  // Water
  double HoverOverWater = 1.15; // How far his boots stay off the water, in metres
  double SplashSpeed = 14.0; // Falling faster than this breaks the surface, in m/s
  double SkipSpeed = 45.0; // Coming in flat and faster than this skips like a stone, in m/s
  double Swim = 4.0; // Swimming, in m/s
  double SwimFast = 14.0; // Swimming with Shift, in m/s
  double DiveDeepest = 4.0; // How far down he dives, in metres
  double BurstOut = 11.5; // Speed at which he bursts out of the water, in m/s
  // Thunder start
  double ThunderKick = 0.0; // A fresh press of Shift throws him forward by this at once, in m/s. 0 until he has earned it
  double ThunderBelow = 150.0; // Only when slower than this, in m/s
  double ThunderEvery = 2.5; // At most once in this many seconds
  // Sonic boom and wake
  double BoomStrength = 60000.0; // Pressure of the shock one metre away, in pascals. Higher shoves harder
  double BoomReach = 160.0; // How far the shock moves things, in metres
  double BoomPushSeconds = 0.1; // How long the shock pushes, in seconds
  double TrailSpacing = 60.0; // Low and supersonic, one shock strikes the ground every this many metres
  double TrailCeiling = 1500.0; // No shocks strike the ground from higher than this, in metres
  double ShocksPerSecond = 5.0; // At most this many shocks strike the ground each second. Lower is lighter to run
  double ShockBreaksGlass = 2000.0; // A shock stronger than this damages what it passes, in pascals. Windows break at about this
  double WakeReach = 9.0; // How far his slipstream tugs at loose things, in metres
  double WakeShare = 0.5; // How much of his speed the air beside him picks up, from 0 to 1
  double LandingShock = 9000.0; // Pressure of the hardest superhero landing one metre away, in pascals
  // Camera
  double CameraDistance = 4.6; // Behind him when slow, in metres
  double CameraDistanceFast = 3.8; // Behind him at speed, before the lens widens, in metres
  double CameraHeight = 0.3; // Above him when slow, in metres
  double CameraHeightFast = 1.0; // Above him at speed, in metres
  double CameraView = 75.0; // Width of view when slow, in degrees
  double CameraViewFast = 98.0; // Width of view at speed, in degrees
  double CameraShake = 1.0; // How much the view shakes. 0 for none
};

/** One of the numbers above by its name, or null. */
inline double* numberNamed(Tuning& tune, std::string_view name) {
  if (name == "Walk") return &tune.Walk;
  if (name == "Sprint") return &tune.Sprint;
  if (name == "SprintBuild") return &tune.SprintBuild;
  if (name == "JumpSpeed") return &tune.JumpSpeed;
  if (name == "Cruise") return &tune.Cruise;
  if (name == "CruiseClear") return &tune.CruiseClear;
  if (name == "CruiseThin") return &tune.CruiseThin;
  if (name == "CruiseBuild") return &tune.CruiseBuild;
  if (name == "CruiseBuildMoving") return &tune.CruiseBuildMoving;
  if (name == "BoostTop") return &tune.BoostTop;
  if (name == "BoostTopThin") return &tune.BoostTopThin;
  if (name == "BoostDoubling") return &tune.BoostDoubling;
  if (name == "BoostHeadStart") return &tune.BoostHeadStart;
  if (name == "BackSpeed") return &tune.BackSpeed;
  if (name == "TurnRateFast") return &tune.TurnRateFast;
  if (name == "TurnRateSlow") return &tune.TurnRateSlow;
  if (name == "TurnRateFade") return &tune.TurnRateFade;
  if (name == "RollIn") return &tune.RollIn;
  if (name == "RollInClumsy") return &tune.RollInClumsy;
  if (name == "GripSlow") return &tune.GripSlow;
  if (name == "GripFast") return &tune.GripFast;
  if (name == "ThinAirGrip") return &tune.ThinAirGrip;
  if (name == "CarryThroughTurns") return &tune.CarryThroughTurns;
  if (name == "Wobble") return &tune.Wobble;
  if (name == "SteadyFrom") return &tune.SteadyFrom;
  if (name == "SteadyAt") return &tune.SteadyAt;
  if (name == "PracticeSeconds") return &tune.PracticeSeconds;
  if (name == "ClimbSlow") return &tune.ClimbSlow;
  if (name == "ClimbMoving") return &tune.ClimbMoving;
  if (name == "BrakeForce") return &tune.BrakeForce;
  if (name == "BrakePerSpeed") return &tune.BrakePerSpeed;
  if (name == "Mass") return &tune.Mass;
  if (name == "DragAreaSlick") return &tune.DragAreaSlick;
  if (name == "DragAreaOpen") return &tune.DragAreaOpen;
  if (name == "DragAreaSkydive") return &tune.DragAreaSkydive;
  if (name == "MaxDrag") return &tune.MaxDrag;
  if (name == "DivePull") return &tune.DivePull;
  if (name == "DropPull") return &tune.DropPull;
  if (name == "DropDragArea") return &tune.DropDragArea;
  if (name == "DropStartSpeed") return &tune.DropStartSpeed;
  if (name == "ChuteOpensAt") return &tune.ChuteOpensAt;
  if (name == "ChuteLowest") return &tune.ChuteLowest;
  if (name == "ChuteInflation") return &tune.ChuteInflation;
  if (name == "ChuteSink") return &tune.ChuteSink;
  if (name == "ChuteSinkHigh") return &tune.ChuteSinkHigh;
  if (name == "ChuteDive") return &tune.ChuteDive;
  if (name == "ChuteFlare") return &tune.ChuteFlare;
  if (name == "ChuteTouchdown") return &tune.ChuteTouchdown;
  if (name == "ChuteGlide") return &tune.ChuteGlide;
  if (name == "ChuteRun") return &tune.ChuteRun;
  if (name == "ChuteTurn") return &tune.ChuteTurn;
  if (name == "HardLanding") return &tune.HardLanding;
  if (name == "FallLanding") return &tune.FallLanding;
  if (name == "DiveSpeed") return &tune.DiveSpeed;
  if (name == "DiveBuild") return &tune.DiveBuild;
  if (name == "DiveSlope") return &tune.DiveSlope;
  if (name == "DiveLeap") return &tune.DiveLeap;
  if (name == "HeroSlide") return &tune.HeroSlide;
  if (name == "WallKnockback") return &tune.WallKnockback;
  if (name == "WallKnockbackAlways") return &tune.WallKnockbackAlways;
  if (name == "KnockbackSpeed") return &tune.KnockbackSpeed;
  if (name == "ImpactMass") return &tune.ImpactMass;
  if (name == "Bounciness") return &tune.Bounciness;
  if (name == "HoverOverWater") return &tune.HoverOverWater;
  if (name == "SplashSpeed") return &tune.SplashSpeed;
  if (name == "SkipSpeed") return &tune.SkipSpeed;
  if (name == "Swim") return &tune.Swim;
  if (name == "SwimFast") return &tune.SwimFast;
  if (name == "DiveDeepest") return &tune.DiveDeepest;
  if (name == "BurstOut") return &tune.BurstOut;
  if (name == "ThunderKick") return &tune.ThunderKick;
  if (name == "ThunderBelow") return &tune.ThunderBelow;
  if (name == "ThunderEvery") return &tune.ThunderEvery;
  if (name == "BoomStrength") return &tune.BoomStrength;
  if (name == "BoomReach") return &tune.BoomReach;
  if (name == "BoomPushSeconds") return &tune.BoomPushSeconds;
  if (name == "TrailSpacing") return &tune.TrailSpacing;
  if (name == "TrailCeiling") return &tune.TrailCeiling;
  if (name == "ShocksPerSecond") return &tune.ShocksPerSecond;
  if (name == "ShockBreaksGlass") return &tune.ShockBreaksGlass;
  if (name == "WakeReach") return &tune.WakeReach;
  if (name == "WakeShare") return &tune.WakeShare;
  if (name == "LandingShock") return &tune.LandingShock;
  if (name == "CameraDistance") return &tune.CameraDistance;
  if (name == "CameraDistanceFast") return &tune.CameraDistanceFast;
  if (name == "CameraHeight") return &tune.CameraHeight;
  if (name == "CameraHeightFast") return &tune.CameraHeightFast;
  if (name == "CameraView") return &tune.CameraView;
  if (name == "CameraViewFast") return &tune.CameraViewFast;
  if (name == "CameraShake") return &tune.CameraShake;
  return nullptr;
}

}  // namespace zoomies
