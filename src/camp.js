import * as CFG from './config.js';
const { CAMP, TENT } = CFG;
import * as THREE from 'three';
import { V, limb, mergeStatic } from './geom.js';
import { buildPeople } from './people.js';
import { groundHeight as getHeight } from './terrain.js';
import { rand } from './noise.js';

// camp: built from main.js in order; state comes in on `world`, exports go back on it
export async function buildCamp(world){
  const { camera, glowTex, makeTex, obstacles, report, scene, trunkMat } = world;
  await report('Campsite & people');
  // ================= campsite: fire, tent, people =================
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
  // flame: one upright card that turns to the camera, shaped by rising noise in the shader
  const flameU = { uTime: { value: 0 }, uOn: { value: 1 } };
  const flame = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 2.3).translate(0, 1.05, 0), new THREE.ShaderMaterial({
    uniforms: flameU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv;
      vec3 c = (modelMatrix * vec4(0.0,0.0,0.0,1.0)).xyz; vec3 f = cameraPosition - c; f.y = 0.0; f = normalize(f);
      vec3 w = c + vec3(f.z,0.0,-f.x) * position.x + vec3(0.0,position.y,0.0) + f * 0.25;
      gl_Position = projectionMatrix * viewMatrix * vec4(w,1.0); }`,
    fragmentShader: `uniform float uTime, uOn; varying vec2 vUv;
      float h(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ return n(p)*0.55+n(p*2.1+3.0)*0.3+n(p*4.3+7.0)*0.15; }
      void main(){
        vec2 p = vec2(vUv.x*2.0-1.0, vUv.y); float y = p.y;
        p.x += (fbm(vec2(p.x*1.6, y*2.0 - uTime*1.7)) - 0.5) * y * 1.3;
        float w = mix(0.62, 0.06, pow(y, 0.75)) * (0.8 + 0.4*n(vec2(uTime*2.3, 1.0)));
        float body = 1.0 - smoothstep(w*0.25, w, abs(p.x));
        float t = fbm(vec2(p.x*3.2, y*2.6 - uTime*2.6));
        float f = clamp(body*1.5 - y*1.15 + (t-0.5)*1.5*(0.35+y), 0.0, 1.0) * smoothstep(0.0, 0.07, y);
        vec3 c = mix(vec3(0.85,0.13,0.01), vec3(1.0,0.52,0.08), smoothstep(0.1,0.55,f)); c = mix(c, vec3(1.0,0.90,0.55), smoothstep(0.55,1.0,f));
        gl_FragColor = vec4(c * f * 1.25 * uOn, 1.0);
      }`
  }));
  flame.frustumCulled = false; flame.renderOrder = 2;
  fireGroup.add(flame);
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
  obstacles.push({ x: TENT2.x, z: TENT2.z, r: 1.9, h: 2.6 });

  // campsite people and benches live in people.js
  const { people, seats } = await buildPeople({ scene, obstacles, getHeight, logMat });

  const campLight = world.campLight;
  let on = 1;
  function updateCamp(dt, t, day, fireOn, player){
    on += ((fireOn ? 1 : 0) - on) * Math.min(1, dt*2.5);
    const flick = 0.85 + 0.15*Math.sin(t*17) + 0.1*Math.sin(t*31.3) + 0.08*Math.sin(t*7.1);
    campLight.intensity = 26 * flick * (0.35 + (1 - day)*1.0) * on;
    campLight.position.x = CAMP.x + Math.sin(t*13)*0.05; campLight.position.z = CAMP.z + Math.cos(t*11)*0.05;
    glow.material.opacity = (0.28 + 0.42*(1 - day)) * flick * on;
    flameU.uTime.value = t; flameU.uOn.value = on; flame.visible = on > 0.02;
    embers.visible = on > 0.3;
    for(let i = 0; i < EMBERS; i++){
      const e = emberData[i];
      e.y += dt * e.s * 0.9;
      if(e.y > 4){ e.y = 0; e.x = (Math.random()-0.5)*0.4; e.z = (Math.random()-0.5)*0.4; }
      emberPos[i*3] = e.x + Math.sin(t*2 + i)*0.1*(1 + e.y); emberPos[i*3+1] = e.y; emberPos[i*3+2] = e.z + Math.cos(t*1.7 + i)*0.08*e.y;
    }
    emberGeo.attributes.position.needsUpdate = true;
    // people glance at the player: each one reacts after a random delay, at their own speed
    for(const p of people){
      p.group.visible = Math.hypot(camera.position.x - p.group.position.x, camera.position.z - p.group.position.z) < 70;
      const wx = p.group.position.x, wz = p.group.position.z, near = Math.hypot(player.x - wx, player.z - wz) < 9;
      if(near && !p.near) p.wait = 0.4 + Math.random()*2.2;
      if(near) p.wait -= dt;
      p.near = near;
      p.lookK += (((near && p.wait <= 0) ? 1 : 0) - p.lookK) * Math.min(1, dt * p.speed);
      let local = Math.atan2(player.x - wx, player.z - wz) - p.yaw;
      local = Math.atan2(Math.sin(local), Math.cos(local));
      p.head.rotation.y = THREE.MathUtils.clamp(local, -1.25, 1.25) * p.lookK + Math.sin(t*0.4 + p.speed*9)*0.12*(1 - p.lookK);
      p.head.rotation.x = -0.1 * p.lookK + Math.sin(t*0.9 + p.speed*20)*0.03;
    }
  }

  return { TENT2, people, seats, updateCamp };
}
