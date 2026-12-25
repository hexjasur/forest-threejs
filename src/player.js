import * as THREE from 'three';
import { BRIDGE, CAMP, EYE_CROUCH, EYE_STAND, GRAVITY, JUMP_V, SEA_Y } from './config.js';
import { groundHeight, surfaceAt } from './terrain.js';
import { waveY } from './water.js';
import { A, sfx } from './audio.js';
import { settings } from './quality.js';

// The player: a capsule moved by Rapier's character controller (slopes, steps, sliding, pushing props),
// with swimming, stamina, carrying and sitting on top, plus the third / first person camera.
const RAD = 0.27, SKIN = 0.02, HALF_STAND = 0.55, HALF_CROUCH = 0.27;
const WALK = 2.5, SPRINT = 6.2, SNEAK = 1.25, SWIM = 1.9, SWIM_FAST = 3.0;
const { clamp, damp, lerp } = THREE.MathUtils;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export async function buildPlayer(world){
  const { avatar, camera, fx, input, mushrooms, phys, report, seats, ui } = world;
  await report('Player');
  const { R, w } = phys;
  const spawn = { x: CAMP.x - 5.5, z: CAMP.z + 9.5 };
  const half0 = HALF_STAND + RAD + SKIN;
  const pos = new THREE.Vector3(spawn.x, groundHeight(spawn.x, spawn.z) + half0, spawn.z), prev = pos.clone(), vel = new THREE.Vector3();
  const body = w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y, pos.z));
  const PLAYER_BITS = (0x0002 << 16) | 0xffff, CARRY_BITS = (0x0001 << 16) | 0xfffd, ALL = 0xffffffff | 0;
  const col = w.createCollider(R.ColliderDesc.capsule(HALF_STAND, RAD).setFriction(0.2).setCollisionGroups(PLAYER_BITS), body);
  const ctl = w.createCharacterController(SKIN);
  ctl.enableAutostep(0.45, 0.12, true); ctl.enableSnapToGround(0.35);
  ctl.setMaxSlopeClimbAngle(0.90); ctl.setMinSlopeSlideAngle(1.0);
  ctl.setApplyImpulsesToDynamicBodies(true); ctl.setCharacterMass(55);

  const player = { x: pos.x, z: pos.z, feet: pos.y - half0, eye: EYE_STAND, speed: 0, grounded: true, swimming: false, sitting: null, carrying: null,
    stamina: 1, tired: false, crouching: false, yaw: 0, firstPerson: false, sprinting: false };
  world.yaw = Math.atan2(-(CAMP.x - spawn.x), -(CAMP.z - spawn.z)); world.pitch = -0.12;
  player.yaw = world.yaw + Math.PI;

  let half = HALF_STAND, coyote = 0, buffer = 0, airTime = 0, fallV = 0, kick = 0, turnRate = 0, waveT = 0, shake = 0, moveSpeed = 0;
  const move = { x: 0, y: 0, z: 0 }, want = new THREE.Vector3(), dirV = new THREE.Vector3();
  const seaAt = t => SEA_Y + waveY(pos.x, pos.z, t);

  // ---------- one 60 Hz step ----------
  function step(dt, t){
    prev.copy(pos);
    const sea = seaAt(t), ground = groundHeight(pos.x, pos.z), feet = pos.y - half - RAD - SKIN;
    if(player.sitting){ pinCarried(); return; }

    // water: swim where you cannot stand
    const deep = sea - ground;
    if(!player.swimming && deep > 1.25 && feet < sea - 1.15){ player.swimming = true; sfx.splash(Math.min(1, -vel.y/9 + 0.3)); fx.splash(pos.x, sea, pos.z, 1); drop(); }
    else if(player.swimming && (deep < 1.05 || feet > sea - 0.5)) player.swimming = false;
    const swim = player.swimming;

    // stance
    const wantCrouch = input.crouch && !swim;
    if(wantCrouch !== player.crouching){
      if(wantCrouch) setHalf(HALF_CROUCH);
      else {                                       // stand up only with room above
        const hit = w.castRay(new R.Ray({ x: pos.x, y: pos.y, z: pos.z }, { x: 0, y: 1, z: 0 }), half + RAD + 2*(HALF_STAND - HALF_CROUCH) + 0.05, true, undefined, undefined, col);
        if(!hit) setHalf(HALF_STAND);
      }
      player.crouching = half < HALF_STAND;
    }

    // wanted ground velocity, relative to the camera
    const mx = input.x, mz = input.z, amount = Math.min(1, Math.hypot(mx, mz));
    const sprint = input.sprint && amount > 0.3 && !player.crouching && !player.tired && !(player.carrying && player.carrying.mass > 10);
    player.sprinting = sprint;
    player.stamina = clamp(player.stamina + (sprint ? -0.115 : amount > 0.1 ? 0.13 : 0.26)*dt, 0, 1);
    if(player.stamina <= 0) player.tired = true; else if(player.stamina > 0.3) player.tired = false;
    const wade = swim ? 1 : clamp(1 - (sea - feet)*0.5, 0.45, 1);
    const top = (swim ? (sprint ? SWIM_FAST : SWIM) : player.crouching ? SNEAK : sprint ? SPRINT : WALK) * wade * (1 - 0.3*(player.brush || 0)) * (player.carrying?.mass > 10 ? 0.8 : 1);
    const sy = Math.sin(world.yaw), cy = Math.cos(world.yaw);
    want.set(mx*cy + mz*sy, 0, -mx*sy + mz*cy);
    if(want.lengthSq() > 1) want.normalize();
    want.multiplyScalar(top);
    const far = Math.hypot(pos.x, pos.z);
    if(far > 182){ want.x -= pos.x/far*(far - 182)*0.8; want.z -= pos.z/far*(far - 182)*0.8; }   // the current pushes you back
    const rate = swim ? 3 : player.grounded ? (amount > 0.05 ? 10 : 13) : 2.2;
    vel.x = damp(vel.x, want.x, rate, dt); vel.z = damp(vel.z, want.z, rate, dt);

    // jump: buffered before landing, still allowed just after walking off an edge
    buffer = input.takeJump() ? 0.14 : buffer - dt;
    coyote = player.grounded ? 0.12 : coyote - dt;
    if(swim){
      vel.y = damp(vel.y, (sea - 1.30 - feet)*3.2, 6, dt);
      if(buffer > 0){ buffer = 0; vel.y = 3.4; fx.splash(pos.x, sea, pos.z, 0.5); sfx.splash(0.3); }
    } else {
      if(buffer > 0 && coyote > 0 && !player.crouching){
        vel.y = JUMP_V; buffer = coyote = 0; player.grounded = false; player.stamina = Math.max(0, player.stamina - 0.05); sfx.jump();
      } else if(player.grounded && vel.y <= 0) vel.y = -1.5;
      vel.y -= GRAVITY*dt*(vel.y > 2 && !input.jumpHeld ? 1.9 : 1);
      if(feet < sea) vel.y = Math.max(vel.y, -3.5);
      vel.y = Math.max(vel.y, -28);
    }
    if(vel.y > 0) ctl.disableSnapToGround(); else ctl.enableSnapToGround(0.35);

    move.x = vel.x*dt; move.y = vel.y*dt; move.z = vel.z*dt;
    const held = player.carrying?.body.handle;
    ctl.computeColliderMovement(col, move, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, held === undefined ? undefined : c => c.parent()?.handle !== held);
    const m = ctl.computedMovement(), was = player.grounded;
    player.grounded = ctl.computedGrounded() && vel.y <= 0.01;
    if(player.grounded && was && amount < 0.05 && Math.hypot(vel.x, vel.z) < 0.5){ m.x = m.z = vel.x = vel.z = 0; }   // standing still does not creep downhill
    kickBalls(dt);
    // blocked by something: keep only the speed that was really possible
    vel.x = lerp(vel.x, m.x/dt, 0.5); vel.z = lerp(vel.z, m.z/dt, 0.5);
    if(vel.y > 0 && m.y < move.y*0.3) vel.y = 0;
    pos.x += m.x; pos.y += m.y; pos.z += m.z;
    const floor = groundHeight(pos.x, pos.z) + half + RAD;    // never below the terrain
    if(pos.y < floor - 0.25){ pos.y = floor + SKIN; vel.y = 0; }
    body.setNextKinematicTranslation(pos);

    if(!player.grounded && !swim){ airTime += dt; fallV = Math.min(fallV, vel.y); }
    else {
      if(!was && airTime > 0.18 && !swim){
        const f = clamp((-fallV - 4)/12, 0, 1), s = surface();
        avatar.land(0.25 + f*0.75); sfx.land(s, f); shake = Math.max(shake, f*0.6);
        if(s === 'water') fx.splash(pos.x, sea, pos.z, 0.4 + f); else fx.puff(pos.x, pos.y - half - RAD, pos.z, s, 6 + f*14);
        if(player.carrying && f > 0.7) drop();
      }
      airTime = 0; fallV = 0;
    }
    pinCarried();
  }
  function setHalf(h){ pos.y += h - half; prev.y += h - half; half = h; col.setHalfHeight(h); body.setTranslation(pos, true); }
  const surface = () => surfaceAt(pos.x, pos.z, pos.y - half - RAD);

  function kickBalls(dt){
    kick -= dt;
    if(kick > 0) return;
    for(let i = 0; i < ctl.numComputedCollisions(); i++){
      const d = phys.dynamicOf(ctl.computedCollision(i)?.collider);
      if(!d || d.kind !== 'ball' || d === player.carrying) continue;
      const v = Math.hypot(vel.x, vel.z), p = d.body.translation(), dx = p.x - pos.x, dz = p.z - pos.z, l = Math.hypot(dx, dz) || 1;
      if(v < 0.6) continue;
      d.body.setLinvel({ x: dx/l*v*1.7, y: 0.6 + v*0.42, z: dz/l*v*1.7 }, true);
      sfx.thud('ball', 0.25 + v/10, 0); kick = 0.25;
      return;
    }
  }

  // ---------- carrying ----------
  function grab(d){
    player.carrying = d; d.body.setGravityScale(0, true); d.body.wakeUp();
    d.body.collider(0).setCollisionGroups(CARRY_BITS); sfx.grab();
  }
  function release(){
    const d = player.carrying; if(!d) return null;
    d.body.setGravityScale(1, true); d.body.collider(0).setCollisionGroups(ALL); player.carrying = null;
    return d;
  }
  const drop = () => { const d = release(); if(d) d.body.setLinvel({ x: vel.x, y: 0, z: vel.z }, true); };
  function toss(){
    const d = release(); if(!d) return;
    camera.getWorldDirection(dirV);
    const p = THREE.MathUtils.clamp(15 - d.mass*0.28, 6.5, 14);
    d.body.setLinvel({ x: dirV.x*p + vel.x, y: dirV.y*p + 2.6, z: dirV.z*p + vel.z }, true);
    d.body.setAngvel({ x: dirV.z*5, y: 0, z: -dirV.x*5 }, true);
    player.yaw = Math.atan2(dirV.x, dirV.z); sfx.whoosh();
  }
  function pinCarried(){
    const d = player.carrying; if(!d) return;
    const f = player.firstPerson ? world.yaw + Math.PI : player.yaw, r = 0.30 + d.r;
    const p = d.body.translation(), tx = pos.x + Math.sin(f)*r, ty = pos.y - half - RAD + (player.crouching ? 0.80 : 1.16), tz = pos.z + Math.cos(f)*r;
    const dx = tx - p.x, dy = ty - p.y, dz = tz - p.z, l = Math.hypot(dx, dy, dz);
    if(l > 2.4){ drop(); return; }                  // caught on something
    const s = Math.min(16, l*16)/Math.max(l, 1e-4);
    d.body.setLinvel({ x: dx*s, y: dy*s, z: dz*s }, true);
    const a = d.body.angvel(); d.body.setAngvel({ x: a.x*0.8, y: a.y*0.8, z: a.z*0.8 }, true);
  }

  // ---------- what E does here ----------
  let target = null;
  function findTarget(){
    if(player.sitting) return { text: 'Stand up', run: stand };
    if(player.carrying) return { text: 'Put down', alt: 'Throw', run: drop };
    if(player.swimming || !player.grounded) return null;
    let best = null, bd = 1e9;
    const near = (x, y, z, r, make) => {
      const dx = x - pos.x, dz = z - pos.z, dd = Math.hypot(dx, dz);
      if(dd > r || Math.abs(y - (pos.y - half)) > 1.4) return;
      const face = dd < 0.7 ? 1 : (dx*Math.sin(player.yaw) + dz*Math.cos(player.yaw))/dd;
      if(face < 0.1) return;
      const score = dd*(1.6 - face*0.6);
      if(score < bd){ bd = score; best = make; }
    };
    for(const m of mushrooms) if(!m.taken) near(m.x, m.g.position.y, m.z, 1.6, () => ({ text: 'Pick mushroom', run: () => pick(m) }));
    for(const d of phys.dynamics){ const p = d.body.translation(); near(p.x, p.y, p.z, 1.35 + d.r, () => ({ text: 'Pick up ' + d.name.toLowerCase(), run: () => grab(d) })); }
    for(const s of seats) near(s.x, s.y, s.z, 1.5, () => ({ text: 'Sit by the fire', run: () => sit(s) }));
    near(CAMP.x, groundHeight(CAMP.x, CAMP.z), CAMP.z, 1.9, () => ({ text: A.fireOn ? 'Put out the fire' : 'Light the fire', run: () => ui.setFire(!A.fireOn) }));
    return best && best();
  }
  function pick(m){ m.taken = true; sfx.pickup(); fx.sparkle(m.x, m.g.position.y + 0.25, m.z); ui.mushroom(mushrooms.filter(o => o.taken).length, mushrooms.length); }
  function sit(s){ player.sitting = s; vel.set(0,0,0); player.sitFrom = { x: pos.x, y: pos.y, z: pos.z }; if(player.crouching){ setHalf(HALF_STAND); player.crouching = false; } }
  function stand(){
    const s = player.sitting; player.sitting = null;
    pos.set(s.x + Math.sin(s.yaw)*0.75, s.y + 0.1 + half + RAD, s.z + Math.cos(s.yaw)*0.75); prev.copy(pos); body.setTranslation(pos, true);
  }
  input.on('use', () => { if(target) target.run(); });
  input.on('throw', () => { if(player.carrying) toss(); });
  input.on('wave', () => { if(!player.swimming) waveT = 2.6; });
  input.on('view', () => { player.firstPerson = !player.firstPerson; ui.toast(player.firstPerson ? 'First person' : 'Third person'); });
  input.on('zoom', d => { dist = clamp(dist + d, 1.7, 7.5); });

  // ---------- drawing: body, then camera ----------
  let dist = 3.6, camD = 3.6, pivotY = player.feet + 1.45, hold = 0, bob = 0;
  const pivot = new THREE.Vector3(), cam = new THREE.Vector3(), back = new THREE.Vector3(), probe = new R.Ball(0.2), noRot = { x:0, y:0, z:0, w:1 };
  function frame(dt, t){
    const a = phys.alpha, sitS = player.sitting;
    let x = lerp(prev.x, pos.x, a), y = lerp(prev.y, pos.y, a), z = lerp(prev.z, pos.z, a);
    if(sitS){ x = sitS.x; z = sitS.z; }
    player.x = x; player.z = z; player.feet = sitS ? sitS.y - 0.62 : y - half - RAD - SKIN;
    player.speed = sitS ? 0 : Math.hypot(vel.x, vel.z);
    moveSpeed = damp(moveSpeed, player.speed, 12, dt);
    waveT = Math.max(0, waveT - dt);

    // heading: follow the movement, the seat, or the view
    let face = player.yaw;
    if(sitS) face = sitS.yaw;
    else if(player.firstPerson || (waveT > 0 && moveSpeed < 0.3)) face = world.yaw + (player.firstPerson ? Math.PI : 0);
    else if(player.speed > 0.25) face = Math.atan2(vel.x, vel.z);
    const df = wrap(face - player.yaw), r = 1 - Math.exp(-(player.grounded ? 11 : 4)*dt);
    player.yaw = wrap(player.yaw + df*r); turnRate = dt > 0 ? df*r/dt : 0;
    const g = avatar.group;
    g.position.set(x, player.feet, z); g.rotation.y = player.yaw;
    const lookY = clamp(wrap(world.yaw + Math.PI - player.yaw), -2.4, 2.4);
    const planted = avatar.animate(dt, {
      speed: player.speed, vy: vel.y, grounded: player.grounded || airTime < 0.09, crouch: player.crouching, sit: !!sitS, swim: player.swimming, wave: waveT > 0,
      carry: !!player.carrying, turn: turnRate, look: Math.abs(lookY) > 2.0 ? 0 : clamp(lookY, -0.95, 0.95)*0.75, lookP: clamp(-world.pitch*0.4, -0.3, 0.3),
    });
    // sitting: the hips rest on the log, so lower the body by the thigh height
    if(sitS) avatar.tilt.position.y = sitS.y + 0.13 - avatar.hipY - player.feet;
    if(planted){
      const s = surface(), run = avatar.run;
      sfx.step(s, 0.35 + run*0.65, player.crouching);
      if(s === 'water') fx.splash(x, seaAt(t), z, 0.18 + run*0.25); else if(run > 0.4) fx.puff(x, player.feet, z, s, 3);
    }
    if(player.swimming && player.speed > 0.6 && (hold -= dt) < 0){ hold = 0.42; fx.ring(x, z); sfx.splash(0.10); }

    target = findTarget();
    ui.prompt(target);

    // ---------- camera ----------
    const eyeH = sitS ? 1.22 : player.swimming ? 1.55 : player.crouching ? 1.02 : 1.45;
    const py = player.feet + eyeH;
    pivotY = Math.abs(py - pivotY) > 3 ? py : damp(pivotY, py, player.grounded ? 12 : 22, dt);
    shake = damp(shake, 0, 6, dt);
    const cp = Math.cos(world.pitch), sp = Math.sin(world.pitch);
    back.set(Math.sin(world.yaw)*cp, -sp, Math.cos(world.yaw)*cp);
    const fov = settings.fov + (player.sprinting && player.speed > 4 ? 7 : 0) + (world.aspect < 1 ? 12 : 0);
    if(Math.abs(camera.fov - fov) > 0.05){ camera.fov = damp(camera.fov, fov, 6, dt); camera.updateProjectionMatrix(); }
    camera.rotation.set(world.pitch + Math.sin(t*41)*shake*0.02, world.yaw, Math.sin(t*37)*shake*0.015);
    if(player.firstPerson){
      const eye = sitS ? 1.12 : player.swimming ? 1.5 : player.crouching ? EYE_CROUCH + 0.1 : EYE_STAND - 0.1;
      player.eye = damp(player.eye, eye, 10, dt);
      bob += moveSpeed*dt*2.1;
      const b = Math.min(1, moveSpeed/3)*(player.grounded ? 1 : 0);
      camera.position.set(x + Math.cos(world.yaw)*Math.sin(bob)*0.022*b - back.x*0.10, pivotY - eyeH + player.eye + Math.sin(bob*2)*0.028*b - shake*0.12, z - Math.sin(world.yaw)*Math.sin(bob)*0.022*b - back.z*0.10);
      avatar.model.visible = false;
      return;
    }
    const side = 0.36*Math.min(1, dist/3);
    pivot.set(x, pivotY, z);
    cam.set(x + Math.cos(world.yaw)*side + back.x*dist, pivotY + 0.12 + back.y*dist, z - Math.sin(world.yaw)*side + back.z*dist);
    // keep her in frame from above hip height: the camera never drops to the ground when you look up
    const minY = Math.max(player.feet + 0.95, groundHeight(cam.x, cam.z) + 0.35, SEA_Y + 0.35);
    cam.y = Math.max(cam.y, minY);
    // spring arm: stop in front of trunks, rocks and tents; move in fast, ease out slowly
    dirV.copy(cam).sub(pivot); const len = dirV.length(); dirV.divideScalar(len);
    const hit = w.castShape(pivot, noRot, dirV, probe, 0, len, true, R.QueryFilterFlags.EXCLUDE_DYNAMIC, undefined, col, body);
    const free = hit ? Math.max(0.25, (hit.time_of_impact ?? hit.timeOfImpact ?? hit.toi) - 0.02) : len;
    camD = free < camD ? damp(camD, free, 24, dt) : damp(camD, free, 4.5, dt);
    camera.position.copy(pivot).addScaledVector(dirV, Math.min(camD, free + 0.25));
    camera.position.y -= shake*0.15;
    avatar.model.visible = camD > 0.62;
  }

  function respawn(){
    if(player.sitting) player.sitting = null; drop();
    pos.set(spawn.x, groundHeight(spawn.x, spawn.z) + half0 + 0.05, spawn.z); prev.copy(pos); vel.set(0,0,0); body.setTranslation(pos, true); player.swimming = false;
  }
  // for tests and the map: put the player somewhere
  function teleport(x, z, y = null){
    if(player.sitting) player.sitting = null;
    const deck = x < BRIDGE.X0 && x > BRIDGE.X1 && Math.abs(z) < BRIDGE.HALF_W;
    pos.set(x, (y ?? (deck ? BRIDGE.DECK_Y : groundHeight(x, z))) + half + RAD + SKIN + 0.05, z); prev.copy(pos); vel.set(0,0,0); body.setTranslation(pos, true); player.swimming = false;
  }
  return { player, playerStep: step, playerFrame: frame, respawn, teleport, playerVel: vel };
}
