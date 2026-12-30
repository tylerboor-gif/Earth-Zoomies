# The seven wonders in Unreal

On Earth, two gates stand where each wonder was: a large one high in the sky and a small one near the ground, joined by a shaft of light.
Fly through either and you are in the wonder. A gate inside it leads back, and so does flying off its edge.

**Status:** everything compiles against Unreal 5.9, and the setup script and materials were checked against its source. Nothing here has run in Unreal yet.
Tested outside it: `python Tests/places_test.py`, `Tests/gate_test.cpp`, and the shaders with glslang.

## The packs

A wonder's files are too large for Git. `/mnt/project-files/unreal/wonders/packs/Wonder-<Name>.zip` holds one wonder and the scanned stone it uses.
Unzip it into `Art/` here. `Content/Python/zoomieswonders_setup.py` then makes the assets, and skips wonders that it has made before.
`add_packs.sh <Downloads> <Art>` does the unzipping on a Mac, for new packs only.
A wonder without files has no gates and no button in the menu. `python tools/unreal/make_packs.py <Art> <output>` makes the packs.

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

## Look at these first, once it runs

- Too bright or dark inside: the picture settings at the end of `AZoomiesWonder::AddAir`. The suns have about 10 lux, not 100,000.
- A stop on the way to the gate: loading and solid shapes. `Budget` and `Handful` in `ZoomiesWonder.cpp`.
- Bumps that look like dents: `flip_green_channel` in the setup script.
- Leaves that thin out far away: their pictures' alpha coverage.
- Birds, smoke, embers, petals and spray of the browser game aren't here yet. They are listed under `effects` in `Art/<wonder>/<wonder>.json`.

## Making the files again

Needs the dev server (`npx vite --port 3999`), Playwright, and the finest statues, made by `tools/wonders/build_*.py` with `DETAIL=12`.

```sh
python tools/unreal/fetch_scans.py <downloads> <finer>/stone 4k
node tools/unreal/export_wonder.mjs giza <export> <finer>
node tools/unreal/check_wonder.mjs giza <export> <pictures>/g 'far|-300,60,400|0,50,0|45'
python tools/unreal/pack_wonder.py <export> unreal/Plugins/ZoomiesWonders/Art giza
```
