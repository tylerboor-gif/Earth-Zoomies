# Zoomies Quest

Quests for the wonders. The first one: Hermes, god of thieves, talks the player into stealing the flame of Zeus from the Hanging Gardens. It makes him fly faster for good.

**Status:** the whole quest is played from start to finish by `Tests/run.sh`, with the real flight model and Babylon's real walls, also by someone who does everything wrong.

## What happens

1. After 25 seconds of flying, wherever the player is, Hermes calls. Three gold rings lead towards the wonder. The last one throws him there, as a trip like any other (`UZoomiesStage::Go`). Within 12 km of the gate there are no rings.
2. He flies into the gate. The flame floats at the top of the garden, locked in four bronze hoops. A note from Zeus says in riddles in which order to light the four signs around the city.
3. The gate's own line (where he is, how he gets back) stands alone for nine seconds; then Hermes speaks, or at once when something happens. Laser eyes light a sign, and so does flying through it. A wrong one puts them all out. After two wrong ones or 70 seconds Hermes points at the next sign.
4. Taking the flame wins the upgrade at once. Zeus throws lightning after him, which never hits, until he is out and away.
5. The upgrade, "Thunder start": Shift in the air sets off a burst of speed, and he builds up speed faster and gets faster. It is kept in the saved game `EarthZoomiesQuests`.

## Nobody gets stuck in it

- One key (Q, can be changed) puts the quest away at any step, with everything of it on the screen, and takes it up again. So does the page "Quest" behind Esc, which also starts it over and switches the prize off and on.
- It runs only while the game's stage is Free and no screen is open: never in the first fall, on a trip or behind a menu.
- Whoever lets the rings be gets them once more in front of him, and then Hermes leaves him in peace. The same goes for whoever doesn't go into the gate for four minutes, or can't because it never opens. He calls at most twice in a game by himself. Q brings the rings to wherever the player is.
- Signs go on burning when he leaves, travels, falls out or quits. From the fourth mistake on a wrong sign puts nothing out.
- The lightning only looks dangerous, and ends after 75 seconds or 8 km from the gate. The prize is his from the moment he touches it.
- Without the wonder on the computer nothing begins, and Q says why. `-NoQuest` leaves all of it out.

## A new quest

Add an entry to `Core/QuestList.h`: the wonder, the lines, the signs in the order that opens the lock, the prize, and the numbers of the flight that it changes (names from ZoomiesFlight's `Core/Tuning.h`). Never change an `id`: it is in people's saved games. Then run the tests, which check the data and play the quest through. The quests are offered in the order of the list, leaving out those that are won and those whose wonder isn't on the computer. At most six signs or rings show as dots.

## How it joins the game

- `UZoomiesQuest` starts by itself. It finds the player's pawn by its `UZoomiesFlightComponent`.
- The key is the control "Quest" in ZoomiesCore's table; the player's controller calls `Toggle()`, and `SetScreenOpen()` each frame.
- The page in ZoomiesScreens gets its words from `GetTitle`, `GetLine` and the rest, through `ZoomiesScreensLink`.
- A packaged game needs `+DirectoriesToAlwaysCook=(Path="/ZoomiesQuest")` in `DefaultGame.ini`.
- Every step is a line in the log that begins with "Quest:".

## How it is made

- `Core/QuestPlay` has the rules in plain C++, in metres. It is told what is so in each frame and answers with events.
- `Core/QuestShapes.h` makes every shape by formula. The signs are cut stones in a bronze frame. There are no model files.
- `Private/QuestThings` puts them in the world, `Private/QuestTrail` is the fire behind him, `Private/QuestView` the words and the marker.
- Sounds come from `Tools/make_sounds.py`; nothing is recorded. Materials come from `Content/Python/zoomiesquest_setup.py`. Raise its `VERSION` after a change to either.
- Light goes through `EyeAdaptationInverse`, so that a strength of 1 is about white on the screen by day and by night.
- Babylon's sign places stand on its ziggurat, bridge, Ishtar Gate and palace. If those move, the signs must too: `Tests/boxes.mjs` writes the walls for the test.
