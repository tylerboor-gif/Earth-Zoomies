# Earth Zoomies in Unreal

The rebuild of the game in Unreal Engine **5.9**. The browser game in the folders above stays as it is.

Status, 2026-12-31: number 5 (48ee496) is the first that opened and flew on a Mac. Number 6 is in the making here. Its C++ compiles against Unreal 5.9.0 on Linux.

## Layout

| Folder | What it is |
| --- | --- |
| `Source/EarthZoomies` | The game itself: puts the Earth in the world, the opening drop, the menus. It joins the plugins together and is the only code that knows Cesium. |
| `Plugins/ZoomiesCore` | What every other plugin may use: where things are on Earth, the moving origin, the controls, the setup scripts. Uses neither Cesium nor any other plugin. |
| `Plugins/ZoomiesFlight` | How the flyer moves, lands and hits things, and the camera behind him. |
| `Plugins/ZoomiesFlyer` | The character: body, clothes, hair and moves. Its `Art/` folder is not in Git. |
| `Plugins/ZoomiesLaser` | Laser eyes and everything that breaks. |
| `Plugins/ZoomiesMusic` | The lofi jazz soundtrack. |
| `Plugins/ZoomiesSky` | Sun, shade, clouds with their shadows, haze, exposure and the finish of the picture. |
| `Plugins/ZoomiesQuest` | Quests for the wonders. The first: steal the flame of Zeus from the Hanging Gardens. |
| `Plugins/ZoomiesSound` | Wind, booms, splashes, steps: the sounds of flying, made as they play. The laser brings its own. |
| `Plugins/ZoomiesWonders` | The seven ancient wonders and the gates to them. Its `Art/` folder is not in Git: it comes in one pack for each wonder. |
| `Plugins/ZoomiesPace` | Settings for the player's computer, stepping down when it gets slow, and what the log says about speed. |
| `Plugins/ZoomiesTerrain` | The real shape and photos of the whole Earth without a key, from free pictures. |
| `Plugins/ZoomiesWorld` | Real homes and streets, built by the scripts in `../place`. Run `../place/build.sh` first. Needs `ZoomiesBreak` from the laser plugin. |
| `Plugins/Zoomies…` | One per part of the game, each worked on separately. |
| `Plugins/CesiumForUnreal` | Not in Git. Run `./get-cesium.sh`. It fetches Cesium's own release and leaves it for Unreal to compile, because Cesium has no ready-made build for 5.9 yet. |
| `cesium-changes` | The files of Cesium that we changed; `get-cesium.sh` puts them over its own. One so far: the tiles are worked on by threads of their own, because Unreal let them wait behind the homes for up to 20 seconds. |
| `first-flight` | The download for a Mac. `package.sh` puts it together; the player runs `start.sh`, which checks the Mac, builds, makes the assets without opening the editor (`zoomies_make_all.py`) and starts the game. Without the wonders. |

## Rules

- **World:** centimetres, X east, Y south, Z up at the origin. Files and plain C++ use metres east, north, up. Convert once, at the edge.
- **Heights:** "altitude" is above sea level, "height" is above the ellipsoid. `UZoomiesEarth` converts.
- **Origin:** only `UZoomiesEarth` moves it. Listen to `OnOriginMoved`, and turn velocities as well as positions. Away from the origin, up is `UpAt(position)`, not +Z.
- **Ground:** Cesium's ground has no simple collision. Trace with complex collision on the Pawn channel.
- **Controls:** ask `UZoomiesInput` for an action by name (`ZoomiesActions`). Don't bind keys. A new one is a line in the table of `ZoomiesInput.cpp`, and the controls screen shows it by itself.
- **Settings:** ask `UZoomiesSettings` (`IsOn`, `GetValue`, `GetChoice`, `OnChanged`). A new one is a line in the table of `ZoomiesSettings.cpp`, and the settings screen shows it by itself. Don't store settings of your own.
- **What the game is doing:** `UZoomiesStage`. Welcome screen, travelling, first fall or free; places to go to (`AddSpot`, `Go`); `Hold` and `LetGo` for a part that has to load before he arrives; `Claim` for a piece of the Earth that one part builds alone (see below); `Say` for a line to the player.
- **Assets:** made by `Plugins/<Name>/Content/Python/<name>_setup.py`, with a number `VERSION` and a function `run()`. See `zoomies_runner.py`.
- **Materials with custom HLSL:** write `1.0f`, never `1.0`. Doubles stop Mac shaders from compiling.
- **Unreal's own plugins:** all off, except the ones that `EarthZoomies.uproject` or a plugin of ours names. Unreal turns on about a hundred by itself, among them a server for AI tools, and each costs memory and time at the start.
- **Git:** this repository is public. No keys, no Epic or Fab files, nothing over 5 MB.

## Finely built land

`Plugins/ZoomiesShowcase` shows land that `../tools/showcase` has made ready: one piece is a square of 1,024 m. Any number of pieces can lie side by side.

- **Files**, not in Git: `Content/Place/p_<east>_<north>/` has `layout.bin`, `Homes.zsm`, `Ground.zsm` and two pictures of the ground, 20 to 46 MB as a zip. `Content/Place/Shared/` has the trees, cars and small things that stand in every piece, 50 MB. `p_0_0` is Chilesburg. A piece knows nothing of its neighbours, so a new one changes no other.
- **Setup**: `ZoomiesShowcase_setup.py` makes each piece's models in `Content/Models/<piece>/`, nearest to `p_0_0` first, and writes `whole.txt` there when all are made. The game only shows such a piece. Models whose bytes haven't changed are kept. On a Mac the pieces that take too long before a flight are made after it (`start.sh`, `ZOOMIES_MINUTES`). `MAKER` one higher makes the models again, `LOOK` only the materials.
- **Claims**: each piece claims its square when play begins, so homes and streets never build there. `SetStanding` says when its models are there; only then is the globe's ground cut away. A claim's `Edge` holds the heights of what one stands on along the border, street, slab or lawn. Ordinary land bends to a smoothed copy of them, and over its last ten metres to the exact ones; its streets sink there from their usual height to two centimetres above the ground (`place/edge.js`).
- **Memory**: a piece that is only seen takes a quarter of a gigabyte, nine take the whole game from 7.8 to 9.8 GB. Houses, trees and cars are solid, and the lawn map is in memory, only in pieces within 250 m of the player, of where he is in five seconds, or of where his laser points (`Touch` in `ShowcaseSubsystem.cpp`, `SetClose` in `ShowcaseArea.cpp`); that costs another quarter. The ground is always solid. Undergrowth, mulch, reeds and what sits on roofs are never solid, and large groups of copies come in parts of 100, so that none takes long to become solid. Houses keep their corners in memory: Unreal works out their solid shape from them when he comes near, reads on without a word when they are gone, and keeps the wrong shape in its cache (`ddc/Buckets/LegacyChaosGeometryData`).
- **How many**: all of them, always. Ordinary homes on the same land take more memory than a piece that is only seen: with eight of nine pieces given back in flight, 1 GB less was free than before. So `MayCome` only lets the next piece wait up to 20 seconds while memory is short. `zoomies.TestAreaPieces` is the upper limit, 9; set lower before a trip begins, ordinary homes fill the rest (`Own`, `UZoomiesStage::Reclaim`). Each piece notes in the log how long it took and what is free.

## Test without Unreal

```sh
cd Plugins/ZoomiesCore/Tests
g++ -std=c++20 -I ../Source/ZoomiesCore/Public geo_test.cpp -o /tmp/geo_test && /tmp/geo_test ../Content/Data/egm96-degree.bin
```

After compiling on Linux, `Tools/link_check.py <engine folder> .` finds modules missing from a `Build.cs` and names that aren't exported, which only show when linking. It always lists `ZoomiesPlace::FHost::Send`, because homes and streets need the script engine that macOS brings.

## What happens on Play

The map is empty. `AZoomiesGameMode` makes the player (`AZoomiesPlayer`: screens, who has the mouse; its `UZoomiesTrip` takes the flyer from place to place), the flyer (`AZoomiesFlyer`: controls, joins ZoomiesFlight to the Earth) and the globe (`AZoomiesGlobe`: ground, sun, sky). With the player's Google key the ground is Google's 3D world; without it, aerial photos on the real hills of `ZoomiesTerrain`, or on a smooth globe if that can't start. Where `ZoomiesWorld` has laid a street, the globe cuts its own ground away. The key is kept in `~/Library/Application Support/Earth Zoomies/google-maps-key`, the file the browser game's Mac app uses.
