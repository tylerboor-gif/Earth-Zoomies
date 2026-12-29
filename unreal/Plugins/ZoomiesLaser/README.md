# Zoomies Laser

Laser eyes, and everything that breaks.

**Status:** the cutting, heat and memory (`Source/ZoomiesLaser/Private/Core`) are tested by `Tests/run.sh`. The Unreal code and the setup script have never been run in Unreal; they were only checked against hand-written stand-ins.

## Use

- Add `UZoomiesLaserComponent` to the player's pawn and call `Toggle()`. It aims where the player's camera looks. The beams leave the sockets `eye_l` and `eye_r`, or a guessed spot on the head.
- Whoever draws buildings, cars or trees implements `IZoomiesBreakable` (module `ZoomiesBreak`) and tells `UZoomiesBreakEvents` what loads and unloads.
- Anything else may break things with Unreal's own damage, in kilojoules, on actors with `UZoomiesBreakableComponent`.
- Water needs the tag `ZoomiesWater` on its actor or component. Without it, water counts as ground.
- Materials and sounds are loaded by path. A packaged game needs `+DirectoriesToAlwaysCook=(Path="/ZoomiesLaser")` in `DefaultGame.ini`.

## How a building breaks

Its triangles are copied at the first hit and get an inner lining and floors. Each hit cuts out jagged pieces on a worker thread. A storey falls when under 45% of its wall is left, or under 75% if what is left stands to one side. Whatever no longer hangs together with the ground falls too.

## Limits

160 pieces of rubble (70 below 40 frames a second), 700 sparks and puffs, 96 marks, 24 fires, 2 buildings cut at once, 2 ms a frame for making new pieces. The last 400 damaged things are remembered until the game closes.

## Sounds

Made by `Tools/make_sounds.py`; nothing is recorded.
