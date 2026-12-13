import * as THREE from 'three';
import { Tree } from '@dgreenheck/ez-tree';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ================= mount =================
const host = document.getElementById('forest');
const root = document.getElementById('rf-root');
if (host) { host.appendChild(root); root.classList.add('rf-embed'); }

async function boot(report){
let entered = false;
// ================= constants =================
const SEA_Y = -1.2;
const ISLAND_R = 150;
const SHORE_START = ISLAND_R - 45;
// beach: white sand along the whole waterline, plus one open beach area on the south-west coast
// (no trees, grass or flowers there; the rest of the coast becomes beach later)
const BEACH_ANGLE = 1.2, BEACH_HALF = 0.5, BEACH_D = 92;
const FLOOR = -6;
const FLAT_H = 3.5;
const CAMP = { x: 12, z: -10 };           // campsite (flattened clearing)
const TENT = { x: CAMP.x - 5.5, z: CAMP.z - 2 };
const GRAVITY = 22, JUMP_V = 7.6, EYE_STAND = 1.7, EYE_CROUCH = 0.85;
const TREE_COUNT = 340, ROCK_COUNT = 110, LOG_COUNT = 22, GRASS_COUNT = 24000, GRASS_SCALE = 0.25;   // grass clumps; GRASS_SCALE sizes grass.glb
const FLOWER_COUNT = 700, FOAM_COUNT = 420, BIRD_COUNT = 10, BUTTERFLY_COUNT = 14;
const FIREFLY_COUNT = 90, SNOW_COUNT = 2500, RAIN = 14000, RX = 45, LEN = 0.9;

// ================= seeded random + noise =================
let seed = 7;
function rand(){ seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
function hash(x,y){ const h = Math.sin(x*127.1 + y*311.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x,y){
  const xi=Math.floor(x), yi=Math.floor(y), xf=x-xi, yf=y-yi;
  const u=xf*xf*(3-2*xf), v=yf*yf*(3-2*yf);
  const a=hash(xi,yi), b=hash(xi+1,yi), c=hash(xi,yi+1), d=hash(xi+1,yi+1);
  return a + (b-a)*u + (c-a)*v + (a-b-c+d)*u*v;
}
function fbm(x,y){
  let s=0, a=0.5, f=1;
  for(let i=0;i<5;i++){ s += a*vnoise(x*f,y*f); f*=2; a*=0.5; }
  return s;
}
const smooth = (a,b,x) => { const t = THREE.MathUtils.clamp((x-a)/(b-a),0,1); return t*t*(3-2*t); };
const L = (a,b,k) => a + (b-a)*k;

const PATH_X = z => 18*Math.sin(z*0.025);   // winding path through the forest

function getHeight(x,z){
  const d = Math.hypot(x,z);
  const hills = (fbm(x*0.008+50, z*0.008+50) - 0.45) * 46 + (fbm(x*0.05, z*0.05) - 0.5) * 3.5;
  let h = THREE.MathUtils.lerp(FLAT_H, FLAT_H + hills, smooth(8, 40, d));
  const dc = Math.hypot(x-CAMP.x, z-CAMP.z);
  h = THREE.MathUtils.lerp(FLAT_H + 0.2, h, smooth(9, 16, dc));   // flat campsite
  h = THREE.MathUtils.lerp(h, FLOOR, smooth(SHORE_START, ISLAND_R, d));
  return h;
}

await report('Renderer');
// 0..1: how much of this spot is beach (sand band at the waterline + the open beach area)
function beachMask(x,z){
  const band = smooth(SEA_Y+2.6, SEA_Y+0.6, getHeight(x,z));
  const d = Math.hypot(x,z);
  let a = Math.atan2(z,x) - BEACH_ANGLE; a = Math.atan2(Math.sin(a), Math.cos(a));
  const arc = (1 - smooth(BEACH_HALF-0.15, BEACH_HALF, Math.abs(a))) * smooth(BEACH_D, BEACH_D+8, d);
  return Math.max(band, arc);
}
const inBeach = (x,z) => beachMask(x,z) > 0.35;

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

await report('Sky');
// ================= sky dome (gradient, sun glow, clouds) =================
const skyU = {
  uTop:{value:new THREE.Color()}, uHor:{value:new THREE.Color()}, uSunCol:{value:new THREE.Color()},
  uSunI:{value:1}, uSunDir:{value:new THREE.Vector3(0,1,0)}, uCover:{value:0.3},
  uTime:{value:0}, uFlash:{value:0}
};
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(800, 32, 16),
  new THREE.ShaderMaterial({
    uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `
      varying vec3 vDir;
      void main(){
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
      }`,
    fragmentShader: `
      precision highp float;
      uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uSunCol;
      uniform float uSunI; uniform vec3 uSunDir; uniform float uCover;
      uniform float uTime; uniform float uFlash;
      varying vec3 vDir;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){
        vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(h(i), h(i+vec2(1.0,0.0)), f.x), mix(h(i+vec2(0.0,1.0)), h(i+vec2(1.0,1.0)), f.x), f.y);
      }
      float fbm(vec2 p){
        float s = 0.0, a = 0.5;
        for(int i=0;i<5;i++){ s += a*n(p); p *= 2.02; a *= 0.5; }
        return s;
      }
      void main(){
        vec3 d = normalize(vDir);
        float up = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHor, uTop, pow(up, 0.55));
        if(d.y < 0.0) col = uHor*0.9;
        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunCol * (pow(sd, 6.0)*0.35 + pow(sd, 300.0)*1.8) * uSunI;
        if(d.y > 0.02){
          vec2 p = d.xz/(d.y+0.12)*1.6 + vec2(uTime*0.015, 0.0);
          float c = fbm(p);
          float cl = smoothstep(1.0-uCover, 1.0-uCover+0.25, c);
          vec3 cc = mix(uHor, vec3(1.0), 0.75) * (0.55 + 0.45*uSunI);
          col = mix(col, cc, cl*0.9*smoothstep(0.02, 0.25, d.y));
        }
        col += uFlash * vec3(0.5, 0.55, 0.7);
        gl_FragColor = vec4(pow(col, vec3(1.0/2.2)), 1.0);
      }`
  })
);
sky.renderOrder = -1;
sky.frustumCulled = false;
scene.add(sky);

await report('Textures');
// ================= textures =================
function wrapDraw(g, w, h, x, y, fn){
  for(const ox of [-w,0,w]) for(const oy of [-h,0,h]) fn(x+ox, y+oy);
}
function makeTex(w,h,draw,repX=1,repY=1){
  const c = document.createElement('canvas'); c.width=w; c.height=h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repX, repY);
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const groundTex = makeTex(512,512,(g,w,h)=>{
  g.fillStyle='#4d7032'; g.fillRect(0,0,w,h);
  for(let i=0;i<3500;i++){
    const x=rand()*w, y=rand()*h, r=1+rand()*5, Lk=rand();
    g.fillStyle = Lk<0.35 ? `rgba(30,55,22,${0.25+rand()*0.35})`
                : Lk<0.75 ? `rgba(110,150,62,${0.2+rand()*0.3})`
                : Lk<0.9  ? `rgba(92,70,42,${0.15+rand()*0.2})`
                :           `rgba(170,160,90,${0.12+rand()*0.2})`;
    wrapDraw(g,w,h,x,y,(xx,yy)=>{ g.beginPath(); g.ellipse(xx,yy,r,r*0.6,rand()*Math.PI,0,Math.PI*2); g.fill(); });
  }
  g.lineCap='round';
  for(let i=0;i<1400;i++){
    const x=rand()*w, y=rand()*h, a=-Math.PI/2+(rand()-0.5)*0.8, Ln=4+rand()*9;
    g.strokeStyle = rand()<0.5 ? 'rgba(40,80,28,0.55)' : 'rgba(140,180,80,0.45)';
    g.lineWidth = 0.8 + rand()*0.8;
    wrapDraw(g,w,h,x,y,(xx,yy)=>{ g.beginPath(); g.moveTo(xx,yy); g.lineTo(xx+Math.cos(a)*Ln, yy+Math.sin(a)*Ln); g.stroke(); });
  }
}, 40, 40);

const barkTex = makeTex(256,256,(g,w,h)=>{
  g.fillStyle='#5b4632'; g.fillRect(0,0,w,h);
  for(let i=0;i<260;i++){
    const x=rand()*w, bw=1+rand()*4, y=rand()*h, bh=30+rand()*140;
    g.fillStyle = rand()<0.55 ? `rgba(20,12,6,${0.35+rand()*0.4})` : `rgba(160,124,88,${0.15+rand()*0.25})`;
    g.fillRect(x,y,bw,bh); g.fillRect(x,y-h,bw,bh); g.fillRect(x,y+h,bw,bh);
  }
  for(let i=0;i<120;i++){
    const x=rand()*w, y=rand()*h;
    g.strokeStyle='rgba(15,8,4,0.55)'; g.lineWidth=1+rand();
    g.beginPath(); g.moveTo(x,y); g.lineTo(x+(rand()-0.5)*12, y+6+rand()*10); g.stroke();
  }
}, 1, 2);

const leafTex = makeTex(128,128,(g,w,h)=>{
  g.clearRect(0,0,w,h);
  g.fillStyle='#ffffff';
  g.beginPath(); g.moveTo(64,4); g.quadraticCurveTo(122,46,64,124); g.quadraticCurveTo(6,46,64,4); g.fill();
  g.strokeStyle='rgba(0,0,0,0.28)'; g.lineWidth=2;
  g.beginPath(); g.moveTo(64,10); g.lineTo(64,116); g.stroke();
  g.lineWidth=1;
  for(let i=0;i<7;i++){
    const y=26+i*12;
    g.beginPath(); g.moveTo(64,y); g.lineTo(34,y-14); g.moveTo(64,y); g.lineTo(94,y-14); g.stroke();
  }
});

const grassTex = makeTex(64,128,(g,w,h)=>{
  g.clearRect(0,0,w,h);
  g.fillStyle='#ffffff';
  g.beginPath(); g.moveTo(4,128); g.quadraticCurveTo(20,60,32,0); g.quadraticCurveTo(44,60,60,128); g.closePath(); g.fill();
});

const glowTex = makeTex(128,128,(g,w,h)=>{
  const gr = g.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);
  gr.addColorStop(0,'rgba(255,255,255,1)');
  gr.addColorStop(0.3,'rgba(255,255,255,0.35)');
  gr.addColorStop(1,'rgba(255,255,255,0)');
  g.fillStyle=gr; g.fillRect(0,0,w,h);
});

const waterTex = makeTex(256,256,(g,w,h)=>{
  g.fillStyle='#808080'; g.fillRect(0,0,w,h);
  for(let i=0;i<700;i++){
    const x=rand()*w, y=rand()*h, r=2+rand()*14, v = rand()<0.5 ? 40 : 220;
    wrapDraw(g,w,h,x,y,(xx,yy)=>{
      const gr=g.createRadialGradient(xx,yy,0,xx,yy,r);
      gr.addColorStop(0,`rgba(${v},${v},${v},0.5)`); gr.addColorStop(1,'rgba(128,128,128,0)');
      g.fillStyle=gr; g.beginPath(); g.arc(xx,yy,r,0,Math.PI*2); g.fill();
    });
  }
}, 10, 10);
waterTex.colorSpace = THREE.NoColorSpace;   // bump map: keep linear

await report('Terrain');
// ================= terrain (with path) =================
const terrainGeo = new THREE.PlaneGeometry(420, 420, 260, 260);
terrainGeo.rotateX(-Math.PI/2);
{
  const pos = terrainGeo.attributes.position;
  const colors = new Float32Array(pos.count*3);
  const beachK = new Float32Array(pos.count);
  const cLow = new THREE.Color(0x4e6d33), cMid = new THREE.Color(0x6c8c42), cHigh = new THREE.Color(0x7f7a52);
  const cSand = new THREE.Color(0xfbf3df), cPath = new THREE.Color(0x8a7350), tmp = new THREE.Color();
  for(let i=0;i<pos.count;i++){
    const x = pos.getX(i), z = pos.getZ(i);
    const h = getHeight(x,z);
    pos.setY(i, h);
    const n = fbm(x*0.05+100, z*0.05+100);
    tmp.copy(cLow).lerp(cMid, THREE.MathUtils.clamp(n*1.5,0,1))
       .lerp(cHigh, THREE.MathUtils.clamp((h-6)/18,0,1)*0.5);
    const pd = Math.abs(x - PATH_X(z));
    tmp.lerp(cPath, (1 - smooth(1.4, 2.8, pd)) * 0.75);
    const bk = beachMask(x,z);
    beachK[i] = bk;
    tmp.lerp(cSand, bk);
    const j = (vnoise(x*0.9, z*0.9) - 0.5) * 0.08;
    colors[i*3]=tmp.r+j; colors[i*3+1]=tmp.g+j; colors[i*3+2]=tmp.b+j*0.5;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors,3));
  terrainGeo.setAttribute('beamK', new THREE.BufferAttribute(beachK,1));
  terrainGeo.computeVertexNormals();
}
const terrainMat = new THREE.MeshStandardMaterial({ vertexColors:true, map:groundTex, roughness:0.95, metalness:0 });
// on the beach the sand colour replaces the grass texture (otherwise the green texture tints the sand)
terrainMat.onBeforeCompile = (sh) => {
  sh.vertexShader = 'attribute float beamK;\nvarying float vBeach;\n' +
    sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBeach = beamK;');
  sh.fragmentShader = 'varying float vBeach;\n' +
    sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vColor.rgb * 1.35, vBeach);');
};
scene.add(new THREE.Mesh(terrainGeo, terrainMat));

await report('Sea');
// ================= sea =================
const seaGeo = new THREE.PlaneGeometry(1400, 1400, 120, 120);
seaGeo.rotateX(-Math.PI/2);
const seaBase = Float32Array.from(seaGeo.attributes.position.array);
const seaMat = new THREE.MeshStandardMaterial({
  color: 0x2a6a74, roughness: 0.08, metalness: 0.1,
  bumpMap: waterTex, bumpScale: 1.2, transparent: true, opacity: 0.94
});
const sea = new THREE.Mesh(seaGeo, seaMat);
sea.position.y = SEA_Y;
scene.add(sea);

await report('Wind');
// ================= wind (vertex shader) =================
const windUniform = { value: 0 };
const windAmt = { value: 0.5 };
function addWind(mat){
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniform;
    shader.uniforms.uWindAmt = windAmt;
    shader.vertexShader = 'uniform float uTime;\nuniform float uWindAmt;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
       float wH = max(position.y, 0.0);
       float wPh = 0.0;
       #ifdef USE_INSTANCING
       wPh = instanceMatrix[3][0]*0.35 + instanceMatrix[3][2]*0.27;
       #endif
       float wS = sin(uTime*1.4 + wPh) + 0.5*sin(uTime*3.1 + wPh*2.1);
       transformed.x += wS * 0.03 * wH * uWindAmt;
       transformed.z += wS * 0.012 * wH * uWindAmt;`);
  };
  return mat;
}

await report('Collision');
// ================= obstacles (for collision) =================
const obstacles = [];   // {x,z,r}
function nearCamp(x,z,r){ return Math.hypot(x-CAMP.x, z-CAMP.z) < r; }

await report('Trees');
// ================= trees (ez-tree, procedural, with built-in wind) =================
const Y = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const trunkMat = new THREE.MeshStandardMaterial({ map: barkTex, bumpMap: barkTex, bumpScale: 2.5, roughness: 0.95 });

// tree kinds: one generated base tree each; forest trees are cheap clones that share geometry + material
const TREE_KINDS = [
  { preset: 'Oak Medium',   seed: 101, r: 0.45, w: 3, sc: 0.42 },
  { preset: 'Oak Large',    seed: 202, r: 0.5,  w: 1, sc: 0.38 },
  { preset: 'Ash Medium',   seed: 303, r: 0.4,  w: 2, sc: 0.42 },
  { preset: 'Aspen Medium', seed: 404, r: 0.3,  w: 2, sc: 0.42 },
  { preset: 'Pine Medium',  seed: 505, r: 0.35, w: 2, sc: 0.42 },
  { preset: 'Bush 1',       seed: 606, r: 0.2,  w: 1, sc: 0.8  }
];
const kindBases = TREE_KINDS.map(k => {
  const t = new Tree();
  t.loadPreset(k.preset);
  t.options.seed = k.seed;
  t.generate();
  return t;
});
const WEIGHT_SUM = TREE_KINDS.reduce((a, k) => a + k.w, 0);
function pickKind(){
  let r = rand() * WEIGHT_SUM;
  for(let i = 0; i < TREE_KINDS.length; i++){
    r -= TREE_KINDS[i].w;
    if(r <= 0) return i;
  }
  return 0;
}

const forestTrees = [];   // {x, z} for minimap
const TREE_TOTAL = 200;
const treeSpots = TREE_KINDS.map(() => []);   // per kind: placements, turned into InstancedMeshes below
while(forestTrees.length < TREE_TOTAL){
  const a = rand()*Math.PI*2, d = 8 + Math.sqrt(rand())*(SHORE_START - 12);
  const x = Math.cos(a)*d, z = Math.sin(a)*d;
  const y = getHeight(x,z);
  if(y < SEA_Y + 1.5 || inBeach(x,z)) continue;
  if(nearCamp(x,z,13)) continue;
  if(Math.abs(x - PATH_X(z)) < 3) continue;
  const k = pickKind();
  const s = TREE_KINDS[k].sc * (0.85 + rand()*0.3);
  const r = TREE_KINDS[k].r * s;
  treeSpots[k].push({ x, y, z, ry: rand()*Math.PI*2, s });
  forestTrees.push({ x, z });
  obstacles.push({ x, z, r });
}

// trunks and branches: one InstancedMesh per tree kind (few draw calls).
// leaves stay as one mesh per tree: instancing the leaf material crashed the headless GPU test
{
  const T = new THREE.Matrix4(), R = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), M = new THREE.Matrix4();
  kindBases.forEach((base, k) => {
    const spots = treeSpots[k];
    if(!spots.length) return;
    const part = base.branchesMesh;
    part.updateMatrix();
    const im = new THREE.InstancedMesh(part.geometry, part.material, spots.length);
    spots.forEach((t, i) => {
      P.set(t.x, t.y, t.z); R.setFromAxisAngle(Y, t.ry); S.setScalar(t.s);
      T.compose(P, R, S);
      im.setMatrixAt(i, M.multiplyMatrices(T, part.matrix));
    });
    im.instanceMatrix.needsUpdate = true;
    im.frustumCulled = false;
    scene.add(im);
    const leaves = base.leavesMesh;
    leaves.updateMatrix();
    for(const t of spots){
      const m = new THREE.Mesh(leaves.geometry, leaves.material);
      m.position.set(t.x, t.y, t.z); m.rotation.y = t.ry; m.scale.setScalar(t.s);
      scene.add(m);
    }
  });
}

await report('Rocks & logs');
// ================= rocks & fallen logs =================
{
  // merged vertices give smooth, seamless normals; the displacement depends only on position, so shared vertices agree
  const rockGeo = mergeVertices(new THREE.IcosahedronGeometry(1, 3).deleteAttribute('normal').deleteAttribute('uv'));
  const p = rockGeo.attributes.position, vtx = new THREE.Vector3();
  for(let i=0;i<p.count;i++){
    vtx.fromBufferAttribute(p,i);
    const k = 0.78 + 0.28*vnoise(vtx.x*2.0, vtx.z*2.0) + 0.1*vnoise(vtx.x*6.5+3, vtx.y*6.5+1);
    p.setXYZ(i, vtx.x*k, vtx.y*k*0.72, vtx.z*k);
  }
  rockGeo.computeVertexNormals();
  const rockMat = new THREE.MeshStandardMaterial({ color:0xffffff, roughness:0.92, metalness:0 });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, ROCK_COUNT);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), c = new THREE.Color();
  let placed = 0;
  while(placed < ROCK_COUNT){
    const a = rand()*Math.PI*2, d = 6 + Math.sqrt(rand())*(SHORE_START-8);
    const x = Math.cos(a)*d, z = Math.sin(a)*d, y = getHeight(x,z);
    if(y < SEA_Y + 0.5 || inBeach(x,z) || nearCamp(x,z,11) || Math.abs(x-PATH_X(z)) < 3) continue;
    const s = 0.5 + rand()*1.3;
    pos.set(x, y + s*0.15, z);
    q.setFromAxisAngle(Y, rand()*Math.PI*2);
    sc.set(s, s*0.7, s);
    m.compose(pos, q, sc);
    rocks.setMatrixAt(placed, m);
    c.setHSL(0.1+rand()*0.05, 0.08, 0.38+rand()*0.2);
    rocks.setColorAt(placed, c);
    obstacles.push({ x, z, r: s*0.85, top: y + s*0.8 });
    placed++;
  }
  rocks.instanceMatrix.needsUpdate = true;
  if(rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  scene.add(rocks);

  const logGeo = new THREE.CylinderGeometry(0.22, 0.26, 3.2, 8);
  logGeo.rotateZ(Math.PI/2);
  const logs = new THREE.InstancedMesh(logGeo, trunkMat, LOG_COUNT);
  placed = 0;
  while(placed < LOG_COUNT){
    const a = rand()*Math.PI*2, d = 10 + Math.sqrt(rand())*(SHORE_START-14);
    const x = Math.cos(a)*d, z = Math.sin(a)*d, y = getHeight(x,z);
    if(y < SEA_Y + 1 || inBeach(x,z) || nearCamp(x,z,12) || Math.abs(x-PATH_X(z)) < 3) continue;
    const yaw = rand()*Math.PI*2;
    pos.set(x, y + 0.24, z);
    q.setFromAxisAngle(Y, yaw);
    m.compose(pos, q, ONE);
    logs.setMatrixAt(placed, m);
    const dx = Math.cos(yaw), dz = -Math.sin(yaw);
    for(const o of [-1.1, 0, 1.1]) obstacles.push({ x: x+dx*o, z: z+dz*o, r: 0.35, top: y + 0.52 });
    placed++;
  }
  logs.instanceMatrix.needsUpdate = true;
  scene.add(logs);
}

await report('Grass & flowers');
// ================= grass & flowers =================
{
  // one clump = 3 tapered, bent blades with vertex shading (dark root, light tip)
  const blade = (ang, dx, dz, lean, h, w) => {
    const seg = 4, pos = [], col = [], uv = [], idx = [];
    for(let i=0;i<=seg;i++){
      const t = i/seg, ww = w*(1 - t*0.85), y = h*t, z = lean*t*t;
      pos.push(-ww,y,z, ww,y,z);
      uv.push(0,t, 1,t);
      const sh = 0.35 + 0.65*t;
      col.push(sh*0.82,sh,sh*0.7, sh*0.82,sh,sh*0.7);
    }
    for(let i=0;i<seg;i++){ const a = i*2; idx.push(a,a+1,a+2, a+1,a+3,a+2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos,3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col,3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
    g.setIndex(idx);
    g.rotateY(ang); g.translate(dx, 0, dz);
    return g;
  };
  // grass from models/grass.glb (ez-tree, MIT); falls back to the procedural blades if it cannot load
  let gMesh = null;
  try {
    const gltf = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'models/grass.glb');
    gltf.scene.traverse(o => { if(o.isMesh && !gMesh) gMesh = o; });
  } catch(err) { console.warn('grass.glb not loaded, using procedural grass', err); }
  let grassGeo, grassMat;
  if(gMesh){
    grassGeo = gMesh.geometry.clone().scale(GRASS_SCALE, GRASS_SCALE, GRASS_SCALE);
    const src = gMesh.material;
    if(src.map) src.map.colorSpace = THREE.SRGBColorSpace;
    grassMat = addWind(new THREE.MeshStandardMaterial({
      map: src.map || null, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85
    }));
  } else {
    grassGeo = mergeGeometries([
      blade(0.0,   0.00, 0.00,  0.10, 0.50, 0.045),
      blade(2.1,   0.04, 0.02, -0.08, 0.42, 0.040),
      blade(4.3,  -0.03, 0.03,  0.06, 0.36, 0.035)
    ]);
    grassGeo.computeVertexNormals();
    grassMat = addWind(new THREE.MeshStandardMaterial({
      vertexColors: true, side: THREE.DoubleSide, roughness: 0.85
    }));
  }
  const grass = new THREE.InstancedMesh(grassGeo, grassMat, GRASS_COUNT);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), c = new THREE.Color();
  let placed = 0, tries = 0;
  while(placed < GRASS_COUNT && tries < GRASS_COUNT*4){
    tries++;
    const a = rand()*Math.PI*2, d = 2 + Math.sqrt(rand())*(SHORE_START);
    const x = Math.cos(a)*d, z = Math.sin(a)*d, y = getHeight(x,z);
    if(y < SEA_Y + 0.6 || inBeach(x,z)) continue;
    pos.set(x, y, z);
    q.setFromAxisAngle(Y, rand()*Math.PI*2);
    const s = 0.7 + rand()*0.9;
    sc.set(s, s*(0.8+rand()*0.5), s);
    m.compose(pos, q, sc);
    grass.setMatrixAt(placed, m);
    c.setHSL(0.22+rand()*0.1, 0.5, 0.3+rand()*0.2);
    grass.setColorAt(placed, c);
    placed++;
  }
  grass.count = placed;
  grass.instanceMatrix.needsUpdate = true;
  if(grass.instanceColor) grass.instanceColor.needsUpdate = true;
  grass.frustumCulled = false;
  scene.add(grass);

  // flower = stem standing on the ground + a head on top (no floating heads)
  const stemMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.008, 0.012, 0.42, 5).translate(0, 0.21, 0),
    addWind(new THREE.MeshStandardMaterial({ color:0x3f7a32, roughness:0.8 })), FLOWER_COUNT);
  const headMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.06, 8, 6),
    addWind(new THREE.MeshStandardMaterial({ roughness:0.6 })), FLOWER_COUNT);
  const palette = [0xf6f1e7, 0xf2c94c, 0xe98fb4, 0xb48cf0, 0xf08a5a];
  placed = 0; tries = 0;
  while(placed < FLOWER_COUNT && tries < FLOWER_COUNT*6){
    tries++;
    const a = rand()*Math.PI*2, d = 4 + Math.sqrt(rand())*(SHORE_START-6);
    const x = Math.cos(a)*d, z = Math.sin(a)*d, y = getHeight(x,z);
    if(y < SEA_Y + 0.8 || inBeach(x,z)) continue;
    const f = 0.8 + rand()*0.4;
    pos.set(x, y, z);
    q.setFromAxisAngle(Y, rand()*Math.PI*2);
    sc.set(f, f, f);
    m.compose(pos, q, sc);
    stemMesh.setMatrixAt(placed, m);
    pos.y = y + 0.42*f;
    sc.set(f, f, f);
    m.compose(pos, q, sc);
    headMesh.setMatrixAt(placed, m);
    c.setHex(palette[Math.floor(rand()*palette.length)]);
    headMesh.setColorAt(placed, c);
    placed++;
  }
  for(const im of [stemMesh, headMesh]){
    im.count = placed;
    im.instanceMatrix.needsUpdate = true;
    im.frustumCulled = false;
    scene.add(im);
  }
  headMesh.instanceColor.needsUpdate = true;
}

await report('Shore foam');
// ================= shore foam =================
const foamMat = new THREE.MeshBasicMaterial({ color:0xf2faff, transparent:true, opacity:0.5, depthWrite:false });
const foam = new THREE.InstancedMesh(new THREE.CircleGeometry(0.7, 8).rotateX(-Math.PI/2) || new THREE.CircleGeometry(0.7,8), foamMat, FOAM_COUNT);
{
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  let placed = 0, tries = 0;
  while(placed < FOAM_COUNT && tries < 40000){
    tries++;
    const a = rand()*Math.PI*2, d = 95 + rand()*70;
    const x = Math.cos(a)*d, z = Math.sin(a)*d, y = getHeight(x,z);
    if(Math.abs(y - SEA_Y) > 0.5) continue;
    pos.set(x, SEA_Y + 0.25, z);
    q.setFromAxisAngle(Y, rand()*Math.PI*2);
    const s = 0.6 + rand()*1.4;
    sc.set(s, 1, s*(0.5+rand()*0.6));
    m.compose(pos, q, sc);
    foam.setMatrixAt(placed, m);
    placed++;
  }
  foam.count = placed;
  foam.instanceMatrix.needsUpdate = true;
  scene.add(foam);
}

await report('Campsite & people');
// ================= campsite: fire, tent, people, guitar =================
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

// small helpers for sticks, limbs and joints (cylinder from a to b)
const V = (x,y,z) => new THREE.Vector3(x,y,z);
function limb(parent, a, b, r, mat){
  const d = new THREE.Vector3().subVectors(b, a);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r*0.85, r, d.length(), 8), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(Y, d.clone().normalize());
  parent.add(m);
  return m;
}
function joint(parent, p, r, mat){
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat);
  m.position.copy(p); parent.add(m); return m;
}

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
  { bench:'A', x: 0.6, shirt:0xe89ab8, pants:0x7a3f58, guitar:false, girl:true  },
  { bench:'B', x:-0.8, shirt:0x3c6fa8, pants:0x3b3326, guitar:false, girl:false },
  { bench:'B', x: 0.7, shirt:0xf0c24a, pants:0x2d3a4f, guitar:false, girl:true  }
];
const guitarist = { arm: null };
const people = [];   // for head-turning toward the player
PEOPLE.forEach(pp => {
  const isA = pp.bench === 'A';
  const sz = isA ? BENCH_Z : BENCH2_Z;
  const sx = CAMP.x + pp.x;
  const sc = pp.girl ? 0.8 : 1;
  const seatY = (isA ? BENCH_TOP : BENCH2_TOP) - 0.2*sc;   // sitting on the trunk
  const person = makePerson(pp.shirt, pp.pants, pp.guitar, pp.girl);
  person.group.scale.setScalar(sc);
  person.group.position.set(sx, seatY, sz);
  person.group.lookAt(CAMP.x, seatY, CAMP.z);
  scene.add(person.group);
  obstacles.push({ x: sx, z: sz, r: 0.42*sc + 0.1 });
  if(pp.guitar) guitarist.arm = person.arm;
  people.push({ group: person.group, head: person.head, wait: 0, lookK: 0, near: false, speed: 0.8 + Math.random()*1.4 });
});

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

await report('Light');
// ================= god rays (light shafts) =================
const shaftU = { uColor:{value:new THREE.Color(0xfff4df)}, uOp:{value:0} };
const shaftMat = new THREE.ShaderMaterial({
  uniforms: shaftU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform vec3 uColor; uniform float uOp; varying vec2 vUv;
    void main(){ float a = sin(vUv.y*3.14159) * uOp; gl_FragColor = vec4(pow(uColor, vec3(1.0/2.2)), a); }`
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
let rainLevel = 0.55, rainCount = Math.floor(RAIN*rainLevel);
rainGeo.setDrawRange(0, rainCount*2);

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
let splashAcc = 0;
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
  splashAcc += rainCount * 0.004 * dt * 60;
  while(splashAcc >= 1){ spawnSplash(); splashAcc -= 1; }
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
let weatherKey = 'rain', timeKey = 'noon';
const tgt = {
  top:new THREE.Color(), hor:new THREE.Color(), sun:new THREE.Color(), fog:new THREE.Color(),
  sunI:1, amb:1, day:1, dir:new THREE.Vector3(0,1,0), cover:0.3, fogD:0.0065, wind:0.5, snow:0
};
const cur = {
  top:new THREE.Color(), hor:new THREE.Color(), sun:new THREE.Color(), fog:new THREE.Color(),
  sunI:1, amb:1, day:1, dir:new THREE.Vector3(0,1,0), cover:0.3, fogD:0.0065, wind:0.5, snow:0
};
function refreshTargets(){
  const T = TIMES[timeKey], W = WEATHER[weatherKey];
  tgt.top.setHex(T.top); tgt.hor.setHex(T.hor); tgt.sun.setHex(T.sun); tgt.fog.setHex(T.fog);
  tgt.sunI = T.sunI; tgt.amb = T.amb; tgt.day = T.day;
  tgt.dir.set(T.dir[0], T.dir[1], T.dir[2]).normalize();
  tgt.cover = W.cover; tgt.fogD = W.fog; tgt.wind = W.wind; tgt.snow = W.snow;
}
refreshTargets();
cur.top.copy(tgt.top); cur.hor.copy(tgt.hor); cur.sun.copy(tgt.sun); cur.fog.copy(tgt.fog);
cur.sunI=tgt.sunI; cur.amb=tgt.amb; cur.day=tgt.day; cur.dir.copy(tgt.dir);
cur.cover=tgt.cover; cur.fogD=tgt.fogD; cur.wind=tgt.wind; cur.snow=tgt.snow;

await report('Sound');
// ================= audio (Web Audio, no files) =================
let ac = null, master = null, noiseBuf = null, rainGainNode = null;
let soundOn = true, guitarOn = true, fireOn = true, birdsOn = true, flash = 0;
const rainVolume = () => 0.05 + (rainLevel)*0.28;
const SCALE = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33];

function startAudio(){
  if(ac) return;
  ac = new (window.AudioContext || window.webkitAudioContext)();
  master = ac.createGain(); master.gain.value = soundOn ? 0.9 : 0; master.connect(ac.destination);
  const len = ac.sampleRate * 4;
  noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for(let i=0;i<len;i++) d[i] = Math.random()*2-1;
  const src = ac.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const hp = ac.createBiquadFilter(); hp.type='highpass'; hp.frequency.value = 900;
  const lp = ac.createBiquadFilter(); lp.type='lowpass';  lp.frequency.value = 7500;
  rainGainNode = ac.createGain(); rainGainNode.gain.value = rainVolume();
  src.connect(hp).connect(lp).connect(rainGainNode).connect(master);
  src.start();
  scheduleDrip(); scheduleThunder(); scheduleWaves(); scheduleWind(); crackle(); birdChirp(); guitarPhrase();
}
function scheduleDrip(){
  if(!ac) return;
  const t = ac.currentTime, o = ac.createOscillator(); o.type = 'sine';
  const f = 700 + Math.random()*900;
  o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f*0.6, t+0.12);
  const g = ac.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.08, t+0.01); g.gain.exponentialRampToValueAtTime(0.001, t+0.25);
  o.connect(g).connect(master); o.start(t); o.stop(t+0.3);
  setTimeout(scheduleDrip, 250 + Math.random()*1500);
}
function scheduleWaves(){
  if(!ac) return;
  const t = ac.currentTime, s = ac.createBufferSource(); s.buffer = noiseBuf;
  const lp = ac.createBiquadFilter(); lp.type='lowpass'; lp.frequency.value = 500;
  const g = ac.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.10, t+1.6); g.gain.linearRampToValueAtTime(0, t+3.2);
  s.connect(lp).connect(g).connect(master); s.start(t, Math.random()*2, 3.4);
  setTimeout(scheduleWaves, 2600 + Math.random()*1800);
}
function scheduleWind(){
  if(!ac) return;
  const t = ac.currentTime, s = ac.createBufferSource(); s.buffer = noiseBuf;
  const bp = ac.createBiquadFilter(); bp.type='bandpass'; bp.frequency.value = 380; bp.Q.value = 0.6;
  const g = ac.createGain();
  const amp = 0.03 + 0.05*Math.min(1, cur.wind/2.6);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t+2); g.gain.linearRampToValueAtTime(0, t+4.5);
  s.connect(bp).connect(g).connect(master); s.start(t, Math.random()*2, 4.5);
  setTimeout(scheduleWind, 4000 + Math.random()*4000);
}
function scheduleThunder(){
  if(!ac) return;
  const t = ac.currentTime, s = ac.createBufferSource(); s.buffer = noiseBuf;
  const lp = ac.createBiquadFilter(); lp.type='lowpass'; lp.frequency.value = 160;
  const g = ac.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.9, t+0.15); g.gain.exponentialRampToValueAtTime(0.001, t+3.8);
  s.connect(lp).connect(g).connect(master); s.start(t, Math.random()*2, 4);
  flash = 1;
  const storm = weatherKey === 'storm';
  setTimeout(scheduleThunder, storm ? 5000 + Math.random()*8000 : 22000 + Math.random()*40000);
}
function crackle(){
  if(!ac) return;
  if(fireOn){
    const t = ac.currentTime, s = ac.createBufferSource(); s.buffer = noiseBuf;
    const bp = ac.createBiquadFilter(); bp.type='bandpass'; bp.frequency.value = 1500+Math.random()*2500; bp.Q.value = 1.2;
    const g = ac.createGain(); const v = 0.05 + Math.random()*0.12;
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t+0.03+Math.random()*0.04);
    s.connect(bp).connect(g).connect(master); s.start(t, Math.random()*2, 0.1);
  }
  setTimeout(crackle, 60 + Math.random()*260);
}
function birdChirp(){
  if(!ac) return;
  if(birdsOn && cur.day > 0.4 && weatherKey !== 'storm' && weatherKey !== 'rain'){
    const n = 1 + Math.floor(Math.random()*3);
    for(let i=0;i<n;i++){
      const t = ac.currentTime + i*0.18;
      const o = ac.createOscillator(); o.type = 'sine';
      const f0 = 2200 + Math.random()*1500;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f0*(1.3+Math.random()*0.5), t+0.06);
      o.frequency.exponentialRampToValueAtTime(f0*0.9, t+0.12);
      const g = ac.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.06, t+0.01); g.gain.exponentialRampToValueAtTime(0.001, t+0.14);
      o.connect(g).connect(master); o.start(t); o.stop(t+0.16);
    }
  }
  setTimeout(birdChirp, 1500 + Math.random()*5000);
}
function pluck(f, t, dur, vol){
  const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
  const g = ac.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t+0.008); g.gain.exponentialRampToValueAtTime(0.0008, t+dur);
  o.connect(lp).connect(g).connect(master); o.start(t); o.stop(t+dur+0.05);
}
let guitarIdx = 2;
function guitarPhrase(){
  if(!ac || !guitarOn){ setTimeout(guitarPhrase, 800); return; }
  const t0 = ac.currentTime + 0.05;
  const n = 6 + Math.floor(Math.random()*5);
  const steps = [-2,-1,1,2];
  for(let i=0;i<n;i++){
    guitarIdx = THREE.MathUtils.clamp(guitarIdx + steps[Math.floor(Math.random()*steps.length)], 0, SCALE.length-1);
    pluck(SCALE[guitarIdx], t0 + i*0.22, 1.4, 0.10);
  }
  setTimeout(guitarPhrase, 4200 + Math.random()*2000);
}

await report('Controls');
// ================= input =================
const keys = {};
let jumpQueued = false, touchCrouch = false;
addEventListener('keydown', e => {
  if(e.code === 'Space'){ e.preventDefault(); if(!e.repeat) jumpQueued = true; }
  if(e.code === 'Escape'){ if(bigOpen) toggleBig(false); else if(document.pointerLockElement !== canvas) toggleMenu(); }
  keys[e.code] = true;
});
addEventListener('keyup', e => { keys[e.code] = false; });

let yaw = 0, pitch = 0;
const joy = {x:0, y:0};
const ptrs = new Map();
const canvas = renderer.domElement;

canvas.addEventListener('pointerdown', e => {
  const side = (e.pointerType === 'mouse' || e.clientX >= root.clientWidth/2) ? 'R' : 'L';
  ptrs.set(e.pointerId, {x:e.clientX, y:e.clientY, ox:e.clientX, oy:e.clientY, side});
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  if(document.pointerLockElement === canvas){
    yaw -= e.movementX * 0.0045;
    pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.0045, -1.4, 1.4);
    return;
  }
  const p = ptrs.get(e.pointerId); if(!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if(p.side === 'R'){
    yaw -= dx * 0.0045;
    pitch = THREE.MathUtils.clamp(pitch - dy * 0.0045, -1.4, 1.4);
  } else {
    joy.x = THREE.MathUtils.clamp((e.clientX - p.ox)/60, -1, 1);
    joy.y = THREE.MathUtils.clamp((e.clientY - p.oy)/60, -1, 1);
  }
});
function endPtr(e){
  const p = ptrs.get(e.pointerId);
  if(p && p.side === 'L'){ joy.x = 0; joy.y = 0; }
  ptrs.delete(e.pointerId);
}
canvas.addEventListener('pointerup', endPtr);
canvas.addEventListener('pointercancel', endPtr);

const jumpBtn = document.getElementById('rf-jump');
const crouchBtn = document.getElementById('rf-crouch');
jumpBtn.addEventListener('pointerdown', e => { e.stopPropagation(); jumpQueued = true; });
crouchBtn.addEventListener('pointerdown', e => { e.stopPropagation(); touchCrouch = true; });
['pointerup','pointercancel','pointerleave'].forEach(ev => crouchBtn.addEventListener(ev, () => touchCrouch = false));

await report('Menu');
// ================= menu =================
const menu = document.getElementById('rf-menu');
const toggleBtn = document.getElementById('rf-toggle');
const startEl = document.getElementById('rf-start');
const rainInput = document.getElementById('rf-rain');
const rainVal = document.getElementById('rf-rain-val');
const soundBtn = document.getElementById('rf-sound');
const weatherSel = document.getElementById('rf-weather');
const timeSel = document.getElementById('rf-time');
const guitarBtn = document.getElementById('rf-guitar');
const fireBtn = document.getElementById('rf-fire');
const birdsBtn = document.getElementById('rf-birds');

function toggleMenu(force){
  const open = force ?? !menu.classList.contains('rf-open');
  if(open && document.pointerLockElement) document.exitPointerLock();
  menu.classList.toggle('rf-open', open);
  toggleBtn.setAttribute('aria-expanded', String(open));
  toggleBtn.textContent = open ? 'Close' : 'Menu';
}
toggleBtn.addEventListener('click', () => toggleMenu());
document.getElementById('rf-resume').addEventListener('click', () => { toggleMenu(false); lockPointer(); });

// mouse lock: the cursor disappears inside the scene; Esc releases it and opens the menu
const coarse = matchMedia('(pointer:coarse)').matches;
function lockPointer(){
  if(coarse || !entered || menu.classList.contains('rf-open') || document.pointerLockElement === canvas) return;
  try { const p = canvas.requestPointerLock(); if(p && p.catch) p.catch(() => {}); } catch(err) {}
}
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  root.classList.toggle('rf-locked', locked);
  if(!locked && entered && !bigOpen) toggleMenu(true);
});
canvas.addEventListener('click', () => lockPointer());

// option chips instead of plain dropdowns (the selects stay as the source of truth)
function buildChips(sel){
  const wrap = document.createElement('div'); wrap.className = 'rf-chips';
  const sync = () => { for(const c of wrap.children) c.classList.toggle('rf-on', c.dataset.v === sel.value); };
  for(const o of sel.options){
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'rf-chip'; b.textContent = o.text; b.dataset.v = o.value;
    b.addEventListener('click', () => { sel.value = o.value; sel.dispatchEvent(new Event('change')); sync(); });
    wrap.appendChild(b);
  }
  sel.after(wrap); sel.hidden = true;
  sel.addEventListener('change', sync); sync();
}
buildChips(document.getElementById('rf-weather'));
buildChips(document.getElementById('rf-time'));

function setRainFromSlider(){
  rainLevel = Number(rainInput.value)/100;
  rainVal.textContent = rainInput.value + '%';
  if(rainGainNode) rainGainNode.gain.value = rainVolume();
}
rainInput.addEventListener('input', setRainFromSlider);

weatherSel.addEventListener('change', () => {
  weatherKey = weatherSel.value;
  const W = WEATHER[weatherKey];
  rainInput.value = W.rain;
  setRainFromSlider();
  refreshTargets();
});
timeSel.addEventListener('change', () => { timeKey = timeSel.value; refreshTargets(); });

function setSound(on){
  soundOn = on;
  soundBtn.textContent = 'Sound: ' + (on ? 'on' : 'off');
  if(!ac) startAudio();
  if(master) master.gain.value = on ? 0.9 : 0;
}
soundBtn.addEventListener('click', () => setSound(!soundOn));
guitarBtn.addEventListener('click', () => {
  guitarOn = !guitarOn;
  guitarBtn.textContent = 'Guitar: ' + (guitarOn ? 'on' : 'off');
  guitarBtn.classList.toggle('rf-on', guitarOn);
});
fireBtn.addEventListener('click', () => {
  fireOn = !fireOn;
  fireBtn.textContent = 'Fire: ' + (fireOn ? 'on' : 'off');
  fireBtn.classList.toggle('rf-on', fireOn);
});
birdsBtn.addEventListener('click', () => {
  birdsOn = !birdsOn;
  birdsBtn.textContent = 'Birds: ' + (birdsOn ? 'on' : 'off');
  birdsBtn.classList.toggle('rf-on', birdsOn);
});

document.getElementById('rf-fs').addEventListener('click', () => {
  if(document.fullscreenElement) document.exitFullscreen?.();
  else root.requestFullscreen?.();
});

// sync initial menu state
setRainFromSlider();

await report('Player');
// ================= player + collision =================
const player = { x: 0, z: 0, feet: getHeight(0,0), vy: 0, grounded: true, eye: EYE_STAND };
const fwd = new THREE.Vector3(), right = new THREE.Vector3();
const clock = new THREE.Clock();
let seaT = 0;
const PLAYER_R = 0.4;

// standing surface under the player: terrain, or the top of a low obstacle (log, bench, rock) that is within step reach
function surfaceY(x,z,feet){
  let y = getHeight(x,z);
  for(const o of obstacles){
    if(o.top === undefined || o.top === Infinity) continue;
    const dx = x - o.x, dz = z - o.z, rr = o.r + PLAYER_R*0.5;
    if(dx*dx + dz*dz < rr*rr && o.top > y && o.top <= feet + 0.4) y = o.top;
  }
  return y;
}

// can the player's body be at (x,z) with feet at this height?
// low obstacles are ignored once the feet are above their top (step up / jump onto them)
function walkable(x,z,feet){
  if(getHeight(x,z) <= SEA_Y - 0.3) return false;      // wade a little, not deeper
  for(const o of obstacles){
    if(o.top !== undefined && o.top <= feet + 0.35) continue;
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
  const crouching = keys.KeyC || keys.ControlLeft || keys.ControlRight || touchCrouch;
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
  fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  right.set(Math.cos(yaw), 0, -Math.sin(yaw));
  const dxm = (fwd.x * -mz + right.x * mx) * speed;
  const dzm = (fwd.z * -mz + right.z * mx) * speed;
  if(dxm || dzm) tryMove(dxm, dzm);

  if(jumpQueued && player.grounded){ player.vy = JUMP_V; player.grounded = false; }
  jumpQueued = false;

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

await report('Minimap');
// ================= navigation map + big map =================
// one world image (1 px = 1 unit) with sea, beach, grass, path and trees; the mini map and the big map draw from it
const WM = 320, WH = WM / 2;
const worldC = document.createElement('canvas'); worldC.width = worldC.height = WM;
{
  const wctx = worldC.getContext('2d');
  const img = wctx.createImageData(WM, WM), d = img.data;
  for(let py=0; py<WM; py++) for(let px=0; px<WM; px++){
    const x = px - WH + 0.5, z = py - WH + 0.5;
    const h = getHeight(x, z);
    let r, g, b;
    if(h <= SEA_Y){
      r = 42; g = 106; b = 116;          // same colour as the map background (SEA_MAP)
    } else {
      const n = vnoise(x*0.06, z*0.06);
      r = 84 + n*20; g = 112 + n*26; b = 54 + n*12;
      const bk = beachMask(x, z);
      r += (241 - r)*bk; g += (227 - g)*bk; b += (194 - b)*bk;
    }
    const k = (py*WM + px)*4;
    d[k] = r; d[k+1] = g; d[k+2] = b; d[k+3] = 255;
  }
  wctx.putImageData(img, 0, 0);
  wctx.fillStyle = '#1f3d18';
  for(const t of forestTrees) wctx.fillRect(t.x + WH - 0.5, t.z + WH - 0.5, 1.6, 1.6);
}

const navEl = document.getElementById('rf-nav');
const navC = document.getElementById('rf-nav-c'), nctx = navC.getContext('2d');
const navDist = document.getElementById('rf-nav-dist');
const navCompass = document.getElementById('rf-nav-compass');
const bigEl = document.getElementById('rf-bigmap');
const bmC = document.getElementById('rf-bm-canvas'), bctx = bmC.getContext('2d');
const NAV_VIEW = 135;                // world units across the mini map (the canvas is larger than its frame)
const PINK = '#ff3fa4';
const SEA_MAP = '#2a6a74';
let waypoint = null;                 // {x,z} destination set by clicking the big map
let bigOpen = false;

// heading-up rotation: the way the player faces points to the top of the mini map
const headingRot = () => -Math.PI/2 - Math.atan2(-Math.cos(yaw), -Math.sin(yaw));

// small icons, drawn in screen pixels
function iconTent(c, x, y, k){
  c.save(); c.translate(x, y); c.scale(k, k);
  c.fillStyle = '#f3e7c4'; c.strokeStyle = '#3b2f1e'; c.lineWidth = 1.2;
  c.beginPath(); c.moveTo(-6,4); c.lineTo(6,4); c.lineTo(0,-6); c.closePath(); c.fill(); c.stroke();
  c.fillStyle = '#3b2f1e'; c.beginPath(); c.moveTo(-2,4); c.lineTo(2,4); c.lineTo(0,-1); c.closePath(); c.fill();
  c.restore();
}
function iconPerson(c, x, y, k){
  c.save(); c.translate(x, y); c.scale(k, k);
  c.fillStyle = '#f7d9b8'; c.beginPath(); c.arc(0,-4.2,2.4,0,Math.PI*2); c.fill();
  c.fillStyle = '#e0584a'; c.beginPath(); c.roundRect(-3,-1.4,6,6.4,2); c.fill();
  c.strokeStyle = '#1b2b22'; c.lineWidth = 1; c.stroke();
  c.restore();
}
function iconFire(c, x, y, k){
  c.save(); c.translate(x, y); c.scale(k, k);
  c.fillStyle = '#ff8a3a'; c.beginPath(); c.arc(0,0,3.6,0,Math.PI*2); c.fill();
  c.fillStyle = '#ffd54a'; c.beginPath(); c.arc(0,-0.4,1.8,0,Math.PI*2); c.fill();
  c.restore();
}
function pin(c, x, y, k){
  c.save(); c.translate(x, y); c.scale(k, k);
  c.fillStyle = PINK; c.strokeStyle = '#ffffff'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(0,8); c.bezierCurveTo(-7,1, -7,-9, 0,-9); c.bezierCurveTo(7,-9, 7,1, 0,8); c.closePath();
  c.fill(); c.stroke();
  c.beginPath(); c.arc(0,-2.5,2.4,0,Math.PI*2); c.fillStyle = '#ffffff'; c.fill();
  c.restore();
}
function eachPerson(fn){ for(const p of people) fn(p.group.position.x, p.group.position.z); }

function drawNav(){
  const W = navC.width, H = navC.height, s = W / NAV_VIEW;
  const cx = W/2, cy = H*0.658;                    // the player sits low, so more of the road ahead is visible
  const th = headingRot(), ct = Math.cos(th), st = Math.sin(th);
  const px = player.x, pz = player.z;
  const w2s = (x, z) => { const dx = x-px, dz = z-pz; return [cx + s*(dx*ct - dz*st), cy + s*(dx*st + dz*ct)]; };
  nctx.setTransform(1,0,0,1,0,0);
  nctx.fillStyle = SEA_MAP; nctx.fillRect(0,0,W,H);
  // world image: affine map world -> screen
  nctx.setTransform(s*ct, s*st, -s*st, s*ct, cx - s*(ct*px - st*pz), cy - s*(st*px + ct*pz));
  nctx.imageSmoothingEnabled = true;
  nctx.drawImage(worldC, -WH, -WH, WM, WM);
  // route: a pink road from the player to the destination
  if(waypoint){
    nctx.lineCap = 'round'; nctx.lineJoin = 'round';
    nctx.strokeStyle = 'rgba(0,0,0,0.25)'; nctx.lineWidth = 2.6;
    nctx.beginPath(); nctx.moveTo(px, pz); nctx.lineTo(waypoint.x, waypoint.z); nctx.stroke();
    nctx.strokeStyle = PINK; nctx.lineWidth = 1.9;
    nctx.beginPath(); nctx.moveTo(px, pz); nctx.lineTo(waypoint.x, waypoint.z); nctx.stroke();
    nctx.strokeStyle = 'rgba(255,220,240,0.7)'; nctx.lineWidth = 0.5;
    nctx.beginPath(); nctx.moveTo(px, pz); nctx.lineTo(waypoint.x, waypoint.z); nctx.stroke();
  }
  nctx.setTransform(1,0,0,1,0,0);
  // POI icons in screen space
  for(const t of [TENT, TENT2]){ const [x,y] = w2s(t.x, t.z); iconTent(nctx, x, y, 2.6); }
  eachPerson((x,z) => { const [sx,sy] = w2s(x,z); iconPerson(nctx, sx, sy, 2.1); });
  { const [x,y] = w2s(CAMP.x, CAMP.z); iconFire(nctx, x, y, 2.2); }
  if(waypoint){ const [x,y] = w2s(waypoint.x, waypoint.z); pin(nctx, x, y - 6, 1.1); }
}

function updateNavText(){
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  navCompass.style.transform = `rotate(${headingRot()}rad)`;
  if(waypoint){
    const d = Math.hypot(waypoint.x - player.x, waypoint.z - player.z);
    if(d < 4){ waypoint = null; navDist.textContent = 'Arrived'; }
    else navDist.textContent = Math.round(d) + ' m';
  } else navDist.textContent = 'Map (M)';
}

function drawBig(){
  const W = bmC.width, H = bmC.height, s = Math.min(W, H) / WM * 0.96, cx = W/2, cy = H/2;
  bctx.setTransform(1,0,0,1,0,0);
  bctx.fillStyle = SEA_MAP; bctx.fillRect(0,0,W,H);
  bctx.setTransform(s,0,0,s,cx,cy);                 // world (x,z) -> screen, north up
  bctx.imageSmoothingEnabled = true;
  bctx.drawImage(worldC, -WH, -WH, WM, WM);
  if(waypoint){
    bctx.lineCap = 'round';
    bctx.strokeStyle = 'rgba(0,0,0,0.3)'; bctx.lineWidth = 6/s;
    bctx.beginPath(); bctx.moveTo(player.x, player.z); bctx.lineTo(waypoint.x, waypoint.z); bctx.stroke();
    bctx.strokeStyle = PINK; bctx.lineWidth = 3.5/s;
    bctx.beginPath(); bctx.moveTo(player.x, player.z); bctx.lineTo(waypoint.x, waypoint.z); bctx.stroke();
  }
  bctx.setTransform(1,0,0,1,0,0);
  const sc = (x,z) => [cx + x*s, cy + z*s];
  for(const t of [TENT, TENT2]){ const [x,y] = sc(t.x,t.z); iconTent(bctx, x, y, 2.2); }
  eachPerson((x,z) => { const [sx,sy] = sc(x,z); iconPerson(bctx, sx, sy, 1.9); });
  { const [x,y] = sc(CAMP.x, CAMP.z); iconFire(bctx, x, y, 2.2); }
  if(waypoint){ const [x,y] = sc(waypoint.x, waypoint.z); pin(bctx, x, y - 10, 1.8); }
  // player: arrow pointing where the player faces (north is up)
  { const [x,y] = sc(player.x, player.z); const a = Math.atan2(-Math.cos(yaw), -Math.sin(yaw)) + Math.PI/2;
    bctx.save(); bctx.translate(x, y); bctx.rotate(a);
    bctx.fillStyle = '#ffffff'; bctx.strokeStyle = '#ff5a5a'; bctx.lineWidth = 2;
    bctx.beginPath(); bctx.moveTo(0,-9); bctx.lineTo(7,8); bctx.lineTo(0,4); bctx.lineTo(-7,8); bctx.closePath();
    bctx.fill(); bctx.stroke(); bctx.restore(); }
}

// big map: click to set a destination
bmC.addEventListener('click', e => {
  const r = bmC.getBoundingClientRect();
  const W = bmC.width, H = bmC.height, s = Math.min(W, H) / WM * 0.96;
  const px = (e.clientX - r.left) * (W / r.width), py = (e.clientY - r.top) * (H / r.height);
  let x = (px - W/2) / s, z = (py - H/2) / s;
  const d = Math.hypot(x, z), maxR = ISLAND_R - 6;
  if(d > maxR){ x *= maxR/d; z *= maxR/d; }
  waypoint = { x, z };
  drawBig();
});
function toggleBig(force){
  const open = force ?? !bigOpen;
  if(open === bigOpen) return;
  bigOpen = open;
  bigEl.hidden = !open;
  if(open){ if(document.pointerLockElement) document.exitPointerLock(); drawBig(); }
  else lockPointer();
}
document.getElementById('rf-bm-close').addEventListener('click', () => toggleBig(false));
document.getElementById('rf-bm-clear').addEventListener('click', () => { waypoint = null; drawBig(); });
navEl.addEventListener('click', () => { if(entered) toggleBig(true); });
window.addEventListener('keydown', e => { if(e.code === 'KeyM' && !e.repeat && entered) toggleBig(); });
let frameNo = 0;

await report('Starting');
// ================= animation =================
const flameTmp = new THREE.Vector3();
function animate(){
  requestAnimationFrame(animate);
  if((frameNo++ % 3) === 0){ drawNav(); updateNavText(); if(bigOpen) drawBig(); }
  const dt = Math.min(clock.getDelta(), 0.05);
  seaT += dt;
  windUniform.value = seaT;
  for(const b of kindBases) b.update(seaT);

  // smooth transitions between weather and time
  const k = Math.min(1, dt * 1.2);
  cur.top.lerp(tgt.top, k); cur.hor.lerp(tgt.hor, k); cur.sun.lerp(tgt.sun, k); cur.fog.lerp(tgt.fog, k);
  cur.dir.lerp(tgt.dir, k).normalize();
  cur.sunI = L(cur.sunI, tgt.sunI, k); cur.amb = L(cur.amb, tgt.amb, k); cur.day = L(cur.day, tgt.day, k);
  cur.cover = L(cur.cover, tgt.cover, k); cur.fogD = L(cur.fogD, tgt.fogD, k);
  cur.wind = L(cur.wind, tgt.wind, k); cur.snow = L(cur.snow, tgt.snow, k);
  windAmt.value = cur.wind;

  if(!bigOpen) updatePlayer(dt);
  camera.position.set(player.x, player.feet + player.eye, player.z);
  camera.rotation.set(pitch, yaw, 0);

  // sky, sun, fog
  skyU.uTop.value.copy(cur.top);
  skyU.uHor.value.copy(cur.hor);
  skyU.uSunCol.value.copy(cur.sun);
  skyU.uSunI.value = cur.sunI * (1 - 0.45*cur.cover);
  skyU.uSunDir.value.copy(cur.dir);
  skyU.uCover.value = cur.cover;
  skyU.uTime.value = seaT;
  skyU.uFlash.value = flash;
  sky.position.copy(camera.position);

  sun.color.copy(cur.sun);
  sun.intensity = cur.sunI * (1 - 0.5*cur.cover);
  sun.position.copy(cur.dir).multiplyScalar(100);
  hemi.color.copy(cur.top).lerp(cur.hor, 0.3);
  hemi.intensity = cur.amb * (1 - 0.3*cur.cover) + flash*1.2;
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
  const flick = 0.85 + 0.15*Math.sin(seaT*17) + 0.1*Math.sin(seaT*31.3);
  campLight.intensity = (1.4 + 0.5*flick) * (1 + (1 - cur.day)*1.6) * (fireOn ? 1 : 0.3);
  glow.material.opacity = (0.6 + 0.3*flick) * (fireOn ? 1 : 0.3);
  for(const f of flames){
    const s = 0.75 + 0.45*(0.5 + 0.5*Math.sin(seaT*(6+f.ph) + f.ph));
    f.cone.scale.set(1, s, 1);
    f.cone.position.y = f.base*0.5 + (s-1)*0.2;
  }
  for(let i=0;i<EMBERS;i++){
    const e = emberData[i];
    e.y += dt * e.s * 0.9;
    if(e.y > 4){ e.y = 0; e.x = (Math.random()-0.5)*0.4; e.z = (Math.random()-0.5)*0.4; }
    emberPos[i*3] = e.x + Math.sin(seaT*2 + i)*0.1;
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

  // guitarist strums while the guitar is on
  if(guitarist.arm) guitarist.arm.rotation.x = guitarOn ? Math.sin(seaT*7)*0.06 : 0;

  // birds
  for(const b of birds){
    const th = seaT*b.sp + b.ph;
    const x = b.cx + Math.cos(th)*b.r, z = b.cz + Math.sin(th)*b.r;
    const y = b.h + Math.sin(seaT*0.7 + b.ph)*2;
    const dx = -Math.sin(th)*b.r*b.sp, dz = Math.cos(th)*b.r*b.sp;
    b.g.position.set(x, y, z);
    b.g.rotation.set(0, Math.atan2(dx, dz), 0);
    const flap = Math.sin(seaT*14 + b.ph)*0.7;
    b.wl.rotation.z = flap;
    b.wr.rotation.z = flap;
    b.g.visible = cur.day > 0.15 || cur.snow > 0.5;
  }

  // butterflies (daytime)
  const bfVisible = cur.day > 0.4 && weatherKey !== 'storm' && weatherKey !== 'rain';
  for(const b of butterflies){
    b.m.visible = bfVisible;
    if(!bfVisible) continue;
    const t = seaT*b.s + b.ph;
    b.m.position.set(b.bx + Math.sin(t)*2.5, b.by + 1.1 + Math.sin(t*1.9)*0.5, b.bz + Math.cos(t*0.8)*2.5);
    b.m.rotation.y = t;
    b.m.scale.x = 0.2 + Math.abs(Math.sin(seaT*25 + b.ph))*0.8;
  }

  // fireflies (night)
  const nightAmt = Math.max(0, Math.min(1, (0.5 - cur.day)*2.5));
  fireflyMat.opacity = nightAmt * 0.9;
  if(nightAmt > 0.01){
    for(let i=0;i<FIREFLY_COUNT;i++){
      const f = fireflyBase[i];
      fireflyPos[i*3]   = f.bx + Math.sin(seaT*0.7 + f.ph)*2;
      fireflyPos[i*3+1] = f.by + Math.sin(seaT*1.3 + f.ph*2)*0.8;
      fireflyPos[i*3+2] = f.bz + Math.cos(seaT*0.5 + f.ph)*2;
    }
    fireflyGeo.attributes.position.needsUpdate = true;
  }

  // rain (count follows slider, hidden in snow)
  const wantRain = Math.floor(RAIN * rainLevel * (1 - cur.snow));
  if(wantRain !== rainCount){ rainCount = wantRain; rainGeo.setDrawRange(0, rainCount*2); }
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
    sp.setY(i, Math.sin(x*0.045 + seaT*0.9)*0.12 + Math.sin(z*0.06 - seaT*1.2)*0.10);
  }
  sp.needsUpdate = true;
  seaGeo.computeVertexNormals();
  waterTex.offset.set(seaT*0.012, seaT*0.008);

  updateSplashes(dt);

  if(flash > 0) flash = Math.max(0, flash - dt*2.2);

  renderer.render(scene, camera);
}
animate();
toggleMenu(false);

  return {
    enter(){ startAudio(); entered = true; startEl.classList.add('rf-hidden'); lockPointer(); }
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
