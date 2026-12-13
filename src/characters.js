import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

// Rigged characters (Quaternius, CC0) that sit on the logs.
// The packs have standing animations only, so the seated pose is set once on the rest pose
// by rotating the leg bones; the characters face +Z, like the procedural people.

const FWD = new THREE.Vector3(0, 0, 1);
const DOWN = new THREE.Vector3(0, -1, 0);
const SHIN = 0.48;                 // knee-to-ankle length in model units (matches the rig)
const BASE = import.meta.env?.BASE_URL ?? './';

const loader = new GLTFLoader();
const cache = {};

// loads one character file once and returns an independent copy (own skeleton and bones)
export async function loadCharacter(name){
  const url = BASE + 'models/people/' + name + '.gltf';
  if(!cache[url]) cache[url] = loader.loadAsync(url).then(g => g.scene);
  return SkeletonUtils.clone(await cache[url]);
}

// rotate `bone` in world space so that its own +Y axis (bone to child) points along `dir`
function aimAxis(bone, dir){
  const cur = new THREE.Vector3(0, 1, 0).applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()));
  const dq = new THREE.Quaternion().setFromUnitVectors(cur, dir);
  const newW = dq.multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
  const parentQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(parentQ.invert().multiply(newW));
  bone.updateMatrixWorld(true);
}

// rotate `bone` in world space so that its direction to `targetWorld` becomes `dir`
function aimBone(bone, targetWorld, dir){
  const p = bone.getWorldPosition(new THREE.Vector3());
  const cur = targetWorld.clone().sub(p).normalize();
  const dq = new THREE.Quaternion().setFromUnitVectors(cur, dir);
  const newW = dq.multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
  const parentQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(parentQ.invert().multiply(newW));
  bone.updateMatrixWorld(true);
}

// Puts the character in a seated pose. Call while the root is unscaled and unmoved.
// Returns the hip height (root space) and the head bone (used for the head turn).
export function seatCharacter(root){
  root.updateMatrixWorld(true);
  const b = {};
  root.traverse(o => { if(o.isBone) b[o.name] = o; });
  let hipSum = 0;
  for(const s of ['L', 'R']){
    const up = b['UpperLeg' + s], lo = b['LowerLeg' + s], foot = b['Foot' + s];
    // thigh: point the hip-to-knee bone forward
    aimBone(up, lo.getWorldPosition(new THREE.Vector3()), FWD);
    // the foot is a child of Root, not of the leg chain: move it straight under the knee
    const knee = lo.getWorldPosition(new THREE.Vector3());
    const ankle = knee.clone().add(new THREE.Vector3(0, -SHIN, 0));
    foot.parent.updateWorldMatrix(true, false);
    foot.position.copy(foot.parent.worldToLocal(ankle));
    root.updateMatrixWorld(true);
    // shin: the lower-leg bone has no child bone, so point its own +Y axis down
    aimAxis(lo, DOWN);
    hipSum += up.getWorldPosition(new THREE.Vector3()).y;
  }
  return { hipY: hipSum / 2, head: b['Head'] };
}

// height of the character at rest, in model units (used to scale it to a person's size)
export function restHeight(root){
  const box = new THREE.Box3().setFromObject(root);
  return box.max.y - box.min.y;
}
