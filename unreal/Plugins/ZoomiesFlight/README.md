# ZoomiesFlight

How the flyer flies, falls, lands, runs and hits things, for the Unreal version.

- `Source/ZoomiesFlight/Core/` is the flight itself, in plain C++ with no Unreal in it: metres, in Unreal's axes.
- `Source/ZoomiesFlight/Private/` is the thin Unreal layer: collision sweeps, pushes on physics bodies, camera, pawn.
- `Tools/tuning.py` holds every tuning number. It writes the page in **Project Settings, Game, Zoomies Flight**, where they can be changed while playing. Edit defaults there, then run it.
- `Tests/run.sh` tests the flight without Unreal. Run it after any change to `Core/` or the numbers.

## Joining it to the game

- Use `AZoomiesFlyerPawn`, or put `UZoomiesFlightComponent` and `UZoomiesChaseCameraComponent` on another pawn with a capsule.
- `Flight->SetPlanet(Object)`: an object with `IZoomiesPlanet` (up, height above the sea). Without it the world is flat.
- `Flight->StartDrop(Location, Heading, MetresPerSecond)` starts the opening fall. It ends in a superhero landing, and only a worn parachute ends it sooner. `PlaceAt` puts him somewhere at rest. Don't use `SetActorLocation`: the flight keeps its own position.
- `Flight->RebaseWorld(OldToNew)` when the origin moves. It moves the pawn too. Pass rotation and translation; scale is ignored.
- Input: `AddLook` in degrees, `SetMove`, `SetRise` (also the jump), `SetBoost`, `SetBrake`, `PressParachute`, `PressHeroLanding`.
- Attach the character to the pawn's `Body`, standing along Z, facing X, its middle at the origin. `Body` already heads, climbs, banks and lies flat, so animations stay upright and add only the pose. `GetState()` has what they need.
- With a planet set, he waits in the air wherever no ground has loaded below, and `GetState().bWaiting` says so. In flight he only stops sinking. Space lets him fly off; in the opening fall only after five seconds of waiting. Turn it off with `bWaitForGround`, for a scene that isn't on the globe.
- `Launch(Location, Velocity)` throws him. `SetUpgrade(Name, Times, Plus)` changes tuning numbers by name until `ClearUpgrades()`. `ThunderKick` is 0 until an upgrade adds to it.
- `bWearsParachute` is off, so `PressParachute` does nothing until it is on. Then it can be opened, cut and opened again.
- `PressHeroLanding` (E in the game): from any height he dives where the player looks, at least 55 degrees down, and comes down on one knee. Near the ground he leaps up first. Pressed again, or with Space or the brake, he goes on flying.
- `Carry(Location, Velocity, Inside)` every frame moves him on a trip, with a camera of its own; `Inside`, 0 to 1, slides the view into his eyes. End it with `StartDrop` or `PlaceAt`. A fall of about 13 seconds starts 1,500 m up at rest, or 2,400 m up at 100 m/s.
- The camera is `UZoomiesChaseCameraComponent`. `SetFirstPerson` is the player's choice; the opening fall is always through his eyes (`Core/EyeCamera`). `Motion` scales shaking and tumbling, 0 to 1.5, `WiderBy` widens the view, `GetPanic()` tells how hard he is being thrown about.
- Sounds and effects: `OnFlightEvent`, `OnShock`, `OnSmash`.

## What the world has to provide

- Solid things block the Pawn channel. Loose things simulate physics, with real masses.
- Water has a physical material whose name contains `Water`, or the component tag `Water`. For ground that doesn't say so, like Google's, the planet answers `GetWaterAt`: only flat ground close to the water's height counts, so bridges, quays and ships stay solid.
- `ZoomiesBreakable=40` as a component tag lets him burst through for 40 kilojoules. A building needs a component of its own, because he passes through the whole component for half a second.
- Ramming and bursting through send point damage in kilojoules. Booms and hero landings send radial damage once per actor, in kilopascals of pressure where it stands.

## Water

- He hovers and skims over it. Flat and fast he skips, hard falls go under, and gentle ones or holding down put him in it. There he floats, swims, dives while down is held, climbs out at a shore or a quay up to 0.9 m high, and bursts out with the jump, or by looking up with Shift.
- In the water his capsule stays on the surface, so shores still stop him. Only `Body` goes down, by `GetState().Depth`. So nothing needs a sea bed, and water has to be opaque to hide him.
- `Core/WaterFx` works out the spray, wake, rings and splashes, `ZoomiesWaterFxComponent` draws them, and `Content/Python/zoomiesflight_setup.py` makes their materials. To see them without Unreal: `sh Tests/run.sh <folder> && node Tests/water_look.mjs <folder>`.

## Landings

- `Core/ImpactFx` works out the broken slabs, stones and dust, `ZoomiesImpactFxComponent` draws them, with a decal for the cracks. Slabs last half a minute, cracks a minute and a half, six at a time. The planet says with `GetFootingAt` what comes up: paving, turf, earth, rock, a roof's shingles and boards or a flat roof's skin, and in which colour. Buildings and cars are known by `IZoomiesBreakable::FindTarget`; if he broke into a building just before, its floor counts as its roof. Each piece asks with a trace where it will lie, so none hangs beside a ridge. In the game (`ZoomiesFlyer`) that comes from the homes (`UZoomiesPlaces::FindGround`: street or not, lawn map, and the colour of the photograph), from whoever listens to `UZoomiesBreakEvents::OnAskGrass`, such as the test area, and beyond them from our own hills. On Google's ground it is paving, because that doesn't say what it shows. The log names the kind: "he hits ground of kind". To see them without Unreal: `sh Tests/run.sh <folder> && node Tests/impact_look.mjs <folder>`.
- Two traps, both found in real pictures. Unreal lights the back of a two-sided card from below, so every card has to show the camera its front (the tests check it). And a material is only made ready once something is drawn with it, with a grey grid until then, so both effect components draw a speck of everything during the first fall. A mesh with no size at all is never drawn.

## Not proven yet

- Seen in real Unreal on a plain test stage only: the fall, the landing, E, hovering, skimming and a splash. Not yet judged on a Mac's own graphics.
- The flight model has walked, sprinted, landed and dived on lumpy triangle ground with Unreal's own collision code, outside the engine. The real map, real buildings, and the cost of booms and slipstream in a full street are untested.
- He is moved by this model, not simulated as a Chaos body. Other things are Chaos bodies, and he trades momentum with them. A thing thrown at him does not push him.
