# Forest (Three.js)

An interactive 3D forest walk built with Three.js. Procedural terrain, a sea shore with rain ripples, a campsite with people, a fire, and procedural trees from [`@dgreenheck/ez-tree`](https://github.com/dgreenheck/ez-tree) with built-in wind.

![Start screen](docs/screenshots/start.png)
![Campsite close-up](docs/screenshots/camp.png)
![Scene](docs/screenshots/scene.png)

## Features

- Procedural terrain, forest edge bounded by sea
- ~200 trees (6 kinds), with collision so you can't walk through them
- Wind sway on trees and grass
- Weather: Clear, Cloudy, Light rain, Storm, Fog, Snow
- Time of day: Morning, Noon, Evening, Night
- Sky with clouds, sun glow, god rays
- Campsite: two tents, campfire, two benches on a fallen log (1 man + 1 girl each)
- People randomly turn their heads toward you when you get close
- Birds, butterflies, fireflies, grass, flowers, rocks, path, shore foam
- Procedural sound with Web Audio (rain, thunder, waves, wind, fire, birds)
- Minimap (bottom-left)
- Desktop and mobile (touch Jump / Crouch buttons)

## Loading

Press **Start**: the scene is built step by step with a progress bar. When it says ready, press **Enter the forest**. Click the scene to lock the mouse; press **Esc** to release it and open the menu.

## Run

Requires Node.js 18+.

```bash
npm install
npm run dev      # development server
npm run build    # production build into dist/
npm run preview  # preview the production build
```

## Embed on a website

Built output is in `dist/` after `npm run build`. For a static site, serve that folder (use `npm run build -- --base ./` for relative paths).

To mount into an existing page, add a container with the id `forest`:

```html
<div id="forest"></div>
```

## Project structure

`src/main.js` is the orchestrator: it builds the scene in order, keeps the shared `world` object and runs the frame loop. Each area of the scene is its own module, built with `await buildX(world)`, which returns the values the other modules need.

| File | What it builds |
| --- | --- |
| `sky.js` | sky dome, sun glow, clouds |
| `textures.js` | procedural canvas textures |
| `environment.js` | terrain with the path, sea, wind shader, collision obstacles |
| `vegetation.js` | trees (ez-tree), rocks and logs, grass and flowers, shore foam |
| `camp.js` | fire, tents, benches |
| `people.js` + `characters.js` | seated rigged characters (Quaternius, CC0) |
| `creatures.js` | birds, butterflies, fireflies |
| `weather.js` | rain, snow, god rays, weather and time presets |
| `controls.js` | keyboard, mouse, touch, menu |
| `player.js` | movement and collision |
| `map.js` | mini map and big map |
| `audio.js` | Web Audio (no files) |
| `noise.js`, `terrain.js`, `config.js`, `geom.js` | shared maths, terrain height, constants, helpers |

## Controls

| Action | Desktop | Mobile |
| --- | --- | --- |
| Move | W A S D | Touch controls |
| Run | Shift | - |
| Jump | Space | Jump button |
| Crouch | C or Ctrl | Crouch button |
| Look around | Drag mouse | Drag |
| Menu | Esc | Menu button |
| Mouse look | Mouse move (after clicking the scene) | Drag |

## Stack

- [three](https://www.npmjs.com/package/three) 0.187
- [@dgreenheck/ez-tree](https://www.npmjs.com/package/@dgreenheck/ez-tree) 1.1
- [Vite](https://vitejs.dev/)
