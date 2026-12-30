# Zoomies Quest

Quests for the wonders. The first one: Hermes, god of thieves, talks the player into stealing the flame of Zeus from the Hanging Gardens. It makes him fly faster for good.

**Status:** the whole quest is played from start to finish by `Tests/run.sh`, with the real flight model and Babylon's real walls. The Unreal code compiles on 5.9, the material code passes Unreal's shader compiler, and the signs, flame and rings were looked at in the browser game's gardens (`Tests/look.mjs`). Nothing here has run in Unreal yet.

## What happens

1. After 14 seconds of flying, wherever the player is, Hermes calls. Three gold rings lead towards the wonder. The last one throws him there. Within 12 km of the gate there are no rings.
2. He flies into the gate. The flame floats at the top of the garden, locked in four bronze hoops. A note from Zeus says in riddles in which order to light the four signs around the city.
3. Laser eyes light a sign, and so does flying through it. A wrong one puts them all out. After two wrong ones or 70 seconds Hermes points at the next sign.
4. Taking the flame wins the upgrade at once. Zeus throws lightning after him, which never hits, until he is out and away.
5. The upgrade, "Thunder start": Shift in the air sets off a burst of speed, and he builds up speed faster and gets faster. It is kept in the saved game `EarthZoomiesQuests`.

## A new quest

Add an entry to `Core/QuestList.h`: the wonder, the lines, the signs in the order that opens the lock, the prize, and the numbers of the flight that it changes (names from ZoomiesFlight's `Core/Tuning.h`). Never change an `id`: it is in people's saved games. Then run the tests, which check the data and play the quest through. The quests are offered in the order of the list, leaving out those that are won and those whose wonder isn't on the computer. At most six signs or rings show as dots.

## Joining it to the game

- `UZoomiesQuest` starts by itself. It finds the player's pawn by its `UZoomiesFlightComponent`.
- Listen to `OnThrown`: move the origin there and call the flight's `Launch`. If nobody listens, the player has to fly there himself.
- A button in a menu shows `GetButton()` and calls `PressButton()`, which may return a sentence to show. Without any wonder on the computer it says how to get one.
- A packaged game needs `+DirectoriesToAlwaysCook=(Path="/ZoomiesQuest")` in `DefaultGame.ini`.

## How it is made

- `Core/QuestPlay` has the rules in plain C++, in metres. It is told what is so in each frame and answers with events.
- `Core/QuestShapes.h` makes every shape by formula. There are no model files.
- `Private/QuestThings` puts them in the world, `Private/QuestTrail` is the fire behind him, `Private/QuestView` the words and the marker.
- Sounds come from `Tools/make_sounds.py`; nothing is recorded. Materials come from `Content/Python/zoomiesquest_setup.py`. Raise its `VERSION` after a change to either.
- Light goes through `EyeAdaptationInverse`, so that a strength of 1 is about white on the screen by day and by night.
- Babylon's sign places stand on its ziggurat, bridge, Ishtar Gate and palace. If those move, the signs must too: `Tests/boxes.mjs` writes the walls for the test.

## Look at first in Unreal

- Whether the signs and the flame are bright enough, and not too bright.
- Whether the last ring's throw arrives with the ground there. He stays up while it loads.
- Whether the words on the screen are in the way of the flight display.
