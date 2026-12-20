import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { getHeight } from './terrain.js';
import { CAMP } from './config.js';

// Single sculpture model (public/models/sculpture.glb) on a two-tone four-corner pedestal,
// placed in the clearing beside the campsite.
const BASE = import.meta.env?.BASE_URL ?? './';
const SPOT = { x: CAMP.x + 5, z: CAMP.z + 4 };
const TARGET_H = 2.6;          // sculpture height in metres
const PED_W = 1.6;             // pedestal width
const PED_H = 0.9;             // pedestal body height
const CAP_H = 0.12;            // light cap slab on top of the body
const POST_H = 0.5;            // corner posts above the cap
const DARK = 0x3a403d, LIGHT = 0xd9d4c7;

function buildPedestal(){
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: DARK, roughness: 0.9, metalness: 0 });
  const light = new THREE.MeshStandardMaterial({ color: LIGHT, roughness: 0.7, metalness: 0 });
  const add = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; m.castShadow = m.receiveShadow = true; g.add(m); };
  add(new THREE.BoxGeometry(PED_W, PED_H, PED_W), dark, PED_H / 2);
  add(new THREE.BoxGeometry(PED_W + 0.2, CAP_H, PED_W + 0.2), light, PED_H + CAP_H / 2);
  const post = new THREE.BoxGeometry(0.16, POST_H, 0.16);
  const top = PED_H + CAP_H;
  for(const sx of [-1, 1]) for(const sz of [-1, 1]){
    const m = new THREE.Mesh(post, light);
    m.position.set(sx * (PED_W / 2 - 0.08), top + POST_H / 2, sz * (PED_W / 2 - 0.08));
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  return { group: g, top };   // model stands on the light slab; posts are only decoration
}

export async function buildSculpture(world){
  const { scene, obstacles, report } = world;
  await report('Sculpture');
  // v2: meshopt-compressed, WebP textures at 1024 px (about 5 MB instead of 42 MB)
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(BASE + 'models/sculpture-v2.glb');
  const model = gltf.scene;

  // the file carries its own punctual lights (KHR_lights_punctual); they would light the whole scene, so drop them
  const lights = [];
  model.traverse(o => { if(o.isLight) lights.push(o); });
  lights.forEach(l => l.removeFromParent());

  // the file's metallic=1 has no environment map to reflect here, so render it as a matte material
  model.traverse(o => {
    if(o.isMesh){
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(m => { if(m.isMeshStandardMaterial){ m.metalness = 0; m.roughness = 0.8; } });
    }
  });

  // fit the model to TARGET_H
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const s = TARGET_H / size.y;
  model.scale.setScalar(s);
  model.traverse(o => { if(o.isMesh){ o.castShadow = true; o.receiveShadow = true; } });

  // pedestal on the ground; the sculpture's feet rest on the top slab
  const ground = getHeight(SPOT.x, SPOT.z);
  const ped = buildPedestal();
  ped.group.position.set(SPOT.x, ground, SPOT.z);
  ped.group.rotation.y = Math.atan2(CAMP.x - SPOT.x, CAMP.z - SPOT.z);
  scene.add(ped.group);

  box.setFromObject(model);
  model.position.set(SPOT.x, ground + ped.top - box.min.y, SPOT.z);
  model.rotation.y = ped.group.rotation.y;
  scene.add(model);

  obstacles.push({ x: SPOT.x, z: SPOT.z, r: (PED_W + 0.2) * 0.6 });
  return {};
}
