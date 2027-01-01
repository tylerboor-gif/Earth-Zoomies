# The test area: a real suburb from public data

Chilesburg, Lexington, Kentucky: one square kilometre with 727 buildings, made by rules from things that exist for most of the United States. The result goes into the Unreal plugin `ZoomiesShowcase`.

**What goes in**
- Aerial photos and laser scan of KyFromAbove, Commonwealth of Kentucky (public domain; the credit is shown in the game).
- Buildings, streets, paths and water of Overture Maps (© OpenStreetMap contributors, Overture Maps Foundation).

**What comes out:** for each square kilometre a folder with `Homes.zsm`, `Ground.zsm` (models), `layout.bin` (what stands where), `T_ground_tint.jpg` and `T_ground_kind.png`, and once for all of them a folder `Shared` with `Trees.zsm`, `Small.zsm` and `card.jpg`. They are too big for Git. Each folder lives in the project's folder as a zip of its own, such as `p_0_0.zip`, and unpacks into `unreal/Plugins/ZoomiesShowcase/Content/Place`. `zsm.py` writes and reads the packed models; `zsm.py <file>` says what is in one.

Everything sits below `SHOWCASE_WORK` (default `/home/user`): `data/ky` (frames, laser tiles), `data/ov` (map), `work/out` (results of each step). East and north are metres in the state's grid; `pack.py` turns them to true north and to Unreal's axes.

| Step | Script | What it does |
|---|---|---|
| 1 | `s0_crop`, `s1_lidar`, `s1_ground` | cuts the photos, reads the laser points, bare ground |
| 2 | `s2_roofs`, `s3_blocks`, `s3b_again`, `s3c_missing`, `s3d_big`, `s4_over` | the planes of every roof, then the blocks a house is made of |
| 3 | `s5_ortho`, `s6_mosaic`, `s6b_intensity`, `s7_feat`, `s8_class` | one picture from above (12.5 cm), then street, concrete, lawn, bed, water, wood for every 25 cm, also in the shade |
| 4 | `s9a_plan` (uses `walks`), `s17_marks`, `PLANNED=1 s9_fields`, `s10_ground`, `s11_maps <Art>` | streets, walks, drives as they were built, parking lots along their real kerbs; zebra crossings, stop lines and parking lines; the ground as models; its tint |
| 5 | `s12_trees`, `s13_fence`, `s13b_learn`, `s13c_lines`, `s14_cars` | where trees, fences and cars stand. The laser finds the sure fences, a small net learns from them what a fence looks like from above and finds the rest |
| 6 | `s18_chimneys` | what stands alone above a roof in the laser scan: 232 chimneys, beside a wall or through the roof |
| 7 | `s15_roofcolor`; `s16_wallcolor`, `s16b_sort` | the colour of every roof from above; the colours of walls from slanted photos (their shares go into `rules.py`) |
| 8 | `assemble.py <folder> [homes,ground,small]` | builds it all and writes the files |

`hints.py` reads the plan from above for each house: a drive that ends at a wall means a garage door there, a patio the door to the garden.

**To look at it:** `see.py` draws the finished files with Blender in half a minute; `versus.py` puts a real slanted photo above our scene from the same camera.

The builders: `rules.py` (what a house of this size and time has), `build_house.py` and `facade.py` (walls, windows, doors, roofs, gutters), `trees.py` (trees that grow), `props.py` (fences, mailboxes, lamps), `cars.py` (the game's own cars), `grass.py`. `preview.py` draws a model with Blender, `v_*.py` draw results on the photo.

**Slanted photos.** Kentucky also has them, most states don't. `synth.py` and `net.py` learn to find windows and doors in them. They serve as the truth to check the rules against; the rules alone make the neighbourhood that is shipped.
