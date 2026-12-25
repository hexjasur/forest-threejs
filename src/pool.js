import * as THREE from 'three';

// Many copies of one thing (a tree kind, a rock, a flower) with levels of detail.
// Every frame the copies in view are sorted into levels by distance and drawn as a few InstancedMeshes.
// Shadows use a separate cheap copy that exists only in the shadow pass and only near the player.
const S = new THREE.Sphere(), WHITE = new THREE.Color(1, 1, 1);

export class Pool {
  // levels: [{ parts: [{ geo, mat }] }], nearest first; shadow: [{ geo, mat }]
  // items:  [{ m: Matrix4, x, y, z, r (bounding radius), cy (centre height), c?: Color }]
  constructor(scene, items, levels, shadow = [], receive = true){
    this.items = items;
    const make = ({ geo, mat, tint }) => {
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
      im.count = 0; im.frustumCulled = false; im.receiveShadow = receive; im.matrixAutoUpdate = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if(tint){ im.setColorAt(0, WHITE); im.instanceColor.setUsage(THREE.DynamicDrawUsage); }
      im.userData.tint = !!tint;
      scene.add(im);
      return im;
    };
    this.levels = levels.map(l => l.parts.map(make));
    this.shadow = shadow.map(p => {
      const im = make(p); im.castShadow = true; im.receiveShadow = false; im.userData.n = 0;
      im.onBeforeShadow = () => { im.count = im.userData.n; };
      im.onAfterShadow = () => { im.count = 0; };
      return im;
    });
    this.lists = this.levels.map(() => []);
    this.casters = [];
  }
  // limits: far distance of each level; focus: the player, shadowR: how far shadows reach
  update(frustum, cam, limits, focus, shadowR){
    for(const l of this.lists) l.length = 0;
    this.casters.length = 0;
    for(const it of this.items){
      const dx = it.x - cam.x, dz = it.z - cam.z, d = Math.hypot(dx, dz) - it.r * 0.5;
      if(shadowR > 0 && Math.hypot(it.x - focus.x, it.z - focus.z) < shadowR + it.r) this.casters.push(it);
      let k = 0;
      while(k < limits.length && d > limits[k]) k++;
      if(k >= this.lists.length) continue;
      S.center.set(it.x, it.y + it.cy, it.z); S.radius = it.r;
      if(frustum.intersectsSphere(S)) this.lists[k].push(it);
    }
    this.levels.forEach((parts, k) => { for(const im of parts){ fill(im, this.lists[k]); im.count = this.lists[k].length; } });
    for(const im of this.shadow){ fill(im, this.casters); im.userData.n = this.casters.length; }
  }
}
function fill(im, list){
  const a = im.instanceMatrix.array, c = im.userData.tint ? im.instanceColor.array : null;
  for(let i = 0; i < list.length; i++){
    a.set(list[i].m.elements, i*16);
    if(c) (list[i].c || WHITE).toArray(c, i*3);
  }
  if(!list.length) return;
  im.instanceMatrix.clearUpdateRanges(); im.instanceMatrix.addUpdateRange(0, list.length*16); im.instanceMatrix.needsUpdate = true;
  if(c){ im.instanceColor.clearUpdateRanges(); im.instanceColor.addUpdateRange(0, list.length*3); im.instanceColor.needsUpdate = true; }
}
