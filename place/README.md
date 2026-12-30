# Real places for the Unreal game

The logic that turns public maps into homes and streets lives once, in `src/`. The browser game runs it in workers. The Unreal game runs the same code inside itself, in JavaScriptCore, which macOS and iOS bring along. Nothing here needs a server of ours, and any address works.

| File | What it does |
| --- | --- |
| `record.js` | Takes down the strokes of `composeTile` (`src/city/tile.js`), building by building. |
| `openings.js` | Where windows, doors and vents sit. The same rules as in `src/city/homes-shaders.js` and `facade-shaders.js`, which work them out for each pixel. |
| `skin.js` | Makes solid geometry from both, in three levels: bare, flat windows, everything. `SLOTS` names the materials. |
| `builder.js` | Loads maps and heights, and answers `tile`, `middle` (blocks) and `near` (single buildings). |
| `lidar.js` | The laser reader of `src/lidar`, which gives American homes their true roofs. The builder starts it for `measure` and answers `better`. |
| `photo.js` | The aerial photograph of a tile, coarse for all and sharp close by. |
| `trees.js` | Where trees stand, from the map, the photograph and the laser scan by the rules of `src/plants`, and their models from `public/world/plants`. Runs beside `photo.js`. |
| `things.js` | Models of what stands in many copies: parked cars, poles, mailboxes, bins, from `src/cars` and `src/city/props.js`. |
| `water.js` | The street map's water as a surface of its own, a hand's breadth over the ground. |
| `seas.js` | Lifts the sea bed in the elevation tiles to the water, by the same rule as the terrain around (`ZoomiesTerrain`). |
| `load.js` | Downloads with second tries. |
| `pack.js` | The binary form, read by `PlaceFile.h`. |
| `shims.js` | The few browser features the workers use, on top of `PlaceHost.cpp`. |
| `build.sh` | Bundles all of it into `unreal/Plugins/ZoomiesWorld`. Run it after changes in `src/` or here. The pictures in `Art/` are made here too and stay out of Git. |

Lengths are metres east, north and up from the middle of a tile, heights are above the sea. Triangles run counter-clockwise from outside.

## The ground

Each tile brings its own ground, solid and with its aerial photograph, so whatever the globe draws there must be cut away. `UZoomiesPlaces::OnTileReady` and `OnTileGone` say when and where. A skirt of 20 m hangs from each edge. The edge itself has 257 exact heights a side, so whoever joins terrain to it can meet it.

- Tiles are the usual web map squares (Web Mercator, EPSG:3857) at zoom 14.
- Heights come from `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/14/{x}/{y}.png`, 256 by 256 pixels: metres = red * 256 + green + blue / 256 - 32768. They are read as metres above the sea, without a geoid. Prepared cities are evened by `levelTile` in `src/level-ground.js`.
- A pixel's height belongs to its middle. Between the middles of four pixels it is bilinear, across the borders of tiles too.
- That is read at 66 by 66 points: 64 cells to a tile, each point in the middle of a cell, the outer ones half a cell outside. Between points it is bilinear again (`GroundAt`). The drawn ground has the same points, moved in to the edge of the tile at its border, and splits each cell from north-west to south-east.
- Photographs come from the surveys in `src/aerial-tiles.js`: 1 m to a pixel or finer, close by half a metre. In America that is zoom 16 of the USGS, some 2 m, and close by the NAIP archive with 60 cm. Where nobody shares any, the satellite gives the colours.

## Cars, wires and water

- Cars and props come once as models (`PMDL`, `CMDL`) and per tile as rows of seven numbers (`PROP`, `CARS`), whose colour is the paint of that copy. In Unreal they are instances, and the paint is their custom data. The laser finds a car through `FindTarget`.
- The parked cars must be credited in the game: Comrade1280 and CARLA, both CC BY 4.0, see the README of the repository.
- Wires are thin rods. Their material thickens them with distance, or they would flicker.
- Water has the tags `ZoomiesWater` (laser) and `Water` (flight) and can be hit. Red in its colour says how high the waves go.

## What must not freeze the game

- `PlaceMeshes::Prepare` and `PreparePicture` do the long work in the thread pool. On the game thread `Finish` and `FinishPicture` only hand it over.
- Trunks to run into belong to an invisible component for each block and exist only near the player. The drawn trees have no bodies.
- Wires and street furniture come in pieces by where they stand, so that far ones cost nothing.
- Photographs are packed as BC1 (`Core/Bc1.h`). `test/bc1.cpp` checks that.

## Test without Unreal

`test/run.sh [x y [lat lon]]` compiles `PlaceHost.cpp` with WebKit's engine for Linux (`apt install libjavascriptcoregtk-6.0-dev libcurl4-openssl-dev libwebp-dev libjpeg-dev libpng-dev`), builds a real street tile and checks the file. The Unreal classes themselves have never been compiled.

`python3 test/materials.py <engine> <empty folder>` runs the material script against a stand-in for the editor and gives all shader code to Unreal's own compiler.
