import * as THREE from 'three';
import { SEA_Y } from './config.js';
import { U } from './shared.js';

// Small effects: dust and splash particles, water rings, and drifting leaves and pollen around the camera.
const TINT = { grass: [0.36, 0.42, 0.18], dirt: [0.42, 0.33, 0.24], sand: [0.80, 0.70, 0.52], stone: [0.55, 0.55, 0.54], water: [0.85, 0.93, 0.97] };

export async function buildFx(world){
  const { report, scene } = world;
  await report('Effects');
  // ---------- burst particles (CPU, small pool) ----------
  const N = 260, P = new Float32Array(N*3), C = new Float32Array(N*4), Sz = new Float32Array(N), parts = Array.from({ length: N }, () => ({ life: 0 }));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aCol', new THREE.BufferAttribute(C, 4).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(Sz, 1).setUsage(THREE.DynamicDrawUsage));
  const uH = { value: 900 }, uL = { value: 1 };
  const pts = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: { uH, uL }, transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: `attribute vec4 aCol; attribute float aSize; uniform float uH; varying vec4 vC;
      void main(){ vC = aCol; vec4 m = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*m; gl_PointSize = aCol.a > 0.0 ? aSize*uH/max(-m.z, 0.3) : 0.0; }`,
    fragmentShader: `uniform float uL; varying vec4 vC; void main(){ float d = length(gl_PointCoord-0.5)*2.0; float a = (1.0-smoothstep(0.35,1.0,d))*vC.a; if(a<0.01) discard; gl_FragColor = vec4(vC.rgb*uL, a); }`
  }));
  pts.frustumCulled = false; scene.add(pts);
  let head = 0, live = 0;
  function emit(x, y, z, vx, vy, vz, o){ const p = parts[head = (head + 1) % N]; Object.assign(p, { x, y, z, vx, vy, vz, g: 0, drag: 1, grow: 0, size: 0.1, a: 0.5, life: 0.6, max: 0.6, c: [1,1,1], glow: false }, o); p.max = p.life; live = 1; }
  const rnd = k => (Math.random() - 0.5)*2*k;

  // ---------- water rings ----------
  const rings = Array.from({ length: 24 }, () => {
    const m = new THREE.Mesh(ringGeo(), new THREE.MeshBasicMaterial({ color: 0xe6f4ff, transparent: true, opacity: 0, depthWrite: false }));
    m.visible = false; scene.add(m); return { m, t: 9, k: 1 };
  });
  let rh = 0;
  const fx = {
    puff(x, y, z, s, n){ const c = TINT[s] || TINT.dirt; for(let i = 0; i < n; i++) emit(x + rnd(0.15), y + 0.05, z + rnd(0.15), rnd(0.9), 0.3 + Math.random()*0.8, rnd(0.9), { c, a: 0.34, size: 0.10 + Math.random()*0.10, grow: 0.35, life: 0.5 + Math.random()*0.4, drag: 3, g: 0.4 }); },
    // leaves shaken off a bush
    shed(x, y, z, c, n){ for(let i = 0; i < n; i++) emit(x + rnd(0.45), y + rnd(0.4), z + rnd(0.45), rnd(0.9), 0.3 + Math.random()*0.7, rnd(0.9), { c, a: 0.95, size: 0.035 + Math.random()*0.03, life: 0.9 + Math.random()*0.7, g: 1.8, drag: 1.6 }); },
    splash(x, y, z, k){
      const n = 6 + k*22; for(let i = 0; i < n; i++){ const a = Math.random()*6.28, r = 0.5 + Math.random()*1.6*k; emit(x + Math.cos(a)*0.2, y + 0.05, z + Math.sin(a)*0.2, Math.cos(a)*r, 1.2 + Math.random()*3.2*k, Math.sin(a)*r, { c: TINT.water, a: 0.75, size: 0.03 + Math.random()*0.05, life: 0.5 + Math.random()*0.5, g: 9, drag: 0.4 }); }
      fx.ring(x, z, 0.7 + k);
    },
    ring(x, z, k = 1){ const r = rings[rh = (rh + 1) % rings.length]; r.t = 0; r.k = k; r.m.position.set(x, SEA_Y + 0.14, z); r.m.visible = true; },
    sparkle(x, y, z){ for(let i = 0; i < 22; i++) emit(x + rnd(0.2), y, z + rnd(0.2), rnd(0.8), 0.7 + Math.random()*1.5, rnd(0.8), { c: i % 3 ? [1, 0.85, 0.45] : [1, 0.45, 0.35], a: 0.95, size: 0.03 + Math.random()*0.04, life: 0.6 + Math.random()*0.6, g: 1.4, drag: 1.5, glow: true }); },
    update(dt, light, height){
      uH.value = height*0.9; uL.value = 0.25 + 0.75*light;
      if(live){
        live = 0;
        for(let i = 0; i < N; i++){
          const p = parts[i];
          if(p.life <= 0){ C[i*4+3] = 0; continue; }
          p.life -= dt; live = 1;
          const d = Math.exp(-p.drag*dt); p.vx *= d; p.vz *= d; p.vy = p.vy*d - p.g*dt; p.x += p.vx*dt; p.y += p.vy*dt; p.z += p.vz*dt; p.size += p.grow*dt;
          P[i*3] = p.x; P[i*3+1] = p.y; P[i*3+2] = p.z; Sz[i] = p.size;
          C[i*4] = p.c[0]; C[i*4+1] = p.c[1]; C[i*4+2] = p.c[2]; C[i*4+3] = p.a*Math.max(0, p.life/p.max);
        }
        for(const n of ['position','aCol','aSize']) geo.attributes[n].needsUpdate = true;
      }
      pts.visible = !!live;
      for(const r of rings){ if(r.t > 1.3){ r.m.visible = false; continue; } r.t += dt; r.m.scale.setScalar(0.3 + r.t*2.2*r.k); r.m.material.opacity = Math.max(0, 1 - r.t/1.3)*0.45; }
    }
  };

  // ---------- drifting leaves (instanced quads placed by the vertex shader in a box around the camera) ----------
  const L = 130, leaf = new THREE.InstancedBufferGeometry();
  leaf.setAttribute('position', new THREE.Float32BufferAttribute([0,0,-1, 0.55,0,0, 0,0,1, -0.55,0,0], 3)); leaf.setIndex([0,1,2, 0,2,3]);
  leaf.instanceCount = L;
  const seed = new Float32Array(L*4); for(let i = 0; i < seed.length; i++) seed[i] = Math.random();
  leaf.setAttribute('aS', new THREE.InstancedBufferAttribute(seed, 4));
  const leafU = { uTime: U.uTime, uWind: U.uWind, uL, uK: { value: 1 } };
  const leaves = new THREE.Mesh(leaf, new THREE.ShaderMaterial({
    uniforms: leafU, side: THREE.DoubleSide, toneMapped: false,
    vertexShader: `attribute vec4 aS; uniform float uTime, uWind, uK; varying vec3 vC; varying float vD;
      void main(){
        vec3 B = vec3(44.0, 13.0, 44.0);
        float t = uTime*(0.55 + aS.w*0.5);
        vec3 p = vec3(aS.x*B.x + uTime*uWind*0.9 + sin(t*1.3 + aS.y*20.0)*0.9, -t*0.75 + aS.y*B.y, aS.z*B.z + uTime*uWind*0.5 + cos(t*1.1 + aS.x*20.0)*0.9);
        vec3 o = cameraPosition - vec3(B.x, 5.0, B.z)*vec3(0.5, 1.0, 0.5); p = mod(p - o, B) + o;
        float a = t*2.2 + aS.x*30.0, b = t*1.7 + aS.z*30.0;
        vec3 q = position * (0.045 + 0.035*aS.w) * step(aS.w, uK);
        q = vec3(q.x*cos(a) - q.z*sin(a), q.x*sin(a)*0.7 + q.z*sin(b), q.x*sin(a)*0.6 + q.z*cos(a));
        vC = mix(vec3(0.50,0.56,0.16), vec3(0.78,0.42,0.12), aS.y); vD = distance(p, cameraPosition);
        gl_Position = projectionMatrix*viewMatrix*vec4(p + q, 1.0);
      }`,
    fragmentShader: `uniform float uL; varying vec3 vC; varying float vD; void main(){ if(vD > 22.0) discard; gl_FragColor = vec4(vC*uL, 1.0); }`
  }));
  leaves.frustumCulled = false; scene.add(leaves);

  // ---------- pollen in the sunlight ----------
  const M = 220, mo = new THREE.BufferGeometry(); mo.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: M*3 }, () => Math.random()), 3));
  const motes = new THREE.Points(mo, new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uWind: U.uWind, uH, uA: { value: 0.4 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: `uniform float uTime, uWind, uH; varying float vA;
      void main(){ vec3 B = vec3(18.0, 6.0, 18.0); vec3 s = position;
        vec3 p = s*B + vec3(uTime*(0.12 + uWind*0.3) + sin(uTime*0.6 + s.y*40.0)*0.5, sin(uTime*0.4 + s.x*40.0)*0.5, cos(uTime*0.5 + s.z*40.0)*0.5);
        vec3 o = cameraPosition - vec3(9.0, 2.2, 9.0); p = mod(p - o, B) + o;
        vec4 m = viewMatrix*vec4(p,1.0); gl_Position = projectionMatrix*m; float d = -m.z;
        gl_PointSize = 0.022*uH/max(d, 0.5); vA = smoothstep(9.0, 4.0, d)*smoothstep(0.5, 1.5, d)*(0.5 + 0.5*sin(uTime*1.5 + s.x*60.0)); }`,
    fragmentShader: `uniform float uA; varying float vA; void main(){ float d = length(gl_PointCoord-0.5)*2.0; gl_FragColor = vec4(vec3(1.0,0.95,0.75)*(1.0-smoothstep(0.1,1.0,d))*vA*uA, 1.0); }`
  }));
  motes.frustumCulled = false; scene.add(motes);
  fx.ambient = (day, wet, snow) => { motes.visible = day > 0.35 && wet < 0.3 && snow < 0.3; motes.material.uniforms.uA.value = day*0.55; leafU.uK.value = 0.35 + 0.65*Math.min(1, U.uWind.value/1.6); leaves.visible = snow < 0.6; };
  return { fx };
}
let RG; const ringGeo = () => RG ??= new THREE.RingGeometry(0.40, 0.47, 32).rotateX(-Math.PI/2);
