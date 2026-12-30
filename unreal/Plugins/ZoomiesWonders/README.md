# The seven wonders in Unreal

Each wonder is a level of its own: `/ZoomiesWonders/Maps/Giza`, `Pharos`, `Olympia`, `Mausoleum`, `Babylon`, `Rhodes`, `Artemis`.
Portals and the quest come later. Until then, open a level and press Play to fly a plain camera through it.

**Status:** the files were loaded again in the browser game's own light and in Blender, and compared with the game. The placing is tested
(`python Tests/places_test.py`), and the shaders compile outside Unreal. Nothing here has run in Unreal yet.

## How the levels are made

1. Unzip `<wonder>.zip` and `stone.zip` from `/mnt/project-files/unreal/wonders/` into `Art/` here. They are too large for Git.
2. Open the project. `Content/Python/zoomieswonders_setup.py` imports what it finds in `Art/` and builds the levels. It takes a while.

A wonder is one `AZoomiesWonder` with an instanced mesh for every shape: some 400 to 800 shapes in 45,000 to 110,000 places.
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

- Painted shapes too dark or pale: `CornerGamma` in `M_Wonder` (2.2 now; 1.0 if the importer keeps the colours linear).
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
