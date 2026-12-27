# MatchY-Match, web version: brief

- **Hook:** ten busy cartoon scenes, each hiding 10 to 23 things. Find them all.
- **Verb:** drag and pinch around the picture, tap the thing you spotted.
- **Feel:** calm and friendly. No timer, no score, no penalty for a wrong tap.
- **Depth:** Polished, at most 3 fix laps. **Autonomy:** two gates (plan approved 2026-12-26; next stop is the handoff).
- **Look reference (match it):** the Godot original, branch `godot`: picture edge to edge, white rail on the right with big item pictures, cream paper strip with an orange house button on the left, orange scrollbars, orange "Kaph" lettering.

## Must have
- Landscape, touch. All 10 levels free and open from the start.
- Same flow: home, list of scenes, opening pan across the picture, tap ring, found item darkens and pops, its rail picture is ticked and flies away, "Level complete", Next.
- New: soft sounds with a mute button; finished scenes are remembered.
- Fixes: Next works after scene 9; pinch zooms around the fingers; finished scenes stay finished.

## Avoid
Purchases, ads, links, timers, hint nagging, text a small child must read, network use.

## Data
1. **Level data** (`levels.js`, written by `tools/convert.py`, never by hand): `{ id, title, image, thumb, width, height, objects: [{ id, name, picture, shape: [[x, y], ...] }] }`. Shapes are in picture pixels from the top left. It knows nothing about Godot or the DOM.
2. **Run state** (memory): level, found ids in order, camera `{ x, y, zoom }`.
3. **Saved** (`localStorage["matchy-match:v1"]`): `{ done: [levelId], muted }`. Finds in an unfinished scene are not saved (Jamis, lap 7).

## Knobs (`CONFIG` in `game.js`)
`tapRadius` (picture px), `minTapRadius` (screen px), `dragSlop`, `maxZoom`, intro and found timings, sound volume.

## Win
Every object in the scene is found. There is no lose.

## Done when
- A script finds all 136 objects with real taps, at phone sizes, and each tap finds the object it aimed at.
- A first-time player finds the first object within 30 s without being told how.
- Nothing scrolls, selects or zooms the page itself; no console errors; runs inside the club's sandbox.
- Side by side with the original it is plainly the same game.
