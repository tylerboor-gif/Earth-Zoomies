# Earth Zoomies

A keyboard-and-mouse free-flight game on a real Earth globe. Play starts with a first-person fall through clouds near a landmark in a randomly selected city. The chase camera shows the pilot hit, tumble, and get back up. Switch views with **V**. Use **Camera and speed effects** in Settings to turn off the camera tumble and other motion effects.

## Run on macOS

Unzip the macOS release and double-click **Earth Zoomies.app**. The launcher starts the bundled game on a local address and opens your default browser. It supports Apple Silicon and Intel Macs on macOS 13 or later. Close the game tab when finished. The local server stops after five minutes without game activity.

The pilot uses an unnotarized app bundle. Its included Read Me describes the macOS first-launch prompt.

To run a prebuilt static browser release with Python 3, open Terminal in its extracted folder and run the following.

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

Open [localhost:4173](http://localhost:4173/) in a desktop browser with WebGL 2 and hardware acceleration. For the source ZIP or a checkout, use Node.js 22.12+ or 24+.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000/). Use `npm test` for simulation checks and `npm run build` to produce the static `dist/` folder. You can serve that folder from a static host, including under a subdirectory.

To package the macOS launcher from source, use Go 1.23 or later, `zip`, and the production game build. Run `launcher/build-macos.sh /path/to/output`. Use `EARTH_ZOOMIES_GO` to select a different Go executable.

## Fly

| Input | Action |
| --- | --- |
| **W A S D** or arrow keys | Walk on the ground, accelerate, reverse or strafe in the air |
| Mouse | Look around and aim your flight. If the browser denies mouse capture, drag on the globe. |
| **Shift** | Run on foot or boost when flying |
| **Space** | Jump |
| **W + Shift + Space** or **Space twice** | Launch into flight |
| **Space / C** | Climb / descend while flying |
| **X** | Brake to a hover. Hold **C** to descend for landing. |
| **F** | Hold or release your current forward speed. Braking or reversing releases it. |
| **V** | Switch between chase and first-person cameras |
| **Shift + M** | Release or recapture the mouse during play |
| **H** | Hide or show the flight display for screenshots |
| **Esc** or **P** | Pause, view controls, change graphics and sound, or set a location |

**Set location** accepts a city, landmark or street address. **Guide to** sets a waypoint with a bearing and direct ETA. **Drop in** starts a cloud descent at the result. Some landmark drops use a nearby open location. The 39 curated landmarks and 34,267 GeoNames places work without a search service. Try **Rockefeller Center** for Midtown’s bundled 2024 aerial imagery or **Tokyo Station** and **Shinjuku Government District** for live photo-textured buildings. Add a region to distinguish similarly named cities. Submitted online searches go to Photon, whose address coverage and precision vary by location.

The flight model uses WGS84 geography, an altitude-based standard atmosphere, and a four-times travel clock while flying. The HUD shows simulated speed and local Mach number. At 700 mph and level in still air, the direct Raleigh–Chicago trip is about 55 minutes at real time and 14 minutes in this pilot. The pilot can fly past Mach 2 and climb to 145 km. Building walls stop movement and roofs support landings where the collision geometry has loaded. A crash landing rebounds and slides along the surface, with a thud, a synthesized grunt, and a brief recovery before controls return. Harder impacts add more wear to the pilot’s jacket and trousers. The pilot stays alive.

## Map data and licensing

- [EOxCloudless](https://cloudless.eox.at/documentation/faq) supplies global Sentinel satellite imagery at increasing detail as the player approaches the ground. The 2016 layer uses [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), with attribution to EOX IT Services GmbH and modified Copernicus Sentinel data.
- [USGS The National Map](https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer) supplies sharper USDA NAIP aerial imagery in covered areas of the contiguous United States when flying low or on foot.
- [NYC Open Data](https://github.com/CityOfNewYork/nyc-geo-metadata/blob/main/Metadata/Metadata_AerialImagery.md) supplies 2024 orthophotography under CC BY 4.0. The [bundled and reprojected Midtown subset](public/world/midtown/SOURCES.md) is available without a live imagery connection.
- [MLIT Project PLATEAU](https://docs.plateauview.mlit.go.jp/datasets/3d-tiles/) supplies live 2025 LOD2 buildings with photo textures in Tokyo's Chiyoda and Shinjuku districts. Earth Zoomies adjusts the rendered elevation to match the in-game terrain. Collision geometry uses the available open building footprints.
- [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) provide bare-earth elevation. The bundled [NASA Blue Marble](https://earthdata.nasa.gov/data/tools/gibs) texture serves as a low-resolution fallback.
- [OpenFreeMap](https://openfreemap.org/) supplies OpenMapTiles building footprints, heights, and street centerlines from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The launcher bundles opening-area city data in Chicago, Midtown Manhattan, Paris, London, Barcelona, Dubai, Singapore, and Sydney. See [the bundled tiles' sources](public/world/buildings/SOURCES.md).
- [GeoNames](https://www.geonames.org/) supplies the [bundled city index](public/places/SOURCES.md) under CC BY 4.0.
- [Photon](https://github.com/komoot/photon#demo-server) geocodes submitted searches against [OpenStreetMap data](https://www.openstreetmap.org/copyright). Its public demo permits reasonable use. To build for a dedicated Photon server, set `VITE_PHOTON_ENDPOINT` to its `/api/` URL before building.

The pilot streams real imagery over terrain and builds 3D structures from available footprints and heights. Outside photo-textured districts, facades use procedural materials and buildings with missing height tags use an estimate. Atmospheric effects are simulated. Live detail outside the bundled areas and street addresses require internet access. The Graphics setting trades rendering resolution and detail for frame rate.

Google Maps Platform is available to individuals. The billing-enabled Map Tiles API requires a key for [Photorealistic 3D Tiles](https://developers.google.com/maps/documentation/tile/3d-tiles). At standard [pricing](https://developers.google.com/maps/billing-and-pricing/pricing), 1,000 root requests per month are free. A root request can supply at least three hours of tile requests. A future operator could configure a site-restricted key so players can enter directly, subject to [Google's visualization and attribution terms](https://developers.google.com/maps/documentation/tile/policies). Google's [no-billing demo key](https://developers.google.com/maps/documentation/javascript/demo-key) supports selected Maps JavaScript and search features for prototypes. This pilot uses keyless sources.

Third-party library and asset notices ship with the release.
