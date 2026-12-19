import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getHeight } from './terrain.js';
import { CAMP } from './config.js';

// Single sculpture model (public/models/sculpture.glb) placed in the clearing beside the campsite.
const BASE = import.meta.env?.BASE_URL ?? './';
const SPOT = { x: CAMP.x + 5, z: CAMP.z + 4 };
const TARGET_H = 2.6;   // world height in metres

export async function buildSculpture(world){
  const { scene, obstacles, report } = world;
  await report('Sculpture');
  const gltf = await new GLTFLoader().loadAsync(BASE + 'models/sculpture.glb');
  const model = gltf.scene;

  // fit the model's bounding box to TARGET_H, stand it on the ground, and face the camp
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const s = TARGET_H / size.y;
  model.scale.setScalar(s);
  model.traverse(o => { if(o.isMesh){ o.castShadow = true; o.receiveShadow = true; } });
  box.setFromObject(model);
  const g = getHeight(SPOT.x, SPOT.z);
  model.position.set(SPOT.x, g - box.min.y, SPOT.z);
  model.rotation.y = Math.atan2(CAMP.x - SPOT.x, CAMP.z - SPOT.z);
  scene.add(model);

  obstacles.push({ x: SPOT.x, z: SPOT.z, r: Math.max(size.x, size.z) * s * 0.4 });
  return {};
}
