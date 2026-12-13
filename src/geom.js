import * as THREE from 'three';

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
