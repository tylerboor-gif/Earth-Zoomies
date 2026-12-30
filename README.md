# Earth Zoomies

A free-flight game on a real Earth globe, for keyboard and mouse or for two thumbs on an iPhone. Play starts with a first-person fall through clouds near a landmark in a randomly selected city. His parachute opens by itself at about 300 m (1,000 ft) for a soft landing. Press **G** to cut it away or open it again, as often as you like. Come down fast without it for a superhero landing. Switch views with **V**. Use **Camera and speed effects** in Settings to turn off the view shake and other motion effects. **Save performance log** in Settings writes a text file with frame times and the causes of late frames, without places or addresses.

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

Open [localhost:3000](http://localhost:3000/). `package-lock.json` is the lockfile for `npm ci`. If you change dependencies, update it with `npm install` and commit it. Use `npm test` for simulation checks and `npm run build` to produce the static `dist/` folder. You can serve that folder from a static host, including under a subdirectory.

To package the macOS launcher from source, use Go 1.23 or later, `zip`, and the production game build. Run `launcher/build-macos.sh /path/to/output`. Use `EARTH_ZOOMIES_GO` to select a different Go executable. The script signs the app with `codesign` on a Mac. On other systems, install [`rcodesign`](https://crates.io/crates/apple-codesign) first.

## Run on iPhone

`ios/` holds an Xcode project that shows the same game full screen on an iPhone. It serves the game's files from the phone itself, at the same local address as the macOS app. `ios/package.sh /path/to/output` builds the game and zips it with the project; its [Read Me](ios/Read%20Me.txt) has the steps to put it on a phone. What only a phone needs is in `src/phone/`: touch controls, phone screens and a lighter picture called **Standard** in Settings. None of it loads on a Mac. If iOS closes the game because it used too much memory, the app opens it again with the **Light** picture. A saved Google Maps key stays in the phone's keychain.

The workflow in `.github/workflows/iphone.yml` builds the app on GitHub, opens it in Apple's simulator and keeps pictures and memory figures.

## Fly

| Input | Action |
| --- | --- |
| **W A S D** or arrow keys | Walk on the ground, accelerate, reverse, sidestep in a hover, or carve turns at speed |
| Mouse | Look around and aim your flight. If the browser denies mouse capture, drag on the globe. |
| **Shift** | Sprint on foot; when flying, hold with W to build speed faster and faster |
| **Space** | Jump |
| **W + Shift + Space** or **Space twice** | Launch into flight |
| **Space / C** | Climb / descend while flying |
| **X** | Brake to a hover. Hold **C** to descend for landing. |
| **G** | Open the parachute anywhere in the air, and cut it away again, as often as you like. Under it, **A** and **D** turn, **W** glides ahead, **S** slows down and **Space** goes back to flying |
| **B** | In Google 3D, cycle our own ground at low altitude: off, low altitude, extended altitude |
| **R** | Clear an obstruction and return to a hover |
| **F** | Hold or release your current forward speed. Braking or reversing releases it. |
| **V** | Switch between chase and first-person cameras |
| **Shift + M** | Release or recapture the mouse during play |
| **H** | Hide or show the flight display for screenshots |
| **Esc** or **P** | Pause, view controls, change graphics and sound, or set a location |

**Set location** accepts a city, landmark or street address. **Guide to** sets a waypoint with a bearing and direct ETA. **Drop in** starts a cloud descent near the result. If the destination is inside a loaded building, the approach moves clear of its footprint and the waypoint stays at the selected destination. The curated landmarks and 34,267 GeoNames places work without a search service. Try **Helsinki Cathedral** for a live aerial photo mesh, **Tokyo Station** and **Shinjuku Government District** for live photo-textured buildings, **Cloud Gate** for Chicago’s modeled sculpture and 2025 aerial imagery, or **Rockefeller Center** for Midtown’s 2024 aerial imagery. Add a region to distinguish similarly named cities. Submitted online searches go to Photon, whose address coverage and precision vary by location. Text that starts with a house number also goes to the US Census Bureau’s geocoder, and the exact door comes from Overture’s address points.

The flight model uses WGS84 geography and an altitude-based standard atmosphere. Slow flight and close maneuvers run at real time. The travel clock ramps to four times real time at speed more than about 1,200 m above the ground; lower down it always runs at real time. The HUD shows physical speed, local Mach, and any travel multiplier. At 700 mph and level in still air, the direct Raleigh–Chicago trip is about 55 minutes at real time and 14 minutes at full travel acceleration. The pilot can fly past Mach 2 and climb to 145 km. Without Shift he flies gently, at about 170 mph low down. Hold Shift with W and his speed builds faster and faster: about 100 mph after two seconds, Mach 1 after six, and flat out after about twelve. Steer ahead of turns at high speed, and brake to settle into a hover. Touch down below about 50 mph and he lands running; touch at a shallow angle any faster and his boots scuff the ground while he skims on. He gets steadier with every takeoff. Tap Space or C to nudge up or down, and hold for the full rate. Letting go of the throttle settles him into a hover when he is slow; at speed he glides. Velocity carries through a turn, so he drifts wide before the new heading bites. Over water he hovers instead of walking and can skim just above the surface, which dents, foams and sprays under him. Hit it fast and flat and he skips like a stone; dive in and he goes under, then pops back up. Roofs support landings where collision geometry has loaded. Glancing wall contacts keep some sideways motion. Harder collisions knock the pilot back for a moment and add wear to the suit and cape: dirt first, then a frayed hem, then holes and rips. On the opening drop a parachute opens by itself at about 300 m and sets him down on the spot the drop was aimed at; Settings can turn that off. Cut it, or never open it, and a fast fall ends in a superhero landing.

## Ancient Wonders

All seven Ancient Wonders have their own scenes, separate from the globe, with the same pilot, flight physics, cameras and controls.

- **Great Pyramid of Giza**, with the other pyramids of the plateau
- **Colossus of Rhodes**, standing over Mandraki Harbor
- **Hanging Gardens of Babylon**
- **Lighthouse of Alexandria** at dusk. Fly in the great door, up the hollow shaft and out through the fire
- **Statue of Zeus at Olympia** at sunrise, as a storm clears. Fly between the columns, in the great bronze doors, over the reflecting pool and out through the opening in the roof
- **Mausoleum at Halicarnassus** on a moonlit night. Fly in the tomb door, through the painted burial chamber, up the shaft and out between the columns, high over a lamplit harbor
- **Temple of Artemis at Ephesus** in spring haze. Skim the flooded meadow that mirrors it, weave between 126 giant columns, find the goddess in the garden behind them, and leave through the great window in the gable

Choose one in **Esc → Set location** and select **Drop in** to start inside its scene. You can also fly to its location on the globe, then go through the glowing portal in the sky or choose **Enter** from the pause menu. To leave, fly through the return portal or choose **Esc → Return to globe**.

The scenes are interpretations built for Earth Zoomies, not historical reconstructions.

## Map data and licensing

- [EOxCloudless](https://cloudless.eox.at/documentation/faq) supplies global Sentinel satellite imagery at increasing detail as the player approaches the ground. The 2025 layer uses [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), with attribution to EOX IT Services GmbH and modified Copernicus Sentinel data 2025. **This license doesn’t allow commercial use.** Before selling Earth Zoomies or using it commercially, switch `src/satellite.js` back to the 2016 layer (CC BY 4.0) or get a license from [EOX](https://cloudless.eox.at).
- [USGS The National Map](https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer) supplies sharper USDA NAIP aerial imagery in covered areas of the contiguous United States when flying low or on foot.
- [Microsoft Planetary Computer](https://planetarycomputer.microsoft.com/dataset/naip) supplies close-range USDA aerial photography around low-speed flight and drop destinations in the contiguous United States. The selected area is sent to the imagery service. The [bundled downtown Chicago image](public/world/chicago/SOURCES.md) is available without a live imagery connection.
- Free national aerial photographs, streamed as tiles around low flight and drops, with their credit on screen: [IGN France](https://geoservices.ign.fr/) (Licence Ouverte 2.0), [PNOA Spain](https://pnoa.ign.es/) (CC BY 4.0 scne.es), [swisstopo](https://www.swisstopo.admin.ch/) (free use with credit) and [GSI Japan](https://maps.gsi.go.jp/development/ichiran.html) (credit required). `src/aerial-tiles.js` lists them. The selected area is sent to the service.
- [NYC Open Data](https://github.com/CityOfNewYork/nyc-geo-metadata/blob/main/Metadata/Metadata_AerialImagery.md) supplies 2024 orthophotography under CC BY 4.0. The [bundled and reprojected Midtown subset](public/world/midtown/SOURCES.md) is available without a live imagery connection.
- [MLIT Project PLATEAU](https://docs.plateauview.mlit.go.jp/datasets/3d-tiles/) supplies live 2025 LOD2 buildings with photo textures in Tokyo's Chiyoda and Shinjuku districts. Earth Zoomies adjusts the rendered elevation to match the in-game terrain. Collision geometry uses the available open building footprints.
- [City of Helsinki](https://www.hel.fi/en/decision-making/information-on-helsinki/maps-and-geospatial-data/helsinki-3d) supplies the public 2024 aerial-photogrammetry mesh under CC BY 4.0. The game streams it without a key and uses independent terrain and building geometry for flight physics.
- The parked cars come from two places, both changed for the game. The sedans, SUV, taxi and others are from the [CARLA simulator](https://carla.org) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). They follow real models and some show their makers' badges, so take those off before selling the game. The pickup, minivan, wagon, hatchback and off-roader: This work is based on "[Generic passenger car pack](https://sketchfab.com/3d-models/generic-passenger-car-pack-20f9af9b8a404d5cb022ac6fe87f21f5)" by [Comrade1280](https://sketchfab.com/comrade1280) licensed under [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/). [How they are made](tools/cars/README.md).
- [Poly Haven](https://polyhaven.com/license) supplies CC0 photographed materials for modeled surfaces. The release contains the [building and paving material atlas](public/world/materials/SOURCES.md) and [grass and sand photographs](public/world/ground-photos/SOURCES.md).
- [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) provide bare-earth elevation. Opening areas include [bundled elevation tiles](public/world/terrain/SOURCES.md). The bundled [NASA Blue Marble](https://earthdata.nasa.gov/data/tools/gibs) texture serves as a low-resolution imagery fallback.
- [OpenFreeMap](https://openfreemap.org/) supplies OpenMapTiles building footprints, heights, and street centerlines from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The launcher bundles opening-area city data in Chicago, Midtown Manhattan, Paris, London, Barcelona, Dubai, Singapore, and Sydney. See [the bundled tiles' sources](public/world/buildings/SOURCES.md).
- [USGS 3DEP lidar](https://www.usgs.gov/3d-elevation-program), Copernicus Sentinel-2 and [Overture Maps](https://overturemaps.org) make up the prepared Yosemite Valley and Grand Canyon. Choose **Yosemite Valley → Drop in** to land in El Capitan Meadow, or **Grand Canyon → Drop in** for the South Rim. The ground, waterfalls, river and roads are surveyed; single trees are generated to fill the forest that the satellite sees. See [its sources](public/world/places/SOURCES.md) and `tools/places/` for how it is made. It works without a key or a live map connection.
- [Overture Maps](https://docs.overturemaps.org/attribution/) also supplies building footprints worldwide, including homes that computers found in aerial photographs and OpenStreetMap does not have yet, and the shops and offices that help tell what a building is. The game reads its newest public release without a key, under ODbL and CDLA Permissive 2.0.
- [GeoNames](https://www.geonames.org/) supplies the [bundled city index](public/places/SOURCES.md) under CC BY 4.0.
- [Photon](https://github.com/komoot/photon#demo-server) geocodes submitted searches against [OpenStreetMap data](https://www.openstreetmap.org/copyright). Its public demo permits reasonable use. To build for a dedicated Photon server, set `VITE_PHOTON_ENDPOINT` to its `/api/` URL before building.

The pilot streams real imagery over terrain and builds 3D structures from available footprints and heights. In the contiguous United States, a fall shows the real aerial photo of the place from above, then the 3D ground, houses and trees rise out of the same picture below about 800 m. The photo also colors yards and roofs and shows where trees stand. France, Spain, Switzerland and Japan use their own national photographs the same way. Elsewhere the free satellite picture is too coarse to show single homes, so mapped parks, squares, streets, water and building plots shape the ground and the satellite only tints it. Below about 20 km, the globe is replaced around the player by ground built on the spot from elevation, satellite color and map data, with relief, fields, water, woods and cast shadows.

Outside photo-mesh districts, the game works out what stands at each address: a house, garage, barn, row house, apartment block, shop, office, tower, warehouse, school, church and more. It uses map tags where there are any, and otherwise the footprint's size and shape, its height, its neighbors, the land use and nearby businesses. It then builds that kind of building in the region's style. The same model is drawn from the air to the doorstep, so a house never changes on landing. Colors, windows, doors, porches and untagged heights are plausible guesses, not records of the real building. Trees grow in mapped woods and gardens with clearance around mapped roads. Balanced and High add photographed grass and sand at close range. High adds contact shadows around visible geometry. Balanced adjusts globe resolution and contact shadows as frame times change. While terrain refines, the view can temporarily lift above a coarse surface. The [human pilot](assets/PILOT-LICENSE.md) uses a photographed-skin character model in a cloth-simulated suit and cape, with planted strides, poses that respond to speed and turn rate, and clothing wear driven by recorded impacts. Live detail outside the bundled areas and street addresses require internet access.

## Optional Google 3D scenery

Open scenery is the default and works without a key. With a Google Maps key, the game can stream [Google Photorealistic 3D Tiles](https://developers.google.com/maps/documentation/tile/3d-tiles), which supply textured 3D geometry where available. Google's [Street View panoramas](https://developers.google.com/maps/documentation/javascript/streetview) are captured from fixed street positions and are a separate product.

Create a billing-enabled Google Cloud project, enable the **Map Tiles API**, and create a browser key. For Google address search in Set location, also enable **Maps JavaScript API** and **Places API (New)**.

In the game, open **Esc → Scenery**, paste the key and choose **Save key**. The macOS app keeps it in a private file on your Mac (`~/Library/Application Support/Earth Zoomies/google-maps-key`), not in the app or the game files. In a browser without the app it stays in that browser's storage. **Remove key** deletes it. If Google turns the key down, the same screen says why.

If you restrict the key to websites, allow `http://127.0.0.1:41837/`, where the macOS app normally runs. When that port is busy the app uses another one, and the game tells you which address was refused.

With a key saved, the game connects to Google 3D when it loads. Switch between Google and open scenery in **Esc → Scenery**.

A developer can instead build a key into the game by setting `VITE_GOOGLE_MAPS_KEY` in `.env.local` or before `npm run build`. Such a key is public to anyone who has the built files, so restrict it to the site you deploy to.

Connecting may create a billable root request. At standard [pricing](https://developers.google.com/maps/billing-and-pricing/pricing), 1,000 root requests per month are free, and subsequent requests can incur charges. Check [coverage and regional availability](https://developers.google.com/maps/documentation/tile/3d-tiles) for your project. The game uses the Google imagery only for rendering and displays Google Maps and provider credits. Flight collisions still use independent elevation and OpenStreetMap building footprints. The [bundled EGM96 grid](public/world/datum/SOURCES.md) approximately aligns the camera with the rendered ellipsoid.

Third-party library and asset notices ship with the release.
