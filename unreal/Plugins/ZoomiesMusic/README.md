# Zoomies Music

Eleven recordings of soft lofi jazz that play by themselves for as long as the game runs.

**Status:** the order of the tracks, the crossfades and the stepping back (`Source/ZoomiesMusic/Core`) are tested by `Tests/run.sh`. The Unreal code and the setup script have never been run in Unreal; they were only checked against hand-written stand-ins.

## Use

Nothing has to be placed. From C++, with `ZoomiesMusic` in the module's dependencies and `#include "ZoomiesMusic.h"`:

```cpp
if (UZoomiesMusic* Music = UZoomiesMusic::Get(this))
{
	Music->Duck(Strength);     // a boom, a crash, a hard landing: 0 to 1
	Music->SetSubmerged(true); // under water; may be called every frame
}
```

- `SetSwitchedOn` and `SetVolume` (0 to 1) are for the menu. Both are remembered in `GameUserSettings.ini`.
- In Blueprints all of it is on the node **Get ZoomiesMusic**.
- Sounds are loaded by path. A packaged game needs `+DirectoriesToAlwaysCook=(Path="/ZoomiesMusic")` in `DefaultGame.ini`.
- When the app loses focus, Unreal itself turns all sound off (`UnfocusedVolumeMultiplier` in `[Audio]`).

## How it plays

`Cardboard Box Adventure` opens every game. The others follow in chance order, each once a round and never one twice in a row, with 4 seconds of crossfade. It belongs to the game instance, so it plays on through a pause and a change of level. A missing track is skipped. If all are missing, the game goes on with one line in the log.

## The recordings

`Resources/Music` holds MP3s of about 180 kbps. The setup script `Content/Python/zoomiesmusic_setup.py` turns them into Unreal's own sounds in `Content/Music`, once per computer. Those take about 290 MB there and are not in Git.

To add one: put `TheTitle.mp3` there, at -20 LUFS, add `The Title` to `Core/Tracks.h` and to the credits below, and raise `VERSION` in the setup script.

## Credits

The recordings are soft lofi hip hop with jazz chords by Purrple Cat (https://purrplecat.com), under the Creative Commons Attribution 4.0 International license (https://creativecommons.org/licenses/by/4.0/), which allows sharing the files themselves as long as the artist is credited.

- From "Cat Nap" (https://archive.org/details/purrplecat-cat-nap): Cardboard Box Adventure, Wispy Whiskers, Ball of Yarn, Purr Box, Cat Nip Daze, The Red Dot, Bird Watching, Treat Time
- From "A Good Book" (https://archive.org/details/purrplecat-a-good-book): Tiny Ballerina
- From "City Nights" (https://archive.org/details/purrplecat-city-nights): Dancing Shadows, Wish You Were Here

Checked 2026-12-29: each source page states the license. The albums were put there from the artist's own address, and https://purrplecat.itch.io offers all of the artist's albums under the same license.

Changes: silence and some quiet openings and endings removed, rumble under 35 Hz removed, every track set to -20 LUFS, saved as MP3 of about 180 kbps.

**The game must show the credit on the screen**, because players never see this file: put `UZoomiesMusic::GetCredit()` in the corner line with the map credits (`AZoomiesPlayer::Credits`), or in the pause menu. It names the track that plays now.
