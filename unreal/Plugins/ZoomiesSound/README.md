# Zoomies Sound

What flying sounds like: wind that grows with speed, sonic booms, landings, crashes, splashes, the muffled quiet under water, the parachute, footsteps and the scream of the opening fall. The laser and breaking buildings have their own sounds in `ZoomiesLaser`.

**Status:** the sounds, the mixing and the rules for when they play (`Source/ZoomiesSound/Core`) are tested by `Tests/run.sh`. The Unreal code compiles on 5.9 for Linux, joined to the game as below. It has not run in Unreal, and nobody has judged by ear how it sounds.

## Use

Put a `UZoomiesFlightSound` on the pawn that has the `UZoomiesFlightComponent`. It finds the flight by itself, follows it and hears its events. In the game that is five changes:

- `EarthZoomies.uproject`, plugins: `{ "Name": "ZoomiesSound", "Enabled": true },`
- `EarthZoomies.Build.cs`, private dependencies: `"ZoomiesSound"`
- `ZoomiesFlyer.h`: `class UZoomiesFlightSound;`
- `ZoomiesFlyer.h`, beside the laser: `UPROPERTY(VisibleAnywhere, Category = "Zoomies") TObjectPtr<UZoomiesFlightSound> Sound;`
- `ZoomiesFlyer.cpp`: `#include "ZoomiesFlightSound.h"`, and in the constructor:

```cpp
Sound = CreateDefaultSubobject<UZoomiesFlightSound>(TEXT("Sound"));
Sound->SetupAttachment(Capsule);
```

`SetVolume` (0 to 1, starts at 0.5) is for the menu and is remembered in `GameUserSettings.ini`. There is nothing to import, set up or cook: the sounds are made in code when the game starts, in the background.

## How it works

- `Noises` makes each sound once. `Desk` mixes them live on the sound thread, with a limiter so that nothing clips. `Director` turns what the flight does into both.
- **Pause:** it fades out in a moment when the game is paused or when the flight component's tick is off, which is how the menu holds the game. Sounds that were playing go on afterwards.
- **Sonic boom:** the wind drops away for a heartbeat, then the crack lands, then the ground gives it back after the time sound takes there and back. Past Mach 1 the wind turns low and close, because he leaves his own noise behind. In thin air everything fades.
- **Repeats:** events that can come many times a second, such as scraping along a wall, are held to a few sounds.
- **Footsteps** keep the pace of the runner's moves in `ZoomiesFlyer` (`StepTime`). They follow the speed, not the feet, so they can be out of step with the picture.
- An unknown kind of move sounds like swimming at the surface, which the flight plugin is adding.

## Test

`Tests/run.sh` needs only a C++20 compiler. `Tests/run.sh some/folder` also writes a whole flight to `flight.wav`, to listen to. `SANITIZE=1` looks for memory errors.

## Credits

The screams in `Resources/Sounds` are takes four to six of the original Wilhelm scream session, uploaded by craigsmith (https://freesound.org/people/craigsmith/sounds/675810/) under Creative Commons Zero 1.0. Everything else is made in code.
