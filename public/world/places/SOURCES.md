# Prepared real places

`tools/places/bake_place.py` makes everything in `yosemite/` and `canyon/` from open data that needs no key or account.

| Data | Used for | Terms |
| --- | --- | --- |
| [USGS 3DEP 1 m lidar elevation](https://www.usgs.gov/3d-elevation-program), projects CA_YosemiteNP_2019_D19, AZ_GrandCanyonNP_2019_B19, AZ_NWGrandCanyonNP_D25 and AZ_NorthCentral_B23 | Ground shape, fine relief, sunlight and shadow, waterfall drops | Public domain |
| [Copernicus Sentinel-2 L2A](https://registry.opendata.aws/sentinel-2-l2a-cogs/), June and July 2026 | Ground colour, and where forest and meadow grow | Free and open. Credit: contains modified Copernicus Sentinel data 2026 |
| [Overture Maps](https://docs.overturemaps.org/attribution/) 2026-12-16, from OpenStreetMap | River, streams, roads and trails | ODbL. Credit: OpenStreetMap contributors, Overture Maps Foundation |
| [Mapzen terrain tiles](https://registry.opendata.aws/terrain-tiles/) | The outer 360 m, so the place meets the globe | See the [terrain sources](../terrain/SOURCES.md) |

Forest cover follows the satellite image. The position, height and kind of each single tree are generated to fill that cover; they are not surveyed trees.

`grain.webp` is drawn by `tools/places/draw_sprites.py` and uses no outside images. The trees and plants are credited in `public/world/credits.txt`.
