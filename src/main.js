import * as THREE from 'three';
import * as CFG from './config.js';
import { vnoise, L } from './noise.js';
import { getHeight, beachMask } from './terrain.js';
import { Y } from './geom.js';
import { createMap } from './map.js';
import { A, startAudio, setAudioEnv, updateRainGain } from './audio.js';
import { buildSky } from './sky.js';
import { buildTextures } from './textures.js';
import { buildEnvironment } from './environment.js';
import { buildVegetation } from './vegetation.js';
import { buildCamp } from './camp.js';
import { buildSculpture } from './sculpture.js';
import { buildCreatures } from './creatures.js';
import { buildWeather } from './weather.js';
import { buildControls } from './controls.js';
import { buildPlayer } from './player.js';
const { CAMP, FIREFLY_COUNT, SNOW_COUNT, RAIN, RX, LEN } = CFG;

// ================= mount =================
const host = document.getElementById('forest');
const root = document.getElementById('rf-root');
if (host) { host.appendChild(root); root.classList.add('rf-embed'); }

async function boot(report){
await report('Renderer');


// ================= renderer / scene =================
const renderer = new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.domElement.classList.add('rf-gl');
root.insertBefore(renderer.domElement, root.firstChild);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x9fb4ad, 0.0065);

const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1200);
camera.rotation.order = 'YXZ';

function resize(){
  const w = root.clientWidth || innerWidth, h = root.clientHeight || innerHeight;
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = w + 'px';
  renderer.domElement.style.height = h + 'px';
  camera.aspect = w / h;
  camera.fov = camera.aspect < 1 ? 74 : 60;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(root);
resize();

const hemi = new THREE.HemisphereLight(0xcfe0d6, 0x3a3a24, 0.95);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff4df, 0.9);
scene.add(sun);

// campfire light
const campLight = new THREE.PointLight(0xff8a3a, 1.5, 18, 1.4);
campLight.position.set(CAMP.x, getHeight(CAMP.x, CAMP.z) + 1.0, CAMP.z);
scene.add(campLight);

  const world = {
    report, renderer, scene, camera, sun, hemi, campLight, resize, root, host,
    entered: false, rainLevel: 0.55, weatherKey: 'rain', timeKey: 'noon', splashAcc: 0,
    jumpQueued: false, touchCrouch: false, yaw: 0, pitch: 0, seaT: 0, frameNo: 0,
    rainCount: Math.floor(RAIN*0.55)
  };
  Object.assign(world, await buildSky(world));
  Object.assign(world, await buildTextures(world));
  Object.assign(world, await buildEnvironment(world));
  Object.assign(world, await buildVegetation(world));
  Object.assign(world, await buildCamp(world));
  Object.assign(world, await buildSculpture(world));
  Object.assign(world, await buildCreatures(world));
  Object.assign(world, await buildWeather(world));
  // sound block: reads the weather state from world
await report('Sound');
// audio state and Web Audio helpers live in audio.js
setAudioEnv({ rain: () => world.rainLevel, weather: () => world.weatherKey, wind: () => world.cur.wind, day: () => world.cur.day });

  Object.assign(world, await buildControls(world));
  Object.assign(world, await buildPlayer(world));
  const { EMBERS, TENT2, birds, butterflies, clock, cur, emberData, emberGeo, emberPos, fireflyBase, fireflyGeo, fireflyMat, fireflyPos, flames, forestTrees, fwd, glow, kindBases, lockPointer, people, player, rain, rainGeo, rainPos, rs, rx, ry, rz, seaBase, seaGeo, shaftU, shafts, sky, skyU, snowGeo, snowMat, snowPos, startEl, tgt, toggleMenu, updatePlayer, updateSplashes, waterTex, windAmt, windUniform } = world;
await report('Minimap');
// mini map + big map live in map.js
const map = world.map = createMap({ getHeight, beachMask, vnoise, forestTrees, TENT2, people, player, getYaw: () => world.yaw, getEntered: () => world.entered, lockPointer });

await report('Starting');
// ================= animation =================
const flameTmp = new THREE.Vector3();
function animate(){
  requestAnimationFrame(animate);
  if((world.frameNo++ % 3) === 0){ map.drawNav(); map.updateNavText(); if(map.isOpen()) map.drawBig(); }
  const rawDt = clock.getDelta();
  // frozen while the pause menu or the big map is open: time, rain, sea and movement stop
  const frozen = !!world.paused || map.isOpen();
  if(frozen !== world.wasFrozen){ world.wasFrozen = frozen; if(A.ac){ frozen ? A.ac.suspend?.() : A.ac.resume?.(); } }
  const dt = frozen ? 0 : Math.min(rawDt, 0.05);
  world.seaT += dt;
  windUniform.value = world.seaT;
  for(const b of kindBases) b.update(world.seaT);

  // smooth transitions between weather and time
  const k = Math.min(1, dt * 1.2);
  cur.top.lerp(tgt.top, k); cur.hor.lerp(tgt.hor, k); cur.sun.lerp(tgt.sun, k); cur.fog.lerp(tgt.fog, k);
  cur.dir.lerp(tgt.dir, k).normalize();
  cur.sunI = L(cur.sunI, tgt.sunI, k); cur.amb = L(cur.amb, tgt.amb, k); cur.day = L(cur.day, tgt.day, k);
  cur.cover = L(cur.cover, tgt.cover, k); cur.fogD = L(cur.fogD, tgt.fogD, k);
  cur.wind = L(cur.wind, tgt.wind, k); cur.snow = L(cur.snow, tgt.snow, k);
  windAmt.value = cur.wind;

  updateRainGain();
  if(!map.isOpen()) updatePlayer(dt);
  camera.position.set(player.x, player.feet + player.eye, player.z);
  camera.rotation.set(world.pitch, world.yaw, 0);

  // sky, sun, fog
  skyU.uTop.value.copy(cur.top);
  skyU.uHor.value.copy(cur.hor);
  skyU.uSunCol.value.copy(cur.sun);
  skyU.uSunI.value = cur.sunI * (1 - 0.45*cur.cover);
  skyU.uSunDir.value.copy(cur.dir);
  skyU.uCover.value = cur.cover;
  skyU.uTime.value = world.seaT;
  skyU.uFlash.value = A.flash;
  sky.position.copy(camera.position);

  sun.color.copy(cur.sun);
  sun.intensity = cur.sunI * (1 - 0.5*cur.cover);
  sun.position.copy(cur.dir).multiplyScalar(100);
  hemi.color.copy(cur.top).lerp(cur.hor, 0.3);
  hemi.intensity = cur.amb * (1 - 0.3*cur.cover) + A.flash*1.2;
  scene.fog.color.copy(cur.fog);
  scene.fog.density = cur.fogD;

  // light shafts through the trees
  const daylight = cur.day * (1 - 0.7*cur.cover);
  const shaftQuat = new THREE.Quaternion().setFromUnitVectors(Y, cur.dir);
  for(const s of shafts){
    s.mesh.quaternion.copy(shaftQuat);
    s.mesh.position.set(s.gx + cur.dir.x*30, s.gy + cur.dir.y*30, s.gz + cur.dir.z*30);
    shaftU.uOp.value = daylight * 0.45;
    shaftU.uColor.value.copy(cur.sun);
  }

  // campfire
  const flick = 0.85 + 0.15*Math.sin(world.seaT*17) + 0.1*Math.sin(world.seaT*31.3);
  campLight.intensity = (1.4 + 0.5*flick) * (1 + (1 - cur.day)*1.6) * (A.fireOn ? 1 : 0.3);
  glow.material.opacity = (0.6 + 0.3*flick) * (A.fireOn ? 1 : 0.3);
  for(const f of flames){
    const s = 0.75 + 0.45*(0.5 + 0.5*Math.sin(world.seaT*(6+f.ph) + f.ph));
    f.cone.scale.set(1, s, 1);
    f.cone.position.y = f.base*0.5 + (s-1)*0.2;
  }
  for(let i=0;i<EMBERS;i++){
    const e = emberData[i];
    e.y += dt * e.s * 0.9;
    if(e.y > 4){ e.y = 0; e.x = (Math.random()-0.5)*0.4; e.z = (Math.random()-0.5)*0.4; }
    emberPos[i*3] = e.x + Math.sin(world.seaT*2 + i)*0.1;
    emberPos[i*3+1] = e.y;
    emberPos[i*3+2] = e.z;
  }
  emberGeo.attributes.position.needsUpdate = true;

  // people glance at the player: each one reacts after a random delay, at their own speed
  for(const p of people){
    const wx = p.group.position.x, wz = p.group.position.z;
    const near = Math.hypot(player.x - wx, player.z - wz) < 9;
    if(near && !p.near) p.wait = 0.4 + Math.random()*2.2;
    if(near) p.wait -= dt;
    p.near = near;
    const want = (near && p.wait <= 0) ? 1 : 0;
    p.lookK += (want - p.lookK) * Math.min(1, dt * p.speed);
    if(p.lookK > 0.01){
      const ang = Math.atan2(player.x - wx, player.z - wz);
      const fwd = new THREE.Vector3(0,0,1).applyQuaternion(p.group.quaternion);
      let local = ang - Math.atan2(fwd.x, fwd.z);
      local = Math.atan2(Math.sin(local), Math.cos(local));
      p.head.rotation.y = THREE.MathUtils.clamp(local, -1.6, 1.6) * p.lookK;
      p.head.rotation.x = -0.1 * p.lookK;
    } else {
      p.head.rotation.y *= 0.9;
      p.head.rotation.x *= 0.9;
    }
  }


  // birds
  for(const b of birds){
    const th = world.seaT*b.sp + b.ph;
    const x = b.cx + Math.cos(th)*b.r, z = b.cz + Math.sin(th)*b.r;
    const y = b.h + Math.sin(world.seaT*0.7 + b.ph)*2;
    const dx = -Math.sin(th)*b.r*b.sp, dz = Math.cos(th)*b.r*b.sp;
    b.g.position.set(x, y, z);
    b.g.rotation.set(0, Math.atan2(dx, dz), 0);
    const flap = Math.sin(world.seaT*14 + b.ph)*0.7;
    b.wl.rotation.z = flap;
    b.wr.rotation.z = flap;
    b.g.visible = cur.day > 0.15 || cur.snow > 0.5;
  }

  // butterflies (daytime)
  const bfVisible = cur.day > 0.4 && world.weatherKey !== 'storm' && world.weatherKey !== 'rain';
  for(const b of butterflies){
    b.m.visible = bfVisible;
    if(!bfVisible) continue;
    const t = world.seaT*b.s + b.ph;
    b.m.position.set(b.bx + Math.sin(t)*2.5, b.by + 1.1 + Math.sin(t*1.9)*0.5, b.bz + Math.cos(t*0.8)*2.5);
    b.m.rotation.y = t;
    b.m.scale.x = 0.2 + Math.abs(Math.sin(world.seaT*25 + b.ph))*0.8;
  }

  // fireflies (night)
  const nightAmt = Math.max(0, Math.min(1, (0.5 - cur.day)*2.5));
  fireflyMat.opacity = nightAmt * 0.9;
  if(nightAmt > 0.01){
    for(let i=0;i<FIREFLY_COUNT;i++){
      const f = fireflyBase[i];
      fireflyPos[i*3]   = f.bx + Math.sin(world.seaT*0.7 + f.ph)*2;
      fireflyPos[i*3+1] = f.by + Math.sin(world.seaT*1.3 + f.ph*2)*0.8;
      fireflyPos[i*3+2] = f.bz + Math.cos(world.seaT*0.5 + f.ph)*2;
    }
    fireflyGeo.attributes.position.needsUpdate = true;
  }

  // rain (count follows slider, hidden in snow)
  const wantRain = Math.floor(RAIN * world.rainLevel * (1 - cur.snow));
  if(wantRain !== world.rainCount){ world.rainCount = wantRain; rainGeo.setDrawRange(0, world.rainCount*2); }
  for(let i=0;i<RAIN;i++){
    ry[i] -= rs[i] * dt;
    if(ry[i] < camera.position.y - 12) ry[i] += 40;
    let dx = rx[i] - camera.position.x; dx = ((dx + RX) % (2*RX) + 2*RX) % (2*RX) - RX; rx[i] = camera.position.x + dx;
    let dz = rz[i] - camera.position.z; dz = ((dz + RX) % (2*RX) + 2*RX) % (2*RX) - RX; rz[i] = camera.position.z + dz;
    const o = i*6;
    rainPos[o]=rx[i]; rainPos[o+1]=ry[i]; rainPos[o+2]=rz[i];
    rainPos[o+3]=rx[i]+0.25*LEN; rainPos[o+4]=ry[i]-LEN; rainPos[o+5]=rz[i];
  }
  rainGeo.attributes.position.needsUpdate = true;
  rainGeo.attributes.position.updateRange;

  // snow
  snowMat.opacity = cur.snow * 0.9;
  if(cur.snow > 0.02){
    for(let i=0;i<SNOW_COUNT;i++){
      snowPos[i*3+1] -= dt * (1.2 + (i%5)*0.12);
      snowPos[i*3]   += dt * cur.wind * 0.8;
      if(snowPos[i*3+1] < 0){ snowPos[i*3+1] += 30; snowPos[i*3] = (Math.random()-0.5)*90 + camera.position.x; }
    }
    snowGeo.attributes.position.needsUpdate = true;
  }

  // sea waves + water detail
  const sp = seaGeo.attributes.position;
  for(let i=0;i<sp.count;i++){
    const x = seaBase[i*3], z = seaBase[i*3+2];
    sp.setY(i, Math.sin(x*0.045 + world.seaT*0.9)*0.12 + Math.sin(z*0.06 - world.seaT*1.2)*0.10);
  }
  sp.needsUpdate = true;
  seaGeo.computeVertexNormals();
  waterTex.offset.set(world.seaT*0.012, world.seaT*0.008);

  updateSplashes(dt);

  if(A.flash > 0) A.flash = Math.max(0, A.flash - dt*2.2);

  renderer.render(scene, camera);
}
animate();
toggleMenu(false);

  return {
    enter(){ startAudio(); world.entered = true; startEl.classList.add('rf-hidden'); lockPointer(); }
  };
}

// ================= loading screen + entry (the scene is built step by step, so the bar moves) =================
const STEP_TOTAL = 23;
const loadEl = document.getElementById('rf-load');
const barEl = document.getElementById('rf-bar-fill');
const stepEl = document.getElementById('rf-step');
const tipEl = document.getElementById('rf-tip');
const enterBtn = document.getElementById('rf-enter');
const subEl = document.getElementById('rf-sub');
const TIPS = [
  'Click to lock the mouse, Esc opens the menu',
  'W A S D to walk, Shift to run, Space to jump',
  'Walk up to the people: they will turn to look at you',
  'Logs and benches can be stepped on and jumped over',
  'Try Storm or Snow from the menu',
];
let done = 0, booting = false, api = null;
function report(label){
  done++;
  barEl.style.width = Math.round(done / STEP_TOTAL * 100) + '%';
  stepEl.textContent = label + '…';
  return new Promise(r => setTimeout(r, 30));     // give the browser a frame to paint
}
let tipIdx = 0, tipTimer = 0;
function startTips(){
  tipEl.textContent = TIPS[0];
  tipTimer = setInterval(() => {
    tipEl.classList.add('rf-fade');
    setTimeout(() => { tipIdx = (tipIdx + 1) % TIPS.length; tipEl.textContent = TIPS[tipIdx]; tipEl.classList.remove('rf-fade'); }, 350);
  }, 2800);
}
enterBtn.addEventListener('click', async () => {
  if(api){ api.enter(); return; }
  if(booting) return;
  booting = true;
  enterBtn.disabled = true; enterBtn.textContent = 'Loading…';
  subEl.hidden = true; loadEl.hidden = false; startTips();
  try {
    api = await boot(report);
    barEl.style.width = '100%';
    stepEl.textContent = 'Ready';
    clearInterval(tipTimer);
    enterBtn.textContent = 'Enter the forest';
  } catch(err) {
    console.error(err);
    stepEl.textContent = 'Could not load: ' + err.message;
    clearInterval(tipTimer);
    booting = false; enterBtn.disabled = false; enterBtn.textContent = 'Try again';
    return;
  }
  enterBtn.disabled = false;
}, false);
