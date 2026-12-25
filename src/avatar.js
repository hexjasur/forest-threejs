import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { loadModel } from './load.js';
import { mergeStatic } from './geom.js';

// Lisa: the player's body. The rig is 17 plain bones whose rest rotations are zero, so the motion is made
// here instead of from clips: each frame a pose (joint angles) is computed for every state and blended.
// The mesh has no arm weights (the hands are modelled at the shoulders), so she holds the straps of a backpack.
const HEIGHT = 1.68;
const K = ['y','pitch','roll','yaw','spineP','spineY','spineR','headP','headY','headR',
  'thL','thR','knL','knR','ftL','ftR','spread'];
const I = Object.fromEntries(K.map((k, i) => [k, i]));
const pose = o => { const p = new Float32Array(K.length); for(const k in o) p[I[k]] = o[k]; return p; };
const X = new THREE.Vector3(1,0,0), Yv = new THREE.Vector3(0,1,0), Z = new THREE.Vector3(0,0,1);
const { sin, cos, max, min, abs, PI } = Math, damp = THREE.MathUtils.damp, clamp = THREE.MathUtils.clamp, sst = THREE.MathUtils.smoothstep;

const FALL = pose({ y:-0.05, spineP:0.12, headP:0.12, thL:0.62, thR:-0.10, knL:1.15, knR:0.62, ftL:0.5, ftR:0.6, spread:0.10});
const JUMP = pose({ spineP:0.05, headP:-0.10, thL:1.02, thR:-0.28, knL:1.35, knR:0.45, ftL:0.5, ftR:0.8, spread:0.06});
const SIT  = pose({ pitch:-0.05, spineP:0.14, headP:-0.02, thL:1.45, thR:1.45, knL:1.42, knR:1.42, spread:0.05});
const CROUCH = pose({ pitch:0.34, spineP:0.32, headP:-0.50, thL:1.62, thR:0.92, knL:1.95, knR:1.90, ftL:0, ftR:0.45, spread:0.10});

// a hiker's pack in model units, relative to the chest bone; the straps run under her hands
function backpack(){
  const canvas = new THREE.MeshLambertMaterial({ color: 0x5d6b3a }), flap = new THREE.MeshLambertMaterial({ color: 0x475230 });
  const leather = new THREE.MeshLambertMaterial({ color: 0x7a4a28 }), wool = new THREE.MeshLambertMaterial({ color: 0xb4552f }), brass = new THREE.MeshLambertMaterial({ color: 0xd9b45f });
  const g = new THREE.Group();
  const box = (w, h, d, m, x, y, z, r = 0.05) => { const o = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), m); o.position.set(x, y, z); g.add(o); return o; };
  box(0.46, 0.60, 0.23, canvas, 0, -0.10, -0.31, 0.08);
  box(0.48, 0.20, 0.27, flap, 0, 0.15, -0.31, 0.07);
  box(0.34, 0.26, 0.10, canvas, 0, -0.22, -0.45, 0.045);
  box(0.35, 0.09, 0.11, flap, 0, -0.11, -0.455, 0.035);
  for(const s of [-1, 1]){
    box(0.10, 0.28, 0.15, canvas, s*0.26, -0.20, -0.31, 0.04);
    box(0.035, 0.30, 0.02, leather, s*0.12, 0.05, -0.455, 0.008);
    box(0.05, 0.04, 0.025, brass, s*0.12, -0.02, -0.462, 0.008);
    const path = new THREE.CatmullRomCurve3([[0.13,0.17,-0.22],[0.165,0.255,-0.10],[0.185,0.25,0.03],[0.195,0.15,0.155],[0.205,0.03,0.215],[0.225,-0.12,0.19],[0.245,-0.24,0.06],[0.225,-0.32,-0.10],[0.17,-0.34,-0.24]].map(p => new THREE.Vector3(p[0]*s, p[1], p[2])));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(path, 40, 0.024, 7), leather));
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.014, 6, 18), leather); band.rotation.y = Math.PI/2; band.position.set(s*0.15, 0.335, -0.31); g.add(band);
  }
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.092, 0.56, 16), wool); roll.rotation.z = Math.PI/2; roll.position.set(0, 0.335, -0.31); g.add(roll);
  const out = mergeStatic(g) || g;
  out.traverse(o => { if(o.isMesh){ o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
  return out;
}

export async function buildAvatar(world){
  const { report, scene } = world;
  await report('Lisa');
  const gltf = await loadModel('people/lisa_player.glb'), model = gltf.scene;
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model), k = HEIGHT / (box.max.y - box.min.y);
  model.scale.setScalar(k);
  const mats = [];
  model.traverse(o => { if(o.isMesh){ o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; o.material.side = THREE.FrontSide; o.material.shadowSide = THREE.FrontSide; mats.push(o.material); } });
  const group = new THREE.Group(), tilt = new THREE.Group();     // group: place and heading; tilt: whole-body lean
  tilt.add(model); group.add(tilt); scene.add(group);
  const B = {}; model.traverse(o => { if(o.isBone) B[o.name] = o; });
  const hips0 = B.hips.position.clone();

  // rest directions of the leg segments
  const dir = b => b.position.clone().normalize();
  const rest = {};
  for(const s of ['L','R']) rest[s] = { th: dir(B['shin'+s]), sh: dir(B['foot'+s]) };
  B.chest.add(backpack());
  const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), qa = new THREE.Quaternion(), d = new THREE.Vector3(), e = new THREE.Euler();

  function apply(p){
    B.hips.position.set(hips0.x, hips0.y + p[I.y]/k, hips0.z);
    B.hips.quaternion.setFromEuler(e.set(p[I.pitch], p[I.yaw], p[I.roll], 'YXZ'));
    q1.setFromEuler(e.set(p[I.spineP]*0.5, p[I.spineY]*0.5, p[I.spineR]*0.5, 'YXZ'));
    B.spine.quaternion.copy(q1); B.chest.quaternion.copy(q1);
    q1.setFromEuler(e.set(p[I.headP]*0.5, p[I.headY]*0.5, p[I.headR]*0.5, 'YXZ'));
    B.neck.quaternion.copy(q1); B.head.quaternion.copy(q1);
    for(const s of ['L','R']){
      const r = rest[s], sd = s === 'L' ? 1 : -1, th = p[I['th'+s]], kn = p[I['kn'+s]], sp = p[I.spread]*sd;
      // leg: thigh and shin are aimed, so the relaxed stance of the source pose does not leak in
      d.set(sin(sp), -cos(th)*cos(sp), sin(th)*cos(sp)); qa.setFromUnitVectors(r.th, d);
      B['thigh'+s].quaternion.copy(qa);
      const a = th - kn;
      d.set(sin(sp)*0.35, -cos(a), sin(a)).normalize(); q2.setFromUnitVectors(r.sh, d);
      B['shin'+s].quaternion.copy(qa.invert().multiply(q2));
      q3.copy(B.hips.quaternion).multiply(q2).invert();
      q1.setFromEuler(e.set(p[I['ft'+s]], p[I.yaw]*0.3 + sd*0.10, 0, 'YXZ'));
      B['foot'+s].quaternion.copy(q3.multiply(q1));
    }
  }

  const P = new Float32Array(K.length), T = new Float32Array(K.length);
  const mix = (q, w) => { if(w > 0.001) for(let i = 0; i < P.length; i++) P[i] += (q[i] - P[i])*w; };
  const w = { air: 0, crouch: 0, sit: 0, swim: 0, wave: 0, carry: 0, up: 0 };
  let phase = 0, spd = 0, lean = 0, turn = 0, land = 0, look = 0, lookP = 0, clock = 0, rootY = 0, lastStep = 0;
  const foot = new THREE.Vector3();
  const sole = () => { let m = 1e9; for(const n of ['footL','footR']) m = min(m, B[n].getWorldPosition(foot).y); return m; };
  apply(P); group.updateMatrixWorld(true);
  const ankle = sole();                             // height of the ankle above the sole when standing

  // s: { speed, vy, grounded, crouch, sit, swim, wave, carry, turn (rad/s), look, lookP (head), strafe }
  // returns 'step' on each foot plant
  function animate(dt, s){
    clock += dt;
    spd = damp(spd, s.speed, 10, dt);
    for(const [n, on, v] of [['air', !s.grounded && !s.swim && !s.sit, s.grounded ? 14 : 9], ['crouch', s.crouch, 9], ['sit', s.sit, 5], ['swim', s.swim, 5], ['wave', s.wave, 7], ['carry', s.carry, 9], ['up', s.vy > 0.5, 7]])
      w[n] = damp(w[n], on ? 1 : 0, v, dt);
    turn = damp(turn, clamp(s.turn, -4, 4), 6, dt); look = damp(look, s.look, 5, dt); lookP = damp(lookP, s.lookP, 5, dt);
    land = damp(land, 0, 7, dt);

    // ---- walk to run: one gait whose stride, lift and lean grow with speed ----
    const go = sst(spd, 0.08, 0.9), run = sst(spd, 2.9, 5.4);
    const stride = spd < 2.7 ? 1.15 + spd*0.26 : 1.85 + (spd - 2.7)*0.36;
    phase = (phase + spd/stride*dt) % 1;
    const a = phase*PI*2, S = sin(a), C = cos(a);
    const A = (0.30 + 0.09*min(spd, 3)) * go + 0.30*run, bias = 0.05*go + 0.20*run;
    const knee = c => (0.10 + 0.04*run) * go + max(0, c)**1.3 * (0.92 + 0.80*run) * go;
    const footA = q => (max(0, -q)*0.62 - max(0, q)*0.24*(1 - run)) * go;
    const br = sin(clock*1.7), sway = sin(clock*0.55);
    T.fill(0);
    T[I.y] = -0.004*br - land*0.16; T[I.pitch] = 0.03*go + 0.09*run + land*0.12; T[I.yaw] = S*0.10*go; T[I.roll] = C*0.045*go + sway*0.022*(1-go);
    T[I.spineP] = 0.02 + 0.14*run + land*0.30 + br*0.012; T[I.spineY] = -S*(0.17*go + 0.10*run); T[I.spineR] = -C*0.03*go - sway*0.02*(1-go) - clamp(turn*0.03, -0.12, 0.12)*go;
    T[I.headP] = -0.03 - 0.16*run + br*0.01 + lookP; T[I.headY] = look + S*0.05*go + sin(clock*0.31)*0.14*(1-go);
    T[I.thL] = bias + S*A + land*0.75; T[I.thR] = bias - S*A + land*0.75;
    T[I.knL] = knee(C) + land*1.35; T[I.knR] = knee(-C) + land*1.35;
    T[I.ftL] = footA(S); T[I.ftR] = footA(-S); T[I.spread] = 0.055*(1-go) + 0.012;
    P.set(T);

    if(w.crouch > 0.001){                           // sneaking: the crouch pose with a small gait on top
      T.set(CROUCH); const g = go;
      T[I.thL] += (S*0.42 - 0.30)*g; T[I.thR] += (-S*0.42 + 0.22)*g; T[I.knL] += (max(0,C)*0.45 - 0.35)*g; T[I.knR] += (max(0,-C)*0.45 - 0.35)*g;
      T[I.ftR] *= 1 - g*0.6; T[I.headY] = look;
      mix(T, w.crouch);
    }
    if(w.air > 0.001){
      for(let i = 0; i < T.length; i++) T[i] = FALL[i] + (JUMP[i] - FALL[i])*w.up;
      T[I.headY] = look;
      mix(T, w.air);
    }
    if(w.swim > 0.001){                             // legs kick when moving, treading water when not
      const m = sst(spd, 0.2, 1.4), c = clock*3.0, kk = clock*9, tr = clock*3.2;
      T.fill(0);
      T[I.thL] = m*sin(kk)*0.28 + (1-m)*(0.45 + sin(tr*1.3)*0.35); T[I.thR] = -m*sin(kk)*0.28 + (1-m)*(0.45 - sin(tr*1.3)*0.35);
      T[I.knL] = m*(0.18 + max(0, cos(kk))*0.25) + (1-m)*(0.8 - sin(tr*1.3)*0.4); T[I.knR] = m*(0.18 + max(0, -cos(kk))*0.25) + (1-m)*(0.8 + sin(tr*1.3)*0.4);
      T[I.ftL] = T[I.ftR] = 0.9; T[I.headP] = -0.85*m; T[I.spineY] = m*sin(c)*0.25; T[I.headY] = look*(1-m);
      mix(T, w.swim);
    }
    if(w.sit > 0.001){ T.set(SIT); T[I.headY] = look; T[I.headP] += lookP + br*0.01; T[I.spineP] += br*0.012; mix(T, w.sit); }
    P[I.spineP] -= 0.07*w.carry;
    if(w.wave > 0.001){ P[I.headR] += sin(clock*7)*0.16*w.wave; P[I.y] += abs(sin(clock*7))*0.05*w.wave; }

    apply(P);
    tilt.rotation.x = w.swim * (0.18 + 1.20*sst(spd, 0.2, 1.6));
    tilt.rotation.z = -clamp(turn*0.055*run, -0.2, 0.2);
    // stand on the lower foot, whatever the legs do; off the ground the body keeps its own height
    group.updateMatrixWorld(true);
    const lift = -(sole() - group.position.y - ankle), pin = (1 - w.air) * (1 - w.swim) * (1 - w.sit);
    rootY = pin > 0.99 ? damp(rootY, lift, 26, dt) : rootY + (lift*pin - rootY)*min(1, dt*12);
    const prone = w.swim * sst(spd, 0.2, 1.6);      // lying at the surface instead of hanging below it
    tilt.position.y = rootY + w.swim*0.12 + prone*0.98; tilt.position.z = -prone*0.8;
    const st = Math.floor(phase*2 + 0.5);
    const planted = st !== lastStep && go > 0.5 && s.grounded && !s.swim; lastStep = st;
    return planted;
  }
  return { avatar: { group, tilt, model, bones: B, mats, scale: k, animate, land: f => { land = min(1, f); }, hipY: hips0.y*k, get run(){ return sst(spd, 2.9, 5.4); } } };
}
