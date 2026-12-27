# Flyer model

`flyer.glb` is the character in the game. It is released under CC0 1.0. `tools/flyer/build.py` makes it from CC0 MakeHuman character data in the npm package [ara3d-data 1.4.0](https://www.npmjs.com/package/ara3d-data/v/1.4.0), whose license is CC0 1.0.

- From MakeHuman: the base body and its shape targets, skeleton weights, skin photograph, eyes, eyebrows, eyelashes and the `shoes03` leather.
- Made for Earth Zoomies: the body's proportions, the suit and its simulated folds, gloves, boot shafts, belt, strand hair, face and hand shapes, and all shaders. The suit's colors and wear are painted in `src/flyer/look.js`.

[MakeHuman CC0 license](https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.ASSETS.md)

- Walk, jog and run: motion capture of real people from Carnegie Mellon University, prepared by `tools/flyer/gait.py`. See [CMU-MOCAP.md](licenses/CMU-MOCAP.md).

## Earlier pilot model

`pilot.glb` uses CC0 1.0 MakeHuman character assets. Its source is the [char-kit export at 4d24672](https://github.com/MMWilliams/char-kit/tree/4d246721857a3147bf36830442a98703191360fa/characters).

- `mh_1037.glb` supplies the body, eyes, `male_casualsuit05` clothes, and `short03` hair.
- `mh_1148.glb` supplies the `shoes02` footwear, fitted to the pilot's skeleton.

The bundle includes only the listed mesh, texture, and skeleton data. Earth Zoomies no longer uses or ships this file. The jacket and denim textures were recolored, the shoes were fitted, and the remaining textures were resized for browser loading.

[MakeHuman CC0 license](https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.ASSETS.md) · [MakeHuman system asset catalog](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) · [char-kit credits](https://github.com/MMWilliams/char-kit/blob/4d246721857a3147bf36830442a98703191360fa/README.md#credits-and-licensing)
