# Flyer model

`flyer.glb` is the character in the game. It is released under CC0 1.0. `tools/flyer/build.py` makes it from CC0 MakeHuman character data in the npm package [ara3d-data 1.4.0](https://www.npmjs.com/package/ara3d-data/v/1.4.0), whose license is CC0 1.0.

- From MakeHuman: the base body and its shape targets, skeleton weights, skin photograph, eyes, eyebrows, eyelashes and the `shoes03` leather.
- From Poly Haven, CC0: `denim.jpg` is [Denim Fabric 03](https://polyhaven.com/a/denim_fabric_03) in one picture: red is the brightness of the cloth (divided by 2.5), green and blue are the normal map's x and y. One tile is 27.1 cm wide.
- Made for Earth Zoomies: the body's proportions, the jacket and T-shirt with their simulated folds, the simulated hair and harem pants, buttons, face and hand shapes, and all shaders. Colors, seams, fading and dirt are painted in `src/flyer/look.js`.

[MakeHuman CC0 license](https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.ASSETS.md)

- Walk, jog and run: motion capture of real people from Carnegie Mellon University, prepared by `tools/flyer/gait.py`. See [CMU-MOCAP.md](licenses/CMU-MOCAP.md).

## Earlier pilot model

`pilot.glb` uses CC0 1.0 MakeHuman character assets. Its source is the [char-kit export at 4d24672](https://github.com/MMWilliams/char-kit/tree/4d246721857a3147bf36830442a98703191360fa/characters).

- `mh_1037.glb` supplies the body, eyes, `male_casualsuit05` clothes, and `short03` hair.
- `mh_1148.glb` supplies the `shoes02` footwear, fitted to the pilot's skeleton.

The bundle includes only the listed mesh, texture, and skeleton data. Earth Zoomies no longer uses or ships this file. The jacket and denim textures were recolored, the shoes were fitted, and the remaining textures were resized for browser loading.

[MakeHuman CC0 license](https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.ASSETS.md) · [MakeHuman system asset catalog](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) · [char-kit credits](https://github.com/MMWilliams/char-kit/blob/4d246721857a3147bf36830442a98703191360fa/README.md#credits-and-licensing)
