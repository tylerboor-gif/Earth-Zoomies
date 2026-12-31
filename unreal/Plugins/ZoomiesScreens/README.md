# Zoomies Screens

The welcome screen, the menus and what is written on the picture in flight. The look is the browser game's: Barlow Condensed and DM Sans, white and lime on night blue.

- `SZoomiesScreens` is every page: welcome, pause, places, settings, controls, Google key, credits. It changes pages by itself, and asks an `IZoomiesScreensHost` for everything else.
- `SZoomiesFlightView` is the flight display. Fill in `FZoomiesFlightWords` each frame.
- `ZoomiesLook` has the colours, type and buttons. Sizes are pixels on a picture 1,080 high; Unreal scales them to the window.
- `ZoomiesPlanetView.h` moves the globe of the welcome screen, and ends exactly where the real Earth's camera begins a trip. `Art/globe.hlsl` draws it with the same sums, and `zoomies_screens_setup.py` makes its material. Without it, the screen shows the real globe.
- `ZoomiesHintCoach.h` decides which key to teach, and when. One at a time, never again once used.

The game's side is in `Source/EarthZoomies`: `ZoomiesScreensLink` answers the pages, `ZoomiesDisplay` fills the flight display, `ZoomiesPlayer` opens and closes them. Settings come from `UZoomiesSettings` and keys from `UZoomiesInput`, so a new setting or key shows here without a change.

`Tests/run.sh` tests the globe's path and the hints. The pages depend only on Slate, not on the engine, so they also run in a small program and can be photographed without a graphics card.

`Art/Earth.jpg`: NASA Blue Marble, from NASA EOSDIS GIBS. Fonts: SIL Open Font License, see `Resources/Fonts`.

Beware of short names in `.cpp` files: a Mac's own headers have a `Style`, among others.
