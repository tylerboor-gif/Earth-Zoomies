# Riverfronts

A river between walls, with streets high above it, is lost in every elevation map: the bank becomes a slope and a bridge becomes a dam.
`bake.py` measures such a place from a public laser scan and writes one plan, `public/world/riverfront/<name>.json`.
The game builds the walls, streets, bridges and quays from it (`src/riverfront/`).

    cd tools/riverfront
    python3 bake.py chicago lidar.npz features.json ../../public/world/riverfront

- `lidar.npz`: ground and first returns on a one metre grid. For Chicago: USGS `USGS_LPC_IL_4County_Cook_2017_LAS_2019`, public domain, read from the `usgs-lidar-public` bucket.
- `features.json`: water, streets and footprints of the same area from Overture Maps and OpenStreetMap, © OpenStreetMap contributors.
- `places.py` holds what a scan can't tell: which outlines are upper streets, where arcades are open, and each bridge's kind.

## What is measured and what is not

- Measured: heights of water, quays, streets and bridge decks, the walls, and the footprints of buildings.
- Published figures: bridge widths, clearances and truss types (chicagoloopbridges.com), and heights of towers.
- Judged by eye or invented: colours, the sizes of the Riverwalk's rooms and their furniture, bridge tender houses in detail, people and boats.

## Another river

Add a place to `places.py`, bake it, and add its box to `FRONTS` in `src/riverfront/front.js`. Banks, walls, bridges and both street levels come from the plan.
Buildings with a shape of their own go in `towers.js`, and the map's versions of them in `replaced.js`.
