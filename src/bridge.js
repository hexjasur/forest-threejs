import * as THREE from 'three';
import { BRIDGE } from './config.js';
import { getHeight } from './terrain.js';
import { hash } from './noise.js';
import { mergeStatic } from './geom.js';
import { loadModel } from './load.js';

// bridge + plaza: built from main.js after the terrain (the terrain itself is flattened in terrain.js).
// hash() is used for textures on purpose: it does not touch the seeded rand() stream the forest relies on.
// layout across the deck (z): sidewalk | fence | curb | lanes | median | lanes | curb | fence | sidewalk
// the player walks on the deck via `decks`, and is stopped by `walls` (median, closed end).
export async function buildBridge(world){
  const { obstacles, renderer, report, scene } = world;
  await report('Bridge');
  const { X0, X1, HALF_W, ROAD_HW, DECK_Y, PLAZA_X, PLAZA_HX, PLAZA_HZ } = BRIDGE;
  const L = X0 - X1;                 // deck length
  const XC = (X0 + X1) / 2;          // deck centre x
  const group = new THREE.Group();
  scene.add(group);

  // ---------- textures ----------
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
  const pavingTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#9c988f'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(70,68,62,0.45)'; g.lineWidth = 2;
    for(let i = 0; i <= 4; i++){ g.beginPath(); g.moveTo(i * w / 4, 0); g.lineTo(i * w / 4, h); g.stroke(); }
    for(let i = 0; i < 1200; i++){
      g.fillStyle = hash(i, 7) < 0.5 ? 'rgba(40,38,34,0.18)' : 'rgba(240,236,226,0.14)';
      g.fillRect(hash(i, 8) * w, hash(i, 9) * h, 2, 2);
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
    paving: new THREE.MeshStandardMaterial({ color: 0xffffff, map: pavingTex, roughness: 0.9 }),
    road: new THREE.MeshStandardMaterial({ color: 0x3f4347, roughness: 0.92 }),
    curb: new THREE.MeshStandardMaterial({ color: 0xbdb9ae, roughness: 0.85 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.6 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xe0b020, roughness: 0.6 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0xcfcac0, roughness: 0.85 }),
    pier: new THREE.MeshStandardMaterial({ color: 0x9a9890, roughness: 0.9 }),
    red: new THREE.MeshStandardMaterial({ color: 0xc8282a, roughness: 0.7 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x6d7880, roughness: 0.4, metalness: 0.6 }),
    fence: new THREE.MeshStandardMaterial({ color: 0x2f3a40, roughness: 0.4, metalness: 0.5 }),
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

  // ---------- plaza: flat asphalt, parking rows ----------
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(PLAZA_HX * 2, PLAZA_HZ * 2), M.asphalt);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(PLAZA_X, DECK_Y + 0.03, 0);
  plaza.receiveShadow = true;
  group.add(plaza);
  for(const z of [-13, 13]){                       // two rows of stalls, lines only
    for(let i = 0; i < 9; i++) box(0.12, 0.01, 5.6, M.white, PLAZA_X - 12.8 + i * 3.2, DECK_Y + 0.04, z);
  }
  // one parked car (user-supplied Mercedes-Benz GLS 580; models/cars has the original and this lighter copy):
  // scaled to a real 5.2 m length, centred in the stall between lines 3 and 4 of the north row.
  // It loads in the background so it does not hold up the start.
  const stallX = PLAZA_X - 12.8 + 3.5 * 3.2, stallZ = -13;
  const carReady = loadModel('cars/mercedes_gls_580_lite.glb').then(gltf => {
    const car = gltf.scene;
    const raw = new THREE.Box3().setFromObject(car).getSize(new THREE.Vector3());
    if(raw.x > raw.z) car.rotation.y = Math.PI / 2;
    car.scale.setScalar(5.2 / Math.max(raw.x, raw.z));
    car.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(car), c = b.getCenter(new THREE.Vector3());
    car.position.set(stallX - c.x, DECK_Y + 0.04 - b.min.y, stallZ - c.z);
    car.traverse(o => { if(o.isMesh){ o.castShadow = o.receiveShadow = true; o.material.envMapIntensity = 0.9; } });
    scene.add(car);
    return car;
  }).catch(err => { console.warn('car not loaded', err); });
  // two boxes that follow the body (cabin and bonnet), so you can climb on the car but not into it
  const carWalls = [
    { x0: stallX - 0.98, x1: stallX + 0.98, z0: stallZ - 2.55, z1: stallZ + 2.55, y0: DECK_Y, y1: DECK_Y + 1.12 },
    { x0: stallX - 0.80, x1: stallX + 0.80, z0: stallZ - 1.60, z1: stallZ + 1.60, y0: DECK_Y + 1.1, y1: DECK_Y + 1.80 },
  ];

  for(const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]){
    lamp(PLAZA_X + sx * (PLAZA_HX - 1.5), sz * (PLAZA_HZ - 1.5));
  }

  // ---------- deck: slab, sidewalks, road with curbs, median, lines, fences, lamps ----------
  box(L, 0.5, HALF_W * 2, M.paving, XC, DECK_Y - 0.25, 0);
  box(L, 0.02, ROAD_HW * 2, M.road, XC, DECK_Y + 0.01, 0);
  for(const s of [-1, 1]){
    box(L, 0.16, 0.25, M.curb, XC, DECK_Y + 0.08, s * (ROAD_HW + 0.125));
    box(L, 0.012, 0.14, M.white, XC, DECK_Y + 0.022, s * (ROAD_HW - 0.3));      // outer edge lines
    box(L, 0.012, 0.12, M.yellow, XC, DECK_Y + 0.022, s * 0.45);                // yellow lines at the median
  }
  box(L, 0.8, 0.6, M.concrete, XC, DECK_Y + 0.4, 0);                            // jersey median
  for(const s of [-1, 1]){
    const z = s * (HALF_W - 0.2);
    for(let x = X0 - 1.5; x > X1 + 1; x -= 2.5) box(0.1, 1.1, 0.1, M.fence, x, DECK_Y + 0.55, z);
    box(L, 0.08, 0.08, M.fence, XC, DECK_Y + 1.05, z);
    box(L, 0.06, 0.06, M.fence, XC, DECK_Y + 0.55, z);
    for(let x = X0 - 6; x > X1 + 4; x -= 14) lamp(x, s * (HALF_W - 0.6));
  }

  // ---------- piers: columns and caps down to the seabed; land piers also block the player ----------
  for(let x = X0 - 3; x > X1 + 1; x -= 9){
    const top = DECK_Y - 0.4;                       // columns run up into the slab
    for(const s of [-1, 1]){
      const z = s * 2.6;
      const ground = getHeight(x, z);
      const bottom = Math.min(ground, DECK_Y - 2) - 0.3;
      add(new THREE.BoxGeometry(1.1, top - bottom, 1.1), M.pier, x, (top + bottom) / 2, z);
      if(ground > -1.5) obstacles.push({ x, z, r: 0.75 });
    }
    box(1.6, 0.4, HALF_W * 2 - 0.5, M.pier, x, DECK_Y - 0.6, 0);   // cap under the slab
  }

  // ---------- closed end: striped barrier across the whole deck, ROAD CLOSED plate, STOP signs per lane ----------
  const n = Math.round(HALF_W * 2 / 0.9), seg = HALF_W * 2 / n;
  for(let i = 0; i < n; i++){
    box(1.2, 1.1, seg, i % 2 ? M.white : M.red, X1 + 0.6, DECK_Y + 0.55, -HALF_W + seg * (i + 0.5));
  }
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.7), new THREE.MeshStandardMaterial({ map: closedTex, roughness: 0.6 }));
  plate.rotation.y = Math.PI / 2;
  plate.position.set(X1 + 1.205, DECK_Y + 0.7, 0);
  group.add(plate);
  for(const s of [-1, 1]){
    const z = s * ROAD_HW / 2 * 1.1, x = X1 + 2.2;   // one sign per lane (lane centres)
    box(0.1, 2.5, 0.1, M.steel, x, DECK_Y + 1.25, z);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 0.9),
      new THREE.MeshStandardMaterial({ map: stopTex, transparent: true, alphaTest: 0.5, roughness: 0.6 })
    );
    sign.rotation.y = Math.PI / 2;
    sign.position.set(x + 0.06, DECK_Y + 2.2, z);
    group.add(sign);
  }

  mergeStatic(group);

  // solid parts for physics.js: decks are slabs with a top at y, walls are boxes
  return {
    carReady,
    decks: [
      { x0: X1 + 1.2, x1: X0, z0: -0.3, z1: 0.3, y: DECK_Y + 0.8, h: 0.8 },       // median: a ledge you can jump onto
      { x0: X1, x1: X0, z0: -HALF_W, z1: HALF_W, y: DECK_Y, h: 0.5 },
      { x0: PLAZA_X - PLAZA_HX, x1: PLAZA_X + PLAZA_HX, z0: -PLAZA_HZ, z1: PLAZA_HZ, y: DECK_Y + 0.03, h: 0.5 },
    ],
    walls: [
      { x0: X1 - 1, x1: X1 + 1.2, z0: -HALF_W, z1: HALF_W, y0: DECK_Y, y1: DECK_Y + 1.1 },   // closed end: the barrier
      { x0: X1 - 1.2, x1: X1 - 1, z0: -HALF_W, z1: HALF_W, y0: DECK_Y, y1: DECK_Y + 6 },
      ...[-1, 1].map(s => ({ x0: X1, x1: X0, z0: s*(HALF_W - 0.2) - 0.06, z1: s*(HALF_W - 0.2) + 0.06, y0: DECK_Y, y1: DECK_Y + 1.1 })),
      ...carWalls,
    ],
  };
}
