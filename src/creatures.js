import * as CFG from './config.js';
const { BIRD_COUNT, BUTTERFLY_COUNT, CAMP, FIREFLY_COUNT } = CFG;
import * as THREE from 'three';
import { groundHeight as getHeight } from './terrain.js';
import { rand } from './noise.js';

// creatures: built from main.js in order; state comes in on `world`, exports go back on it
export async function buildCreatures(world){
  const { report, scene } = world;
  await report('Birds');
  // ================= birds =================
  const birdWingGeo = new THREE.BufferGeometry();
  birdWingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0,0,0, 0.5,0,-0.12, 0,0,0.15], 3));
  birdWingGeo.computeVertexNormals();
  const birdBodyGeo = new THREE.BoxGeometry(0.08, 0.06, 0.3);
  const birdMat = new THREE.MeshBasicMaterial({ color:0x222222, side:THREE.DoubleSide });
  const birds = [];
  for(let i=0;i<BIRD_COUNT;i++){
    const g = new THREE.Group();
    g.add(new THREE.Mesh(birdBodyGeo, birdMat));
    const wl = new THREE.Mesh(birdWingGeo, birdMat); g.add(wl);
    const wr = new THREE.Mesh(birdWingGeo, birdMat); wr.rotation.y = Math.PI; g.add(wr);
    scene.add(g);
    birds.push({ g, wl, wr, cx: (rand()-0.5)*160, cz: (rand()-0.5)*160, r: 20+rand()*40, h: 14+rand()*14, sp: 0.2+rand()*0.25, ph: rand()*Math.PI*2 });
  }

  await report('Butterflies & fireflies');
  // ================= butterflies (day) & fireflies (night) =================
  const butterflies = [];
  const bfGeo = new THREE.PlaneGeometry(0.16, 0.12);
  for(let i=0;i<BUTTERFLY_COUNT;i++){
    const bx = (rand()-0.5)*120, bz = (rand()-0.5)*120;
    const m = new THREE.Mesh(bfGeo, new THREE.MeshBasicMaterial({
      color: [0xf6c744, 0xf08ab0, 0x7fd0f0, 0xffffff][i%4], side: THREE.DoubleSide, transparent:true
    }));
    scene.add(m);
    butterflies.push({ m, bx, bz, by: getHeight(bx,bz), ph: rand()*10, s: 0.4+rand()*0.4 });
  }

  const fireflyPos = new Float32Array(FIREFLY_COUNT*3);
  const fireflyBase = [];
  for(let i=0;i<FIREFLY_COUNT;i++){
    const bx = CAMP.x + (rand()-0.5)*60, bz = CAMP.z + (rand()-0.5)*60;
    fireflyBase.push({ bx, bz, by: getHeight(bx,bz)+0.8, ph: rand()*10 });
  }
  const fireflyGeo = new THREE.BufferGeometry();
  fireflyGeo.setAttribute('position', new THREE.BufferAttribute(fireflyPos, 3));
  const fireflyMat = new THREE.PointsMaterial({ color:0xd4ff7a, size:0.22, map: world.glowTex, transparent:true, opacity:0, blending:THREE.AdditiveBlending, depthWrite:false });
  const fireflies = new THREE.Points(fireflyGeo, fireflyMat);
  fireflies.frustumCulled = false;
  scene.add(fireflies);

  function updateCreatures(t, day, weather, birdsOn){
    for(const b of birds){
      const th = t*b.sp + b.ph, x = b.cx + Math.cos(th)*b.r, z = b.cz + Math.sin(th)*b.r;
      b.g.position.set(x, Math.max(b.h, getHeight(x, z) + 16) + Math.sin(t*0.7 + b.ph)*2, z);
      b.g.rotation.set(0, Math.atan2(-Math.sin(th), Math.cos(th)), 0);
      // flap in bursts, then glide
      const flap = Math.sin(t*13 + b.ph) * 0.7 * Math.max(0.12, Math.sin(t*0.6 + b.ph*3));
      b.wl.rotation.z = flap; b.wr.rotation.z = flap;
      b.g.visible = birdsOn && day > 0.15;
    }
    const show = day > 0.4 && weather !== 'storm' && weather !== 'rain' && weather !== 'snow';
    for(const b of butterflies){
      b.m.visible = show;
      if(!show) continue;
      const k = t*b.s + b.ph, x = b.bx + Math.sin(k)*2.5, z = b.bz + Math.cos(k*0.8)*2.5;
      b.m.position.set(x, getHeight(x, z) + 1.0 + Math.sin(k*1.9)*0.4, z);
      b.m.rotation.y = k;
      b.m.scale.x = 0.2 + Math.abs(Math.sin(t*25 + b.ph))*0.8;
    }
    const night = Math.max(0, Math.min(1, (0.5 - day)*2.5));
    fireflyMat.opacity = night * 0.9; fireflies.visible = night > 0.01;
    if(!fireflies.visible) return;
    for(let i = 0; i < FIREFLY_COUNT; i++){
      const f = fireflyBase[i];
      fireflyPos[i*3] = f.bx + Math.sin(t*0.7 + f.ph)*2; fireflyPos[i*3+1] = f.by + Math.sin(t*1.3 + f.ph*2)*0.8; fireflyPos[i*3+2] = f.bz + Math.cos(t*0.5 + f.ph)*2;
    }
    fireflyGeo.attributes.position.needsUpdate = true;
  }
  return { updateCreatures };
}
