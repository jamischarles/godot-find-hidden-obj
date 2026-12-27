# MatchY-Match

A hidden-object game: ten busy pictures, 136 things to find. Plain HTML, JavaScript and canvas, no build step, no network. It ships inside the Tiny Game Club app.

The original Godot game (App Store v2.2.0) is kept whole on the `godot` branch and the `godot-v2.2.0` tag, with its own README.

## Play it

    cd game && python3 -m http.server 8000

Open http://localhost:8000, landscape. `?level=03` opens scene 3 for testing and saves nothing.

## Rules as built

- All ten scenes are open from the start.
- Tap a thing in the picture to find it. It greys out, and its picture in the list on the right gets a tick.
- The strip on the left counts what you found ("4 of 12").
- Tapping a picture in the list only wiggles it, with a soft sound. It gives no hint.
- Pinch or scroll to zoom, drag to look around.
- Finding everything shows "Level complete" with a Next button. No timer, no wrong-tap penalty, no way to lose.
- Leaving a scene (Scenes, Exit, or closing the game) starts it again from nothing found. Pausing keeps your place.
- Finished scenes and the mute setting are remembered on the device.

## Where things are

| What | Where |
|---|---|
| Level data (outlines of every thing, in picture pixels) | `game/levels.js`, generated: do not edit by hand |
| Game code, with the feel numbers in `CONFIG` at the top | `game/game.js` |
| Converter from the Godot files to `game/` data and pictures | `tools/convert.py` (reads the `godot-v2.2.0` tag) |
| Tests | `tests/` |

## Tests

They expect Playwright in `../gameplay-labs/node_modules`.

    node tests/lint.js    # level data is sound
    node tests/smoke.js   # loads, touch, no page zoom or select
    node tests/solve.js   # finds all 136 things with real taps, at 3 screen sizes
    node tests/shots.js   # screenshots into tests/out/
