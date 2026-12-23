# Pilot model

`pilot.glb` uses CC0 1.0 MakeHuman character assets. Its source is the [char-kit export at 4d24672](https://github.com/MMWilliams/char-kit/tree/4d246721857a3147bf36830442a98703191360fa/characters).

- `mh_1037.glb` supplies the body, eyes, `male_casualsuit05` clothes, and `short03` hair.
- `mh_1148.glb` supplies the `shoes02` footwear, fitted to the pilot's skeleton.

The bundle includes only the listed mesh, texture, and skeleton data. Earth Zoomies no longer ships this file: it is the source for `flyer.glb`. The jacket and denim textures were recolored, the shoes were fitted, and the remaining textures were resized for browser loading.

[MakeHuman CC0 license](https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.ASSETS.md) · [MakeHuman system asset catalog](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) · [char-kit credits](https://github.com/MMWilliams/char-kit/blob/4d246721857a3147bf36830442a98703191360fa/README.md#credits-and-licensing)

## Flyer model

`flyer.glb` is the character in the game. `tools/build-flyer.py` sculpts the body, suit, hair and goggles from scratch and reuses the head, eyes, hands and skeleton of `pilot.glb`. It is released under CC0 1.0 too. The suit colors and wear are painted in `src/flyer/look.js`.
