# ZoomiesPace

Keeps the game smooth on the computer it runs on, and tells the log what was slow. Made for an M2 Pro with 16 GB.

- `PaceLooks` holds five looks, from "rich" to "lightest". An M2 Pro begins with "normal", and over finished land with "lighter". The order says what goes first: what nobody misses in a small picture. `Core/Pace.h` decides when to change, in plain C++.
- Down: after about four slow seconds (under 43 frames a second), or two that are awful (under 31), at once. While Unreal still compiles something, only the graphics chip's word counts, because the computer's own threads are busy with that. Trees and the kind of shadows wait for the next drop, because Unreal rebuilds everything for them. Never for a slow game thread: drawing less doesn't help it.
- Up: only between drops, after a minute with much to spare, and not back to a look that was too slow since the game started. Nothing richer than "normal" is tried by itself yet.
- The next flight begins at most one look lower than the last one did, and `GameUserSettings.ini` remembers only that, once for ordinary and once for finished land, which costs twice as much. Flights in which Unreal compiled shaders, textures or models don't count, unless it was the graphics chip that was too slow. Raise `Version` in `ZoomiesPace.cpp` after changing the looks.
- In between, the sharpness follows the graphics chip's load frame by frame (Unreal's dynamic resolution). It aims at 50 frames a second and stops at 60: number 5 aimed at 60, held them on Ty's Mac, and gave up half of the picture's width for it, so that the flyer was made of blocks. A look gives its limits in millions of pixels, not as a share of the window.
- Smoothing (TSR) took 3 ms of 16 there, and that grows with the window. So it works on 2 million pixels at most in "normal", and a bigger window is stretched to its size at the very end.
- Each look also says how much the sky may do, through ZoomiesSky's console variable `zoomies.Sky` (0 to 3). Agreed limits on an M2 Pro: 3.5 ms in "rich", 2 in "normal", 1 in "lighter" and "light".
- The player can choose (`SetWish`, remembered): automatic; smooth, which is the look "light"; balanced, "normal"; or sharp, "rich", as sharp as it can be. Only "automatic" changes by itself.
- On Earth: ordinary shadow maps and no Lumen. Homes and ground are made while flying, without Nanite, distance fields or Lumen cards, so Lumen finds nothing there but what is on screen, and virtual shadow maps are slow with them. In the wonders both are on, and on trips to a claimed piece of land that a part has called finished (`AddFinished`), because everything there was made in advance. The lighter looks let Nanite's triangles be 1.5 to 3 pixels long there. The switch happens in the light of the gate, or when a trip begins.
- Memory is cleared at a departure, behind menus and when nobody moves, and otherwise only every five minutes. Each time stops everything for a tenth of a second.
- The sun's shadows reach 5 km from high up and under 1 km in the street, where they are sharper for it.

## What is made behind the welcome screen

Before a graphics chip can use a shader it needs a recipe for it, which Unreal calls a pipeline, and Metal takes 20 to 100 ms for each. Unreal can make them ahead, but that part is left out when a game is played from the editor, as ours is. And nothing of the world is drawn behind the welcome screen. So in number 8 the first trip and fall stood still for them about 200 times.

`PacePipelines` makes them while the welcome screen is open, on up to six threads of its own, through the same functions as Unreal's renderer. It also tells Metal to use all cores for them (`shouldMaximizeConcurrentCompilation`), which Unreal doesn't:

- Unreal's own compute shaders: those that this computer has used before (`Saved/Pipelines/shaders.txt`, written during and after each flight), then those in `Resources/shaders.txt`. That list comes from flights in the cloud, drawn with Vulkan. A name that means nothing on a Mac is left out. Before the first flight on a computer also up to 12 other variants of each, without anyone waiting for them, and only as long as 3 GB of memory are free.
- **What was really drawn with before.** `PaceRecord` switches on Unreal's own record of pipelines, which the editor's program has but never starts, and turns it into names that mean the same on every computer: the shader, its variant, the kind of mesh, the material, and the state it is drawn in. It writes them after 45 seconds of each flight, then every minute, and when the game ends, to `Saved/Pipelines/used-<way to draw>.txt`. The next start makes exactly those first. `Resources/used.txt` is such a list from flights in the cloud, for the first start on a computer. Once a computer has a list of its own, nobody waits for that one any more. After an update of the game some shaders are still in the making when he leaves: those are looked for again once a second, also on the way and in flight. This is the only way to have what Unreal prepares for nobody: finished models (Nanite) as they are drawn without a material of their own, lamps, clouds, the light on finished land.
- Our materials that were never drawn on this computer, in every way in which Unreal might draw them. Before the first flight here he waits for them, later nobody does: all `M_*` of the folders in `Everywhere` (`ZoomiesPace.cpp`), and first those of the test area. A new plugin with materials belongs in that list.
- All that stands in the world already, seen or not: the flyer, the stars, the globe. Each says itself how it is drawn.
- Both once with the settings for finished land and once for ordinary land. After each, twelve frames of the world are really drawn there, hidden by the welcome screen: what was forgotten makes those wait, and not the fall. The memory of these pictures is given back afterwards.

What Unreal prepares is not always what it draws with. Two differences made most of this useless at first, and both are put right in `PacePipelines.cpp`:

- **Baked light.** `/Engine/Maps/Entry`, the empty map we run in, comes with some. So everything lit is drawn with the shaders for a volumetric light map, and Unreal prepares those without (`SetBakedLight`).
- **Corners.** In the editor's program the layout of a mesh has more parts than Unreal assumes, and it leaves out the bytes between corners. Metal makes another pipeline for each difference (`CornersOf`, `SetDistances`). Meshes made in flight have two full coordinates and colours (`CornersLike`): who makes others adds them there.

**To count what is missing**, fly in the cloud with the world drawn all the time. The robot player switches the drawing off between two pictures, and then a flight proves nothing.

Should the game stop in the middle of this, the next start leaves the spare variants out, and the one after that everything (`Saved/Pipelines/unfinished.txt`).

When he leaves earlier, the rest is made on the way, and the trip waits for it in space (`IsPreparing`), 20 seconds at most. `-NoPipelines` leaves all of it out.

To make `Resources/shaders.txt` and `Resources/used.txt` again after a new version of Unreal: fly in the cloud with the world drawn all the time, collect `Saved/Pipelines/shaders.txt` and `used-*.txt` of several places, and put them after each other, without doubles (`awk '!seen[$0]++'`). A material or shader that no longer exists does no harm, and one that has changed is found again by its name.

## What the log says

All of it ends up in `send-this.txt`, and none of it says where the player was.

- `Smoothness`: every ten seconds of flying. Which part had the most work: the game's thread, Unreal's drawing thread, the Metal thread or the graphics chip.
- `Smoothness: ... pipelines were made ahead`: once, how many, how long it took, and the game's memory before and after. `Smoothness on the way here`: each trip's stops.
- `Pipelines: of ... that the game had drawn with before`: what became of every entry of the two lists. Those that "wait for a shader" are named; if one stays there at every start, its first picture will stop the game for a moment. Many that "mean nothing on this computer" on a Mac: make `Resources/used.txt` from a list of that Mac.
- `Pipelines: the last shaders are there`: only if some of the list had to wait for a shader, once the last of them was made.
- `Pipelines: ... are written down for the next start`: how long the computer's own list is by now.
- `Freeze`: each frame over 50 ms and the named work in it, in flight and on a trip. "New pipelines" counts all that Unreal asked for, "slow" those that took over 20 ms. The log names those as well (LogPSOHitching). Any plugin can name its work with `FZoomiesWork` from ZoomiesCore.
- `Settings`: every change of look.
- `Compared`: only when asked (`Measure`, a button in the settings). A dozen settings take turns behind the menu for a second each, and at the end Unreal lists what the graphics chip did in one frame (`ProfileGPU`, lines of LogRHI), compute work included: in flight a Mac gives that no name ("Unaccounted").
- `Saved/Profiling/Flights/flight-N.csv`: Unreal's own record of up to four flights, 40 s each. `start.sh` sums them up. The files themselves know the player's login name: never ask for them, and never print more than their columns.

## Tests

`Tests/run.sh`: when the looks change, without Unreal.
