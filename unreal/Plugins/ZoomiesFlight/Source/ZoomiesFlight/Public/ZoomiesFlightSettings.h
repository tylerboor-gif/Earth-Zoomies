// Written by Tools/tuning.py. Change the numbers there, not here.
#pragma once

#include "CoreMinimal.h"
#include "Engine/DeveloperSettings.h"
#include "../Core/Tuning.h"
#include "ZoomiesFlightSettings.generated.h"

/** Project Settings, Game, Zoomies Flight. Changes take effect at once, even while playing. */
UCLASS(config = Game, defaultconfig, meta = (DisplayName = "Zoomies Flight"))
class ZOOMIESFLIGHT_API UZoomiesFlightSettings : public UDeveloperSettings
{
	GENERATED_BODY()

public:
	virtual FName GetCategoryName() const override { return FName(TEXT("Game")); }

	/** Walking, in m/s. The stride of his walk is made for this. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Speed", meta = (ClampMin = "0"))
	double Walk = 1.9;

	/** Sprinting, in m/s (21.6 is 48 mph). */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Speed", meta = (ClampMin = "0"))
	double Sprint = 21.6;

	/** Speed gained each second on the way to a sprint, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Speed", meta = (ClampMin = "0"))
	double SprintBuild = 18.0;

	/** Speed off the ground in a jump, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Speed", meta = (ClampMin = "0"))
	double JumpSpeed = 5.5;

	/** Flying without Shift, low down, in m/s (75 is about 170 mph). */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Speed", meta = (ClampMin = "0"))
	double Cruise = 75.0;

	/** Added to that well clear of the ground, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Speed", meta = (ClampMin = "0"))
	double CruiseClear = 195.0;

	/** Added to that in thin air, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Speed", meta = (ClampMin = "0"))
	double CruiseThin = 140.0;

	/** Speed gained each second from a hover, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Speed", meta = (ClampMin = "0"))
	double CruiseBuild = 15.0;

	/** How much more once he is moving, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Speed", meta = (ClampMin = "0"))
	double CruiseBuildMoving = 13.0;

	/** Top speed with Shift in thick air, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Speed", meta = (ClampMin = "0"))
	double BoostTop = 2120.0;

	/** Top speed with Shift where there is almost no air, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Speed", meta = (ClampMin = "0"))
	double BoostTopThin = 9000.0;

	/** With Shift held, the speed he gains doubles every this many seconds. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Speed", meta = (ClampMin = "0"))
	double BoostDoubling = 2.0;

	/** How hard Shift bites at the very start. Lower is gentler. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Speed", meta = (ClampMin = "0"))
	double BoostHeadStart = 45.0;

	/** Backing up, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Speed", meta = (ClampMin = "0"))
	double BackSpeed = 12.0;

	/** Turn rate left at extreme speed, in radians a second. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double TurnRateFast = 0.46;

	/** Turn rate added when slow, in radians a second. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double TurnRateSlow = 2.9;

	/** The speed at which half of that has gone, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double TurnRateFade = 130.0;

	/** How quickly a turn bites once he is confident. Lower is looser. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double RollIn = 13.0;

	/** The same while he is clumsy. Lower overshoots more. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double RollInClumsy = 2.2;

	/** How quickly sideways drift dies when slow, per second. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double GripSlow = 2.6;

	/** How quickly it dies at speed, per second. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double GripFast = 5.8;

	/** Share of his grip and turning left where there is almost no air. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double ThinAirGrip = 0.45;

	/** Share of his speed kept when the air swings his course round. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double CarryThroughTurns = 0.92;

	/** Unsteadiness while slow and clumsy, in m/s of push each second. 0 for none. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double Wobble = 2.6;

	/** He begins to steady above this speed, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double SteadyFrom = 20.0;

	/** He is fully steady at this speed, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double SteadyAt = 150.0;

	/** Flying time after which half of the clumsiness has gone for good, in seconds. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double PracticeSeconds = 600.0;

	/** Rising straight up from a hover, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double ClimbSlow = 22.0;

	/** How much more when moving, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double ClimbMoving = 42.0;

	/** Braking when slow, in m/s lost each second. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double BrakeForce = 24.0;

	/** Extra braking for each m/s he is doing. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Handling", meta = (ClampMin = "0"))
	double BrakePerSpeed = 1.3;

	/** His mass in kg, for drag and gravity. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Air and gravity", meta = (ClampMin = "0"))
	double Mass = 84.0;

	/** Drag area stretched out at high speed, in square metres. Lower glides further. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Air and gravity", meta = (ClampMin = "0"))
	double DragAreaSlick = 0.037;

	/** Drag area when slow and letting go, in square metres. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Air and gravity", meta = (ClampMin = "0"))
	double DragAreaOpen = 0.25;

	/** Drag area falling spread out, in square metres. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Air and gravity", meta = (ClampMin = "0"))
	double DragAreaSkydive = 0.7;

	/** The most the air may slow him, in m/s lost each second. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Air and gravity", meta = (ClampMin = "0"))
	double MaxDrag = 150.0;

	/** How strongly dives gain speed and climbs cost it. 1 is real gravity. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Air and gravity", meta = (ClampMin = "0"))
	double DivePull = 1.5;

	/** Gravity in the opening fall. 1 is real gravity. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Opening fall", meta = (ClampMin = "0"))
	double DropPull = 1.84;

	/** Drag area in the opening fall, in square metres. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Opening fall", meta = (ClampMin = "0"))
	double DropDragArea = 0.036;

	/** Speed at the start of the fall, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Opening fall", meta = (ClampMin = "0"))
	double DropStartSpeed = 14.0;

	/** Height above the ground where it opens by itself, in metres. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Parachute", meta = (ClampMin = "0"))
	double ChuteOpensAt = 300.0;

	/** Too low for it to be any use below this, in metres. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Parachute", meta = (ClampMin = "0"))
	double ChuteLowest = 12.0;

	/** Time to fill, in seconds. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Parachute", meta = (ClampMin = "0"))
	double ChuteInflation = 1.15;

	/** Sinking hands off, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Parachute", meta = (ClampMin = "0"))
	double ChuteSink = 8.0;

	/** How much faster from far up, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Parachute", meta = (ClampMin = "0"))
	double ChuteSinkHigh = 26.0;

	/** Forward: this many times faster down, for speed ahead. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Parachute", meta = (ClampMin = "0"))
	double ChuteDive = 1.45;

	/** Back: this share of the sinking speed. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Parachute", meta = (ClampMin = "0"))
	double ChuteFlare = 0.5;

	/** Sinking speed over the last few metres, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Parachute", meta = (ClampMin = "0"))
	double ChuteTouchdown = 2.6;

	/** Speed ahead hands off, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Parachute", meta = (ClampMin = "0"))
	double ChuteGlide = 4.0;

	/** Speed ahead with Forward held, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Parachute", meta = (ClampMin = "0"))
	double ChuteRun = 16.0;

	/** Turn rate, in radians a second. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Parachute", meta = (ClampMin = "0"))
	double ChuteTurn = 1.15;

	/** Flying into the ground faster than this is a superhero landing, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Landing and hitting things", meta = (ClampMin = "0"))
	double HardLanding = 26.0;

	/** Falling onto it faster than this is one too, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Landing and hitting things", meta = (ClampMin = "0"))
	double FallLanding = 18.0;

	/** The dive for a superhero landing, in m/s. Faster from high up. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Landing and hitting things", meta = (ClampMin = "0"))
	double DiveSpeed = 130.0;

	/** Speed gained each second in that dive, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Landing and hitting things", meta = (ClampMin = "0"))
	double DiveBuild = 95.0;

	/** How steeply it goes down at least, in radians. Looking down makes it steeper. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Landing and hitting things", meta = (ClampMin = "0"))
	double DiveSlope = 0.96;

	/** Lower than this he jumps this high first, in metres. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Landing and hitting things", meta = (ClampMin = "0"))
	double DiveLeap = 14.0;

	/** The most speed he skids on with after one, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Landing and hitting things", meta = (ClampMin = "0"))
	double HeroSlide = 14.0;

	/** Hitting a wall squarely faster than this throws him back, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Landing and hitting things", meta = (ClampMin = "0"))
	double WallKnockback = 64.0;

	/** Hitting a wall at any angle faster than this throws him back, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Landing and hitting things", meta = (ClampMin = "0"))
	double WallKnockbackAlways = 150.0;

	/** Share of the impact speed he is thrown back with. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Landing and hitting things", meta = (ClampMin = "0"))
	double KnockbackSpeed = 0.09;

	/** His mass when he hits things, in kg. Higher keeps more speed. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Landing and hitting things", meta = (ClampMin = "0"))
	double ImpactMass = 1200.0;

	/** How much loose things bounce off him, from 0 to 1. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Landing and hitting things", meta = (ClampMin = "0"))
	double Bounciness = 0.15;

	/** How far his boots stay off the water, in metres. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Water", meta = (ClampMin = "0"))
	double HoverOverWater = 1.15;

	/** Falling faster than this breaks the surface, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Water", meta = (ClampMin = "0"))
	double SplashSpeed = 14.0;

	/** Coming in flat and faster than this skips like a stone, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Water", meta = (ClampMin = "0"))
	double SkipSpeed = 45.0;

	/** Swimming, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Water", meta = (ClampMin = "0"))
	double Swim = 4.0;

	/** Swimming with Shift, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Water", meta = (ClampMin = "0"))
	double SwimFast = 14.0;

	/** How far down he dives, in metres. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Water", meta = (ClampMin = "0"))
	double DiveDeepest = 4.0;

	/** Speed at which he bursts out of the water, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Water", meta = (ClampMin = "0"))
	double BurstOut = 11.5;

	/** A fresh press of Shift throws him forward by this at once, in m/s. 0 until he has earned it. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Thunder start", meta = (ClampMin = "0"))
	double ThunderKick = 0.0;

	/** Only when slower than this, in m/s. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Thunder start", meta = (ClampMin = "0"))
	double ThunderBelow = 150.0;

	/** At most once in this many seconds. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Thunder start", meta = (ClampMin = "0"))
	double ThunderEvery = 2.5;

	/** Pressure of the shock one metre away, in pascals. Higher shoves harder. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Sonic boom and wake", meta = (ClampMin = "0"))
	double BoomStrength = 60000.0;

	/** How far the shock moves things, in metres. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Sonic boom and wake", meta = (ClampMin = "0"))
	double BoomReach = 160.0;

	/** How long the shock pushes, in seconds. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Sonic boom and wake", meta = (ClampMin = "0"))
	double BoomPushSeconds = 0.1;

	/** Low and supersonic, one shock strikes the ground every this many metres. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Sonic boom and wake", meta = (ClampMin = "0"))
	double TrailSpacing = 60.0;

	/** No shocks strike the ground from higher than this, in metres. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Sonic boom and wake", meta = (ClampMin = "0"))
	double TrailCeiling = 1500.0;

	/** At most this many shocks strike the ground each second. Lower is lighter to run. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Sonic boom and wake", meta = (ClampMin = "0"))
	double ShocksPerSecond = 5.0;

	/** A shock stronger than this damages what it passes, in pascals. Windows break at about this. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Sonic boom and wake", meta = (ClampMin = "0"))
	double ShockBreaksGlass = 2000.0;

	/** How far his slipstream tugs at loose things, in metres. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Sonic boom and wake", meta = (ClampMin = "0"))
	double WakeReach = 9.0;

	/** How much of his speed the air beside him picks up, from 0 to 1. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Sonic boom and wake", meta = (ClampMin = "0"))
	double WakeShare = 0.5;

	/** Pressure of the hardest superhero landing one metre away, in pascals. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Sonic boom and wake", meta = (ClampMin = "0"))
	double LandingShock = 9000.0;

	/** Behind him when slow, in metres. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Camera", meta = (ClampMin = "0"))
	double CameraDistance = 4.6;

	/** Behind him at speed, before the lens widens, in metres. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Camera", meta = (ClampMin = "0"))
	double CameraDistanceFast = 3.8;

	/** Above him when slow, in metres. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Camera", meta = (ClampMin = "0"))
	double CameraHeight = 0.3;

	/** Above him at speed, in metres. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Camera", meta = (ClampMin = "0"))
	double CameraHeightFast = 1.0;

	/** Width of view when slow, in degrees. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Camera", meta = (ClampMin = "0"))
	double CameraView = 75.0;

	/** Width of view at speed, in degrees. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Camera", meta = (ClampMin = "0"))
	double CameraViewFast = 98.0;

	/** How much the view shakes. 0 for none. */
	UPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "Camera", meta = (ClampMin = "0"))
	double CameraShake = 1.0;

	zoomies::Tuning ToTuning() const
	{
		zoomies::Tuning Out;
		Out.Walk = Walk;
		Out.Sprint = Sprint;
		Out.SprintBuild = SprintBuild;
		Out.JumpSpeed = JumpSpeed;
		Out.Cruise = Cruise;
		Out.CruiseClear = CruiseClear;
		Out.CruiseThin = CruiseThin;
		Out.CruiseBuild = CruiseBuild;
		Out.CruiseBuildMoving = CruiseBuildMoving;
		Out.BoostTop = BoostTop;
		Out.BoostTopThin = BoostTopThin;
		Out.BoostDoubling = BoostDoubling;
		Out.BoostHeadStart = BoostHeadStart;
		Out.BackSpeed = BackSpeed;
		Out.TurnRateFast = TurnRateFast;
		Out.TurnRateSlow = TurnRateSlow;
		Out.TurnRateFade = TurnRateFade;
		Out.RollIn = RollIn;
		Out.RollInClumsy = RollInClumsy;
		Out.GripSlow = GripSlow;
		Out.GripFast = GripFast;
		Out.ThinAirGrip = ThinAirGrip;
		Out.CarryThroughTurns = CarryThroughTurns;
		Out.Wobble = Wobble;
		Out.SteadyFrom = SteadyFrom;
		Out.SteadyAt = SteadyAt;
		Out.PracticeSeconds = PracticeSeconds;
		Out.ClimbSlow = ClimbSlow;
		Out.ClimbMoving = ClimbMoving;
		Out.BrakeForce = BrakeForce;
		Out.BrakePerSpeed = BrakePerSpeed;
		Out.Mass = Mass;
		Out.DragAreaSlick = DragAreaSlick;
		Out.DragAreaOpen = DragAreaOpen;
		Out.DragAreaSkydive = DragAreaSkydive;
		Out.MaxDrag = MaxDrag;
		Out.DivePull = DivePull;
		Out.DropPull = DropPull;
		Out.DropDragArea = DropDragArea;
		Out.DropStartSpeed = DropStartSpeed;
		Out.ChuteOpensAt = ChuteOpensAt;
		Out.ChuteLowest = ChuteLowest;
		Out.ChuteInflation = ChuteInflation;
		Out.ChuteSink = ChuteSink;
		Out.ChuteSinkHigh = ChuteSinkHigh;
		Out.ChuteDive = ChuteDive;
		Out.ChuteFlare = ChuteFlare;
		Out.ChuteTouchdown = ChuteTouchdown;
		Out.ChuteGlide = ChuteGlide;
		Out.ChuteRun = ChuteRun;
		Out.ChuteTurn = ChuteTurn;
		Out.HardLanding = HardLanding;
		Out.FallLanding = FallLanding;
		Out.DiveSpeed = DiveSpeed;
		Out.DiveBuild = DiveBuild;
		Out.DiveSlope = DiveSlope;
		Out.DiveLeap = DiveLeap;
		Out.HeroSlide = HeroSlide;
		Out.WallKnockback = WallKnockback;
		Out.WallKnockbackAlways = WallKnockbackAlways;
		Out.KnockbackSpeed = KnockbackSpeed;
		Out.ImpactMass = ImpactMass;
		Out.Bounciness = Bounciness;
		Out.HoverOverWater = HoverOverWater;
		Out.SplashSpeed = SplashSpeed;
		Out.SkipSpeed = SkipSpeed;
		Out.Swim = Swim;
		Out.SwimFast = SwimFast;
		Out.DiveDeepest = DiveDeepest;
		Out.BurstOut = BurstOut;
		Out.ThunderKick = ThunderKick;
		Out.ThunderBelow = ThunderBelow;
		Out.ThunderEvery = ThunderEvery;
		Out.BoomStrength = BoomStrength;
		Out.BoomReach = BoomReach;
		Out.BoomPushSeconds = BoomPushSeconds;
		Out.TrailSpacing = TrailSpacing;
		Out.TrailCeiling = TrailCeiling;
		Out.ShocksPerSecond = ShocksPerSecond;
		Out.ShockBreaksGlass = ShockBreaksGlass;
		Out.WakeReach = WakeReach;
		Out.WakeShare = WakeShare;
		Out.LandingShock = LandingShock;
		Out.CameraDistance = CameraDistance;
		Out.CameraDistanceFast = CameraDistanceFast;
		Out.CameraHeight = CameraHeight;
		Out.CameraHeightFast = CameraHeightFast;
		Out.CameraView = CameraView;
		Out.CameraViewFast = CameraViewFast;
		Out.CameraShake = CameraShake;
		return Out;
	}
};
