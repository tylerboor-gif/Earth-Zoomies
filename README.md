# Earth Zoomies

A keyboard-and-mouse free-flight game on a real Earth globe. Play starts with a first-person drop over a random landmark. The chase camera takes over when you land, and you can switch views any time with **V**.

## Run on macOS

The release ZIP contains a prebuilt static game. Unzip it, open Terminal in the extracted folder, then run the following with Python 3 installed.

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

Open [localhost:4173](http://localhost:4173/) in a desktop browser with WebGL 2 and hardware acceleration. For the source ZIP or a checkout, use Node.js 22.12+ or 24+.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000/). Use `npm test` for simulation checks and `npm run build` to produce the static `dist/` folder. You can serve that folder from a static host, including under a subdirectory.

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

**Set location** accepts a city, landmark or street address. **Guide to** sets a waypoint with a bearing and direct ETA. **Drop in** starts a descent at the result. Some landmark drops use a nearby open location. The 36 curated landmarks work without a search service. Submitted online searches go to Photon, whose address coverage and precision vary by location.

The flight model uses WGS84 geography, an altitude-based standard atmosphere, and a four-times travel clock while flying. The HUD shows simulated speed and local Mach number. At 700 mph and level in still air, the direct Raleigh–Chicago trip is about 55 minutes at real time and 14 minutes in this pilot. The pilot can fly past Mach 2 and climb to 145 km. Ground contact is survivable and hard impacts leave visible wear on the suit.

## Map data and licensing

- [EOxCloudless](https://cloudless.eox.at/documentation/faq) supplies global Sentinel satellite imagery at increasing detail as the player approaches the ground. The 2016 layer uses [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), with attribution to EOX IT Services GmbH and modified Copernicus Sentinel data.
- [USGS The National Map](https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer) supplies sharper USDA NAIP aerial imagery in covered areas of the contiguous United States when flying low or on foot.
- [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) provide bare-earth elevation. The bundled [NASA Blue Marble](https://earthdata.nasa.gov/data/tools/gibs) texture serves as a low-resolution fallback.
- [Photon](https://github.com/komoot/photon#demo-server) geocodes submitted searches against [OpenStreetMap data](https://www.openstreetmap.org/copyright). Its public demo permits reasonable use. To build for a dedicated Photon server, set `VITE_PHOTON_ENDPOINT` to its `/api/` URL before building.

The pilot uses real imagery draped over terrain. Buildings, trees, and individual rooftops are part of the imagery where covered. Ground movement and collision use the elevation model. Weather and winds use a still-air approximation. Live detail and street addresses require internet access. The Graphics setting trades rendering resolution and tile detail for frame rate.

Google Maps Platform is available to individuals. The billing-enabled Map Tiles API requires a key for [Photorealistic 3D Tiles](https://developers.google.com/maps/documentation/tile/3d-tiles). At standard [pricing](https://developers.google.com/maps/billing-and-pricing/pricing), 1,000 root requests per month are free. A root request can supply at least three hours of tile requests. A future operator could configure a site-restricted key so players can enter directly, subject to [Google's visualization and attribution terms](https://developers.google.com/maps/documentation/tile/policies). Google's [no-billing demo key](https://developers.google.com/maps/documentation/javascript/demo-key) supports selected Maps JavaScript and search features for prototypes. This pilot uses keyless sources.

Third-party library and asset notices ship with the release.
