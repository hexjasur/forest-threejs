import * as THREE from 'three';
import { BushField } from 'three-buta';
import { CAMP, SEA_Y, SHORE_START } from './config.js';
import { PATH_X, gladeMask, groundHeight, inBeach, inBridgeZone } from './terrain.js';
import { rand } from './noise.js';
import { sfx } from './audio.js';
import { U } from './shared.js';

// Undergrowth: a BushField from three-buta. It handles the levels of detail, the wind and the bending;
// this file decides where bushes stand, what touches them, and adds the weather of the forest.
const KINDS = [
  { preset: 'green',  seed: 7,  w: 4 },
  { preset: 'green',  seed: 21, w: 3, height: 0.8, width: 1.25 },
  { preset: 'bloom',  seed: 12, w: 2 },
  { preset: 'berry',  seed: 5,  w: 2 },
  { preset: 'autumn', seed: 33, w: 1 },
  { preset: 'dark',   seed: 18, w: 0.6 },
];
const LEAF = [[0.42, 0.56, 0.16], [0.42, 0.56, 0.16], [0.34, 0.50, 0.16], [0.24, 0.46, 0.20], [0.82, 0.40, 0.10], [0.34, 0.12, 0.20]];
const COUNT = 190;

// snow on top, darker when wet
const weather = sh => {
  Object.assign(sh.uniforms, { uSnow: U.uSnow, uWet: U.uWet });
  sh.fragmentShader = 'uniform float uSnow, uWet;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `
    float snowK = uSnow * smoothstep(0.1, 0.7, normalize((vec4(normal, 0.0) * viewMatrix).xyz).y);
    diffuseColor.rgb = mix(diffuseColor.rgb * mix(1.0, 0.78, uWet), vec3(0.85, 0.89, 0.95), snowK * 0.75);`);
};

export async function buildBushes(world){
  const { logs, mushrooms, nearCamp, obstacles, report, rocks, scene } = world;
  await report('Bushes');
  const items = [], total = KINDS.reduce((a, k) => a + k.w, 0);
  // trunks, rocks, logs, tents: no bush grows through them, and none hides a mushroom
  const solid = [...obstacles, ...rocks.map(r => ({ x: r.x, z: r.z, r: r.s*0.6 })), ...logs.map(l => ({ x: l.x, z: l.z, r: l.len/2 })), ...mushrooms.map(m => ({ x: m.x, z: m.z, r: 0.6 }))];
  let tries = 0;
  while(items.length < COUNT && tries++ < 6000){
    // the first few ring the camp, one of each kind, so they are seen from the start
    const ring = items.length < KINDS.length, a = rand()*Math.PI*2, d = ring ? 9 + rand()*4 : 7 + Math.sqrt(rand())*(SHORE_START - 8);
    const x = Math.cos(a)*d + (ring ? CAMP.x : 0), z = Math.sin(a)*d + (ring ? CAMP.z : 0), y = groundHeight(x, z);
    if(y < SEA_Y + 1.1 || inBeach(x, z) || inBridgeZone(x, z) || nearCamp(x, z, 8.5) || Math.abs(x - PATH_X(z)) < 2.4) continue;
    if((!ring && rand() < gladeMask(x, z)*0.7) || solid.some(o => Math.hypot(o.x - x, o.z - z) < o.r + 0.5)) continue;
    let kind = 0, r = rand()*total; while(kind < KINDS.length - 1 && (r -= KINDS[kind].w) > 0) kind++;
    if(ring) kind = items.length;
    const j = 0.88 + rand()*0.28;
    items.push({ x, y: y - 0.04, z, scale: 0.62 + rand()*0.45, rotation: rand()*Math.PI*2, kind, color: new THREE.Color(j, j, j) });
  }
  const field = new BushField({ kinds: KINDS.map(({ w, ...k }) => ({ ...k, stems: 9 })), items, extend: weather });
  scene.add(field);

  // ---------- what pushes through them: the player, then everything that rolls and flies ----------
  const body = { position: new THREE.Vector3(0, -99, 0), radius: 0.36, height: 1.6 };
  let props = null, rustleT = 0, shedT = 0;
  field.onTouch = (it, contact, speed) => {
    const me = contact === body;
    if(!me && speed < 0.8) return;
    if(me) world.player.brush = 1;                 // branches slow the player down
    const { x, y, z } = contact.position, k = Math.min(1, speed/5);
    if(rustleT <= 0){ sfx.rustle(k, me ? 0 : Math.hypot(x - body.position.x, z - body.position.z)); rustleT = 0.30 - 0.14*k; }
    if(shedT <= 0){ world.fx.shed(x, y + (me ? 0.9 : contact.radius), z, LEAF[it.kind], 1 + Math.round(k*3)); shedT = 0.16; }
  };

  function updateBushes(dt, camera, focus, Q){
    const { phys, player } = world;
    props ??= phys.dynamics.map(d => ({ d, c: { position: new THREE.Vector3(), radius: d.r + 0.08, height: d.r*2 } }));
    for(const { d, c } of props) c.position.copy(d.mesh.position).setY(d.mesh.position.y - d.r);
    body.position.set(player.x, player.feet, player.z); body.height = player.crouching ? 1.0 : 1.6;
    field.contacts = world.entered ? [body, ...props.map(p => p.c)] : [];
    rustleT -= dt; shedT -= dt;
    player.brush = Math.max(0, (player.brush || 0) - dt*5);
    field.wind = U.uWind.value*1.4;
    field.distances = [Q.near*0.45, Q.mid*0.55, Q.mid*1.8];
    field.shadow = Q.shadowR > 0; field.shadowDistance = Q.shadowR*0.8;
    field.update(dt, camera, focus);
  }
  return { updateBushes, bushField: field, bushItems: items };
}
