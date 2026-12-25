import * as THREE from 'three';
import { CAMP, FLOOR } from './config.js';
import { CELL, GRID, HALF, TERRAIN_SEG, beachMask, dirtMask, heights } from './terrain.js';
import { fbm, vnoise } from './noise.js';
import { U, patch } from './shared.js';

const BASE = import.meta.env.BASE_URL;

// terrain: ez-tree ground look (grass and earth textures blended by a noise mask) + sand, rain and snow
export async function buildEnvironment(world){
  const { renderer, report, scene } = world;
  await report('Terrain');
  const loader = new THREE.TextureLoader();
  const [grassT, dirtT, dirtN] = await Promise.all(['grass.jpg', 'dirt_color.jpg', 'dirt_normal.jpg'].map(f => loader.loadAsync(BASE + 'textures/' + f)));
  for(const t of [grassT, dirtT, dirtN]){ t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); }
  grassT.colorSpace = dirtT.colorSpace = THREE.SRGBColorSpace;

  // normals and masks once for the whole grid, so the tiles below share seamless edges
  const nor = new Float32Array(GRID*GRID*3), mask = new Float32Array(GRID*GRID*3), v = new THREE.Vector3();
  const at = (ix,iz) => heights[Math.min(GRID-1, Math.max(0, iz))*GRID + Math.min(GRID-1, Math.max(0, ix))];
  for(let iz = 0; iz < GRID; iz++) for(let ix = 0; ix < GRID; ix++){
    const k = (iz*GRID + ix)*3, x = ix*CELL - HALF, z = iz*CELL - HALF;
    v.set(at(ix-1,iz) - at(ix+1,iz), 2*CELL, at(ix,iz-1) - at(ix,iz+1)).normalize().toArray(nor, k);
    if(heights[iz*GRID + ix] <= FLOOR + 0.01){ mask[k+1] = 1; continue; }
    mask[k] = dirtMask(x, z);
    mask[k+1] = beachMask(x, z);
    mask[k+2] = fbm(x*0.03 + 100, z*0.03 + 100) + (vnoise(x*0.4, z*0.4) - 0.5)*0.15;
  }

  const mat = patch(new THREE.MeshLambertMaterial({ color: 0xffffff }), 'terrain', sh => {
    Object.assign(sh.uniforms, { tGrass: { value: grassT }, tDirt: { value: dirtT }, tDirtN: { value: dirtN } });
    sh.vertexShader = 'attribute vec3 aMask; varying vec3 vMask; varying vec3 vWP; varying float vUp;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vMask = aMask; vWP = position; vUp = normal.y;');
    sh.fragmentShader = `uniform sampler2D tGrass, tDirt, tDirtN; uniform float uWet, uSnow;
      varying vec3 vMask; varying vec3 vWP; varying float vUp; float gDirt;\n` + sh.fragmentShader
      .replace('#include <map_fragment>', `
        vec2 gp = vWP.xz;
        // two scales of the same texture hide the tiling
        vec3 g1 = texture2D(tGrass, gp / 6.0).rgb, g2 = texture2D(tGrass, gp.yx / 27.0 + 0.37).rgb;
        vec3 grass = g1 * (0.55 + g2 * 2.6);
        grass *= mix(vec3(0.95, 1.18, 0.62), vec3(1.42, 1.48, 0.72), clamp(vMask.z * 1.5 - 0.2, 0.0, 1.0));
        vec3 dirt = texture2D(tDirt, gp / 4.5).rgb * 1.55;
        // the texture height decides the edge: grass creeps into the earth instead of a soft blur
        float edge = dot(g1, vec3(0.5)) * 1.5 - 0.18;
        gDirt = smoothstep(0.32, 0.68, vMask.x + edge - 0.12);
        vec3 c = mix(grass, dirt, gDirt);
        float dl = dot(texture2D(tDirt, gp / 2.3).rgb, vec3(0.45));
        vec3 sand = vec3(0.80, 0.69, 0.49) * (0.82 + dl);
        sand *= mix(0.55, 1.0, smoothstep(-1.05, -0.35, vWP.y + dl * 0.3));      // wet line at the water
        c = mix(c, sand, smoothstep(0.25, 0.7, vMask.y + edge * 0.35));
        c *= mix(1.0, 0.62, uWet);
        float sn = uSnow * smoothstep(0.55, 0.85, vUp + edge * 0.25) * smoothstep(-0.9, 0.2, vWP.y);
        c = mix(c, vec3(0.86, 0.90, 0.96), sn * 0.92);
        diffuseColor.rgb *= c;`)
      .replace('#include <normal_fragment_maps>', `
        #ifdef DETAIL
        { vec3 tn = texture2D(tDirtN, vWP.xz / 4.5).xyz * 2.0 - 1.0;
          float k = 0.55 * max(gDirt, 0.35) * (1.0 - uSnow * 0.8);
          normal = normalize(normal + (viewMatrix * vec4(tn.x * k, 0.0, -tn.y * k, 0.0)).xyz); }
        #endif`);
  });
  mat.defines = { DETAIL: 1 };

  // 100 tiles; the ones that are only deep seabed are never drawn
  const T = 26, tiles = TERRAIN_SEG / T, ground = new THREE.Group();
  const idx = [];
  for(let z = 0; z < T; z++) for(let x = 0; x < T; x++){ const a = z*(T+1) + x, b = a + T + 1; idx.push(a, b, a+1, b, b+1, a+1); }
  const index = new THREE.Uint16BufferAttribute(idx, 1);
  for(let tz = 0; tz < tiles; tz++) for(let tx = 0; tx < tiles; tx++){
    const n = (T+1)*(T+1), p = new Float32Array(n*3), nn = new Float32Array(n*3), mm = new Float32Array(n*3);
    let top = -1e9, i = 0;
    for(let z = 0; z <= T; z++) for(let x = 0; x <= T; x++, i++){
      const ix = tx*T + x, iz = tz*T + z, k = iz*GRID + ix;
      p[i*3] = ix*CELL - HALF; p[i*3+1] = heights[k]; p[i*3+2] = iz*CELL - HALF;
      for(let c = 0; c < 3; c++){ nn[i*3+c] = nor[k*3+c]; mm[i*3+c] = mask[k*3+c]; }
      top = Math.max(top, heights[k]);
    }
    if(top < FLOOR + 0.6) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
    g.setAttribute('aMask', new THREE.BufferAttribute(mm, 3));
    g.setIndex(index);
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    ground.add(m);
  }
  ground.matrixAutoUpdate = false;
  scene.add(ground);

  const obstacles = [];                             // {x,z,r,top?} solid cylinders, turned into colliders in physics.js
  const nearCamp = (x,z,r) => Math.hypot(x-CAMP.x, z-CAMP.z) < r;
  const setDetail = on => { const want = on ? { DETAIL: 1 } : {}; if(!!mat.defines.DETAIL !== !!on){ mat.defines = want; mat.needsUpdate = true; } };
  return { obstacles, nearCamp, setDetail, sharedU: U };
}
