# ZoomiesPace

Keeps the game smooth on the computer it runs on, and tells the log what was slow. Made for an M2 Pro with 16 GB.

- `PaceLooks` holds five looks, from "rich" to "lightest". An M2 Pro begins with "normal". The order says what goes first: what nobody misses in a small picture. `Core/Pace.h` decides when to change, in plain C++.
- Down: after about four slow seconds (under 50 frames a second), at once. Trees and the kind of shadows wait for the next drop, because Unreal rebuilds everything for them. Never for a slow game thread: drawing less doesn't help it.
- Up: only between drops, after a minute with much to spare, and not back to a look that was too slow since the game started. Nothing richer than "normal" is tried by itself yet.
- The next flight begins at most one look lower than the last one did, and `GameUserSettings.ini` remembers only that. Flights in which Unreal compiled shaders, textures or models don't count: they are slow on any computer. Raise `Version` in `ZoomiesPace.cpp` after changing the looks.
- In between, the sharpness follows the graphics chip's load frame by frame (Unreal's dynamic resolution, 60 frames a second).
- On Earth: ordinary shadow maps and no Lumen. Homes and ground are made while flying, without Nanite, distance fields or Lumen cards, so Lumen finds nothing there but what is on screen, and virtual shadow maps are slow with them. In the wonders both are on. The switch happens in the light of the gate.
- The sun's shadows reach 5 km from high up and under 1 km in the street, where they are sharper for it.

## What the log says

All of it ends up in `send-this.txt`, and none of it says where the player was.

- `Smoothness`: every ten seconds of flying. Which part had the most work: the game's thread, Unreal's drawing thread, the Metal thread or the graphics chip.
- `Freeze`: each frame over 50 ms and the named work in it. Any plugin can name its work with `FZoomiesWork` from ZoomiesCore.
- `Settings`: every change of look.
- `Compared`: behind the menu, once in each start, a few settings take turns for a second, so that the log says what they cost on this Mac. Off (`bComparisons`) until the game has flown on one.
- `Saved/Profiling/Flights/flight-N.csv`: Unreal's own record of up to four flights, 40 s each, beginning with the second. `start.sh` sums them up. The files themselves know the player's login name: never ask for them, and never print more than their columns.

## Tests

`Tests/run.sh`: when the looks change, without Unreal.
