import * as THREE from 'three';
import { Flower } from 'three-flora';
import { CAMP, SEA_Y, SHORE_START } from './config.js';
import { PATH_X, dirtMask, gladeMask, groundHeight, inBeach, inBridgeZone } from './terrain.js';
import { Pool } from './pool.js';
import { U } from './shared.js';

// Rare flowers from three-flora. The library models one plant of each species;
// this file decides where they grow, draws the copies with a Pool and adds the weather of the forest.
// where: meadow = open glades, shade = beside a trunk, soil = bare earth.
// sink hides the little mound of earth the models stand on; solid = radius of something you bump into.
const KINDS = [
  { species: 'tulip',     seed: 7,  where: 'meadow', groups: 7, each: 5, scale: 0.55, sink: 0.10 },
  { species: 'poppy',     seed: 4,  where: 'meadow', groups: 5, each: 4, scale: 0.60, sink: 0.10 },
  { species: 'cosmos',    seed: 7,  where: 'meadow', groups: 5, each: 3, scale: 0.60, sink: 0.10 },
  { species: 'camellia',  seed: 7,  where: 'shade',  groups: 6, each: 1, scale: 0.95, sink: 0.10 },
  { species: 'bat',       seed: 7,  where: 'shade',  groups: 6, each: 2, scale: 0.70, sink: 0.10 },
  { species: 'orchid',    seed: 7,  where: 'shade',  groups: 5, each: 1, scale: 0.85, sink: 0.03, solid: 0.2 },
  { species: 'rafflesia', seed: 7,  where: 'soil',   groups: 6, each: 1, scale: 0.80, sink: 0.05 },
  { species: 'titan',     seed: 7,  where: 'shade',  groups: 4, each: 1, scale: 1.70, sink: 0.10, solid: 0.22 },
];
const GLOW = 0.4;                                  // sunlight through the petals at noon

// its own sequence: planting flowers must not move the trees, bushes and grass that share rand()
let seed = 20261226;
const rand = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// snow on top, darker when wet; added after the library's own shader changes
function addWeather(mat){
  const own = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, renderer) => {
    own.call(mat, sh, renderer);
    Object.assign(sh.uniforms, { uSnow: U.uSnow, uWet: U.uWet });
    sh.fragmentShader = 'uniform float uSnow, uWet;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float snowK = uSnow * smoothstep(0.1, 0.7, normalize((vec4(normal, 0.0) * viewMatrix).xyz).y);
      diffuseColor.rgb = mix(diffuseColor.rgb * mix(1.0, 0.78, uWet), vec3(0.85, 0.89, 0.95), snowK * 0.75);`);
  };
  mat.customProgramCacheKey = () => 'rare-flower';
}

// a light copy for the distance and for shadows: vertices that share a small cell and face the same way become one
function lighter(geo, cell){
  const P = geo.attributes.position, N = geo.attributes.normal, first = new Map(), to = new Uint32Array(P.count), index = [];
  for(let i = 0; i < P.count; i++){
    const key = [P.getX(i), P.getY(i), P.getZ(i)].map(v => Math.round(v/cell)).join() + (N.getX(i) > 0) + (N.getY(i) > 0) + (N.getZ(i) > 0);
    if(!first.has(key)) first.set(key, i);
    to[i] = first.get(key);
  }
  const src = geo.index, seen = new Set(), count = src ? src.count : P.count, at = i => to[src ? src.getX(i) : i];
  for(let i = 0; i < count; i += 3){
    const a = at(i), b = at(i + 1), c = at(i + 2), key = [a, b, c].sort((x, y) => x - y).join();
    if(a === b || b === c || a === c || seen.has(key)) continue;
    seen.add(key); index.push(a, b, c);
  }
  // only the vertices still in use, in the order they are drawn
  const used = [...new Set(index)], slot = new Map(used.map((v, i) => [v, i])), out = new THREE.BufferGeometry();
  for(const [name, a] of Object.entries(geo.attributes)){
    const data = new a.array.constructor(used.length*a.itemSize);
    used.forEach((v, i) => { for(let c = 0; c < a.itemSize; c++) data[i*a.itemSize + c] = a.array[v*a.itemSize + c]; });
    out.setAttribute(name, new THREE.BufferAttribute(data, a.itemSize, a.normalized));
  }
  return out.setIndex(index.map(v => slot.get(v)));
}

export async function buildFlowers(world){
  const { bushItems, logs, mushrooms, nearCamp, obstacles, report, rocks, scene, trunks } = world;
  await report('Rare flowers');
  const taken = [...obstacles, ...rocks.map(r => ({ x: r.x, z: r.z, r: r.s*0.6 })), ...logs.map(l => ({ x: l.x, z: l.z, r: l.len/2 })),
    ...mushrooms.map(m => ({ x: m.x, z: m.z, r: 0.5 })), ...bushItems.map(b => ({ x: b.x, z: b.z, r: b.scale*0.9 }))];
  const free = (x, z, r) => groundHeight(x, z) > SEA_Y + 1.2 && !inBeach(x, z) && !inBridgeZone(x, z) && !nearCamp(x, z, 9.5)
    && Math.abs(x - PATH_X(z)) > 1.9 && !taken.some(o => Math.hypot(o.x - x, o.z - z) < o.r + r);
  const fits = (where, x, z) => where === 'soil' ? dirtMask(x, z) > 0.6 : dirtMask(x, z) < 0.35 && (where === 'shade' || gladeMask(x, z) > 0.4);

  const spots = [], Y = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  const kinds = KINDS.map((kind, index) => {
    const flower = new Flower({ species: kind.species, seed: kind.seed });
    addWeather(flower.material);
    const geo = flower.geometry; geo.computeBoundingBox(); geo.computeBoundingSphere();
    const box = geo.boundingBox, items = [], half = Math.min(0.55, Math.max(box.max.x, box.max.z)*0.6)*kind.scale;
    let groups = 0;
    for(let t = 0; groups < kind.groups && t < 6000; t++){
      // the first group of every species stands around the camp, so all of them are easy to find
      const ring = groups === 0 && t < 1500, a = rand()*Math.PI*2, d = ring ? 10 + rand()*7 : 8 + Math.sqrt(rand())*(SHORE_START - 14);
      let cx = Math.cos(a)*d + (ring ? CAMP.x : 0), cz = Math.sin(a)*d + (ring ? CAMP.z : 0);
      if(kind.where === 'shade' && !ring){ const tr = trunks[Math.floor(rand()*trunks.length)], off = tr.r + 0.9 + rand()*0.9; cx = tr.x + Math.cos(a)*off; cz = tr.z + Math.sin(a)*off; }
      if(!(ring && kind.where !== 'soil' ? dirtMask(cx, cz) < 0.35 : fits(kind.where, cx, cz)) || !free(cx, cz, half)) continue;
      if(spots.some(o => Math.hypot(o.x - cx, o.z - cz) < (o.index === index ? 16 : 3))) continue;
      spots.push({ x: cx, z: cz, index }); groups++;
      for(let i = 0, k = 0; i < kind.each && k < 40; k++){
        const b = rand()*Math.PI*2, far = i ? 0.45 + rand()*0.9 : 0, x = cx + Math.cos(b)*far, z = cz + Math.sin(b)*far;
        if(!free(x, z, half*0.8)) continue;
        const sc = kind.scale*(0.85 + rand()*0.3), y = groundHeight(x, z) - kind.sink*sc;
        q.setFromAxisAngle(Y, rand()*Math.PI*2);
        items.push({ species: kind.species, m: new THREE.Matrix4().compose(p.set(x, y, z), q, s.setScalar(sc)), x, y, z, r: geo.boundingSphere.radius*sc*1.1, cy: geo.boundingSphere.center.y*sc });
        taken.push({ x, z, r: half*0.8 });
        if(kind.solid) obstacles.push({ x, z, r: kind.solid*sc, h: box.max.y*sc + 0.6 });
        i++;
      }
    }
    const near = { geo, mat: flower.material }, far = { geo: lighter(geo, 0.05), mat: flower.material };
    return { flower, items, pool: new Pool(scene, items, [{ parts: [near] }, { parts: [far] }], [far]) };
  });

  function updateFlowers(dt, frustum, cam, focus, Q){
    const { cur } = world;
    for(const { flower, pool } of kinds){
      flower.wind = U.uWind.value*1.5;
      flower.sun.copy(cur.dir);
      flower.uniforms.uGlow.value = GLOW*cur.day*Math.min(1, cur.sunI)*(1 - 0.8*cur.cover*cur.cover);
      flower.update(dt);
      pool.update(frustum, cam, [Q.near*0.4, Q.mid], focus, Q.shadowR*0.6);
    }
  }
  return { updateFlowers, rareFlowers: kinds.flatMap(k => k.items) };
}
