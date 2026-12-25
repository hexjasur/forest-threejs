import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const Y = new THREE.Vector3(0, 1, 0);
export const V = (x,y,z) => new THREE.Vector3(x,y,z);

// small helpers for sticks, limbs and joints (cylinder from a to b)
export function limb(parent, a, b, r, mat){
  const d = new THREE.Vector3().subVectors(b, a);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r*0.85, r, d.length(), 8), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(Y, d.clone().normalize());
  parent.add(m);
  return m;
}
export function joint(parent, p, r, mat){
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat);
  m.position.copy(p); parent.add(m); return m;
}

// joins all still meshes under a group into one mesh per material (fewer draw calls)
export function mergeStatic(group){
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert(), by = new Map(), gone = [];
  group.traverse(o => {
    if(!o.isMesh || Array.isArray(o.material) || o.isInstancedMesh || o.isSkinnedMesh || o.userData.keep) return;
    let geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for(const n of Object.keys(geo.attributes)) if(!['position','normal','uv'].includes(n)) geo.deleteAttribute(n);
    if(!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count*2), 2));
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    if(!by.has(o.material)) by.set(o.material, []);
    by.get(o.material).push(geo); gone.push(o);
  });
  for(const o of gone) o.parent.remove(o);
  for(const [mat, list] of by){
    const m = new THREE.Mesh(mergeGeometries(list), mat);
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    group.add(m);
  }
  return group;
}
