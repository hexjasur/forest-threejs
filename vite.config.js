import { defineConfig } from 'vite';

// ez-tree carries every bark texture inside its code. The game draws bark with the colour and normal
// maps only (src/trees.js) and plants no willows, so the other images become a single grey pixel.
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAICAgAAAACwAAAAAAQABAAACAkQBADs=';
const lightTrees = {
  name: 'light-trees',
  apply: 'build',
  transform: {
    filter: { id: /ez-tree\.es\.js$/ },
    handler(code){
      const unused = new Set();
      for(const [, kind, maps] of code.matchAll(/\b(birch|oak|pine|willow): \{([^}]*ao:[^}]*)\}/g))
        for(const [, map, name] of maps.matchAll(/(\w+): \w+\((\w+)/g)) if(kind === 'willow' || map === 'ao' || map === 'roughness') unused.add(name);
      if(unused.size !== 10) this.error('ez-tree changed: check its bark textures in vite.config.js');
      const out = code.replace(/([\w$]+) = "data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+"/g, (all, name) => unused.has(name) ? `${name} = "${PIXEL}"` : all);
      return { code: out, map: null };
    },
  },
};

// the physics engine is a separate file; ask for it at once instead of when the loading reaches it
const earlyPhysics = {
  name: 'early-physics',
  transformIndexHtml: { order: 'post', handler: (html, { bundle }) => Object.keys(bundle || {}).filter(f => /rapier.*\.js$/.test(f))
    .map(f => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: './' + f }, injectTo: 'head' })) },
};

export default defineConfig({ plugins: [lightTrees, earlyPhysics] });
