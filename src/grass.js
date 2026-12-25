import * as THREE from 'three';
import { bakedParts, loadModel } from './load.js';
import { CAMP, SEA_Y, SHORE_START } from './config.js';
import { PATH_X, beachMask, dirtMask, groundHeight, groundNormal, inBridgeZone } from './terrain.js';
import { rand, smooth, vnoise } from './noise.js';
import { Pool } from './pool.js';
import { FOLIAGE_NORMAL, MIP_ALPHA, patch } from './shared.js';

// Meadow in the style of the ez-tree demo: big textured tufts, packed so they overlap, standing on
// the same noise mask as the ground texture. The island is split into 14 m tiles; tiles out of view are
// skipped, and far tiles thin out smoothly (each tuft has a rank and shrinks when the density drops).
const TILE = 14, DENSITY = 7.0;                    // tufts per square metre before masks

const WIND = /* glsl */`
  // gusts travel across the meadow; the root stays in place
  float gust = sin(dot(wp, vec2(0.17, 0.10)) - uTime*1.5)*0.5 + sin(dot(wp, vec2(-0.06, 0.21)) - uTime*0.9)*0.5;
  float flut = sin(uTime*4.2 + dot(wp, vec2(2.1, 1.7)))*0.12 + sin(uTime*6.7 + dot(wp, vec2(1.3, -2.9)))*0.06;
  vec3 off = vec3(0.85, 0.0, 0.5) * ((0.20 + 0.30*gust + flut) * uWind) * hh * 0.55;
  for(int i = 0; i < 4; i++){                       // bend away from whoever walks through
    vec3 d3 = iw.xyz - uPush[i].xyz; float l = length(d3.xz);
    float k = (1.0 - smoothstep(0.10, uPush[i].w, l)) * (1.0 - smoothstep(0.7, 1.6, abs(d3.y)));
    off.xz += d3.xz / max(l, 0.05) * k * hh * 0.42; off.y -= k * hh * 0.34;
  }
  off.y -= dot(off.xz, off.xz) * 0.35;
  mat3 gm = mat3(instanceMatrix);
  transformed += (off * gm) / vec3(dot(gm[0], gm[0]), dot(gm[1], gm[1]), dot(gm[2], gm[2]));`;
const HEAD = 'uniform float uTime, uWind, uGrassDist; uniform vec4 uPush[4]; varying float vH;\n';

export function grassDensity(x, z){
  const y = groundHeight(x, z);
  if(y < SEA_Y + 1.0 || inBridgeZone(x, z)) return 0;
  return (1 - smooth(0.18, 0.55, dirtMask(x, z))) * (1 - smooth(0.08, 0.35, beachMask(x, z)));
}

export async function buildGrass(world){
  const { report, scene } = world;
  await report('Grass');
  const [grassG, ...flowerG] = await Promise.all(['grass', 'nature/flower_white', 'nature/flower_blue', 'nature/flower_yellow'].map(f => loadModel(f + '.glb')));
  let src; grassG.scene.traverse(o => { if(o.isMesh) src ??= o; });
  src.material.map.anisotropy = 4;

  const mat = patch(new THREE.MeshLambertMaterial({ map: src.material.map, alphaTest: 0.42, side: THREE.DoubleSide }), 'grass', sh => {
    sh.vertexShader = 'attribute float aRank;\n' + HEAD + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <begin_vertex>', `
        vec3 transformed = position;
        vec4 iw = instanceMatrix[3]; vec2 wp = iw.xz;
        float camD = distance(wp, cameraPosition.xz);
        float keep = mix(1.0, 0.20, smoothstep(uGrassDist*0.22, uGrassDist*0.92, camD));
        float sz = clamp((keep - aRank)*7.0, 0.0, 1.0) * (1.0 - smoothstep(uGrassDist*0.80, uGrassDist, camD));
        sz *= smoothstep(0.35, 1.0, distance(iw.xyz + vec3(0.0, 0.35, 0.0), cameraPosition));
        transformed *= sz;
        transformed.xz *= 1.0 + 0.75*smoothstep(uGrassDist*0.22, uGrassDist*0.8, camD);
        vH = clamp(position.y * 0.5, 0.0, 1.0);
        float hh = vH*vH*sz;` + WIND);
    sh.fragmentShader = 'varying float vH; uniform vec3 uSunCol, uSunDirV; uniform float uWet, uSnow;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + MIP_ALPHA)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(0.34, 1.22, vH) * mix(1.0, 0.72, uWet);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.88, 0.94), uSnow * smoothstep(0.25, 0.9, vH) * 0.85);`)
      .replace('#include <normal_fragment_begin>', FOLIAGE_NORMAL)
      .replace('#include <emissivemap_fragment>', `
        float back = pow(max(dot(-normalize(vViewPosition), uSunDirV), 0.0), 3.0);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 1.1, 0.4) * uSunCol * back * vH * 0.30;`);
  });

  const tiles = [], R = SHORE_START + 6;
  const q = new THREE.Quaternion(), tilt = new THREE.Quaternion(), Y = new THREE.Vector3(0,1,0), n = new THREE.Vector3();
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  const N = Math.round(TILE*TILE*DENSITY);
  let total = 0;
  for(let tx = -R; tx < R; tx += TILE) for(let tz = -R; tz < R; tz += TILE){
    if(Math.hypot(tx + TILE/2, tz + TILE/2) > R + TILE) continue;
    const mats = [], cols = []; let lo = 1e9, hi = -1e9;
    for(let i = 0; i < N; i++){
      const x = tx + rand()*TILE, z = tz + rand()*TILE, r1 = rand(), r2 = rand(), r3 = rand(), r4 = rand();
      const dens = grassDensity(x, z);
      if(r1 > dens) continue;
      const y = groundHeight(x, z);
      // tall in the open meadow, short at the edges of paths and around the camp
      const lush = vnoise(x*0.09 + 31, z*0.09 + 17);
      const camp = smooth(5, 13, Math.hypot(x - CAMP.x, z - CAMP.z)), path = smooth(1.6, 5, Math.abs(x - PATH_X(z)));
      const h = (0.20 + 0.24*lush + 0.12*r2) * (0.45 + 0.55*dens) * (0.5 + 0.5*camp) * (0.62 + 0.38*path);
      const w = 0.36 + 0.16*r3 + h*0.22;
      tilt.setFromUnitVectors(Y, groundNormal(x, z, n));
      q.setFromAxisAngle(Y, r4*Math.PI*2).premultiply(tilt);
      m.compose(p.set(x, y - 0.03, z), q, s.set(w, h, w)).toArray(mats, mats.length);
      const dry = smooth(0.52, 0.8, vnoise(x*0.05 + 60, z*0.05 + 9)), j = 0.86 + rand()*0.3;
      c.setRGB((0.24 + 0.22*dry + 0.07*r2)*j, (0.62 + 0.10*r3)*j, (0.15 + 0.04*r2)*j).toArray(cols, cols.length);
      lo = Math.min(lo, y); hi = Math.max(hi, y);
    }
    const count = mats.length/16;
    if(!count) continue;
    const g = new THREE.BufferGeometry();
    g.index = src.geometry.index;
    for(const a of ['position', 'uv', 'normal']) g.setAttribute(a, src.geometry.attributes[a]);
    g.setAttribute('aRank', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count }, (_, i) => i/count), 1));
    const im = new THREE.InstancedMesh(g, mat, 1);
    im.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(mats), 16);
    im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cols), 3);
    im.count = 0; im.receiveShadow = true; im.matrixAutoUpdate = false;
    im.boundingSphere = new THREE.Sphere(new THREE.Vector3(tx + TILE/2, (lo + hi)/2 + 0.4, tz + TILE/2), Math.hypot(TILE*0.71, (hi - lo)/2 + 1));
    im.raycast = () => {};
    scene.add(im);
    tiles.push({ im, count, x: tx + TILE/2, z: tz + TILE/2 });
    total += count;
  }

  // ---------- flowers: the three ez-tree flowers, growing in drifts ----------
  await report('Flowers');
  const flowerPools = flowerG.map((g, kind) => {
    const parts = bakedParts(g.scene, box => 1 / box.max.y).map(({ geo, src: fs }) => ({ geo, mat:
      patch(new THREE.MeshLambertMaterial({ map: fs.map, color: fs.color, side: THREE.DoubleSide }), 'flower', sh => {
        sh.vertexShader = HEAD + sh.vertexShader.replace('#include <begin_vertex>', `
          vec3 transformed = position; vec4 iw = instanceMatrix[3]; vec2 wp = iw.xz; vH = clamp(position.y, 0.0, 1.0); float hh = vH*vH*0.8;` + WIND);
      }) }));
    const items = [];
    for(let tries = 0; items.length < 210 && tries < 9000; tries++){
      const a = rand()*Math.PI*2, d = 5 + Math.sqrt(rand())*(SHORE_START - 6), x = Math.cos(a)*d, z = Math.sin(a)*d;
      const drift = vnoise(x*0.075 + kind*40, z*0.075 + kind*17);
      if(drift < 0.63 && rand() > 0.03) continue;
      if(grassDensity(x, z) < 0.6) continue;
      const y = groundHeight(x, z), h = 0.42 + rand()*0.30;
      q.setFromAxisAngle(Y, rand()*Math.PI*2);
      items.push({ m: new THREE.Matrix4().compose(p.set(x, y - 0.02, z), q, s.setScalar(h)), x, y, z, r: 0.5, cy: 0.3 });
    }
    return new Pool(scene, items, [{ parts }]);
  });

  function updateGrass(frustum, cam, Q){
    const D = Q.grassDist;
    for(const t of tiles){
      const near = Math.max(0, Math.hypot(t.x - cam.x, t.z - cam.z) - TILE*0.71);
      if(near > D){ t.im.count = 0; t.im.visible = false; continue; }
      const f = THREE.MathUtils.clamp((near - D*0.22) / (D*0.70), 0, 1);
      t.im.visible = true;
      t.im.count = Math.ceil(t.count * Math.min(Q.grass, 1 - 0.8*f*f*(3 - 2*f)));
    }
    for(const fp of flowerPools) fp.update(frustum, cam, [D*0.75], cam, 0);
  }
  return { updateGrass, grassTotal: total };
}
