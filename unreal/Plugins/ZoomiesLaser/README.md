# Zoomies Laser

Laser eyes, and everything that breaks.

**Status:** the cutting, heat and memory (`Source/ZoomiesLaser/Private/Core`) are tested by `Tests/run.sh`. The Unreal code compiles on 5.9 and was read against the engine's source. The plugin was in number 5, which ran on a Mac, but nobody has used the laser there yet. What came after it (heap, clouds, glowing edges, shaking) has only been compiled, its shaders with Unreal's own compiler, and looked at in a plain viewer.

## Use

- Add `UZoomiesLaserComponent` to the player's pawn and call `Toggle()`. It aims where the player's camera looks. The beams leave the sockets `eye_l` and `eye_r`, or a guessed spot on the head.
- Whoever draws buildings, cars or trees implements `IZoomiesBreakable` (module `ZoomiesBreak`) and tells `UZoomiesBreakEvents` what loads and unloads.
- Anything else may break things with Unreal's own damage, in kilojoules, on actors with `UZoomiesBreakableComponent`.
- Water needs the tag `ZoomiesWater` on its actor or component. Without it, water counts as ground.
- Materials and sounds are loaded by path. A packaged game needs `+DirectoriesToAlwaysCook=(Path="/ZoomiesLaser")` in `DefaultGame.ini`.

## How a building breaks

Its triangles are copied at the first hit and get an inner lining and floors. Each hit cuts out jagged pieces on a worker thread. A storey falls when under 45% of its wall is left, or under 75% if what is left stands to one side. A building hit 64 times gives way at the storey that has lost most. Whatever no longer hangs together with the ground falls too. A house that comes down leaves a heap which stays: a mound of crushed stuff, its own walls and roof broken open so that the rafters show, and hundreds of boards, bricks, scraps of plaster and chips (`Core/Debris.cpp`), some of them out on the lawn, on ground heights traced when the building was first hit. The small debris is not solid. The heap rises out of the ground while the house comes down on it, inside the dust.

Everything the plugin adds to a building has one material, `M_LaserRim`: the vertex colour's alpha says whether it is rubble, wood, plaster or stone, the rest is its tint, and the texture coordinates are metres. It also shows hot edges, soot around fires, and coals in the cracks. The scans in `Resources/Wreck` are from Poly Haven (CC0): concrete_debris, raw_plank_wall, rubble, burned_ground_01. In the files ending in Form, red and green say which way the surface leans, blue how high it is. What is left is drawn as static meshes made on the worker, with two sets of texture coordinates at full precision, and put in place in one frame.

## Limits

160 pieces of rubble (70 below 40 frames a second), 1,100 sparks and puffs, 96 marks, 24 fires, 2 buildings cut at once, 2 ms a frame for making new pieces. The last 400 damaged things are remembered until the game closes.

## Brightness

The sun is a real one, over 100,000 lux. Lights here are in candelas, and glowing materials go through `EyeAdaptationInverse` (`Graph.glow` in the setup script), so that 1 is about white on the screen. A plain emissive value would look black.

## Smoke, dust, fire

Flat pictures that turn to the camera (`AZoomiesEffects::DrawMotes`). Each plays one of three sheets in `Resources/Effects`, 8 by 8 pictures drawn by a gas simulation, `Tools/smoke.sh`. Smoke, dust and steam are one material, sorted from far to near. A fire is many flames of all sizes between the rubble, embers, a column of smoke that climbs and drifts with the wind, and light: the three fires nearest to the camera have a flickering lamp. An explosion (`Motes::explode`) is eight fireballs in quick succession, burning bits that leave smoke behind them, a ring of dust on the ground, and a dark cloud.

## Hints

`UZoomiesLaserComponent::WantsHint()` is true while the player has never used the laser and has had something that breaks before them, within 400 m, for a second. Whether they used it is kept in `UZoomiesSettings` as `LaserUsed`.

## Sounds

Made by `Tools/make_sounds.py`; nothing is recorded. All follow the setting `LaserVolume`.

## Shaders at the first shot

Unreal makes a material ready only once something is drawn with it (a grey grid until then), and leaves out a new mesh until its pipelines exist. So a speck of everything the laser draws floats ahead of the camera for the first minute (`MakeSamples` in ZoomiesActors.cpp; add new materials there), and a house stays whole, for at most a second, until its ruin can be drawn. Smoke cards show the camera their front: Unreal lights the back of a two-sided card from below, which is black.
