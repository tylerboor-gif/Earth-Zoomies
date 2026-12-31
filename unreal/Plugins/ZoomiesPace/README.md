# ZoomiesPace

Keeps the game smooth on the computer it runs on, and tells the log what was slow. Made for an M2 Pro with 16 GB.

- `PaceLooks` holds five looks, from "rich" to "lightest". An M2 Pro begins with "normal". The order says what goes first: what nobody misses in a small picture. `Core/Pace.h` decides when to change, in plain C++.
- Down: after about four slow seconds (under 43 frames a second), at once. Trees and the kind of shadows wait for the next drop, because Unreal rebuilds everything for them. Never for a slow game thread: drawing less doesn't help it.
- Up: only between drops, after a minute with much to spare, and not back to a look that was too slow since the game started. Nothing richer than "normal" is tried by itself yet.
- The next flight begins at most one look lower than the last one did, and `GameUserSettings.ini` remembers only that. Flights in which Unreal compiled shaders, textures or models don't count: they are slow on any computer. Raise `Version` in `ZoomiesPace.cpp` after changing the looks.
- In between, the sharpness follows the graphics chip's load frame by frame (Unreal's dynamic resolution). It aims at 50 frames a second and stops at 60: number 5 aimed at 60, held them on Ty's Mac, and gave up half of the picture's width for it, so that the flyer was made of blocks. A look gives its limits in millions of pixels, not as a share of the window.
- Smoothing (TSR) took 3 ms of 16 there, and that grows with the window. So it works on 2 million pixels at most in "normal", and a bigger window is stretched to its size at the very end.
- Each look also says how much the sky may do, through ZoomiesSky's console variable `zoomies.Sky` (0 to 3). Agreed limits on an M2 Pro: 3.5 ms in "rich", 2 in "normal", 1 in "lighter" and "light".
- The player can choose (`SetWish`, remembered): automatic; smooth, which is the look "light"; balanced, "normal"; or sharp, "rich", as sharp as it can be. Only "automatic" changes by itself.
- On Earth: ordinary shadow maps and no Lumen. Homes and ground are made while flying, without Nanite, distance fields or Lumen cards, so Lumen finds nothing there but what is on screen, and virtual shadow maps are slow with them. In the wonders both are on, and on trips to a claimed piece of land that a part has called finished (`AddFinished`), because everything there was made in advance. The switch happens in the light of the gate, or when a trip begins.
- Memory is cleared at a departure, behind menus and when nobody moves, and otherwise only every five minutes. Each time stops everything for a tenth of a second.
- The sun's shadows reach 5 km from high up and under 1 km in the street, where they are sharper for it.

## What the log says

All of it ends up in `send-this.txt`, and none of it says where the player was.

- `Smoothness`: every ten seconds of flying. Which part had the most work: the game's thread, Unreal's drawing thread, the Metal thread or the graphics chip.
- `Freeze`: each frame over 50 ms and the named work in it. Any plugin can name its work with `FZoomiesWork` from ZoomiesCore.
- `Settings`: every change of look.
- `Compared`: only when asked (`Measure`, a button in the settings). A dozen settings take turns behind the menu for a second each, and at the end Unreal lists what the graphics chip did in one frame (`ProfileGPU`, lines of LogRHI), compute work included: in flight a Mac gives that no name ("Unaccounted").
- `Saved/Profiling/Flights/flight-N.csv`: Unreal's own record of up to four flights, 40 s each. `start.sh` sums them up. The files themselves know the player's login name: never ask for them, and never print more than their columns.

## Tests

`Tests/run.sh`: when the looks change, without Unreal.
