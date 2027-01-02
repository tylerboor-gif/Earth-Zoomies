# ZoomiesFlyer

The flyer: long dark hair, denim jacket, black T-shirt and purple harem pants, no cape. The face is his own.

`Content/Python/zoomiesflyer_setup.py` imports everything into `/ZoomiesFlyer/Flyer`. It needs the folder `Art/` here, which is too large for Git: unzip `flyer-art.zip` into this folder (it is in the project's files under `unreal/`, and belongs in the game's zip).

**Not compiled or tried in Unreal yet.** The code and the script are written from the documentation. The FBX files were opened again in Blender, where size, facing, textures and poses are right.

## What there is

| Asset | |
| --- | --- |
| `Meshes/SK_Flyer_Body` | head, neck and collar, all that he can't see of himself; shapes `blink`, `strain`, `alarm` |
| `Meshes/SK_Flyer_Clothes` | jacket, hands, buttons, T-shirt, shoes; shape `fist` |
| `Meshes/SK_Flyer_Pants` | harem pants, on a skeleton of their own |
| `Meshes/SK_Flyer_Hair` | about 3,400 hair cards |
| `Animations/A_Flyer_…` | 23 moves, 30 frames a second, in place |

- **Skeleton:** one for body, clothes and hair, so clothes and hair can follow the body with `SetLeaderPoseComponent`. Bones have the names of Unreal's mannequin (three spine bones, one neck bone, no fingers), so moves made for the mannequin can be retargeted.
- **Size:** centimetres, feet at zero, hips at 92, 174 tall with hair. On the flight pawn's `Body`, put him at Z = -92. The files face Y, like Epic's mannequin: turn the mesh by -90 degrees to face X.
- **Laser eyes:** bones `eye_l` and `eye_r` sit at the front of each pupil, X pointing out of the eye. Use them as sockets, by name. `M_Flyer_Eyes` has `LaserGlow` (0 to 1), `LaserColor` and `LaserBrightness`: make a dynamic material instance for the slot.
- **Hair:** 16 chains of four bones, `hair_00_0` to `hair_15_3`, hanging from `head`. The moves do not touch them.
- **Pants:** 219 bones, `cloth_<leg>_<row>_<column>`, each one point of the cloth, all below `root`. Nothing moves them but `ZoomiesPantsComponent`.

## Putting him on the pawn

`UZoomiesCharacterComponent` (`ZoomiesCharacterComponent.h`) is a scene component. Attach it to the flight pawn's `Body`, at zero. When play begins it adds the four meshes below itself, reads `UZoomiesFlightComponent::GetState()`, mixes the moves, swings the hair and the pants, blinks and pulls faces. It follows the visibility of `Body`. If any asset is missing it writes one warning and does nothing. Assets are found by path, so a packaged game needs `/ZoomiesFlyer` in `DirectoriesToAlwaysCook`.

- `Core/FlyerMoves.h`: which moves, how much of each. `Core/FlyerHair.h`: the hair, after `src/flyer/hair.js`. `Core/FlyerPants.h`: the cloth of the pants, after `src/flyer/pants.js`, on the cage in `FlyerPantsCage.h` (written by `export.py`). All are plain C++: `sh Tests/run.sh`.
- `ZoomiesChuteComponent`: the parachute, drawn from `Canopy`: it opens, hangs, folds up and drifts off when cut, and settles on the ground after a landing. The shape is `Core/FlyerChute.h`.
- `ZoomiesCharacterAnim`: mixes the moves without an animation blueprint.
- **Through his own eyes** (`IsFirstPerson()` of the camera): body and hair are hidden and keep their shadow. In the first fall he plays `FirstFallEyes`, made for a camera 162 cm up and 10 cm ahead, and a few thin strands whip through the picture (`looseLock`).
- **Shadow:** every part hangs from the clothes, so that he casts one sharp shadow of his own.
- `ZoomiesHairComponent`, `ZoomiesPantsComponent`: worked out around him, so that his speed comes in only as wind; the world's moving origin does not disturb it.

## Moves

How he carries himself: calm and cool, nothing to prove. Hands low, no gesture that isn't needed. Only the first fall is a panic.

Walk, jog and sprint all start with the left foot farthest forward, so they blend in step.

Looping: `Idle`, `Walk` (1.9 m/s), `Jog` (an easy run, 3.2), `Sprint` (21.6), `Hover`, `FlySlowClumsy`, `FlySlowSteady`, `FlyFast`, `Boost`, `OpeningFall`, `Parachute`.
Once: `Launch` (1.6 s), `Jump` (0.9), `Brake` (1.5), `SuperheroLanding` (2.0, from impact), `Knockback` (1.1).

`OpeningFall` is any fall but the first one, which is `FirstFallEyes` from inside and outside. `ZoomiesCharacterAnim` turns his head and a little of his shoulders to where the player looks, so that his head leads a turn.

In the air he is upright, because the pawn's `Body` does the leaning; his head already looks along the flight. On the ground and in the landing his own lean and height are in the move.

## Making them again

With the game's dev server on port 3000, from the repository's root:

```sh
node tools/flyer/unreal/bake.cjs tools/flyer/unreal/jobs.json /tmp/bake
python3 tools/flyer/unreal/pictures.py /tmp/bake /tmp/art/Textures
python3 tools/flyer/unreal/export.py clips.json /tmp/art     # pip install bpy; also writes Core/FlyerPantsCage.h
python3 tools/flyer/unreal/stitches.py /tmp/art/Textures/T_Flyer_Jacket_BC.png                                  # once each,
python3 tools/flyer/unreal/leather.py /tmp/art/Textures/T_Flyer_Shoes_BC.png /tmp/art/Textures/T_Flyer_Shoes_N.png  # after pictures.py
```

`clips.json` holds the moves recorded from the browser game. It is in `flyer-art.zip`. His calm moves (standing, walking, the easy run, hover, flight, launch, brake, hop, fall) are made in `calm.py`, which also quiets the arms of the recorded sprint. The five in the water are written by hand in `tools/flyer/unreal/swim.py`, and `FirstFallEyes`, `Dive` and `SuperheroLanding` in `drama.py`; to make only those, put `-` for `clips.json` and their names after the folder.

Licences: everything is CC0 or made for this game, see `assets/PILOT-LICENSE.md`. Walk, jog and sprint come from Carnegie Mellon's motion capture, free to use (`assets/licenses/CMU-MOCAP.md`).
