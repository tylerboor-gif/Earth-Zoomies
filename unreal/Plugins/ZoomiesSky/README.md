# ZoomiesSky

The light of the whole outdoors: the sun's color, the light in the shade, clouds and their shadows, haze, exposure, and the finish of the picture.

- `AZoomiesSky::Make` takes the sun, the sky's light and the air from `ZoomiesGlobe`, which places them. This plugin never talks to Cesium. It makes the clouds, a weak second light and the one post process volume of the outdoors. **Don't add another one, and don't set exposure elsewhere.**
- `-NoSky` leaves all of it out. `ZoomiesGlobe::LightPlainly` then gives a plain sun, sky and exposure.
- `zoomies.Sky` says how rich it may be: 0 no clouds, 1 plain, 2 normal, 3 rich. ZoomiesPace sets it with every look. It changes in flight and compiles nothing.
- `zoomies.SkyTry Name Value [Name Value]` tries another number while the game runs. A wrong name lists them all. `Again` puts everything back. The numbers are `FLook` in `ZoomiesSky.h`.

## Light

Units are real: lux and candelas a square metre. The sun has 111,000 lux before the air, and the exposure stays between 12.5 and 13.9 EV, so the eye opens a little in the shade. The sun is a little golden, as in the browser version; the haze gets the opposite color, so the sky stays blue. More than .1 of exposure bias burns out concrete and lawns.

- **Light from below.** Unreal takes the lower half of the sky's light as an absolute brightness. It was .25, which is black, and that is why shade looked flat and blue. Sunlit ground has about 3,300.
- **Across the street.** Sunlit walls light the ones in the shade. Without Lumen a weak light without shadows or shine stands in for that, from the side away from the sun.
- **Under a cloud.** Seen from the ground a cloud takes only `Shade` of the sun, or the lawn turns as dark as dusk. From 1,200 m up it takes all of it, or the clouds' shadows no longer read on the land. In between it changes in steps.
- Where Lumen runs (land made of finished models), both are off or turned down, or light would bounce twice. Shade still came out darker there than in the browser version, so `LumenSkyLight` and `LumenLow` take the place of `SkyLight` and `Low`. Both were tried in the test area; look at a wonder before they return.

## Clouds

Unreal's volumetric clouds, with a material and light of our own (`zoomiessky_setup.py`).

- Heaps come from one picture of 26 km (`T_Sky_Heaps`), thinned and thickened over 208 km, and are eaten into by a cube of billows (`T_Sky_Billows`). `Tools/bake.py` makes both.
- The material works out its light itself, with 2 to 4 looks towards the sun, and hands it over as a glow. Unreal's own way needs a sharp shadow map for the clouds alone. The shadow map here is only for the land, so it can be small.
- Steps are short (36 m), or the clouds turn to crumbs in a fast fall. Within 3 km they thin out, so that he falls through mist and not through grain.
- Turning fast, and his arms before the eye in the first fall, showed the clouds in squares, because Unreal fills in three of four points from the frames before. `Whirl` does without those frames then: the clouds are soft for that time. In the first fall the sun also has no contact shadows, which drew dark dashes on his hands. `r.VolumetricRenderTarget.Mode 1` has no such fault at all, but draws four times as many points.
- They float 1,450 m above the ground of the place, 950 m deep, so the first fall from 2,400 m starts level with their tops. While he is in space they gather so that he falls through a gap with sun in it: `Tools/gap.py` found it. Wind moves them 7 m a second: in the cloud's slow test pictures many minutes pass, so there the gap has blown away.
- Above 22 km they fade, and from 50 km there are none. They keep their places when the world's origin moves.
