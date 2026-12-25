import * as THREE from 'three';
import { SEA_Y } from './config.js';
import { GRID, HALF, TERRAIN_SIZE, heights } from './terrain.js';
import { hash } from './noise.js';

// Sea: gentle vertex swell, two scrolling normal layers, colour and foam from the real depth
// (the terrain heights are in a texture), sky reflection and sun glitter. Runs entirely on the GPU.
export const waveY = (x, z, t) => Math.sin(x*0.045 + t*0.9)*0.12 + Math.sin(z*0.06 - t*1.2)*0.10;

function normalTexture(){                          // tileable: a sum of waves with whole-number frequencies
  const N = 256, h = new Float32Array(N*N), waves = [];
  for(let i = 0; i < 34; i++){
    const f = 2 + Math.floor(hash(i, 1)*hash(i, 1)*22), a = hash(i, 2)*Math.PI*2;
    waves.push([Math.round(Math.cos(a)*f), Math.round(Math.sin(a)*f), hash(i, 3)*6.28, 1/(1 + f*0.55)]);
  }
  for(let y = 0; y < N; y++) for(let x = 0; x < N; x++){
    let s = 0;
    for(const [fx, fy, ph, a] of waves){ const w = Math.sin((x*fx + y*fy)/N*Math.PI*2 + ph); s += (1 - Math.abs(w))*a; }
    h[y*N + x] = s;
  }
  const d = new Uint8Array(N*N*4), at = (x,y) => h[((y+N)%N)*N + (x+N)%N];
  for(let y = 0; y < N; y++) for(let x = 0; x < N; x++){
    const dx = (at(x-1,y) - at(x+1,y))*2.2, dy = (at(x,y-1) - at(x,y+1))*2.2, l = Math.hypot(dx, dy, 1), k = (y*N + x)*4;
    d[k] = (dx/l*0.5 + 0.5)*255; d[k+1] = (dy/l*0.5 + 0.5)*255; d[k+2] = (1/l*0.5 + 0.5)*255; d[k+3] = 255;
  }
  const t = new THREE.DataTexture(d, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

export async function buildWater(world){
  const { report, scene, skyU } = world;
  await report('Sea');
  const half = new Uint16Array(GRID*GRID);
  for(let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(heights[i]);
  const hTex = new THREE.DataTexture(half, GRID, GRID, THREE.RedFormat, THREE.HalfFloatType);
  hTex.magFilter = hTex.minFilter = THREE.LinearFilter; hTex.needsUpdate = true;

  const u = { ...skyU, tN: { value: normalTexture() }, tH: { value: hTex }, uFog: { value: new THREE.Color() }, uFogD: { value: 0.006 },
    uAmb: { value: 1 }, uRain: { value: 0 } };
  const geo = new THREE.PlaneGeometry(1000, 1000, 90, 90).rotateX(-Math.PI/2);
  const sea = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, toneMapped: false,
    vertexShader: `
      uniform float uTime; varying vec3 vW;
      void main(){
        vec3 p = position;
        p.y = sin(p.x*0.045 + uTime*0.9)*0.12 + sin(p.z*0.06 - uTime*1.2)*0.10;
        vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      precision highp float;
      uniform sampler2D tN, tH; uniform vec3 uTop, uHor, uSunCol, uSunDir, uFog;
      uniform float uTime, uSunI, uCover, uFogD, uAmb, uFlash, uRain;
      varying vec3 vW;
      void main(){
        vec3 V = cameraPosition - vW; float dist = length(V); V /= dist;
        vec2 p = vW.xz;
        vec2 huv = (p + ${HALF.toFixed(1)}) / ${TERRAIN_SIZE.toFixed(1)};
        huv = (huv * ${(GRID-1).toFixed(1)} + 0.5) / ${GRID.toFixed(1)};
        float ground = (max(abs(p.x), abs(p.y)) > ${(HALF-1).toFixed(1)}) ? -6.0 : texture2D(tH, huv).r;
        float depth = max(vW.y - ground, 0.0);
        vec3 n1 = texture2D(tN, p*0.055 + vec2(uTime*0.012, uTime*0.02)).xyz*2.0-1.0;
        vec3 n2 = texture2D(tN, p*0.17 - vec2(uTime*0.035, uTime*0.013)).xyz*2.0-1.0;
        vec3 n3 = texture2D(tN, p*0.011 + vec2(uTime*0.004)).xyz*2.0-1.0;
        float calm = 1.0 / (1.0 + dist*0.012);
        vec2 s = (n1.xy*0.55 + n2.xy*(0.35 + uRain*0.5) + n3.xy*0.5) * mix(0.35, 0.75, calm) * (0.55 + 0.45*smoothstep(0.0, 1.5, depth));
        vec3 N = normalize(vec3(s.x, 1.0, s.y));
        float light = uAmb * (0.35 + 0.65 * min(uSunI, 1.2));
        vec3 shallow = vec3(0.16, 0.50, 0.47), deep = vec3(0.012, 0.085, 0.13);
        vec3 body = mix(shallow, deep, 1.0 - exp(-depth*0.62)) * light;
        body += vec3(0.03, 0.16, 0.14) * max(n1.x + n2.y, 0.0) * light * 0.5;
        vec3 R = reflect(-V, N); R.y = abs(R.y);
        vec3 refl = mix(uHor, uTop, pow(R.y, 0.5)); refl = mix(refl, uHor*0.85, uCover*0.4);
        float F = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 col = mix(body, refl, clamp(F, 0.0, 0.92));
        vec3 H = normalize(V + normalize(uSunDir));
        col += uSunCol * uSunI * (pow(max(dot(N, H), 0.0), 420.0)*2.4 + pow(max(dot(N, H), 0.0), 60.0)*0.06) * (1.0 - uCover*0.75);
        // foam: a lace edge at the shore plus wave fronts that run up the beach
        float lace = n2.x*0.5 + n1.y*0.5;
        float swash = sin(depth*3.2 + uTime*1.15 + n3.x*5.0);
        float foam = smoothstep(0.42, 0.0, depth + lace*0.35) + smoothstep(0.90, 1.0, swash + lace*0.28)*smoothstep(1.7, 0.15, depth)*0.75;
        foam = clamp(foam, 0.0, 1.0) * smoothstep(0.0, 0.05, depth);
        col = mix(col, vec3(0.93, 0.97, 0.98)*light*0.95, foam*0.82);
        col += uFlash*0.12;
        float a = max(smoothstep(0.0, 0.55, depth)*mix(0.72, 0.97, smoothstep(0.0, 3.0, depth)), foam*0.85);
        a = max(a, F * smoothstep(0.0, 0.2, depth));
        col = pow(max(col, 0.0), vec3(1.0/2.2));
        float f = 1.0 - exp(-uFogD*uFogD*dist*dist);
        gl_FragColor = vec4(mix(col, pow(uFog, vec3(1.0/2.2)), f), mix(a, 1.0, f));
      }`
  }));
  sea.position.y = SEA_Y;
  sea.renderOrder = -1;                            // first of the transparent objects: particles and splashes go on top
  sea.frustumCulled = false;
  scene.add(sea);
  return { sea, waterU: u };
}
