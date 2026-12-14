import * as CFG from './config.js';
const { BIRD_COUNT, BUTTERFLY_COUNT, CAMP, FIREFLY_COUNT } = CFG;
import * as THREE from 'three';
import { getHeight } from './terrain.js';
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
  const fireflyMat = new THREE.PointsMaterial({ color:0xd4ff7a, size:0.25, transparent:true, opacity:0, blending:THREE.AdditiveBlending, depthWrite:false });
  const fireflies = new THREE.Points(fireflyGeo, fireflyMat);
  fireflies.frustumCulled = false;
  scene.add(fireflies);

  return { birds, butterflies, fireflyBase, fireflyGeo, fireflyMat, fireflyPos };
}
