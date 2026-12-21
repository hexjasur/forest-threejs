import * as THREE from 'three';
import { BRIDGE } from './config.js';
import { getHeight } from './terrain.js';
import { hash } from './noise.js';

// bridge + plaza: built from main.js after the terrain (the terrain itself is flattened in terrain.js).
// hash() is used for textures on purpose: it does not touch the seeded rand() stream the forest relies on.
// the plaza is a flat asphalt area with parking rows; the deck is two lanes with a concrete median,
// guard rails and lamps; the far end is closed with a striped barrier, a STOP sign per lane and a ROAD CLOSED plate.
export async function buildBridge(world){
  const { obstacles, renderer, report, scene } = world;
  await report('Bridge');
  const { X0, X1, HALF_W, DECK_Y, PLAZA_X, PLAZA_HX, PLAZA_HZ } = BRIDGE;
  const L = X0 - X1;                 // deck length
  const XC = (X0 + X1) / 2;          // deck centre x
  const group = new THREE.Group();
  scene.add(group);

  // ---------- materials ----------
  const aniso = renderer.capabilities.getMaxAnisotropy();
  function canvasTex(w, h, draw){
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = aniso; t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  const asphaltTex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#3d4043'; g.fillRect(0, 0, w, h);
    for(let i = 0; i < 2600; i++){
      const v = hash(i, 3);
      g.fillStyle = v < 0.5 ? 'rgba(18,20,22,0.35)' : 'rgba(130,134,136,0.16)';
      g.fillRect(hash(i, 1) * w, hash(i, 2) * h, 1 + hash(i, 4) * 2, 1 + hash(i, 5) * 2);
    }
  });
  const stopTex = canvasTex(256, 256, (g, w, h) => {
    const cx = w / 2, cy = h / 2, R = 124;
    g.beginPath();
    for(let i = 0; i < 8; i++){
      const a = Math.PI / 8 + i * Math.PI / 4;
      g[i ? 'lineTo' : 'moveTo'](cx + R * Math.cos(a), cy + R * Math.sin(a));
    }
    g.closePath();
    g.fillStyle = '#c8102e'; g.fill();
    g.lineWidth = 10; g.strokeStyle = '#ffffff'; g.stroke();
    g.fillStyle = '#ffffff'; g.font = 'bold 66px Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('STOP', cx, cy + 4);
  });
  const closedTex = canvasTex(512, 160, (g, w, h) => {
    g.fillStyle = '#b3191f'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#ffffff'; g.lineWidth = 8; g.strokeRect(12, 12, w - 24, h - 24);
    g.fillStyle = '#ffffff'; g.font = 'bold 60px Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('ROAD CLOSED', w / 2, h / 2 + 6);
  });
  const M = {
    asphalt: new THREE.MeshStandardMaterial({ color: 0xffffff, map: asphaltTex, roughness: 0.95 }),
    deck: new THREE.MeshStandardMaterial({ color: 0x4a4e51, roughness: 0.9 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.6 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xe0b020, roughness: 0.6 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0xcfcac0, roughness: 0.85 }),
    pier: new THREE.MeshStandardMaterial({ color: 0x9a9890, roughness: 0.9 }),
    red: new THREE.MeshStandardMaterial({ color: 0xc8282a, roughness: 0.7 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x6d7880, roughness: 0.4, metalness: 0.6 }),
    lampHead: new THREE.MeshStandardMaterial({ color: 0xfff1d0, emissive: 0xffd9a0, emissiveIntensity: 0.6 }),
  };

  // ---------- helpers ----------
  const add = (geo, mat, x, y, z, ry = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.y = ry;
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const box = (w, h, d, mat, x, y, z) => add(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
  function lamp(x, z){
    box(0.18, 4.6, 0.18, M.steel, x, DECK_Y + 2.3, z);
    box(0.8, 0.2, 0.4, M.lampHead, x + 0.25, DECK_Y + 4.6, z);
  }

  // ---------- plaza: flat asphalt where cars and new arrivals can gather ----------
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(PLAZA_HX * 2, PLAZA_HZ * 2), M.asphalt);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(PLAZA_X, DECK_Y + 0.03, 0);
  plaza.receiveShadow = true;
  group.add(plaza);
  // two rows of parking stalls (lines only)
  for(const z of [-9, 9]){
    for(let i = 0; i < 7; i++) box(0.12, 0.01, 4.6, M.white, PLAZA_X - 9 + i * 3.2, DECK_Y + 0.04, z);
  }
  for(const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]){
    lamp(PLAZA_X + x * (PLAZA_HX - 1.5), z * (PLAZA_HZ - 1.5));
  }

  // ---------- deck: slab, two lanes, median, edge lines, rails, lamps ----------
  box(L, 0.5, HALF_W * 2, M.deck, XC, DECK_Y - 0.25, 0);
  for(const s of [-1, 1]){
    box(L, 0.012, 0.14, M.white, XC, DECK_Y + 0.006, s * (HALF_W - 0.35));   // outer edge lines
    box(L, 0.012, 0.12, M.yellow, XC, DECK_Y + 0.006, s * 0.45);             // yellow lines at the median
  }
  box(L, 0.8, 0.6, M.concrete, XC, DECK_Y + 0.4, 0);                         // jersey barrier median
  for(const s of [-1, 1]){
    const z = s * (HALF_W - 0.15);
    for(let x = X0 - 1; x > X1 + 1; x -= 3.5) box(0.12, 0.9, 0.12, M.steel, x, DECK_Y + 0.45, z);
    box(L, 0.12, 0.12, M.steel, XC, DECK_Y + 0.85, z);
    for(let x = X0 - 12; x > X1 + 4; x -= 14) lamp(x, s * (HALF_W - 0.3));
  }

  // ---------- piers: columns and caps down to the seabed; land piers also block the player ----------
  for(let x = X0 - 3; x > X1 + 1; x -= 9){
    const top = DECK_Y - 0.5;
    for(const s of [-1, 1]){
      const z = s * 2.4;
      const ground = getHeight(x, z);
      const bottom = Math.min(ground, top - 1) - 0.2;
      add(new THREE.BoxGeometry(1.1, top - 1.0 - bottom, 1.1), M.pier, x, (top - 1.0 + bottom) / 2, z);
      if(ground > -1.5) obstacles.push({ x, z, r: 0.75 });
    }
    box(1.6, 0.5, HALF_W * 2 - 0.5, M.pier, x, DECK_Y - 0.75, 0);
  }

  // ---------- closed end: striped barrier across both lanes, plate, STOP signs ----------
  const BARRIER_X = X1 + 0.6;
  for(let z = -HALF_W, i = 0; z < HALF_W - 0.01; z += 0.9, i++){
    box(1.2, 1.1, 0.9, i % 2 ? M.white : M.red, BARRIER_X, DECK_Y + 0.55, z + 0.45);
  }
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.7), new THREE.MeshStandardMaterial({ map: closedTex, roughness: 0.6 }));
  plate.rotation.y = Math.PI / 2;
  plate.position.set(X1 + 1.205, DECK_Y + 0.7, 0);
  group.add(plate);
  for(const s of [-1, 1]){
    const z = s * 2.4, x = X1 + 2.2;
    box(0.1, 2.5, 0.1, M.steel, x, DECK_Y + 1.25, z);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 0.9),
      new THREE.MeshStandardMaterial({ map: stopTex, transparent: true, alphaTest: 0.5, roughness: 0.6 })
    );
    sign.rotation.y = Math.PI / 2;
    sign.position.set(x + 0.06, DECK_Y + 2.2, z);
    group.add(sign);
  }

  return {};
}
