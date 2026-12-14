import * as CFG from './config.js';
const { RAIN, RX, SEA_Y, SNOW_COUNT } = CFG;
import * as THREE from 'three';
import { getHeight } from './terrain.js';
import { rand } from './noise.js';

// weather: built from main.js in order; state comes in on `world`, exports go back on it
export async function buildWeather(world){
  const { camera, report, scene, sun } = world;
  await report('Light');
  // ================= god rays (light shafts) =================
  const shaftU = { uColor:{value:new THREE.Color(0xfff4df)}, uOp:{value:0} };
  const shaftMat = new THREE.ShaderMaterial({
    uniforms: shaftU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOp; varying vec2 vUv;
      void main(){
        float across = smoothstep(0.0, 1.0, 1.0 - abs(vUv.x - 0.5)*2.0);   // soft edges across the beam
        float along = sin(clamp(vUv.y, 0.0, 1.0)*3.14159);                  // fades at both ends
        float a = across * along * along * uOp;
        gl_FragColor = vec4(pow(uColor, vec3(1.0/2.2)), a);
      }`
  });
  const shafts = [];
  for(let i=0;i<6;i++){
    const gx = (rand()-0.5)*90, gz = (rand()-0.5)*90;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 2.5, 60, 14, 1, true), shaftMat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    shafts.push({ mesh, gx, gz, gy: getHeight(gx,gz) });
  }

  await report('Rain & snow');
  // ================= rain / snow =================
  const rainPos = new Float32Array(RAIN*6);
  const rx = new Float32Array(RAIN), ry = new Float32Array(RAIN), rz = new Float32Array(RAIN), rs = new Float32Array(RAIN);
  for(let i=0;i<RAIN;i++){
    rx[i] = (rand()-0.5)*RX*2; ry[i] = rand()*40 - 10; rz[i] = (rand()-0.5)*RX*2; rs[i] = 18 + rand()*10;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({color:0xcfdde6, transparent:true, opacity:0.32}));
  rain.frustumCulled = false;
  scene.add(rain);

  rainGeo.setDrawRange(0, world.rainCount*2);

  const snowPos = new Float32Array(SNOW_COUNT*3);
  for(let i=0;i<SNOW_COUNT;i++){ snowPos[i*3]=(rand()-0.5)*90; snowPos[i*3+1]=rand()*30; snowPos[i*3+2]=(rand()-0.5)*90; }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  const snowMat = new THREE.PointsMaterial({ color:0xffffff, size:0.18, transparent:true, opacity:0, depthWrite:false });
  const snow = new THREE.Points(snowGeo, snowMat);
  snow.frustumCulled = false;
  scene.add(snow);

  // splashes on water
  const RIPPLES = 90;
  const ripples = [];
  const ringGeo = new THREE.RingGeometry(0.35, 0.5, 28);
  ringGeo.rotateX(-Math.PI/2);
  for(let i=0;i<RIPPLES;i++){
    const mat = new THREE.MeshBasicMaterial({color:0xe2f1ff, transparent:true, opacity:0, depthWrite:false});
    const m = new THREE.Mesh(ringGeo, mat);
    m.visible = false;
    scene.add(m);
    ripples.push({ m, mat, age: 1, life: 0.8 });
  }
  function spawnSplash(){
    const r = ripples.find(p => p.age >= p.life);
    if(!r) return;
    for(let tries=0; tries<6; tries++){
      const a = rand()*Math.PI*2, d = rand()*32;
      const x = camera.position.x + Math.cos(a)*d, z = camera.position.z + Math.sin(a)*d;
      if(getHeight(x,z) < SEA_Y - 0.2){
        r.m.position.set(x, SEA_Y + 0.12, z);
        r.m.visible = true;
        r.age = 0; r.life = 0.6 + rand()*0.4;
        return;
      }
    }
  }
  function updateSplashes(dt){
    world.splashAcc += world.rainCount * 0.004 * dt * 60;
    while(world.splashAcc >= 1){ spawnSplash(); world.splashAcc -= 1; }
    for(const r of ripples){
      if(r.age >= r.life){ r.m.visible = false; continue; }
      r.age += dt;
      const t = r.age / r.life;
      r.m.scale.setScalar(0.2 + t*2.6);
      r.mat.opacity = (1 - t) * 0.7;
    }
  }

  await report('Weather & time');
  // ================= weather & time presets =================
  const WEATHER = {
    clear:  { cover:0.30, fog:0.0065, wind:0.5, snow:0, rain:0 },
    cloudy: { cover:0.62, fog:0.0085, wind:0.9, snow:0, rain:0 },
    rain:   { cover:0.82, fog:0.0110, wind:1.4, snow:0, rain:55 },
    storm:  { cover:0.96, fog:0.0140, wind:2.6, snow:0, rain:100 },
    fog:    { cover:0.75, fog:0.0320, wind:0.3, snow:0, rain:12 },
    snow:   { cover:0.86, fog:0.0120, wind:0.8, snow:1, rain:0 }
  };
  const TIMES = {
    morning:{ top:0x7fa9cf, hor:0xf2cfa6, sun:0xffd7a0, sunI:1.0, amb:0.9, fog:0xd9c3a8, dir:[0.85,0.28,0.3], day:0.85 },
    noon:   { top:0x4f86c6, hor:0xcfe4ef, sun:0xfff4df, sunI:1.2, amb:1.0, fog:0xbfd5de, dir:[0.3,0.9,0.2], day:1.0 },
    evening:{ top:0x3d4f7a, hor:0xf19058, sun:0xffa563, sunI:0.95,amb:0.75,fog:0xc48b68, dir:[-0.85,0.22,0.35], day:0.6 },
    night:  { top:0x080d1c, hor:0x18243a, sun:0x9fb6ef, sunI:0.35,amb:0.35,fog:0x18233a, dir:[0.2,0.55,-0.6], day:0.0 }
  };
  const tgt = {
    top:new THREE.Color(), hor:new THREE.Color(), sun:new THREE.Color(), fog:new THREE.Color(),
    sunI:1, amb:1, day:1, dir:new THREE.Vector3(0,1,0), cover:0.3, fogD:0.0065, wind:0.5, snow:0
  };
  const cur = {
    top:new THREE.Color(), hor:new THREE.Color(), sun:new THREE.Color(), fog:new THREE.Color(),
    sunI:1, amb:1, day:1, dir:new THREE.Vector3(0,1,0), cover:0.3, fogD:0.0065, wind:0.5, snow:0
  };
  function refreshTargets(){
    const T = TIMES[world.timeKey], W = WEATHER[world.weatherKey];
    tgt.top.setHex(T.top); tgt.hor.setHex(T.hor); tgt.sun.setHex(T.sun); tgt.fog.setHex(T.fog);
    tgt.sunI = T.sunI; tgt.amb = T.amb; tgt.day = T.day;
    tgt.dir.set(T.dir[0], T.dir[1], T.dir[2]).normalize();
    tgt.cover = W.cover; tgt.fogD = W.fog; tgt.wind = W.wind; tgt.snow = W.snow;
  }
  refreshTargets();
  cur.top.copy(tgt.top); cur.hor.copy(tgt.hor); cur.sun.copy(tgt.sun); cur.fog.copy(tgt.fog);
  cur.sunI=tgt.sunI; cur.amb=tgt.amb; cur.day=tgt.day; cur.dir.copy(tgt.dir);
  cur.cover=tgt.cover; cur.fogD=tgt.fogD; cur.wind=tgt.wind; cur.snow=tgt.snow;

  return { WEATHER, cur, rain, rainGeo, rainPos, refreshTargets, rs, rx, ry, rz, shaftU, shafts, snowGeo, snowMat, snowPos, tgt, updateSplashes };
}
