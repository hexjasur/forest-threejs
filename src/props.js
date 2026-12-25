import * as THREE from 'three';
import { CAMP, SEA_Y, BRIDGE } from './config.js';
import { groundHeight } from './terrain.js';

// Things that obey physics: kick the ball, stack or throw crates, roll barrels into the sea (they float).
export async function buildProps(world){
  const { barkTex, makeTex, phys, report, scene } = world;
  await report('Props');
  const { R } = phys;
  let s = 11; const rnd = () => (s = s*16807 % 2147483647) / 2147483647;   // own stream: keeps the forest layout stable

  const plankT = makeTex(256, 256, (g, w, h) => {
    for(let i = 0; i < 5; i++){
      const v = 150 + rnd()*40; g.fillStyle = `rgb(${v|0},${v*0.74|0},${v*0.48|0})`; g.fillRect(0, i*h/5, w, h/5);
      for(let k = 0; k < 26; k++){ g.strokeStyle = `rgba(70,42,20,${0.08 + rnd()*0.16})`; g.beginPath(); const y = (i + rnd())*h/5; g.moveTo(0, y); g.bezierCurveTo(w*0.3, y + rnd()*8 - 4, w*0.6, y + rnd()*8 - 4, w, y); g.stroke(); }
      g.fillStyle = 'rgba(30,18,8,0.75)'; g.fillRect(0, i*h/5, w, 3);
    }
    g.lineWidth = 30; g.strokeStyle = '#8a6239'; g.strokeRect(14, 14, w - 28, h - 28);
    g.lineWidth = 3; g.strokeStyle = 'rgba(40,22,8,0.7)'; g.strokeRect(30, 30, w - 60, h - 60); g.strokeRect(2, 2, w - 4, h - 4);
    g.fillStyle = '#3a3633'; for(const [x, y] of [[14,14],[w-14,14],[14,h-14],[w-14,h-14]]){ g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
  });
  const staveT = makeTex(512, 128, (g, w, h) => {
    for(let i = 0; i < 16; i++){ const v = 118 + rnd()*36; g.fillStyle = `rgb(${v|0},${v*0.68|0},${v*0.42|0})`; g.fillRect(i*w/16, 0, w/16, h); g.fillStyle = 'rgba(25,14,6,0.7)'; g.fillRect(i*w/16, 0, 2, h); }
    g.fillStyle = '#4b4c4e'; for(const y of [10, 40, 80, 108]) g.fillRect(0, y, w, 10);
  });
  // football: dark pentagons on white, found from the directions of an icosahedron's corners
  const ico = new THREE.IcosahedronGeometry(1, 0).attributes.position, dirs = [];
  for(let i = 0; i < ico.count; i++){ const v = new THREE.Vector3().fromBufferAttribute(ico, i).normalize(); if(!dirs.some(d => d.dot(v) > 0.99)) dirs.push(v); }
  const ballGeo = new THREE.IcosahedronGeometry(0.17, 12), col = new Float32Array(ballGeo.attributes.position.count*3), v = new THREE.Vector3();
  for(let i = 0; i < col.length/3; i++){
    v.fromBufferAttribute(ballGeo.attributes.position, i).normalize();
    const dots = dirs.map(d => d.dot(v)).sort((a, b) => b - a), c = dots[0] > 0.945 ? 0.05 : (dots[0] - dots[1] < 0.03 && dots[0] < 0.945) ? 0.42 : 0.92;
    col[i*3] = col[i*3+1] = col[i*3+2] = c;
  }
  ballGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));

  const M = {
    crate: new THREE.MeshLambertMaterial({ map: plankT }),
    barrel: new THREE.MeshLambertMaterial({ map: staveT }),
    lid: new THREE.MeshLambertMaterial({ color: 0x8a6a45 }),
    ball: new THREE.MeshLambertMaterial({ vertexColors: true }),
    log: new THREE.MeshLambertMaterial({ map: barkTex, color: 0xd8cbb8 }),
    cut: new THREE.MeshLambertMaterial({ color: 0xc39c68 }),
  };
  const G = {
    barrel: new THREE.LatheGeometry([[0.25,-0.42],[0.29,-0.25],[0.31,0],[0.29,0.25],[0.25,0.42]].map(p => new THREE.Vector2(...p)), 18),
    lid: new THREE.CircleGeometry(0.25, 18).rotateX(-Math.PI/2),
    log: new THREE.CylinderGeometry(0.095, 0.105, 0.95, 9),
  };
  const put = (mesh, x, z, up, y = groundHeight(x, z)) => { mesh.position.set(x, y + up, z); mesh.traverse(o => { if(o.isMesh) o.castShadow = o.receiveShadow = true; }); scene.add(mesh); return mesh; };

  const crate = (x, z, size, up = 0, ry = 0, y) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), M.crate); m.rotation.y = ry;
    return phys.addDynamic(put(m, x, z, size/2 + 0.02 + up, y), R.ColliderDesc.cuboid(size/2, size/2, size/2), { mass: 14*size*size*size*4, r: size/2, float: 1.9, name: 'Crate', kind: 'wood' });
  };
  const barrel = (x, z, y) => {
    const m = new THREE.Group(); const top = new THREE.Mesh(G.lid, M.lid); top.position.y = 0.40; const bot = top.clone(); bot.rotation.x = Math.PI; bot.position.y = -0.40;
    m.add(new THREE.Mesh(G.barrel, M.barrel), top, bot);
    return phys.addDynamic(put(m, x, z, 0.44, y), R.ColliderDesc.cylinder(0.42, 0.29), { mass: 16, r: 0.34, float: 2.2, ang: 0.8, name: 'Barrel', kind: 'wood' });
  };
  const ball = (x, z, y) => phys.addDynamic(put(new THREE.Mesh(ballGeo, M.ball), x, z, 0.2, y), R.ColliderDesc.ball(0.17), { mass: 0.8, r: 0.17, float: 4, bounce: 0.68, ang: 0.9, friction: 0.5, name: 'Ball', kind: 'ball' });
  const firewood = (x, z, up, ry) => {
    const m = new THREE.Mesh(G.log, [M.log, M.cut, M.cut]); m.quaternion.setFromEuler(new THREE.Euler(0, ry, Math.PI/2));
    return phys.addDynamic(put(m, x, z, 0.11 + up), R.ColliderDesc.cylinder(0.475, 0.1), { mass: 4, r: 0.1, float: 2, name: 'Firewood', kind: 'log' });
  };

  // around the camp
  ball(CAMP.x - 5.2, CAMP.z + 7.4);
  crate(CAMP.x + 4.7, CAMP.z + 4.6, 0.7, 0, 0.3); crate(CAMP.x + 5.6, CAMP.z + 4.2, 0.7, 0, -0.2); crate(CAMP.x + 5.1, CAMP.z + 4.4, 0.6, 0.76, 0.6);
  barrel(CAMP.x + 6.5, CAMP.z + 5.2);
  const wx = CAMP.x - 3.9, wz = CAMP.z + 5.0;
  for(const [i, up] of [[-1, 0], [0, 0], [1, 0], [-0.5, 0.2], [0.5, 0.2], [0, 0.4]]) firewood(wx, wz + i*0.23, up, 0);
  // on the plaza, on the bridge, and drifting off the beach
  const P = BRIDGE.DECK_Y + 0.05;
  ball(BRIDGE.PLAZA_X + 6, 4, P);
  for(let i = 0; i < 3; i++) crate(BRIDGE.PLAZA_X + 13, -5 + i*0.86, 0.8, 0, 0, P);
  for(let i = 0; i < 2; i++) crate(BRIDGE.PLAZA_X + 13, -4.57 + i*0.86, 0.8, 0.83, 0, P);
  crate(BRIDGE.PLAZA_X + 13, -4.14, 0.8, 1.66, 0, P);
  barrel(BRIDGE.PLAZA_X - 12, 6, P); barrel(BRIDGE.PLAZA_X - 12.8, 6.5, P);
  for(const [d, a] of [[118, 1.1], [121, 1.25]]) barrel(Math.cos(a)*d, Math.sin(a)*d, SEA_Y);
  crate(Math.cos(1.17)*116, Math.sin(1.17)*116, 0.7, 0, 0.4, SEA_Y);
  phys.index();
  return {};
}
