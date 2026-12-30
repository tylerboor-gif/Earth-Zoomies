# ZoomiesTerrain

Real hills and mountains for the whole Earth, without any key.

`UZoomiesTerrain::GetUrl()` is a web address on this computer where Cesium finds its ground (quantized mesh). Behind it a small server on its own thread turns the free [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) into meshes as Cesium asks for them. `FindHeight` tells how high the bare ground is at a spot.

- `Source/ZoomiesTerrain/Core` is plain C++ without Unreal: `Terrain` (pictures to heights to meshes), `Seas`, `TerrainService` (gathers pictures), `LoopbackServer`.
- `Private/ElevationPictures` downloads the pictures and keeps up to 600 MB of them in `Saved/Elevation`.
- `Content/Data/seas.bin` says where the sea is, because the pictures hold the sea bed. Made by `Tools/make_seas.py` from Natural Earth (public domain). `place/seas.js` reads it for the homes.

## Good to know

- The server listens on 127.0.0.1 only, on a port that the system picks, under a random name. If it can't start, `GetUrl()` is empty and the globe stays smooth.
- Never write a tile's number or a coordinate to the log. Players send it to others. Unreal logs the address of a request that times out, so downloads are called off by our own timer.
- Where a picture doesn't come, coarser ground stands in for 30 seconds, in the end sea level. Cesium leaves a hole where a tile fails, so the server always answers.
- Heights come from zoom 14, about 10 m apart, read exactly like `groundOf` in `place/builder.js`. The built terraces in `src/level-ground.js` are repeated in `Terrain.cpp`: change both.
- The drawn ground lies 1 m low on purpose, see `Sunk`. `FindHeight` is exact.
- South of latitude 60 S the finer pictures hold bare rock or nonsense, so only coarse ones are used. High peaks in Antarctica are far too low.

## Tests

- `Tests/run.sh`: offline. `SANITIZE=thread` or `SANITIZE=address,undefined` for more.
- `Tests/cesium.sh`: Cesium's own library, real pictures, known mountains. With places named, it draws what Cesium would show there.
