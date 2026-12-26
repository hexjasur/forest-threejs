import * as THREE from 'three';
import { CAMP, SEA_Y, SHORE_START } from './config.js';
import { vnoise } from './noise.js';
import { beachMask, getHeight, groundHeight, groundNormal } from './terrain.js';
import { U } from './shared.js';
import { createQuality, settings } from './quality.js';
import { A, setAudioEnv, sfx, startAudio, updateAir, updateRainGain } from './audio.js';
import { createMap } from './map.js';
import { createInput } from './controls.js';
import { createUI } from './ui.js';
import { buildSky } from './sky.js';
import { buildTextures } from './textures.js';
import { buildEnvironment } from './environment.js';
import { buildWater } from './water.js';
import { buildBridge } from './bridge.js';
import { buildTrees } from './trees.js';
import { buildBushes } from './bushes.js';
import { buildFlowers } from './flowers.js';
import { buildGrass } from './grass.js';
import { buildScatter } from './scatter.js';
import { buildCamp } from './camp.js';
import { buildCreatures } from './creatures.js';
import { buildFx } from './fx.js';
import { buildWeather } from './weather.js';
import { buildPhysics } from './physics.js';
import { buildProps } from './props.js';
import { buildAvatar } from './avatar.js';
import { buildPlayer } from './player.js';
import './styles.css';

const host = document.getElementById('forest'), root = document.getElementById('root');
if(host){ host.appendChild(root); root.classList.add('embed'); }

async function boot(report){
  await report('Renderer');
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.domElement.className = 'gl';
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.28;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.info.autoReset = false;                 // shadow and main pass are counted together
  root.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xb4d0df, 0.005);
  const camera = new THREE.PerspectiveCamera(settings.fov, 1, 0.08, 900);
  camera.rotation.order = 'YXZ';
  const hemi = new THREE.HemisphereLight(0xcfe0d6, 0x4a4a30, 1.5);
  const sun = new THREE.DirectionalLight(0xfff4df, 3);
  const campLight = new THREE.PointLight(0xff8a3a, 20, 22, 1.7);
  campLight.position.set(CAMP.x, groundHeight(CAMP.x, CAMP.z) + 1.0, CAMP.z);
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.06;
  scene.add(hemi, sun, sun.target, campLight);

  const quality = createQuality(renderer);
  const world = {
    report, renderer, scene, camera, campLight, root, quality,
    entered: false, paused: false, frozen: false, rainLevel: 0, weatherKey: 'clear', cycle: settings.cycle, yaw: 0, pitch: 0, aspect: 1,
  };
  let W = 1, H = 1;
  function resize(){
    W = root.clientWidth || innerWidth; H = root.clientHeight || innerHeight;
    renderer.setSize(W, H, false);
    camera.aspect = world.aspect = W/H; camera.updateProjectionMatrix();
  }
  quality.onResize = () => {};
  quality.apply(); resize();
  new ResizeObserver(resize).observe(root);

  world.input = createInput(world);
  for(const build of [buildSky, buildTextures, buildEnvironment, buildWater, buildBridge, buildTrees, buildScatter, buildCamp, buildBushes, buildFlowers, buildGrass, buildCreatures, buildFx, buildWeather, buildPhysics, buildProps, buildAvatar])
    Object.assign(world, await build(world));
  world.ui = createUI(world);
  Object.assign(world, await buildPlayer(world));
  const { avatar, clock24, cur, fx, input, phys, player, sky, skyU, ui, waterU } = world;
  setAudioEnv({ rain: () => world.rainLevel, weather: () => world.weatherKey, wind: () => cur.wind, shore: () => THREE.MathUtils.smoothstep(Math.hypot(player.x, player.z), SHORE_START - 10, SHORE_START + 24), day: () => cur.day });
  await report('Map');
  const map = world.map = createMap({ getHeight, beachMask, vnoise, forestTrees: world.forestTrees, TENT2: world.TENT2, people: world.people, player,
    getYaw: () => world.yaw, getEntered: () => world.entered, lockPointer: () => input.lock(), getMushrooms: () => world.mushrooms });

  // without real shadows a soft disc keeps the player on the ground
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI/2), new THREE.MeshBasicMaterial({ map: world.glowTex, color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  const bn = new THREE.Vector3(); scene.add(blob);

  function applyQuality(Q){
    renderer.shadowMap.enabled = Q.shadow > 0; sun.castShadow = Q.shadow > 0;
    if(Q.shadow && sun.shadow.mapSize.x !== Q.shadow){ sun.shadow.mapSize.set(Q.shadow, Q.shadow); sun.shadow.map?.dispose(); sun.shadow.map = null; }
    const c = sun.shadow.camera, r = Q.shadowR || 10;
    c.left = c.bottom = -r; c.right = c.top = r; c.near = 1; c.far = 190; c.updateProjectionMatrix();
    U.uGrassDist.value = Q.grassDist;
    world.setDetail(Q.detail);
  }
  quality.listeners.push(applyQuality); applyQuality(quality.p);

  // ================= frame =================
  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), look = new THREE.Matrix4(), v = new THREE.Vector3(), sx = new THREE.Vector3(), sy = new THREE.Vector3();
  const titleP = new THREE.Vector3(), titleQ = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const moon = new THREE.Color(0x6f8fc8);
  let t = 0, n = 0, last = performance.now(), fly = 0, wasFrozen = false;

  function titleCamera(k){                         // a slow circle around the camp
    const a = k*0.05 + 2.2, r = 8.6 + Math.sin(k*0.11)*0.9;
    titleP.set(CAMP.x + Math.cos(a)*r, 0, CAMP.z + Math.sin(a)*r);
    titleP.y = groundHeight(titleP.x, titleP.z) + 1.75 + Math.sin(k*0.13)*0.35;
    v.set(CAMP.x - Math.sin(a)*2.4, groundHeight(CAMP.x, CAMP.z) + 1.55, CAMP.z + Math.cos(a)*2.4);
    titleQ.setFromRotationMatrix(look.lookAt(titleP, v, up));
  }
  // the shadow box follows the player in whole-texel steps, so shadow edges do not crawl
  function placeSun(focus, Q){
    sun.target.position.copy(focus);
    if(Q.shadow){
      const texel = 2*Q.shadowR/Q.shadow;
      sx.crossVectors(up, cur.dir).normalize(); sy.crossVectors(cur.dir, sx);
      const a = focus.dot(sx), b = focus.dot(sy);
      sun.target.position.addScaledVector(sx, Math.round(a/texel)*texel - a).addScaledVector(sy, Math.round(b/texel)*texel - b);
    }
    sun.position.copy(sun.target.position).addScaledVector(cur.dir, 95);
    sun.target.updateMatrixWorld();
  }

  function frame(now){
    requestAnimationFrame(frame);
    const raw = Math.min((now - last)/1000, 1); last = now;
    if(document.hidden) return;
    const frozen = world.frozen = world.entered && (world.paused || map.isOpen());
    if(frozen !== wasFrozen){ wasFrozen = frozen; if(frozen) A.ac?.suspend?.(); else A.ac?.resume?.(); }
    tick(frozen ? 0 : Math.min(raw, 0.1), raw);
  }
  function tick(dt, raw = dt){
    t += dt; n++;
    const Q = quality.p, height = renderer.domElement.height;
    U.uTime.value = t; U.uWind.value = cur.wind;
    if(dt > 0){
      world.updateWeather(dt, height);
      phys.step(dt, world.playerStep);
      world.playerFrame(dt, t);
      updateRainGain(); updateAir(t);
    }
    if(!world.entered || fly < 1){                 // title view, and the flight from it to the player
      titleCamera(world.titleT = (world.titleT || 0) + (dt || 0));
      if(world.entered) fly = Math.min(1, fly + dt/2.3);
      const k = world.entered ? fly*fly*fly*(fly*(fly*6 - 15) + 10) : 0;
      camera.position.lerpVectors(titleP, v.copy(camera.position), k); camera.quaternion.slerpQuaternions(titleQ, camera.quaternion.clone(), k);
      avatar.model.visible = true;
    }
    if(!world.entered && Math.abs(camera.fov - 52) > 0.1){ camera.fov = 52; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();

    // ---------- sky, light, fog ----------
    skyU.uTop.value.copy(cur.top); skyU.uHor.value.copy(cur.hor); skyU.uSunCol.value.copy(cur.sun);
    skyU.uSunI.value = cur.sunI*(1 - 0.5*cur.cover*cur.cover); skyU.uSunDir.value.copy(cur.dir); skyU.uCover.value = cur.cover;
    skyU.uTime.value = t; skyU.uFlash.value = A.flash; skyU.uDay.value = cur.day;
    sky.position.copy(camera.position);
    const over = THREE.MathUtils.smoothstep(cur.cover, 0.45, 0.95);
    sun.color.copy(cur.sun); sun.intensity = cur.sunI*3.5*(1 - 0.80*over);
    hemi.color.copy(cur.top).lerp(cur.hor, 0.45).lerp(sun.color, 0.12); hemi.color.lerp(moon, 0.75*(1 - cur.day)); hemi.intensity = 0.85*(1 - cur.day) + cur.amb*3.1*(1 - 0.15*over) + A.flash*2.5;
    hemi.groundColor.setRGB(0.16, 0.17, 0.09).multiplyScalar(0.4 + cur.day);
    scene.fog.color.copy(cur.fog); scene.fog.density = cur.fogD;
    waterU.uFog.value.copy(cur.fog); waterU.uFogD.value = cur.fogD; waterU.uAmb.value = 0.25 + 0.75*cur.amb; waterU.uRain.value = world.rainLevel;
    U.uSunCol.value.copy(cur.sun).multiplyScalar(cur.sunI*(1 - 0.85*over));
    U.uSunDirV.value.copy(cur.dir).transformDirection(camera.matrixWorldInverse);

    // ---------- nature ----------
    const focus = v.set(player.x, player.feet, player.z).clone(), P = U.uPush.value;
    if(!world.entered) focus.set(CAMP.x, groundHeight(CAMP.x, CAMP.z), CAMP.z);
    blob.visible = !Q.shadow && !player.swimming && player.grounded;
    if(blob.visible){ blob.position.set(player.x, player.feet + 0.03, player.z); blob.quaternion.setFromUnitVectors(up, groundNormal(player.x, player.z, bn)); }
    P[0].set(player.x, player.feet, player.z, player.crouching ? 0.95 : 0.75);
    const mv = phys.dynamics.map(d => [Math.hypot(d.mesh.position.x - focus.x, d.mesh.position.z - focus.z), d]).sort((a, b) => a[0] - b[0]);
    for(let i = 1; i < 4; i++){ const d = mv[i-1]?.[1]; if(d) P[i].set(d.mesh.position.x, d.mesh.position.y - d.r, d.mesh.position.z, d.r + 0.35); }
    frustum.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    world.updateTrees(frustum, camera.position, focus, Q);
    world.updateBushes(dt, camera, focus, Q);
    world.updateFlowers(dt, frustum, camera.position, focus, Q);
    world.updateScatter(frustum, camera.position, focus, Q);
    world.updateGrass(frustum, camera.position, Q);
    if(dt > 0){
      world.updateCamp(dt, t, cur.day, A.fireOn, player);
      world.updateCreatures(t, cur.day, world.weatherKey, A.birdsOn);
      for(const h of phys.hits.splice(0)){
        const d = Math.hypot(h.x - player.x, h.z - player.z);
        if(h.kind === 'splash'){ sfx.splash(h.force/(1 + d*0.12)); fx.splash(h.x, SEA_Y, h.z, h.force); } else sfx.thud(h.kind, h.force, d);
      }
    }
    fx.ambient(cur.day, U.uWet.value, cur.snow);
    fx.update(dt, Math.min(1, cur.day + 0.15), height);
    if(A.flash > 0) A.flash = Math.max(0, A.flash - dt*2.2);

    // ---------- draw ----------
    if(Q.shadow && n % Q.shadowEvery === 0){ placeSun(focus, Q); renderer.shadowMap.needsUpdate = true; } else if(!Q.shadow) placeSun(focus, Q);
    renderer.info.reset();
    renderer.render(scene, camera);
    if(world.entered){
      ui.frame(raw, player);
      if(n % 4 === 0){ map.drawNav(); map.updateNavText(); }
      if(map.isOpen() && n % 4 === 2) map.drawBig();
    }
    if(!world.frozen) quality.tick(raw);
  }

  world.enter = () => { startAudio(); A.ac?.resume?.(); world.entered = true; fly = 0; ui.enter(); input.clear(); input.lock(); };
  world.leave = () => { world.entered = false; if(document.pointerLockElement) document.exitPointerLock(); ui.leave(); };
  await report('Shaders');
  tick(0.016);                                     // compile everything behind the loading screen
  last = performance.now();
  requestAnimationFrame(frame);
  world.tick = tick; world.THREE = THREE; world.clock24 = clock24;
  if(import.meta.env.DEV) window.__forest = world;
  return world;
}

// ================= title and loading =================
const STEPS = 24, bar = document.getElementById('bar'), stepEl = document.getElementById('step'), btn = document.getElementById('enter');
let done = 0, world = null;
const report = label => { done++; bar.style.transform = `scaleX(${Math.min(1, done/STEPS)})`; stepEl.textContent = label; return new Promise(r => setTimeout(r, 0)); };
async function start(){
  btn.disabled = true; btn.textContent = 'Loading';
  try {
    world = await boot(report);
    bar.style.transform = 'scaleX(1)'; root.classList.add('ready'); btn.disabled = false; btn.textContent = 'Enter the forest'; btn.focus({ preventScroll: true });
  } catch(err) {
    console.error(err); stepEl.textContent = 'Could not load: ' + err.message; btn.disabled = false; btn.textContent = 'Reload';
  }
}
btn.addEventListener('click', () => world ? world.enter() : location.reload());
start();
