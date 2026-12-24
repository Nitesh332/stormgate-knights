# Stormgate Knights

A single-player 3D medieval battle: Island against Coast, up to 200 warriors, three battlefields. Take every flag, or be the last side standing. Fallen soldiers stay dead; only the player returns.

**Play it now: https://stormgate-knights.vercel.app**

## Run it yourself

Double-click `play.command`, or run `npm start`. It needs Node.js and opens the game in your browser. No install step and no internet connection needed.

## Files

- `js/maps.js`: battlefields, collision, pathfinding
- `js/sim.js`: combat, weapons, flags and AI. It has no graphics, so tests run it directly
- `js/swing.js`: how weapons move, shared by the drawing and the hit test
- `js/ragdoll.js`: falling bodies
- `js/knight.js`: the soldiers' bodies and animation
- `js/world.js`: ground, castle, village, trees, grass, sea
- `js/render.js`, `js/fx.js`, `js/audio.js`: lighting pipeline, effects, sound
- `js/main.js`: camera, controls, menus

## Test

`npm test` runs the combat checks and four full AI battles side by side.

## Credits

Textures, sky, rocks, ferns, barrel, crate and door: [Poly Haven](https://polyhaven.com), CC0. Rendering: [three.js](https://threejs.org), MIT (`vendor/LICENSE`). Knights, buildings, trees and sounds are made in code.

## Phone files

Phones load a small copy of the pictures and models from `assets/lite`. After changing anything in `assets`, run `python3 tools/lite.py` and raise `V` in `js/assets.js`, because browsers keep these files.

## Costumes

`COSTUMES` in `js/knight.js` lists what the player can wear. The extra parts (capes, fur, horns, crown, plume) are built in `buildBody` and shown by costume number; the colours are in the steel and cloth materials in `js/main.js`. Each costume has a menu picture in `assets/costumes`. Costumes change only the looks.
