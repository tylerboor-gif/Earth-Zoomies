#!/usr/bin/env python3
"""The one list of tuning numbers. Run this after editing it; it writes both
Source/ZoomiesFlight/Core/Tuning.h (what the flight model reads) and
Source/ZoomiesFlight/Public/ZoomiesFlightSettings.h (the page in Project Settings).
`tuning.py --check` fails if either file is out of date."""
import pathlib, sys

T = [
("Speed", [
 ("Walk", 1.9, "Walking, in m/s. The stride of his walk is made for this"),
 ("Sprint", 21.6, "Sprinting, in m/s (21.6 is 48 mph)"),
 ("SprintBuild", 18, "Speed gained each second on the way to a sprint, in m/s"),
 ("JumpSpeed", 5.5, "Speed off the ground in a jump, in m/s"),
 ("Cruise", 75, "Flying without Shift, low down, in m/s (75 is about 170 mph)"),
 ("CruiseClear", 195, "Added to that well clear of the ground, in m/s"),
 ("CruiseThin", 140, "Added to that in thin air, in m/s"),
 ("CruiseBuild", 15, "Speed gained each second from a hover, in m/s"),
 ("CruiseBuildMoving", 13, "How much more once he is moving, in m/s"),
 ("BoostTop", 2120, "Top speed with Shift in thick air, in m/s"),
 ("BoostTopThin", 9000, "Top speed with Shift where there is almost no air, in m/s"),
 ("BoostDoubling", 2, "With Shift held, the speed he gains doubles every this many seconds"),
 ("BoostHeadStart", 45, "How hard Shift bites at the very start. Lower is gentler"),
 ("BackSpeed", 12, "Backing up, in m/s"),
]),
("Handling", [
 ("TurnRateFast", 0.46, "Turn rate left at extreme speed, in radians a second"),
 ("TurnRateSlow", 2.9, "Turn rate added when slow, in radians a second"),
 ("TurnRateFade", 130, "The speed at which half of that has gone, in m/s"),
 ("RollIn", 13, "How quickly a turn bites once he is confident. Lower is looser"),
 ("RollInClumsy", 2.2, "The same while he is clumsy. Lower overshoots more"),
 ("GripSlow", 2.6, "How quickly sideways drift dies when slow, per second"),
 ("GripFast", 5.8, "How quickly it dies at speed, per second"),
 ("ThinAirGrip", 0.45, "Share of his grip and turning left where there is almost no air"),
 ("CarryThroughTurns", 0.92, "Share of his speed kept when the air swings his course round"),
 ("Wobble", 2.6, "Unsteadiness while slow and clumsy, in m/s of push each second. 0 for none"),
 ("SteadyFrom", 20, "He begins to steady above this speed, in m/s"),
 ("SteadyAt", 150, "He is fully steady at this speed, in m/s"),
 ("PracticeSeconds", 600, "Flying time after which half of the clumsiness has gone for good, in seconds"),
 ("ClimbSlow", 22, "Rising straight up from a hover, in m/s"),
 ("ClimbMoving", 42, "How much more when moving, in m/s"),
 ("BrakeForce", 24, "Braking when slow, in m/s lost each second"),
 ("BrakePerSpeed", 1.3, "Extra braking for each m/s he is doing"),
]),
("Air and gravity", [
 ("Mass", 84, "His mass in kg, for drag and gravity"),
 ("DragAreaSlick", 0.037, "Drag area stretched out at high speed, in square metres. Lower glides further"),
 ("DragAreaOpen", 0.25, "Drag area when slow and letting go, in square metres"),
 ("DragAreaSkydive", 0.7, "Drag area falling spread out, in square metres"),
 ("MaxDrag", 150, "The most the air may slow him, in m/s lost each second"),
 ("DivePull", 1.5, "How strongly dives gain speed and climbs cost it. 1 is real gravity"),
]),
("Opening fall", [
 ("DropPull", 1.84, "Gravity in the opening fall. 1 is real gravity"),
 ("DropDragArea", 0.036, "Drag area in the opening fall, in square metres"),
 ("DropStartSpeed", 14, "Speed at the start of the fall, in m/s"),
]),
("Parachute", [
 ("ChuteOpensAt", 300, "Height above the ground where it opens by itself, in metres"),
 ("ChuteLowest", 12, "Too low for it to be any use below this, in metres"),
 ("ChuteInflation", 1.15, "Time to fill, in seconds"),
 ("ChuteSink", 8, "Sinking hands off, in m/s"),
 ("ChuteSinkHigh", 26, "How much faster from far up, in m/s"),
 ("ChuteDive", 1.45, "Forward: this many times faster down, for speed ahead"),
 ("ChuteFlare", 0.5, "Back: this share of the sinking speed"),
 ("ChuteTouchdown", 2.6, "Sinking speed over the last few metres, in m/s"),
 ("ChuteGlide", 4, "Speed ahead hands off, in m/s"),
 ("ChuteRun", 16, "Speed ahead with Forward held, in m/s"),
 ("ChuteTurn", 1.15, "Turn rate, in radians a second"),
]),
("Landing and hitting things", [
 ("HardLanding", 26, "Flying into the ground faster than this is a superhero landing, in m/s"),
 ("FallLanding", 18, "Falling onto it faster than this is one too, in m/s"),
 ("DiveSpeed", 130, "The dive for a superhero landing, in m/s. Faster from high up"),
 ("DiveBuild", 95, "Speed gained each second in that dive, in m/s"),
 ("DiveSlope", 0.96, "How steeply it goes down at least, in radians. Looking down makes it steeper"),
 ("DiveLeap", 14, "Lower than this he jumps this high first, in metres"),
 ("HeroSlide", 14, "The most speed he skids on with after one, in m/s"),
 ("WallKnockback", 64, "Hitting a wall squarely faster than this throws him back, in m/s"),
 ("WallKnockbackAlways", 150, "Hitting a wall at any angle faster than this throws him back, in m/s"),
 ("KnockbackSpeed", 0.09, "Share of the impact speed he is thrown back with"),
 ("ImpactMass", 1200, "His mass when he hits things, in kg. Higher keeps more speed"),
 ("Bounciness", 0.15, "How much loose things bounce off him, from 0 to 1"),
]),
("Water", [
 ("HoverOverWater", 1.15, "How far his boots stay off the water, in metres"),
 ("SplashSpeed", 14, "Falling faster than this breaks the surface, in m/s"),
 ("SkipSpeed", 45, "Coming in flat and faster than this skips like a stone, in m/s"),
 ("Swim", 4, "Swimming, in m/s"),
 ("SwimFast", 14, "Swimming with Shift, in m/s"),
 ("DiveDeepest", 4, "How far down he dives, in metres"),
 ("BurstOut", 11.5, "Speed at which he bursts out of the water, in m/s"),
]),
("Thunder start", [
 ("ThunderKick", 0, "A fresh press of Shift throws him forward by this at once, in m/s. 0 until he has earned it"),
 ("ThunderBelow", 150, "Only when slower than this, in m/s"),
 ("ThunderEvery", 2.5, "At most once in this many seconds"),
]),
("Sonic boom and wake", [
 ("BoomStrength", 60000, "Pressure of the shock one metre away, in pascals. Higher shoves harder"),
 ("BoomReach", 160, "How far the shock moves things, in metres"),
 ("BoomPushSeconds", 0.1, "How long the shock pushes, in seconds"),
 ("TrailSpacing", 60, "Low and supersonic, one shock strikes the ground every this many metres"),
 ("TrailCeiling", 1500, "No shocks strike the ground from higher than this, in metres"),
 ("ShocksPerSecond", 5, "At most this many shocks strike the ground each second. Lower is lighter to run"),
 ("ShockBreaksGlass", 2000, "A shock stronger than this damages what it passes, in pascals. Windows break at about this"),
 ("WakeReach", 9, "How far his slipstream tugs at loose things, in metres"),
 ("WakeShare", 0.5, "How much of his speed the air beside him picks up, from 0 to 1"),
 ("LandingShock", 9000, "Pressure of the hardest superhero landing one metre away, in pascals"),
]),
("Camera", [
 ("CameraDistance", 4.6, "Behind him when slow, in metres"),
 ("CameraDistanceFast", 3.8, "Behind him at speed, before the lens widens, in metres"),
 ("CameraHeight", 0.3, "Above him when slow, in metres"),
 ("CameraHeightFast", 1.0, "Above him at speed, in metres"),
 ("CameraView", 75, "Width of view when slow, in degrees"),
 ("CameraViewFast", 98, "Width of view at speed, in degrees"),
 ("CameraShake", 1, "How much the view shakes. 0 for none"),
]),
]
root = pathlib.Path(__file__).resolve().parent.parent / "Source/ZoomiesFlight"
note = "// Written by Tools/tuning.py. Change the numbers there, not here.\n"
n = lambda v: repr(float(v))
core = note + "#pragma once\n#include <string_view>\n\nnamespace zoomies {\n\nstruct Tuning {\n"
ue = note + '''#pragma once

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

'''
copy = ""
for cat, items in T:
    core += f"  // {cat}\n"
    for name, v, tip in items:
        core += f"  double {name} = {n(v)}; // {tip}\n"
        ue += f'\t/** {tip}. */\n\tUPROPERTY(config, EditAnywhere, BlueprintReadOnly, Category = "{cat}", meta = (ClampMin = "0"))\n\tdouble {name} = {n(v)};\n\n'
        copy += f"\t\tOut.{name} = {name};\n"
core += "};\n\n/** One of the numbers above by its name, or null. */\ninline double* numberNamed(Tuning& tune, std::string_view name) {\n"
for cat, items in T:
    for name, v, tip in items: core += f'  if (name == "{name}") return &tune.{name};\n'
core += "  return nullptr;\n}\n\n}  // namespace zoomies\n"
ue += "\tzoomies::Tuning ToTuning() const\n\t{\n\t\tzoomies::Tuning Out;\n" + copy + "\t\treturn Out;\n\t}\n};\n"
bad = 0
for path, text in ((root/"Core/Tuning.h", core), (root/"Public/ZoomiesFlightSettings.h", ue)):
    if "--check" in sys.argv:
        if not path.exists() or path.read_text() != text: print("out of date:", path.name); bad = 1
    else: path.write_text(text)
sys.exit(bad)
