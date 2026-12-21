import * as CFG from './config.js';
const { EYE_CROUCH, EYE_STAND, GRAVITY, JUMP_V, SEA_Y } = CFG;
import * as THREE from 'three';
import { getHeight } from './terrain.js';

// player: built from main.js in order; state comes in on `world`, exports go back on it
export async function buildPlayer(world){
  const { joy, keys, obstacles, report } = world;
  // bridge decks (walkable surfaces over water) and walls (solid rectangles), filled by bridge.js
  const decks = world.decks || [], walls = world.walls || [];
  const deckAt = (x,z) => decks.find(d => x > d.x0 && x < d.x1 && z > d.z0 && z < d.z1);
  await report('Player');
  // ================= player + collision =================
  const player = { x: 0, z: 0, feet: getHeight(0,0), vy: 0, grounded: true, eye: EYE_STAND };
  const fwd = new THREE.Vector3(), right = new THREE.Vector3();
  const clock = new THREE.Clock();
  const PLAYER_R = 0.4;
  const STEP = 0.5;               // highest ledge you walk up without jumping (logs, benches, low rocks)

  // standing surface under the player: terrain, or the top of a low obstacle (log, bench, rock) that is within step reach
  function surfaceY(x,z,feet){
    let y = getHeight(x,z);
    const d = deckAt(x,z);
    if(d && d.y <= feet + STEP + 0.05) y = Math.max(y, d.y);   // deck top within step reach
    for(const o of obstacles){
      if(o.top === undefined || o.top === Infinity) continue;
      const dx = x - o.x, dz = z - o.z, rr = o.r + PLAYER_R*0.5;
      if(dx*dx + dz*dz < rr*rr && o.top > y && o.top <= feet + STEP + 0.05) y = o.top;
    }
    return y;
  }

  // can the player's body be at (x,z) with feet at this height?
  // a ledge blocks you until your feet are within STEP of its top, so a jump lifts you onto it
  function walkable(x,z,feet){
    const d = deckAt(x,z);
    if(d){
      if(feet < d.y - STEP - 0.05) return false;           // under the deck: you have to jump up onto it
    } else if(getHeight(x,z) <= SEA_Y - 0.3) return false;  // wade a little, not deeper
    for(const w of walls) if(x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1) return false;
    for(const o of obstacles){
      if(o.top !== undefined && o.top <= feet + STEP) continue;
      const dx = x - o.x, dz = z - o.z, r = o.r + PLAYER_R;
      if(dx*dx + dz*dz < r*r) return false;
    }
    return true;
  }

  // try the requested step; if blocked, slide along the obstacle by rotating the step
  function tryMove(dx,dz){
    for(const a of [0, 0.5, -0.5, 1.0, -1.0, 1.5, -1.5]){
      const c = Math.cos(a), sn = Math.sin(a);
      const mx2 = dx*c - dz*sn, mz2 = dx*sn + dz*c;
      if(walkable(player.x+mx2, player.z+mz2, player.feet)){ player.x += mx2; player.z += mz2; return; }
    }
  }

  function updatePlayer(dt){
    const crouching = keys.KeyC || keys.ControlLeft || keys.ControlRight || world.touchCrouch;
    const run = keys.ShiftLeft || keys.ShiftRight;

    let mx = joy.x, mz = joy.y;
    if(keys.KeyD) mx += 1;
    if(keys.KeyA) mx -= 1;
    if(keys.KeyS) mz += 1;
    if(keys.KeyW) mz -= 1;
    const l = Math.hypot(mx, mz);
    if(l > 1){ mx /= l; mz /= l; }

    // slower in shallow water near the shore, so the water edge feels gradual
    const wet = THREE.MathUtils.clamp((getHeight(player.x, player.z) - SEA_Y) / 1.5, 0.45, 1);
    const speed = 6 * wet * (crouching ? 0.45 : run ? 2 : 1) * dt;
    fwd.set(-Math.sin(world.yaw), 0, -Math.cos(world.yaw));
    right.set(Math.cos(world.yaw), 0, -Math.sin(world.yaw));
    const dxm = (fwd.x * -mz + right.x * mx) * speed;
    const dzm = (fwd.z * -mz + right.z * mx) * speed;
    if(dxm || dzm) tryMove(dxm, dzm);

    if(world.jumpQueued && player.grounded){ player.vy = JUMP_V; player.grounded = false; }
    world.jumpQueued = false;

    const sy = surfaceY(player.x, player.z, player.feet);
    if(!player.grounded){
      player.vy -= GRAVITY * dt;
      player.feet += player.vy * dt;
      if(player.vy <= 0 && player.feet <= sy){ player.feet = sy; player.vy = 0; player.grounded = true; }
    } else if(sy < player.feet - 0.35){
      // walked off a log/bench edge: fall
      player.grounded = false; player.vy = 0;
    } else {
      player.feet = sy;
    }

    const eyeTarget = crouching ? EYE_CROUCH : EYE_STAND;
    player.eye += (eyeTarget - player.eye) * Math.min(1, dt * 10);
  }

  return { clock, fwd, player, updatePlayer };
}
