import * as THREE from 'three';
import { CAMP } from './config.js';
import { V, limb, joint } from './geom.js';
import { loadCharacter, seatCharacter, restHeight } from './characters.js';

// Builds the four seated people and the two fallen-log benches around the fire.
// ctx: { scene, obstacles, getHeight, logMat, makeTex, surfaceTex }
export async function buildPeople(ctx){
  const { scene, obstacles, getHeight, logMat, makeTex, surfaceTex } = ctx;
  const people_out = [];
  const guitarist = { arm: null };

  // people sitting around the fire
  // seated figure: thighs forward on the trunk, shins down, arms resting on the lap
  // the head is a pivot group so the person can glance at the player
  const texSkin  = surfaceTex(128, { base: 246, spread: 26, speck: 1400, rep: 1 });
  const texHair  = surfaceTex(128, { base: 205, spread: 110, speck: 300, streak: 60 });
  const texDenim = surfaceTex(128, { base: 238, spread: 34, speck: 2600, weave: 0.1, rep: 2 });
  const texCloth = surfaceTex(128, { base: 244, spread: 30, speck: 1500, weave: 0.06, rep: 2 });
  const texLeath = surfaceTex(64,  { base: 210, spread: 50, speck: 700 });
  const texWood  = surfaceTex(128, { base: 226, spread: 60, speck: 260, streak: 26 });
  const plaidTex = makeTex(64, 64, (x,w,h) => {
    x.fillStyle = '#ffffff'; x.fillRect(0,0,w,h);
    x.fillStyle = 'rgba(0,0,0,0.16)';
    for(let i=0;i<w;i+=16){ x.fillRect(i,0,5,h); x.fillRect(0,i,w,5); }
    x.fillStyle = 'rgba(0,0,0,0.07)';
    for(let i=8;i<w;i+=16){ x.fillRect(i,0,2,h); x.fillRect(0,i,w,2); }
  });
  function makePerson(shirt, pants, withGuitar, girl){
    const g = new THREE.Group();
    const shirtM = new THREE.MeshStandardMaterial({color:shirt, roughness:0.92, map: girl ? texCloth : plaidTex});
    const pantsM = new THREE.MeshStandardMaterial({color:pants, roughness:0.95, map: texDenim});
    const skinM  = new THREE.MeshStandardMaterial({color:0xd9a77e, roughness:0.75, map: texSkin});
    const hairM  = new THREE.MeshStandardMaterial({color: girl ? 0x6a3a22 : 0x2a1d14, roughness:0.9, map: texHair});
    const shoeM  = new THREE.MeshStandardMaterial({color:0x2a211a, roughness:0.6, map: texLeath});
    const eyeW = new THREE.MeshStandardMaterial({color:0xf4f1ea, roughness:0.35});
    const eyeD = new THREE.MeshStandardMaterial({color:0x1b130c, roughness:0.3});
    const lipM = new THREE.MeshStandardMaterial({color:0x9a4d42, roughness:0.6});

    // torso and neck
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(girl?0.17:0.2, girl?0.2:0.24, 0.7, 8), shirtM);
    torso.position.y = 0.78; g.add(torso);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.08,0.14,8), skinM);
    neck.position.set(0,1.1,0); g.add(neck);

    // head pivot: everything in the head is a child of this group
    const head = new THREE.Group();
    head.position.set(0, 1.32, 0);
    g.add(head);
    head.add(new THREE.Mesh(new THREE.SphereGeometry(0.16,16,12), skinM));
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.168,16,10,0,Math.PI*2,0,Math.PI*0.45), hairM);
    hair.position.y = 0.03; head.add(hair);
    if(girl){
      const back = new THREE.Mesh(new THREE.SphereGeometry(0.14,12,10), hairM);
      back.position.set(0,-0.06,-0.1); back.scale.set(1,1.4,0.9); head.add(back);
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.03,0.3,8), hairM);
      tail.position.set(0,-0.14,-0.22); tail.rotation.x = 0.3; head.add(tail);
    } else {
      // short beard-line on men for a bit more character
      const beard = new THREE.Mesh(new THREE.SphereGeometry(0.12,12,8,0,Math.PI*2,Math.PI*0.55,Math.PI*0.45), hairM);
      beard.position.set(0,-0.07,0.02); beard.scale.set(1,0.8,0.9); head.add(beard);
    }
    for(const ex of [-0.058, 0.058]){
      const ew = new THREE.Mesh(new THREE.SphereGeometry(0.03,10,8), eyeW); ew.position.set(ex, 0.02, 0.14); ew.scale.z = 0.5; head.add(ew);
      const ep = new THREE.Mesh(new THREE.SphereGeometry(0.016,8,6), eyeD); ep.position.set(ex, 0.02, 0.152); head.add(ep);
      const br = new THREE.Mesh(new THREE.BoxGeometry(0.056,0.012,0.012), hairM); br.position.set(ex, 0.065, 0.14); br.rotation.z = ex < 0 ? 0.15 : -0.15; head.add(br);
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.03,8,6), skinM); ear.position.set(ex*2.8, -0.01, 0); ear.scale.set(0.6,1,0.8); head.add(ear);
    }
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.026,0.06,6), skinM); nose.position.set(0,-0.03,0.158); nose.rotation.x = Math.PI/2; head.add(nose);
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.06,0.01,0.02), lipM); mouth.position.set(0,-0.075,0.148); head.add(mouth);

    // legs: thigh forward from the hip, shin down to the shoe
    for(const sx of [-0.13, 0.13]){
      limb(g, V(sx,0.42,0.02), V(sx,0.3,0.44), 0.09, pantsM);
      limb(g, V(sx,0.3,0.44), V(sx,-0.22,0.48), 0.08, pantsM);
      joint(g, V(sx,0.3,0.44), 0.08, pantsM);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.16,0.1,0.26), shoeM);
      shoe.position.set(sx,-0.3,0.55); g.add(shoe);
    }

    // arms: shoulder groups so the guitarist's right arm can move as a whole
    const shoulderL = new THREE.Group(); shoulderL.position.set(-0.27,1.02,0); g.add(shoulderL);
    const shoulderR = new THREE.Group(); shoulderR.position.set(0.27,1.02,0); g.add(shoulderR);
    const skinHand = (parent, p) => joint(parent, p, 0.05, skinM);

    // left arm: resting on the lap (or on the guitar neck when playing)
    let gtr = null, neckLocal = null;
    if(withGuitar){
      // guitar rests on the lap: body flat, neck rising forward and to the side
      const gm = new THREE.MeshStandardMaterial({color:0x8a4b22, roughness:0.55, map: texWood});
      gtr = new THREE.Group();
      // body on the thigh, neck pointing up and to the left (toward the left hand); face normal tilted toward the viewer
      gtr.position.set(0.02, 0.53, 0.4);
      const gZ = V(-0.67, 0.61, 0.33).normalize();                     // neck direction
      const gY = V(0, 0.8, 0.6).addScaledVector(gZ, -0.69).normalize(); // body face normal, orthogonal to the neck
      const gX = new THREE.Vector3().crossVectors(gY, gZ);
      gtr.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(gX, gY, gZ));
      gtr.add(new THREE.Mesh(new THREE.CylinderGeometry(0.2,0.2,0.07,20), gm));
      const hole = new THREE.Mesh(new THREE.CircleGeometry(0.06,12), new THREE.MeshStandardMaterial({color:0x1a1008}));
      hole.rotation.x = -Math.PI/2; hole.position.y = 0.037; gtr.add(hole);
      const neckG = new THREE.Mesh(new THREE.BoxGeometry(0.06,0.04,0.6), gm);
      neckG.position.set(0, 0.0, 0.5); gtr.add(neckG);
      const head2 = new THREE.Mesh(new THREE.BoxGeometry(0.1,0.05,0.16), gm);
      head2.position.set(0, 0.01, 0.85); gtr.add(head2);
      g.add(gtr);
      neckLocal = gtr.position.clone().addScaledVector(gZ, 0.5);   // point on the neck the left hand holds   // point on the neck the left hand holds
    }

    const leftHand = withGuitar ? neckLocal.clone().sub(V(-0.27,1.02,0)) : V(0.07,-0.5,0.5);
    const leftElbow = leftHand.clone().multiplyScalar(0.5).add(V(-0.12,-0.05,0));
    limb(shoulderL, V(0,0,0), leftElbow, 0.065, shirtM);
    limb(shoulderL, leftElbow, leftHand, 0.055, shirtM);
    joint(shoulderL, leftElbow, 0.065, shirtM);
    skinHand(shoulderL, leftHand);

    // right arm: strumming hand on the guitar body, or resting on the lap
    const rightHand = withGuitar ? V(0.1,0.5,0.46).sub(V(0.27,1.02,0)) : V(-0.07,-0.5,0.5);
    const rightElbow = rightHand.clone().multiplyScalar(0.5).add(V(0.12,-0.05,0));
    limb(shoulderR, V(0,0,0), rightElbow, 0.065, shirtM);
    limb(shoulderR, rightElbow, rightHand, 0.055, shirtM);
    joint(shoulderR, rightElbow, 0.065, shirtM);
    skinHand(shoulderR, rightHand);

  return { group: g, arm: shoulderR, head };
}
// two fallen tree trunks as benches, on opposite sides of the fire (they do not move)
const BENCH_Z = CAMP.z + 2.6;            // south bench (bench A)
const BENCH2_Z = CAMP.z - 2.6;           // north bench (bench B)
function makeBench(z){
  const h = getHeight(CAMP.x, z);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 4.6, 10), logMat);
  m.rotation.z = Math.PI/2;
  m.position.set(CAMP.x, h + 0.3, z);
  scene.add(m);
  for(const o of [-2.1, 0, 2.1]) obstacles.push({ x: CAMP.x + o, z, r: 0.4, top: h + 0.64 });
  return h + 0.64;                       // top surface height
}
const BENCH_TOP = makeBench(BENCH_Z);
  const BENCH2_TOP = makeBench(BENCH2_Z);

const PEOPLE = [
    { bench:'A', x:-0.9, shirt:0xb5483c, pants:0x2d3a4f, guitar:true,  girl:false },
    { bench:'A', x: 0.6, shirt:0xe89ab8, pants:0x7a3f58, guitar:false, girl:true,  model:'women_casual' },
    { bench:'B', x:-0.8, shirt:0x3c6fa8, pants:0x3b3326, guitar:false, girl:false, model:'men_casual' },
    { bench:'B', x: 0.7, shirt:0xf0c24a, pants:0x2d3a4f, guitar:false, girl:true,  model:'women_adventurer' }
  ];
  // a rigged character sitting on the log; null if it cannot load
  async function makeModelPerson(name, girl){
    const char = await loadCharacter(name);
    const h = restHeight(char);
    const s = (girl ? 1.45 : 1.6) / h;                 // scale to a person's height
    const info = seatCharacter(char);                  // seated pose, at scale 1
    char.scale.setScalar(s);
    char.position.y = 0.12 - s * info.hipY;            // hips sit just above the log top
    const g = new THREE.Group();
    g.add(char);
    return { group: g, arm: null, head: info.head };
  }
  for(const pp of PEOPLE){
    const isA = pp.bench === 'A';
    const sz = isA ? BENCH_Z : BENCH2_Z;
    const sx = CAMP.x + pp.x;
    const sc = pp.girl ? 0.8 : 1;
    const seatY = isA ? BENCH_TOP : BENCH2_TOP;
    let person = null;
    if(pp.model && !pp.guitar){
      try { person = await makeModelPerson(pp.model, pp.girl); }
      catch(err){ console.warn('character ' + pp.model + ' not loaded, using the procedural figure', err); }
    }
    if(!person){
      person = makePerson(pp.shirt, pp.pants, pp.guitar, pp.girl);
      person.group.scale.setScalar(sc);
      person.group.position.set(sx, seatY - 0.2*sc, sz);   // sitting on the trunk
    } else {
      person.group.position.set(sx, seatY, sz);
    }
    person.group.lookAt(CAMP.x, person.group.position.y, CAMP.z);
    scene.add(person.group);
    obstacles.push({ x: sx, z: sz, r: 0.42*sc + 0.1 });
    if(pp.guitar) guitarist.arm = person.arm;
    people_out.push({ group: person.group, head: person.head, wait: 0, lookK: 0, near: false, speed: 0.8 + Math.random()*1.4 });
  }

  return { people: people_out, guitarist, BENCH_TOP, BENCH2_TOP };
}
