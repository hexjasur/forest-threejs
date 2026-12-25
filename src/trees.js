import * as THREE from 'three';
import { Tree } from '@dgreenheck/ez-tree';
import { SEA_Y, SHORE_START } from './config.js';
import { PATH_X, gladeMask, groundHeight, inBeach, inBridgeZone } from './terrain.js';
import { rand } from './noise.js';
import { Pool } from './pool.js';
import { FOLIAGE_NORMAL, MIP_ALPHA, patch } from './shared.js';

// Trees and shrubs from ez-tree. Each kind is generated once and reduced to three levels of detail:
// near = full, mid = half the leaves (larger) without twigs, far = a sixth of the leaves on the main limbs.
const SWAY = /* glsl */`
  #ifdef USE_INSTANCING
  float wPh = instanceMatrix[3].x*0.13 + instanceMatrix[3].z*0.17;
  #else
  float wPh = 0.0;
  #endif
  float wH = max(transformed.y, 0.0) / 45.0; wH *= wH;
  float wS = (sin(uTime*0.9 + wPh) + 0.5*sin(uTime*2.1 + wPh*1.7) + 0.6) * uWind;
  transformed.x += wS * wH * 0.9; transformed.z += wS * wH * 0.45;`;

function barkMaterial(src){
  const m = new THREE.MeshLambertMaterial({ map: src.map, normalMap: src.normalMap || null, color: src.color });
  return patch(m, 'bark', sh => {
    sh.vertexShader = 'uniform float uTime, uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + SWAY);
    sh.fragmentShader = 'uniform float uWet;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= mix(1.0, 0.65, uWet);');
  });
}
function leafMaterial(src, low){
  const m = new THREE.MeshLambertMaterial({ map: src.map, color: src.color, side: THREE.DoubleSide, alphaTest: Math.min(0.5, src.alphaTest), vertexColors: true });
  return patch(m, 'leaf' + low, sh => {
    sh.vertexShader = 'uniform float uTime, uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + SWAY + `
      float fl = sin(uTime*3.3 + position.x*1.9 + position.z*2.3 + wPh) * uWind * 0.14 * uv.y;
      transformed += vec3(fl, fl*0.6, -fl);`);
    sh.fragmentShader = 'uniform vec3 uSunCol, uSunDirV; uniform float uSnow;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + MIP_ALPHA)
      .replace('#include <normal_fragment_begin>', FOLIAGE_NORMAL)
      .replace('#include <emissivemap_fragment>', `
        float snowK = uSnow * smoothstep(0.1, 0.7, normalize((vec4(normal, 0.0) * viewMatrix).xyz).y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.89, 0.95), snowK * 0.75);
        // sunlight through the leaf when looking toward the sun
        float back = pow(max(dot(-normalize(vViewPosition), uSunDirV), 0.0), 3.0);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 1.15, 0.45) * uSunCol * back * 0.22;`);
  });
}

// every `step`-th leaf, enlarged around its stem point so the crown keeps its volume
function thinLeaves(src, perLeaf, step, grow, quads){
  const V = 4, all = src.attributes.position.count / V, leaves = all / perLeaf;
  const pos = [], uv = [], nor = [], col = [], idx = [];
  const P = src.attributes.position, T = src.attributes.uv, N = src.attributes.normal, C = src.attributes.color, b = new THREE.Vector3(), v = new THREE.Vector3();
  for(let l = 0; l < leaves; l += step) for(let q = 0; q < Math.min(quads, perLeaf); q++){
    const s = (l*perLeaf + ((l/step + q) % perLeaf))*V, base = pos.length/3;
    b.set((P.getX(s+1)+P.getX(s+2))/2, (P.getY(s+1)+P.getY(s+2))/2, (P.getZ(s+1)+P.getZ(s+2))/2);
    for(let i = 0; i < V; i++){
      v.fromBufferAttribute(P, s+i).sub(b).multiplyScalar(grow).add(b);
      pos.push(v.x, v.y, v.z); uv.push(T.getX(s+i), T.getY(s+i));
      nor.push(N.getX(s+i), N.getY(s+i), N.getZ(s+i)); col.push(C.getX(s+i), C.getY(s+i), C.getZ(s+i));
    }
    idx.push(base, base+1, base+2, base, base+2, base+3);
  }
  const g = new THREE.BufferGeometry();
  for(const [n, a, k] of [['position', pos, 3], ['uv', uv, 2], ['normal', nor, 3], ['color', col, 3]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
  g.setIndex(idx);
  return g;
}

function buildKind({ preset, seed, tweak }){
  const t = new Tree(), starts = [];
  // loadPreset() generates once; hook in first so the per-level index offsets come from the final run
  const gen = t.generateBranch.bind(t);
  t.generateBranch = b => { if(b.level === 0) starts.length = 0; starts[b.level] ??= t.branches.indices.length; gen(b); };
  t.loadPreset(preset);
  t.options.seed = seed;
  for(const l of [0, 1, 2, 3]) t.options.branch.segments[l] = Math.max(3, Math.round(t.options.branch.segments[l] * (l ? 0.7 : 0.9)));
  tweak?.(t.options);
  t.generate();
  const total = t.branches.indices.length, levels = starts.length;
  const cut = keep => {                             // branches are stored level by level: a prefix drops the twigs
    const g = t.branchesMesh.geometry.clone();
    const end = keep < levels ? starts[keep] : total;
    g.setIndex(new THREE.BufferAttribute(t.branchesMesh.geometry.index.array.slice(0, end), 1));
    return g;
  };
  // crown shading: soft normals pointing out of the crown, darker toward the inside
  const L = t.leavesMesh.geometry, P = L.attributes.position;
  L.computeBoundingBox();
  const c = L.boundingBox.getCenter(new THREE.Vector3()), h = L.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const nor = new Float32Array(P.count*3), col = new Float32Array(P.count*3), v = new THREE.Vector3(), q = new THREE.Vector3();
  for(let i = 0; i < P.count; i++){
    if(i % 4 === 0) q.set((P.getX(i)+P.getX(i+2))/2, (P.getY(i)+P.getY(i+2))/2, (P.getZ(i)+P.getZ(i+2))/2);
    v.set((q.x-c.x)/h.x, (q.y-c.y)/h.y, (q.z-c.z)/h.z);
    const d = Math.min(1, v.length()), ao = 0.42 + 0.62*d*d + v.y*0.10;
    v.set(v.x/h.x, v.y/h.y + 0.35/h.y, v.z/h.z).normalize();
    v.y += 0.25; v.normalize().toArray(nor, i*3);
    col[i*3] = col[i*3+1] = col[i*3+2] = ao;
  }
  L.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  L.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const per = t.options.leaves.billboard === 'double' ? 2 : 1;
  const bark = barkMaterial(t.branchesMesh.material), leaf = leafMaterial(t.leavesMesh.material, 0);
  t.leavesMesh.material.map.anisotropy = 2;
  const box = new THREE.Box3().setFromBufferAttribute(t.branchesMesh.geometry.attributes.position).union(L.boundingBox);
  const mid = thinLeaves(L, per, 2, 1.36, 1), far = thinLeaves(L, per, 6, 2.3, 1);
  return {
    height: box.max.y, radius: Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z),
    levels: [
      { parts: [{ geo: t.branchesMesh.geometry, mat: bark }, { geo: L, mat: leaf, tint: true }] },
      { parts: [{ geo: cut(Math.max(2, levels - 1)), mat: bark }, { geo: mid, mat: leaf, tint: true }] },
      { parts: [{ geo: cut(levels > 2 ? 2 : 1), mat: bark }, { geo: far, mat: leaf, tint: true }] },
    ],
    shadow: [{ geo: cut(levels > 2 ? 2 : 1), mat: bark }, { geo: thinLeaves(L, per, 3, 1.7, 1), mat: leaf }],
  };
}

const KINDS = [
  { preset: 'Oak Medium',   seed: 101, r: 0.62, w: 3, sc: 0.42 },
  { preset: 'Oak Large',    seed: 202, r: 0.85, w: 1, sc: 0.36 },
  { preset: 'Ash Medium',   seed: 303, r: 0.60, w: 3, sc: 0.40 },
  { preset: 'Aspen Medium', seed: 404, r: 0.36, w: 2, sc: 0.40 },
  { preset: 'Pine Medium',  seed: 505, r: 0.42, w: 3, sc: 0.42 },
];
const SHRUBS = [
  { preset: 'Bush 1', seed: 606, r: 0.35, w: 3, sc: 0.105 },
  { preset: 'Bush 2', seed: 707, r: 0.35, w: 2, sc: 0.105 },
  { preset: 'Bush 3', seed: 808, r: 0.35, w: 2, sc: 0.105 },
];
const TREES = 230, SHRUB_COUNT = 190;

export async function buildTrees(world){
  const { nearCamp, obstacles, report, scene } = world;
  await report('Trees');
  const Y = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), s3 = new THREE.Vector3(), p = new THREE.Vector3();
  const forestTrees = [], pools = [], trunks = [];
  const pick = kinds => { let r = rand() * kinds.reduce((a, k) => a + k.w, 0); for(let i = 0; i < kinds.length; i++){ r -= kinds[i].w; if(r <= 0) return i; } return 0; };
  const place = (list, x, y, z, s, base, c) => {
    q.setFromAxisAngle(Y, rand()*Math.PI*2);
    list.push({ m: new THREE.Matrix4().compose(p.set(x, y, z), q, s3.setScalar(s)), x, y, z, r: Math.max(base.height*0.5, base.radius)*s*1.08, cy: base.height*0.5*s, c });
  };

  const bases = [];
  for(const k of KINDS){ bases.push(buildKind(k)); await report('Trees'); }
  const spots = KINDS.map(() => []);
  const cell = new Map(), key = (x,z) => Math.round(x/7) + ',' + Math.round(z/7);
  let tries = 0;
  while(forestTrees.length < TREES && tries++ < 20000){
    const a = rand()*Math.PI*2, d = 9 + Math.sqrt(rand())*(SHORE_START - 11);
    const x = Math.cos(a)*d, z = Math.sin(a)*d, y = groundHeight(x,z);
    if(y < SEA_Y + 1.6 || inBeach(x,z) || inBridgeZone(x,z) || nearCamp(x,z,12.5) || Math.abs(x - PATH_X(z)) < 3) continue;
    if(rand() < gladeMask(x,z) * 0.97) continue;
    if((cell.get(key(x,z)) || 0) >= 2) continue;    // no trunks growing through each other
    if(trunks.some(t => Math.hypot(t.x - x, t.z - z) < 2.6)) continue;
    cell.set(key(x,z), (cell.get(key(x,z)) || 0) + 1);
    // conifers prefer the high ground
    let k = pick(KINDS); if(y > 9 && rand() < 0.55) k = 4;
    const s = KINDS[k].sc * (0.8 + rand()*0.42);
    // a few warm crowns among the greens
    const c = new THREE.Color(), warm = k !== 4 && rand() < 0.09;
    warm ? c.setRGB(1.9, 1.15 + rand()*0.35, 0.45) : c.setRGB(0.92 + rand()*0.38, 1.0 + rand()*0.28, 0.72 + rand()*0.3);
    place(spots[k], x, y - 0.12, z, s, bases[k], c);
    const t = { x, z, y, r: KINDS[k].r * s / KINDS[k].sc, kind: k };
    trunks.push(t); forestTrees.push({ x, z });
    obstacles.push({ x, z, r: t.r, tree: true });
  }
  bases.forEach((b, k) => pools.push(new Pool(scene, spots[k], b.levels, b.shadow)));

  await report('Shrubs');
  const sBases = SHRUBS.map(buildKind), sSpots = SHRUBS.map(() => []);
  let n = 0; tries = 0;
  while(n < SHRUB_COUNT && tries++ < 6000){
    const a = rand()*Math.PI*2, d = 7 + Math.sqrt(rand())*(SHORE_START - 8);
    const x = Math.cos(a)*d, z = Math.sin(a)*d, y = groundHeight(x,z);
    if(y < SEA_Y + 1.1 || inBeach(x,z) || inBridgeZone(x,z) || nearCamp(x,z,8.5) || Math.abs(x - PATH_X(z)) < 2.4) continue;
    if(rand() < gladeMask(x,z) * 0.7) continue;
    const k = pick(SHRUBS), s = SHRUBS[k].sc * (0.7 + rand()*0.75);
    place(sSpots[k], x, y - 0.05, z, s, sBases[k], new THREE.Color().setRGB(0.85 + rand()*0.3, 1.0 + rand()*0.25, 0.65 + rand()*0.25));
    n++;
  }
  const shrubPools = sBases.map((b, k) => new Pool(scene, sSpots[k], b.levels, b.shadow));

  function updateTrees(frustum, cam, focus, Q){
    for(const pl of pools) pl.update(frustum, cam, [Q.near, Q.mid, Q.leafDist], focus, Q.shadowR);
    for(const pl of shrubPools) pl.update(frustum, cam, [Q.near*0.45, Q.mid*0.6, Q.mid*1.7], focus, Q.shadowR*0.8);
  }
  return { forestTrees, trunks, updateTrees };
}
