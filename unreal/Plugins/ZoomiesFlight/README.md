# ZoomiesFlight

How the flyer flies, falls, lands, runs and hits things, for the Unreal version.

- `Source/ZoomiesFlight/Core/` is the flight itself, in plain C++ with no Unreal in it: metres, in Unreal's axes.
- `Source/ZoomiesFlight/Private/` is the thin Unreal layer: collision sweeps, pushes on physics bodies, camera, pawn.
- `Tools/tuning.py` holds every tuning number. It writes the page in **Project Settings, Game, Zoomies Flight**, where they can be changed while playing. Edit defaults there, then run it.
- `Tests/run.sh` tests the flight without Unreal. Run it after any change to `Core/` or the numbers.

## Joining it to the game

- Use `AZoomiesFlyerPawn`, or put `UZoomiesFlightComponent` and `UZoomiesChaseCameraComponent` on another pawn with a capsule.
- `Flight->SetPlanet(Object)`: an object with `IZoomiesPlanet` (up, height above the sea). Without it the world is flat.
- `Flight->StartDrop(Location, Heading)` starts the opening fall. `PlaceAt` puts him somewhere at rest. Don't use `SetActorLocation`: the flight keeps its own position.
- `Flight->RebaseWorld(OldToNew)` when the origin moves. It moves the pawn too. Pass rotation and translation; scale is ignored.
- Input: `AddLook` in degrees, `SetMove`, `SetRise` (also the jump), `SetBoost`, `SetBrake`, `PressParachute`.
- Attach the character to the pawn's `Body`, standing along Z, facing X, its middle at the origin. `Body` already heads, climbs, banks and lies flat, so animations stay upright and add only the pose. `GetState()` has what they need.
- With a planet set, he waits in the air wherever no ground has loaded below, and `GetState().bWaiting` says so. In flight he only stops sinking. Turn it off with `bWaitForGround`, for a scene that isn't on the globe.
- Sounds and effects: `OnFlightEvent`, `OnShock`, `OnSmash`.

## What the world has to provide

- Solid things block the Pawn channel. Loose things simulate physics, with real masses.
- Water has a physical material whose name contains `Water`, or the component tag `Water`.
- `ZoomiesBreakable=40` as a component tag lets him burst through for 40 kilojoules. A building needs a component of its own, because he passes through the whole component for half a second.
- Ramming and bursting through send point damage in kilojoules. Booms and hero landings send radial damage once per actor, in kilopascals of pressure where it stands.

## Not proven yet

- It compiles on Unreal 5.9, but nobody has flown it yet.
- The flight model has walked, sprinted, landed and dived on lumpy triangle ground with Unreal's own collision code, outside the engine. The real map, real buildings, and the cost of booms and slipstream in a full street are untested.
- He is moved by this model, not simulated as a Chaos body. Other things are Chaos bodies, and he trades momentum with them. A thing thrown at him does not push him.
