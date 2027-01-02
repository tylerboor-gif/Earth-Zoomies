# ZoomiesTerrain

Real hills and mountains for the whole Earth, without any key.

`UZoomiesTerrain::GetUrl()` is a web address on this computer where Cesium finds its ground (quantized mesh). Behind it a small server on its own thread turns the free heights of [Mapterhorn](https://mapterhorn.com), or in reserve the [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), into meshes as Cesium asks for them. `FindHeight` tells how high the bare ground is at a spot.

- `Source/ZoomiesTerrain/Core` is plain C++ without Unreal: `Terrain` (pictures to heights to meshes), `Seas`, `TerrainService` (gathers pictures), `LoopbackServer`.
- `Private/QuietDownloads` fetches files without ever logging their address, `Private/StreetMap` the street map with it.
- `Private/GroundPictures` gets and decodes elevation pictures and photos, `Private/KeptFiles` keeps files for the next flight: `Saved/BareGround` (600 MB), `Saved/Elevation` (200 MB), `Saved/Photos` (800 MB) and `Saved/Streets` (400 MB, 90 days).
- `Content/Data/seas.bin` says where the sea is, because the pictures hold the sea bed. Made by `Tools/make_seas.py` from Natural Earth (public domain). `place/seas.js` reads it for the homes.

## Photos

`GetPhotoUrl()` has one photo for each tile of the ground, to level 15, made by `Core/Photos`: EOxCloudless for the whole Earth, USGS aerial photos over it in the United States from level 12, brought to the same colours so that no border shows. The haze is taken out, because the game's sky adds its own.

Four more countries share their air photos without a key: France (IGN), Switzerland (swisstopo), Spain (PNOA) and Japan (GSI). `Surveys()` in `Photos.cpp` lists all five, with the level each begins at. France, Spain and Japan have other pictures in other colours further up, so they begin where the air photos do, and their tones are found at that zoom too (`ToneZoom`).

- `Core/PhotoAreas.h` says where to ask whom, made by `Tools/make_photo_areas.py` from Natural Earth's borders. France leaves white what it lacks, and that is cleared; Switzerland and Spain put something coarse there, so their outlines follow the border.
- Japan's pictures are a patchwork of many years. Each of its cells gets the brightness and contrast of the photo from space (`bPatchwork`), or hazy and clear squares stand side by side.
- A photo that a survey doesn't have (404) is remembered as one byte, so nobody asks twice.
- For another country: one line in `Surveys()`, one in `PlaceOf`, an outline, its haze, and a look at `Tests/photos.sh` across its borders. It must be free without a key and named in the credits.

- The fourth number of a pixel says how much of it is water, from the street map. Water gets the colour of `M_Water` from ZoomiesWorld: change `SeaColour` and `InlandColour` in `Photos.h` together with it. Shoals keep their turquoise.
- `Content/Python/ZoomiesTerrain_setup.py` makes `M_RealGround`, which draws the photo and lets the water move. Any other material would show the water as see-through.
- `MatchPhoto` gives a photo of the homes the same colours, so that their tiles don't stand out.

From space the material also shows clouds (`Art/T_CloudsFromSpace.jpg`: NASA GIBS, VIIRS, one day of 2026, minus how bright the ground there usually is), fading in from 60 to 700 km and open around the landing place. `Art/T_Stars.png` holds the real stars of the Yale Bright Star Catalogue. `Tools/make_space.py` made both. Where our homes have better ground, `MPC_Space` also holds the corners of up to 16 holes (`UZoomiesHoles` in the game's own code writes them), and the material leaves the ground out there. Don't go back to Cesium's polygon overlay: every change of it makes all of the ground wait, and the land blinks out. `MPC_Space` tells the material where the middle of the Earth is; `AZoomiesGlobe::PlaceEarth` sets it whenever the origin moves.

## Water

`FindWater(Lon, Lat)` says at once whether a spot is land, sea, lake or river, how high the water stands and how far the shore is. `LookAhead(Lon, Lat, Metres)` loads what lies ahead. Both work with Google's ground too, because they read OpenStreetMap (OpenFreeMap tiles, zoom 14), never Google's pictures.

- `Core/Water` draws the map's shapes into a grid of 5 m or finer and measures the shore. Seas lie at 0 m, the Caspian at -29 m, a lake at one level, a river at the low part of the ground around each spot.
- Streams without banks on the map count as land, and so do rivers that run dry. Levels are as good as the elevation pictures, 2 to 3 m; tidal rivers can be that much too low.
- Over open sea it answers from `seas.bin` until the tile comes, which may still hold a small island.
- The game must name OpenStreetMap on screen. `AZoomiesPlayer::Credits` does.

## Good to know

- The server listens on 127.0.0.1 only, on a port that the system picks, under a random name. If it can't start, `GetUrl()` is empty and the globe stays smooth.
- All work runs on threads of its own (`GroundThreads`). In the line that all of Unreal shares, steps of 20 ms waited up to 1.6 s each behind the homes.
- Never write a tile's number or a coordinate to the log. Players send it to others. Unreal logs the address of a request that times out, so downloads are called off by our own timer.
- Where a picture doesn't come, coarser ground stands in for 30 seconds, in the end sea level. Cesium leaves a hole where a tile fails, so the server always answers.
- Heights come from [Mapterhorn](https://mapterhorn.com) (no key; keeping and any use allowed; the credits must link mapterhorn.com/attribution): national laser scans of the bare ground, Copernicus elsewhere. The Mapzen tiles have roofs and crowns in their ground outside America, 30 m of them under St. Peter's, and are now only asked when Mapterhorn doesn't answer. `Core/BareGround` cuts four of our pictures out of one of its 512 pixel files from the zoom above, and climbs to a coarser one where it answers 404, which is remembered on the disk. `Core/PlainWebP` reads the files, because Unreal can't. The homes must get theirs from `UZoomiesTerrain::FetchHeights`, or a step shows where they end.
- Heights are about 10 m apart (zoom 14), read exactly like `groundOf` in `place/builder.js`. The built terraces in `src/level-ground.js` are repeated in `Terrain.cpp`: change both.
- The drawn ground lies 1 m low on purpose, see `Sunk`. `FindHeight` is exact.
- South of latitude 60 S the older map's finer pictures hold bare rock or nonsense, so as a reserve only its coarse ones are used, with peaks far too low.

## Tests

- `Tests/run.sh`: offline. `SANITIZE=thread` or `SANITIZE=address,undefined` for more.
- `Tests/photos.sh`: makes real photos of places you name.
- `Tests/water.sh`: asks about real places, with real tiles.
- `Tests/cesium.sh`: Cesium's own library, real pictures, known mountains. With places named, it draws what Cesium would show there.

## Rock

`Content/Python/Rock.hlsl` lays rock on steep ground, where a photo from above is only streaks. `M_RealGround` uses it, and the homes' `M_Ground` takes the same file, so that no edge shows between the two. Dry country without green gets layered rock with level beds, the rest massive rock; the colour is the photo's. `T_RockBeds` and `T_RockMassive` are made from Poly Haven's `cliff_side` and `marble_cliff_05` (CC0): red and green say which way the surface leans, blue is the root of a quarter of its lightness, broad stains taken out.

What it costs is texture reads. With `SampleGrad` at all three sizes the canyon's ground took five times as long in the cloud, and the whole frame 86% longer. Now each wall reads one side, sizes too small to see aren't read, and the level is chosen plainly: 13% there, where reads are far dearer than on a graphics chip. `RockReach` in `MPC_Space` follows `r.ViewDistanceScale` (`ZoomiesGround.cpp`): under 0.9 the finest size is left out, under 0.7 the widest too (5%). Never timed on a Mac. Every material that takes in `Rock.hlsl` needs the input `RockReach`.
