import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CAMP, SEA_Y } from './config.js';
import { groundHeight, inBridgeZone } from './terrain.js';

// A character that strolls freely around the campsite (rigged GLB with Idle and Walk clips).
const BASE = import.meta.env?.BASE_URL ?? './';
const HEIGHT = 1.68;
const SPEED = 0.87;            // matches the stride of the Walk clip at this height
const RADIUS = 0.35;
const ROAM = 16;               // metres around the camp
const TURNS = [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3, 1.9, -1.9];
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export async function buildWalker(world){
  const { scene, obstacles, report } = world;
  await report('Walker');
  const gltf = await new GLTFLoader().loadAsync(BASE + 'models/people/lisa.glb');
  const model = gltf.scene;
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  model.scale.setScalar(HEIGHT / (box.max.y - box.min.y));
  model.traverse(o => { if(o.isMesh) o.frustumCulled = false; });
  const group = new THREE.Group();
  group.add(model);
  scene.add(group);

  const mixer = new THREE.AnimationMixer(model);
  const action = n => mixer.clipAction(gltf.animations.find(a => a.name === n));
  const idle = action('Idle'), walk = action('Walk');
  idle.play(); walk.play(); walk.weight = 0;

  const feet = ['footL', 'footR'].map(n => model.getObjectByName(n));
  const tmp = new THREE.Vector3();
  const footY = () => Math.min(...feet.map(f => f.getWorldPosition(tmp).y));
  group.updateMatrixWorld(true);
  const restFoot = footY();    // ankle height above the sole in the rest pose

  const body = { x: CAMP.x, z: CAMP.z + 6, r: RADIUS };   // the player cannot walk through her
  obstacles.push(body);

  const free = (x, z) => {
    if(groundHeight(x, z) < SEA_Y + 0.3 || inBridgeZone(x, z)) return false;
    return obstacles.every(o => o === body || Math.hypot(x - o.x, z - o.z) > o.r + RADIUS);
  };
  const target = { x: body.x, z: body.z };
  function newTarget(){
    for(let i = 0; i < 30; i++){
      const a = Math.random()*Math.PI*2, d = 4 + Math.random()*(ROAM - 4);
      const x = CAMP.x + Math.cos(a)*d, z = CAMP.z + Math.sin(a)*d;
      if(free(x, z)){ target.x = x; target.z = z; return; }
    }
  }
  newTarget();

  let yaw = 0, speed = 0, rest = 1, side = 0;
  function updateWalker(dt, player){
    if(!dt) return;
    const px = player.x - body.x, pz = player.z - body.z;
    const greet = Math.hypot(px, pz) < 1.8;
    const tx = target.x - body.x, tz = target.z - body.z;
    if(rest <= 0 && Math.hypot(tx, tz) < 0.5){ rest = 2 + Math.random()*4; newTarget(); }
    rest -= dt;

    let want = 0, heading = yaw;
    if(greet) heading = Math.atan2(px, pz);
    else if(rest <= 0){
      const base = Math.atan2(tx, tz);
      // keep the side chosen last frame, so she does not dither in front of a tree
      const turns = side < 0 ? TURNS.map(t => -t) : TURNS;
      const turn = turns.find(t => [0.3, 0.9].every(d =>
        free(body.x + Math.sin(base + t)*d, body.z + Math.cos(base + t)*d)));
      if(turn === undefined){ newTarget(); rest = 0.5; }
      else { side = Math.sign(turn); heading = base + turn; want = SPEED; }
    }

    const diff = wrap(heading - yaw);
    yaw += THREE.MathUtils.clamp(diff, -2.6*dt, 2.6*dt);
    if(Math.abs(diff) > 1.2) want = 0;                    // turn on the spot first
    speed = THREE.MathUtils.damp(speed, want, 5, dt);
    const nx = body.x + Math.sin(yaw)*speed*dt, nz = body.z + Math.cos(yaw)*speed*dt;
    if(free(nx, nz)){ body.x = nx; body.z = nz; }
    else if(want){ newTarget(); rest = 0.3; }

    walk.weight = THREE.MathUtils.clamp(speed / SPEED, 0, 1);
    idle.weight = 1 - walk.weight;
    walk.timeScale = 1;
    mixer.update(dt);

    // keep the lower foot exactly on the ground, whatever the animation does with the legs
    group.rotation.y = yaw;
    group.position.set(body.x, 0, body.z);
    group.updateMatrixWorld(true);
    group.position.y = groundHeight(body.x, body.z) - (footY() - restFoot);
  }
  updateWalker(1e-3, { x: 1e9, z: 1e9 });

  return { walker: { group, body }, updateWalker };
}
