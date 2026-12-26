# Forest (Three.js)

A small third-person forest game built with Three.js. You play a hooded ranger on a wooded island: walk through a dense meadow, sit by the campfire, kick the ball, stack crates, swim, and look for twelve mushrooms.

![Title screen](docs/screenshots/start.png)
![The camp](docs/screenshots/scene.png)
![Running past the camp](docs/screenshots/camp.png)
![Pause menu](docs/screenshots/menu.png)

## Features

- **Player**: walk, run (stamina), jump, sneak, swim, sit on the logs, first and third person, a camera that stops at trees and tents. Animation is computed per frame (`src/avatar.js`), without clips
- **Meadow** in the style of the ez-tree demo: about 225,000 textured tufts that follow the ground, sway in gusts and bend away from the player and moving objects. The same noise places the grass and the dirt in the ground texture
- **Trees**: 230 [ez-tree](https://github.com/dgreenheck/ez-tree) trees with three levels of detail and light through the leaves
- **Bushes**: 190 bushes grown with [three-buta](https://github.com/hexjasur/three-buta) (green, flowering, berry, autumn, dark), drawn with its `BushField` in three levels of detail; they part and spring back when the player or a ball goes through
- **Rare flowers**: 8 species, about 100 plants, modelled by [three-flora](https://github.com/hexjasur/three-flora) (Greig's tulip, blue poppy, chocolate cosmos, Middlemist camellia, bat flower, ghost orchid, rafflesia, titan arum). One of each grows near the camp; they sway in the wind, get wet and catch snow
- **Physics** (Rapier): kick and throw the ball, stack crates, roll barrels into the sea, where they float
- **Water** with waves, depth colour, foam and sky reflection
- **Weather**: clear, cloudy, rain, storm, fog, snow. Rain darkens the ground, snow settles on it
- **Time**: any hour on a slider, or a day and night cycle
- **Camp** with a fire you can light or put out, and people who look at you when you come close
- Bridge and an empty plaza on the west shore
- Compass, mini map, big map with a destination, mushroom counter
- Quality presets (Low to Ultra), dynamic resolution, field of view, sensitivity, volume. Settings are saved in the browser
- Sound made with Web Audio: steps by surface, impacts, splashes, rain, thunder, waves, gusts of wind with rustling leaves, fire, birds
- Desktop and touch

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

`src/main.js` is the orchestrator: it builds the scene in order, keeps the shared `world` object and runs the frame loop. Each area is its own module, built with `await buildX(world)`, which returns the values the other modules need.

| File | What it does |
| --- | --- |
| `quality.js` | graphics presets, dynamic resolution, saved settings |
| `shared.js`, `pool.js`, `load.js` | shared shader uniforms, instancing with levels of detail, model loading |
| `terrain.js`, `environment.js` | height, dirt and glade masks, terrain mesh |
| `grass.js`, `trees.js`, `bushes.js`, `scatter.js` | meadow and flowers, trees, bushes, rocks, logs and mushrooms |
| `flowers.js` | rare flowers from three-flora: where they grow, levels of detail, weather |
| `sky.js`, `water.js`, `weather.js`, `fx.js` | sky, sea, weather and time, particles |
| `physics.js`, `props.js` | Rapier world, balls, crates, barrels, firewood |
| `avatar.js`, `player.js` | the ranger's body and animation, movement and camera |
| `camp.js`, `people.js`, `characters.js`, `creatures.js`, `bridge.js` | camp, seated people, birds and insects, bridge |
| `controls.js`, `ui.js`, `map.js`, `styles.css` | input, menus and HUD, maps |
| `audio.js`, `wind.js` | Web Audio (no files) |
| `sculpture.js` | a sculpture, currently not placed |

## Controls

| Action | Desktop | Touch |
| --- | --- | --- |
| Move | W A S D | Drag on the left side |
| Look | Mouse | Drag on the right side |
| Run | Shift | Run |
| Jump | Space | Jump |
| Sneak | C or Ctrl | Sneak |
| Interact: pick up, sit, fire | E | The button names the action |
| Throw | F or left click | Throw |
| Greet | G | |
| First or third person | V | |
| Camera distance | Wheel | |
| Map | M | Tap the mini map |
| Menu | Esc | Menu |

## Stack

- [three](https://www.npmjs.com/package/three) 0.187
- [@dgreenheck/ez-tree](https://www.npmjs.com/package/@dgreenheck/ez-tree) 1.1
- [three-buta](https://www.npmjs.com/package/three-buta) 0.3 (bushes)
- [Rapier](https://rapier.rs/) 0.21 (physics)
- [Vite](https://vitejs.dev/)
- Grass, flower and rock models and ground textures: [ez-tree](https://github.com/dgreenheck/ez-tree) (MIT, licence in `public/models/nature`)
- Seated characters: Quaternius (CC0)

## License

The source code is under the [MIT License](LICENSE).

Models and textures keep their own terms and are not covered by it:

- `public/models/nature`, `public/models/grass.glb`, `public/textures`: ez-tree, MIT
- `public/models/bushes`: flo-bit low poly asset packs, CC0
- Seated characters in `public/models/people`: Quaternius, CC0
- `public/models/people/ranger.glb` and `public/models/sculpture*.glb`: no reuse licence is given here
