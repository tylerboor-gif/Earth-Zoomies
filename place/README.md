# Real places for the Unreal game

The logic that turns public maps into homes and streets lives once, in `src/`. The browser game runs it in workers. The Unreal game runs the same code inside itself, in JavaScriptCore, which macOS and iOS bring along. Nothing here needs a server of ours, and any address works.

| File | What it does |
| --- | --- |
| `record.js` | Takes down the strokes of `composeTile` (`src/city/tile.js`), building by building. |
| `openings.js` | Where windows, doors and vents sit. The same rules as in `src/city/homes-shaders.js` and `facade-shaders.js`, which work them out for each pixel. |
| `skin.js` | Makes solid geometry from both, in three levels: bare, flat windows, everything. `SLOTS` names the materials. |
| `builder.js` | Loads maps and heights, and answers `tile`, `middle` (blocks) and `near` (single buildings). |
| `pack.js` | The binary form, read by `PlaceFile.h`. |
| `shims.js` | The few browser features the workers use, on top of `PlaceHost.cpp`. |
| `build.sh` | Bundles all of it into `unreal/Plugins/ZoomiesWorld`. Run it after changes in `src/` or here. The pictures in `Art/` are made here too and stay out of Git. |

Lengths are metres east, north and up from the middle of a tile, heights are above the sea. Triangles run counter-clockwise from outside.

## Test without Unreal

`test/run.sh` compiles `PlaceHost.cpp` with WebKit's engine for Linux (`apt install libjavascriptcoregtk-6.0-dev libcurl4-openssl-dev libwebp-dev libjpeg-dev libpng-dev`), builds a real street tile and checks the file. The Unreal classes themselves have never been compiled.
