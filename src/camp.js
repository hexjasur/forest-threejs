import * as CFG from './config.js';
const { CAMP, TENT } = CFG;
import * as THREE from 'three';
import { V, limb } from './geom.js';
import { buildPeople } from './people.js';
import { getHeight } from './terrain.js';
import { rand } from './noise.js';

// camp: built from main.js in order; state comes in on `world`, exports go back on it
export async function buildCamp(world){
  const { glowTex, makeTex, obstacles, report, scene, trunkMat } = world;
  await report('Campsite & people');
  // ================= campsite: fire, tent, people =================
  const campH = getHeight(CAMP.x, CAMP.z);
  const logMat = trunkMat;

  // fire ring logs
  for(let i=0;i<6;i++){
    const a = i/6*Math.PI*2;
    const lg = new THREE.Mesh(new THREE.CylinderGeometry(0.12,0.14,1.1,7), logMat);
    lg.rotation.set(0, a, Math.PI/2);
    lg.position.set(CAMP.x + Math.cos(a)*0.55, campH + 0.12, CAMP.z + Math.sin(a)*0.55);
    scene.add(lg);
    obstacles.push({ x: CAMP.x + Math.cos(a)*0.55, z: CAMP.z + Math.sin(a)*0.55, r: 0.25 });
  }

  // flames (additive cones) + glow
  const fireGroup = new THREE.Group();
  fireGroup.position.set(CAMP.x, campH + 0.15, CAMP.z);
  scene.add(fireGroup);
  const flameOuter = new THREE.MeshBasicMaterial({ color:0xff7a22, transparent:true, opacity:0.7, blending:THREE.AdditiveBlending, depthWrite:false });
  const flameInner = new THREE.MeshBasicMaterial({ color:0xffe08a, transparent:true, opacity:0.85, blending:THREE.AdditiveBlending, depthWrite:false });
  const flames = [];
  for(let i=0;i<10;i++){
    const inner = i % 2 === 0;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(inner?0.12:0.2, inner?0.6:0.9, 6), inner ? flameInner : flameOuter);
    const a = rand()*Math.PI*2, r = rand()*0.22;
    cone.position.set(Math.cos(a)*r, (inner?0.3:0.4), Math.sin(a)*r);
    fireGroup.add(cone);
    flames.push({ cone, base: inner?0.6:0.9, ph: rand()*10 });
  }
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: 0xff9a4a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.85
  }));
  glow.scale.set(5, 5, 1);
  glow.position.set(0, 0.6, 0);
  fireGroup.add(glow);

  // embers
  const EMBERS = 60;
  const emberPos = new Float32Array(EMBERS*3);
  const emberData = [];
  for(let i=0;i<EMBERS;i++){ emberData.push({ x: (rand()-0.5)*0.4, y: rand()*3, z: (rand()-0.5)*0.4, s: 0.4+rand()*0.6 }); }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  const embers = new THREE.Points(emberGeo, new THREE.PointsMaterial({
    color:0xffa040, size:0.07, transparent:true, opacity:0.9, blending:THREE.AdditiveBlending, depthWrite:false
  }));
  embers.frustumCulled = false;
  fireGroup.add(embers);

  // fabric texture for the tent (light speckle + faint weave)
  // procedural surface: base tone + random speckle, optional weave lines and wood-like streaks
  // (used as a map, so the material colour tints it)
  function surfaceTex(size, o = {}){
    const { base = 240, spread = 40, speck = 1500, weave = 0, streak = 0, rep = 1 } = o;
    return makeTex(size, size, (x,w,h) => {
      x.fillStyle = `rgb(${base},${base},${base})`; x.fillRect(0,0,w,h);
      for(let i=0;i<speck;i++){
        const v = (base - Math.random()*spread)|0;
        x.fillStyle = `rgba(${v},${v},${v},0.5)`;
        x.fillRect(Math.random()*w, Math.random()*h, 1+Math.random()*2, 1+Math.random()*2);
      }
      if(weave){
        x.strokeStyle = `rgba(0,0,0,${weave})`; x.lineWidth = 1;
        for(let i=0;i<=w;i+=4){
          x.beginPath(); x.moveTo(i,0); x.lineTo(i,h); x.stroke();
          x.beginPath(); x.moveTo(0,i); x.lineTo(w,i); x.stroke();
        }
      }
      for(let i=0;i<streak;i++){
        const v = (base - Math.random()*spread*1.6)|0;
        x.strokeStyle = `rgba(${v},${v},${v},0.4)`; x.lineWidth = 1 + Math.random()*2;
        const yy = Math.random()*h;
        x.beginPath(); x.moveTo(0,yy);
        x.bezierCurveTo(w*0.3, yy+(Math.random()-0.5)*12, w*0.6, yy+(Math.random()-0.5)*12, w, yy);
        x.stroke();
      }
    }, rep, rep);
  }
  const fabricTex = surfaceTex(128, { base: 246, spread: 46, speck: 2000, weave: 0.12, streak: 10, rep: 2 });
  const shadowTex = makeTex(64, 64, (x,w,h) => {
    const gr = x.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);
    gr.addColorStop(0,'rgba(0,0,0,0.55)'); gr.addColorStop(1,'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(0,0,w,h);
  });

  // ground height under the whole tent footprint: take the highest point so no corner floats
  function footprintY(x,z){
    let m = -Infinity;
    for(let i=-2;i<=2;i++) for(let j=-2;j<=2;j++) m = Math.max(m, getHeight(x+i*0.9, z+j*0.9));
    return m;
  }

  // tent (gable, fabric texture, poles, guy ropes with stakes, contact shadow)
  const tentFabric = new THREE.MeshStandardMaterial({ color:0xc4b48a, map:fabricTex, side:THREE.DoubleSide, roughness:0.95 });
  const tentPole = new THREE.MeshStandardMaterial({ color:0x3b3a36, roughness:0.5, metalness:0.2 });
  const ropeMat = new THREE.MeshStandardMaterial({ color:0x2c2a25, roughness:0.9 });
  const tentGroup = new THREE.Group();
  {
    const v = [
      [-1.3,0,-1.5],[-1.3,0,1.5],[0,1.6,1.5],[0,1.6,-1.5],   // left slope
      [1.3,0,-1.5],[0,1.6,-1.5],[0,1.6,1.5],[1.3,0,1.5]      // right slope
    ];
    const tris = [
      v[0],v[1],v[2], v[0],v[2],v[3],
      v[4],v[5],v[6], v[4],v[6],v[7],
      [-1.3,0,-1.5],[1.3,0,-1.5],[0,1.6,-1.5],             // back gable
      [-1.3,0,1.5],[1.3,0,1.5],[0,1.6,1.5]                  // front gable (door side)
    ];
    const arr = [];
    tris.forEach(p => arr.push(p[0],p[1],p[2]));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr,3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(tris.map(p => [p[0]*0.5+0.5, p[1]*0.6]).flat(), 2));
    g.computeVertexNormals();
    tentGroup.add(new THREE.Mesh(g, tentFabric));

    // door: dark opening with a flap lifted on one side
    const door = new THREE.BufferGeometry();
    door.setAttribute('position', new THREE.Float32BufferAttribute([-0.4,0,1.52, 0.4,0,1.52, 0,1.1,1.52],3));
    door.computeVertexNormals();
    tentGroup.add(new THREE.Mesh(door, new THREE.MeshStandardMaterial({ color:0x2a2218, side:THREE.DoubleSide })));

    // poles: gable edges and ridge
    for(const [a,b] of [
      [V(-1.3,0,-1.5), V(0,1.6,-1.5)], [V(1.3,0,-1.5), V(0,1.6,-1.5)],
      [V(-1.3,0,1.5), V(0,1.6,1.5)],   [V(1.3,0,1.5), V(0,1.6,1.5)],
      [V(0,1.6,-1.5), V(0,1.6,1.5)]
    ]) limb(tentGroup, a, b, 0.03, tentPole);

    // guy ropes from each corner/apex down to a stake
    const attach = [V(-1.3,0,-1.5), V(1.3,0,-1.5), V(-1.3,0,1.5), V(1.3,0,1.5), V(0,1.6,-1.5), V(0,1.6,1.5)];
    const stakes = [V(-2.2,0,-2.5), V(2.2,0,-2.5), V(-2.2,0,2.5), V(2.2,0,2.5), V(0,0,-2.9), V(0,0,2.9)];
    attach.forEach((p, i) => {
      const s = stakes[i];
      limb(tentGroup, p, V(s.x, 0.12, s.z), 0.008, ropeMat);
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.26, 6), tentPole);
      st.position.set(s.x, 0.13, s.z); tentGroup.add(st);
    });

    // contact shadow under the tent
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 4.4), new THREE.MeshBasicMaterial({ map:shadowTex, transparent:true, depthWrite:false }));
    sh.rotation.x = -Math.PI/2; sh.position.y = 0.02; tentGroup.add(sh);
  }
  tentGroup.position.set(TENT.x, footprintY(TENT.x, TENT.z) - 0.03, TENT.z);
  tentGroup.scale.setScalar(1.35);
  tentGroup.lookAt(CAMP.x, tentGroup.position.y, CAMP.z);
  scene.add(tentGroup);
  obstacles.push({ x: TENT.x, z: TENT.z, r: 1.9 });

  // second tent, same design, on the other side of the camp
  const TENT2 = { x: CAMP.x + 6, z: CAMP.z - 1 };
  const tent2 = tentGroup.clone();
  tent2.position.set(TENT2.x, footprintY(TENT2.x, TENT2.z) - 0.03, TENT2.z);
  tent2.lookAt(CAMP.x, tent2.position.y, CAMP.z);
  scene.add(tent2);
  obstacles.push({ x: TENT2.x, z: TENT2.z, r: 1.9 });

  // campsite people and benches live in people.js
  const { people, BENCH_TOP, BENCH2_TOP } = await buildPeople({ scene, obstacles, getHeight, logMat });

  return { EMBERS, TENT2, emberData, emberGeo, emberPos, flames, glow, people };
}
