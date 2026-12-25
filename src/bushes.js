import * as THREE from 'three';
import { Bush } from 'three-buta';
import { CAMP, SEA_Y, SHORE_START } from './config.js';
import { PATH_X, gladeMask, groundHeight, inBeach, inBridgeZone } from './terrain.js';
import { rand } from './noise.js';
import { Pool } from './pool.js';
import { FOLIAGE_NORMAL, patch } from './shared.js';

// Undergrowth from three-buta. A Bush draws every leaf as an instance, which is right for one bush but not for
// two hundred, so each kind is grown once and baked into three single-mesh levels of detail that Pool can repeat.
const KINDS = [
  { preset: 'green',  seed: 7,  w: 4 },
  { preset: 'green',  seed: 21, w: 3, height: 0.8, width: 1.25 },
  { preset: 'bloom',  seed: 12, w: 2, flowers: { count: 150, size: 1.25 } },
  { preset: 'berry',  seed: 5,  w: 2, berries: { count: 110, size: 1.15 } },
  { preset: 'autumn', seed: 33, w: 1 },
  { preset: 'dark',   seed: 18, w: 0.6 },
];
const COUNT = 190;

// the library's leaf outline and bend with 8 triangles instead of 20: the same picture from a metre away
const LEAF = { p: [[0,0,0], [-0.25,0.36,0.065], [0,0.36,-0.03], [0.25,0.36,0.065], [-0.22,0.66,-0.02], [0,0.66,-0.10], [0.22,0.66,-0.02], [0,1,-0.24]],
  uv: [[0.5,0], [0.02,0.36], [0.5,0.36], [0.98,0.36], [0.08,0.66], [0.5,0.66], [0.92,0.66], [0.5,1]], ix: [0,2,1, 0,3,2, 1,2,4, 2,5,4, 2,3,5, 3,6,5, 4,5,7, 5,6,7] };
// flat leaf for the distance: a folded diamond instead of the full 20-triangle leaf
const DIAMOND = { p: [[0,0,0], [-0.25,0.45,0.05], [0.25,0.45,0.05], [0,1,-0.2]], uv: [[0.5,0], [0,0.45], [1,0.45], [0.5,1]], ix: [0,2,1, 1,2,3] };
const M = new THREE.Matrix4(), v = new THREE.Vector3(), n = new THREE.Vector3(), out = new THREE.Vector3(), c = new THREE.Color();

class Baker {
  pos = []; nor = []; col = []; uv = []; flex = []; ix = [];
  vertex(p, nn, r, g, b, u, w, f){ this.pos.push(p.x, p.y, p.z); this.nor.push(nn.x, nn.y, nn.z); this.col.push(r, g, b); this.uv.push(u, w); this.flex.push(f); }

  // branches thicker than `min`; the bark goes to a plain spot of the leaf texture, so one material draws it all
  branches(mesh, min){
    const a = mesh.geometry.attributes, I = mesh.geometry.index.array, map = new Map();
    const add = i => {
      if(!map.has(i)){
        map.set(i, this.pos.length/3);
        this.vertex(v.fromBufferAttribute(a.position, i), n.fromBufferAttribute(a.normal, i), a.color.getX(i)*0.62, a.color.getY(i)*0.62, a.color.getZ(i)*0.62, 0.3, 0.03, 0);
      }
      return map.get(i);
    };
    for(let t = 0; t < I.length; t += 3) if(a.aGrow.getY(I[t]) >= min) this.ix.push(add(I[t]), add(I[t+1]), add(I[t+2]));
  }
  // every `step`-th instance, enlarged so the crown stays full; shape: null = the geometry of the library
  instances(mesh, step, grow, shape, round){
    if(!mesh) return;
    const a = mesh.geometry.attributes, P = a.position, N = a.normal, T = a.uv, C = a.color, I = shape?.ix || mesh.geometry.index.array, count = shape ? shape.p.length : P.count;
    for(let i = 0; i < mesh.count; i += step){
      mesh.getMatrixAt(i, M); mesh.getColorAt(i, c); out.fromBufferAttribute(a.aOut, i);
      const ao = 0.35 + 0.65*a.aX.getX(i), base = this.pos.length/3;
      for(let k = 0; k < count; k++){
        shape ? v.set(...shape.p[k]) : v.fromBufferAttribute(P, k);
        shape ? n.set(0, 0, 1) : n.fromBufferAttribute(N, k);
        const f = v.y; v.multiplyScalar(grow).applyMatrix4(M); n.transformDirection(M);
        if(!round && n.dot(out) < 0) n.negate();
        n.lerp(out, round ? 0.1 : 0.5).normalize();   // the crown is lit as a rounded volume
        this.vertex(v, n, c.r*ao*(C ? C.getX(k) : 1), c.g*ao*(C ? C.getY(k) : 1), c.b*ao*(C ? C.getZ(k) : 1), shape ? shape.uv[k][0] : T ? T.getX(k) : 0.3, shape ? shape.uv[k][1] : T ? T.getY(k) : 0.03, round ? 0 : f);
      }
      for(const j of I) this.ix.push(base + j);
    }
  }
  done(){
    const g = new THREE.BufferGeometry();
    for(const [name, arr, k] of [['position', this.pos, 3], ['normal', this.nor, 3], ['color', this.col, 3], ['uv', this.uv, 2], ['aFlex', this.flex, 1]]) g.setAttribute(name, new THREE.Float32BufferAttribute(arr, k));
    g.setIndex(this.ix);
    return g;
  }
}

function bake({ preset, seed, height = 1, width = 1, flowers, berries }){
  const bush = new Bush({ preset, seed, height, width, flowers, berries, stems: 8, leaves: { density: 4, size: 1.75 }, litter: { count: 0 } });
  const part = name => bush.getObjectByName(name);
  const level = f => { const b = new Baker(); f(b); return b.done(); };
  const near = level(b => { b.branches(part('branches'), 0.0024); b.instances(part('leaves'), 1, 1, LEAF); b.instances(part('flowers'), 1, 1); b.instances(part('berries'), 1, 1, null, true); });
  const mid = level(b => { b.branches(part('branches'), 0.006); b.instances(part('leaves'), 2, 1.4, DIAMOND); b.instances(part('flowers'), 2, 1.35); b.instances(part('berries'), 4, 1.3, null, true); });
  const far = level(b => { b.branches(part('branches'), 0.016); b.instances(part('leaves'), 6, 2.4, DIAMOND); b.instances(part('flowers'), 5, 2); });
  const shade = level(b => { b.branches(part('branches'), 0.012); b.instances(part('leaves'), 4, 1.9, DIAMOND); });
  near.computeBoundingBox();
  const box = near.boundingBox, map = part('leaves').material.map.clone();
  bush.dispose();
  return { near, mid, far, shade, map, height: box.max.y, radius: Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z) };
}

function bushMaterial(map){
  map.anisotropy = 4;
  return patch(new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide }), 'buta', sh => {
    // the wind of three-buta, driven by the weather; every bush gets its own phase from its place
    sh.vertexShader = 'uniform float uTime, uWind; attribute float aFlex; varying float vFlex;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vFlex = aFlex;
      #ifdef USE_INSTANCING
      float bPh = instanceMatrix[3].x*0.9 + instanceMatrix[3].z*0.6;
      #else
      float bPh = 0.0;
      #endif
      float bk = uWind * transformed.y * transformed.y * 0.045 * (0.65 + 0.35*sin(uTime*0.45 + bPh));
      float bf = uWind * aFlex * 0.020;
      transformed += bk * vec3(sin(uTime*1.3 + bPh) + 0.4*sin(uTime*2.9 + position.z*2.4), -0.12*sin(uTime*2.1 + bPh), 0.7*cos(uTime*1.1 + bPh) + 0.3*sin(uTime*2.5 + position.x*2.2));
      transformed += bf * vec3(sin(uTime*5.1 + position.x*31.0), sin(uTime*4.3 + position.z*27.0), sin(uTime*6.2 + position.y*29.0));`);
    sh.fragmentShader = 'uniform vec3 uSunCol, uSunDirV; uniform float uSnow, uWet; varying float vFlex;\n' + sh.fragmentShader
      .replace('#include <normal_fragment_begin>', FOLIAGE_NORMAL)
      .replace('#include <emissivemap_fragment>', `
        float snowK = uSnow * smoothstep(0.1, 0.7, normalize((vec4(normal, 0.0) * viewMatrix).xyz).y);
        diffuseColor.rgb = mix(diffuseColor.rgb * mix(1.0, 0.78, uWet), vec3(0.85, 0.89, 0.95), snowK * 0.75);
        float back = pow(max(dot(-normalize(vViewPosition), uSunDirV), 0.0), 3.0);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.1, 1.15, 0.6) * uSunCol * back * 0.25 * step(0.001, vFlex);`);
  });
}

export async function buildBushes(world){
  const { nearCamp, report, scene, trunks } = world;
  await report('Bushes');
  const bases = [];
  for(const k of KINDS){ bases.push(bake(k)); await new Promise(r => setTimeout(r, 0)); }
  const mat = bushMaterial(bases[0].map);            // the leaf texture is the same for every preset
  const spots = KINDS.map(() => []), total = KINDS.reduce((a, k) => a + k.w, 0);
  const Y = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), s3 = new THREE.Vector3(), p = new THREE.Vector3();
  let placed = 0, tries = 0;
  while(placed < COUNT && tries++ < 6000){
    // the first few ring the camp, one of each kind, so they are seen from the start
    const ring = placed < KINDS.length, a = rand()*Math.PI*2, d = ring ? 9 + rand()*4 : 7 + Math.sqrt(rand())*(SHORE_START - 8);
    const x = Math.cos(a)*d + (ring ? CAMP.x : 0), z = Math.sin(a)*d + (ring ? CAMP.z : 0), y = groundHeight(x, z);
    if(y < SEA_Y + 1.1 || inBeach(x, z) || inBridgeZone(x, z) || nearCamp(x, z, 8.5) || Math.abs(x - PATH_X(z)) < 2.4) continue;
    if((!ring && rand() < gladeMask(x, z)*0.7) || trunks.some(t => Math.hypot(t.x - x, t.z - z) < t.r + 0.5)) continue;
    let k = 0, r = rand()*total; while(k < KINDS.length - 1 && (r -= KINDS[k].w) > 0) k++;
    if(ring) k = placed;
    const s = 0.62 + rand()*0.45, b = bases[k], j = 0.88 + rand()*0.28;
    q.setFromAxisAngle(Y, rand()*Math.PI*2);
    spots[k].push({ m: new THREE.Matrix4().compose(p.set(x, y - 0.04, z), q, s3.setScalar(s)), x, y, z, r: Math.max(b.height*0.5, b.radius)*s*1.1, cy: b.height*0.5*s, c: new THREE.Color(j, j, j) });
    placed++;
  }
  const pools = bases.map((b, k) => new Pool(scene, spots[k], [b.near, b.mid, b.far].map(geo => ({ parts: [{ geo, mat, tint: true }] })), [{ geo: b.shade, mat }]));
  function updateBushes(frustum, cam, focus, Q){
    for(const pl of pools) pl.update(frustum, cam, [Q.near*0.45, Q.mid*0.55, Q.mid*1.8], focus, Q.shadowR*0.8);
  }
  return { updateBushes, bushSpots: spots.map((l, k) => ({ preset: KINDS[k].preset, items: l })) };
}
