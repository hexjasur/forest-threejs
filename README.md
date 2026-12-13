# Forest (Three.js)

An interactive 3D forest walk built with Three.js. Procedural terrain, a sea shore with rain ripples, a campsite with people, a guitarist, a fire, and procedural trees from [`@dgreenheck/ez-tree`](https://github.com/dgreenheck/ez-tree) with built-in wind.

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
- Campsite: two tents, campfire, two benches on a fallen log (1 man + 1 girl each), a guitarist
- People randomly turn their heads toward you when you get close
- Birds, butterflies, fireflies, grass, flowers, rocks, path, shore foam
- Procedural sound with Web Audio (rain, thunder, waves, wind, fire, birds, guitar)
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
