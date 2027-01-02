# The seven wonders in Unreal

On Earth, two gates stand where each wonder was: a large one high in the sky and a small one near the ground, joined by a shaft of light.
Fly through either and you are in the wonder. A gate inside it leads back, and so does flying off its edge.

**Status:** all seven run in Unreal since 2027-01-02: made, entered, seen from outside and inside in real pictures, and left again. The quest plays in Babylon. Not yet flown on a Mac.
Tested outside it: `python Tests/places_test.py`, `Tests/gate_test.cpp`, and the shaders with glslang.

## The packs

A wonder's files are too large for Git. `/mnt/project-files/unreal/wonders/packs-2/` has them: `Babylon.tar.xz` alone, `Rest.tar.xz` with the other six.
Unpack them into `Art/` here. `Content/Python/zoomieswonders_setup.py` then makes the assets, and skips wonders that it has made before.
`package.sh` puts them into the download. `add_packs.sh <Downloads> <Art>` is for the older zips, one wonder each, on a Mac.
A wonder without files has no gates and no button in the menu. `python tools/unreal/make_packs.py <Art> <out.tar.xz> <wonder…>` makes the packs: smaller pictures, rounded numbers, and statues without the triangles nobody can see.

## Making the assets

- `UZoomiesWonderMaker` reads the shapes straight from glTF and builds them on every core at once. Interchange only brings the pictures: with shapes it took six times as long and built leaves twice.
- It waits for the distance fields, which Lumen needs. Unreal forgets those of a mesh that is put away, and then makes them while he flies.
- Shapes that share triangles by the hundred thousand are the slow ones. Thin them in `make_packs.py`, not here.
- `Content/<Wonder>/made.sum` says what a wonder was made from. Raise `BUILD` in the setup script when materials change; then all are made again.

## How it works

- `UZoomiesPortals` (one per world) stands the gates near the player, loads a wonder within 12 km and tells the game when he goes through. The game moves him and hides the Earth.
- `UZoomiesWonderBook` is the asset that says what stands where. `AZoomiesWonder` builds the wonder from it, 3 ms a frame: 200 to 800 shapes in 45,000 to 110,000 places.
- The wonder stands 100 km below the origin in the same world, so no level is loaded and the music and menu go on. Up is +Z in it, and the origin must not move meanwhile.
- `Private/WonderList.h` has the places, sizes and colours of all gates, the same as in the browser game.

Shapes have the finest detail the sculpting code can make, for Nanite. There are no plainer ones for far away.

## Names

`SM_<Wonder>_<Group>_<Material>` for shapes, `M_<Wonder>_<Name>` in the files and `MI_…` in Unreal for materials, `T_<Wonder>_<Name>_<BC|N|R|E>` for pictures.
Scanned stone shared by all wonders is in `Stone/`. The scans are from Poly Haven (CC0); marble and granite are drawn by formula.

## What the shapes carry

- UV 0: the picture, already in repeats. Stone lies on it by its real size.
- UV 1: openness to the light, and on bronze the share of verdigris.
- Vertex colour: paint, or the whole colour of ground and bronze.
- Custom data 0 to 2 of each place: its tint.

## Look at these first

- Pictures of one place that differ in colour: the sky's light takes some 200 frames to settle and starts from the wonder before. `r.SkyLight.RealTimeReflectionCapture.TimeSlice 0` settles it at once.
- Too bright or dark inside: `AZoomiesWonder::AddAir`. Light has the units of ZoomiesSky: the sun 111,000 lux, the night 9,000.
- A stop on the way to the gate: loading and solid shapes. `Budget` and `Handful` in `ZoomiesWonder.cpp`.
- Bumps that look like dents: `flip_green_channel` in the setup script.
- Trees that stand bare far away: `FULL` in the setup script. Unreal's own cure, alpha coverage of the pictures, took the crowns off palms.
- Birds, smoke, embers, petals and spray of the browser game aren't here yet. They are listed under `effects` in `Art/<wonder>/<wonder>.json`.

## Making the files again

Needs the dev server (`npx vite --port 3999`), Playwright, and the finest statues, made by `tools/wonders/build_*.py` with `DETAIL=12`.

```sh
python tools/unreal/fetch_scans.py <downloads> <finer>/stone 4k
node tools/unreal/export_wonder.mjs giza <export> <finer>
node tools/unreal/check_wonder.mjs giza <export> <pictures>/g 'far|-300,60,400|0,50,0|45'
python tools/unreal/pack_wonder.py <export> unreal/Plugins/ZoomiesWonders/Art giza
```
