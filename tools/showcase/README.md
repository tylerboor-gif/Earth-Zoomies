# Finely built land from public data

Real suburbs, house by house, made by rules from things that exist for most of the United States. The result goes into the Unreal plugin `ZoomiesShowcase`.

**One command makes one piece**, a square of 1,024 m, with nothing done by hand:

    ./piece.sh <steps east> <steps north> <folder Content/Place>      # 0 0 is Chilesburg, Lexington, Kentucky

It fetches the laser scan and the aerial photo it needs, runs every step below in order, writes how long each took to `work/out/<piece>/times.txt`, and deletes its big files at the end (2.3 GB while it works, about 3 GB of memory). `FROM=<script>` goes on after a failure. `shared.py <folder>` makes the trees, cars and small things once for all pieces. `zips.sh <folder> <folder for zips>` packs everything for a download.

**What a square kilometre costs**, measured on nine of them with 4 cores: 10 minutes (5 in open country, 17 in a dense suburb), 32 MB as a zip, 150 MB of models and up to 1 GB of cache in Unreal, one minute of import for every hundred houses, a quarter of a gigabyte of memory while it is seen, twice that while the player is close. So a whole city is possible, a whole planet isn't: there the same rules have to work from what the game loads while flying (`place/`).

**Neighbours meet exactly** because every step works 32 m beyond the edge, and because what can't be seen from one side alone, how wide a street is and how high a pond stands, is decided by the piece that is made first and kept in `work/out/shared` (`agree.py`). The same folder holds what was learnt once at Chilesburg and is used everywhere: how surfaces and fences look from above, and the usual colour of the ground. So make `0 0` first. Pieces that don't touch can be made at the same time.

**What goes in**
- Aerial photos and laser scan of KyFromAbove, Commonwealth of Kentucky (public domain; the credit is shown in the game).
- Buildings, streets, paths and water of Overture Maps (© OpenStreetMap contributors, Overture Maps Foundation).

**What comes out:** for each square kilometre a folder with `Homes.zsm`, `Ground.zsm` (models), `layout.bin` (what stands where), `T_ground_tint.jpg` and `T_ground_kind.zpic` (the setup makes a plain picture of it), and once for all of them a folder `Shared` with `Kit.zsm`, `Trees.zsm`, `Trees.was`, `Small.zsm` and `card.jpg`, the picture on the card in the welcome screen (any good one from the game, 960 by 540). They are too big for Git. Each folder lives in the project's folder as a zip of its own, such as `p_0_0.zip`, and unpacks into `unreal/Plugins/ZoomiesShowcase/Content/Place`. `zsm.py` writes and reads the packed models; `zsm.py <file>` says what is in one.

**How it is packed:** `ShowcaseCoder.h` in the plugin reads and writes models, rows and maps, each function once for both ways, in plain C++. `coder.cpp` makes it a library for Python (needs `g++` or `clang++`), which `zsm.py` calls. `leaves.py` finds the leaves of a finished tree again, `loose.py` puts the corners inside a lawn on a grid, `joints.py` divides triangles where a corner lies in the middle of a neighbour's edge, so that no light shines through a wall. Nine squares and `Shared` take 106 MB. Any change to a guess in the coder makes older files unreadable: pack everything again, and ship plugin and files together. `was.py <old Trees.zsm> <new Trees.zsm> pear maple ...` then notes which models are the same as before, so that nobody makes them twice.

Everything sits below `SHOWCASE_WORK` (default `/home/user`): `data/ky` (frames, laser tiles), `data/ov` (map), `work/out` (results of each step). East and north are metres in the state's grid; `pack.py` turns them to true north and to Unreal's axes.

| Step | Script | What it does |
|---|---|---|
| 1 | `s0_get` (uses `flight`), `s1_lidar`, `s1_ground` | fetches the state's finished photo (12.5 cm) and the laser scan, reads the laser points, bare ground |
| 2 | `s3_blocks`, `s3b_again`, `s3c_missing`, `s3d_big`, `s4_over` | the planes of every roof, then the blocks a house is made of |
| 3 | `s6b_intensity`, `s7_feat`, `s8_class`, `RAW=1 s9_fields`, `s14_cars` | where the sun was and what lies in the shade, then street, concrete, lawn, bed, water, wood for every 25 cm, also in the shade |
| 4 | `s9a_plan` (uses `walks`, `front`), `s17_marks`, `s17b_lanes`, `s9b_bridge`, `PLANNED=1 s9_fields`, `s9c_paths` and `s9_fields` again, `s10_ground`, `s11_maps <Art>` | streets, walks, drives as they were built, a path from the drive to every front door, parking lots along their real kerbs; zebra crossings, stop lines and parking lines; the ground as models; its tint |
| 5 | `s12_trees`, `s13_fence`, `s13b_learn`, `s13c_lines` | where trees and fences stand. The laser finds the sure fences, a small net learns from them what a fence looks like from above and finds the rest |
| 6 | `s18_chimneys` | what stands alone above a roof in the laser scan: 232 chimneys, beside a wall or through the roof |
| 7 | `s15_roofcolor` | the colour of every roof from above. Once, at Chilesburg: `s16_wallcolor`, `s16b_sort`, the colours of walls from slanted photos; their shares stand in `rules.py` |
| 8 | `s11b_beds <Art>`, `assemble.py <folder> [homes,ground]`, `shared.py <folder>` | builds it all and writes the files |

Large streets and open country:

- `s17b_lanes.py`: the long lines on larger streets. Each street is unrolled along its line on the map, so its paint runs straight down the picture, and the best tracks through it become lines again: white, yellow, or dashes in step. The median wall comes from the laser scan the same way.
- `s9b_bridge.py`, `deck.py`: bridges. The scan marks the points on a deck (class 17), which gives outline, slope and crown to 2 cm. The street on top leaves the ground's plan and comes back on the deck, the streets below go on underneath. Motorways get one width over a long way. `s10_ground.py` builds walls, girders, columns (beside the streets below, in the slant of the deck's ends) and abutments.
- `s11_maps.py` also names every open field by its colour in the photo: pale is hay (gets bales), grey is a crop, green is pasture, tan is meadow. Its rows are the photo's own, smoothed along one direction for each field (its ends may differ), and they run on across the edge of a square. Names are kept in `shared/country_*.npz`, so that neighbours agree on a field that lies in both.

`front.py` decides, where there is a sidewalk, for every half metre of kerb whether it is drive or lawn. It unrolls the photo along the kerb: a drive is as light as the walk from the kerb to the yard, all else is grass, however pale. Each drive then gets two straight sides up to its garage. The photo's classes alone run drives, walks and dry lawns together.

`porch.py` turns every low roof beside a house into a porch: ceiling, beam, posts, floor and steps, and the front door belongs below it. A low roof on the house is a dormer, a strip that stands alone was a hedge.

`s11b_beds.py` lays a planted bed along most street fronts, round the porch and up to the path, open before doors and garages; `place.py` sets shrubs into it, below the windows at the back, low ones before them. `rules.py` puts windows in the middle of what a wall leaves free, so a gable has its window under the ridge.

`hints.py` reads the plan from above for each house: a drive that ends at a wall means a garage door there, a patio the door to the garden.

**To look at it:** `see.py` draws the finished files with Blender in half a minute (`BARE=1`: only ground and houses; the boards of siding are drawn by the game's material and are missing there); `versus.py` puts a real slanted photo above our scene from the same camera.

**To check it:** `holes.py <Homes.zsm>` looks at finished houses from all sides and counts looks that meet the back of a surface, so a missing underside or a slit between two walls shows up in a minute (0.001 is good, it was 0.002 to 0.01 before 2027-01-02); with a house and a camera it draws one in two seconds, backs in red. `seams.py <Content/Place> <map.jpg>` lays all finished pieces side by side, compares heights (where something grows on both sides), surfaces and colours along every shared edge and draws one map. `lookout.py` and `border.py` print camera lines for the robot player: clear of trees and walls on a lawn or a street, or along the streets that cross an edge.

The builders: `rules.py` (what a house of this size and time has), `kit.py` (the shared set: 46 windows, doors, garage doors, shutters, lamps, posts, railings, each modelled once), `build_house.py` and `facade.py` (the shell of a house and which piece of the set goes where in which colours; roofs, gutters), `trees.py` (trees that grow), `props.py` (fences, mailboxes, lamps), `cars.py` (the game's own cars), `grass.py`. `preview.py` draws a model with Blender, `v_*.py` draw results on the photo.

**Slanted photos.** Kentucky also has them, most states don't. `synth.py` and `net.py` learn to find windows and doors in them. They serve as the truth to check the rules against; the rules alone make the neighbourhood that is shipped.
