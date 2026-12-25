import * as THREE from 'three';
import { SEA_Y } from './config.js';
import { groundHeight } from './terrain.js';
import { U } from './shared.js';

// Weather presets, a continuous 24 h clock (sun and moon move, colours blend), and GPU rain and snow.
const WEATHER = {
  clear:  { cover:0.34, fog:0.0052, wind:0.55, snow:0, rain:0 },
  cloudy: { cover:0.60, fog:0.0070, wind:0.95, snow:0, rain:0 },
  rain:   { cover:0.80, fog:0.0110, wind:1.4,  snow:0, rain:55 },
  storm:  { cover:0.95, fog:0.0145, wind:2.6,  snow:0, rain:100 },
  fog:    { cover:0.72, fog:0.0330, wind:0.3,  snow:0, rain:0 },
  snow:   { cover:0.82, fog:0.0120, wind:0.8,  snow:1, rain:0 }
};
// colours by hour; everything between two rows is blended
const HOURS = [
  { h: 0,    top:0x060b1a, hor:0x15213a, sun:0x9fb6ef, sunI:0.34, amb:0.34, fog:0x131d30, day:0 },
  { h: 4.7,  top:0x0b1430, hor:0x2b3355, sun:0x9fb6ef, sunI:0.26, amb:0.36, fog:0x202a44, day:0.03 },
  { h: 6.2,  top:0x4a6ea6, hor:0xf3b184, sun:0xffb070, sunI:0.75, amb:0.70, fog:0xcfa48c, day:0.6 },
  { h: 8.0,  top:0x5b8fcb, hor:0xf0d6b4, sun:0xffdca8, sunI:1.05, amb:0.92, fog:0xd3cbb8, day:0.9 },
  { h: 9.4,  top:0x4380cc, hor:0xc6e0f1, sun:0xffeecb, sunI:1.20, amb:0.98, fog:0xb9d2dc, day:1 },
  { h: 12,   top:0x3d78c4, hor:0xbfdcf0, sun:0xfff2d8, sunI:1.25, amb:1.00, fog:0xb4d0df, day:1 },
  { h: 16.5, top:0x4680c4, hor:0xd3dde2, sun:0xffe6b8, sunI:1.15, amb:0.95, fog:0xc0cfd2, day:1 },
  { h: 18.7, top:0x41568c, hor:0xf39a5c, sun:0xff9a50, sunI:0.95, amb:0.72, fog:0xc58d6c, day:0.62 },
  { h: 20.2, top:0x1a2448, hor:0x8a5a68, sun:0xd08a80, sunI:0.35, amb:0.46, fog:0x4c4258, day:0.2 },
  { h: 21.4, top:0x080e20, hor:0x1a2742, sun:0x9fb6ef, sunI:0.34, amb:0.35, fog:0x172238, day:0 },
  { h: 24,   top:0x060b1a, hor:0x15213a, sun:0x9fb6ef, sunI:0.34, amb:0.34, fog:0x131d30, day:0 },
].map(o => ({ ...o, top: new THREE.Color(o.top), hor: new THREE.Color(o.hor), sun: new THREE.Color(o.sun), fog: new THREE.Color(o.fog) }));
export const TIME_PRESETS = { dawn: 6.3, morning: 9, noon: 12.5, evening: 18.7, night: 23 };

export async function buildWeather(world){
  const { fx, report, scene } = world;
  await report('Rain & snow');
  // each drop is a seed; the vertex shader moves it and wraps it around the camera
  const fall = (n, box, verts, frag, uniforms, lines) => {
    const g = new THREE.BufferGeometry(), k = lines ? 2 : 1, p = new Float32Array(n*k*3), e = new Float32Array(n*k);
    for(let i = 0; i < n; i++){ const s = [Math.random(), Math.random(), Math.random()]; for(let j = 0; j < k; j++){ p.set(s, (i*k + j)*3); e[i*k + j] = j; } }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aEnd', new THREE.BufferAttribute(e, 1));
    const m = new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, toneMapped: false, vertexShader: verts, fragmentShader: frag });
    const o = lines ? new THREE.LineSegments(g, m) : new THREE.Points(g, m);
    o.frustumCulled = false; o.visible = false; scene.add(o); return o;
  };
  const RAIN = 9000, SNOW = 5000, uLight = { value: 1 }, uH = { value: 900 }, uA = { value: 0 };
  const rain = fall(RAIN, 0, `attribute float aEnd; uniform float uTime, uWind; varying float vA;
    void main(){ vec3 B = vec3(44.0, 24.0, 44.0); float sp = 19.0 + position.x*9.0;
      vec3 sl = vec3(uWind*0.055, -1.0, uWind*0.03);
      vec3 p = position*B + sl*uTime*sp; vec3 o = cameraPosition - B*vec3(0.5, 0.4, 0.5); p = mod(p - o, B) + o;
      p -= sl*aEnd*0.62; vA = (1.0 - aEnd*0.8)*smoothstep(23.0, 9.0, distance(p.xz, cameraPosition.xz));
      gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.0); }`,
    `uniform float uLight; varying float vA; void main(){ gl_FragColor = vec4(vec3(0.78,0.86,0.92)*uLight, vA*0.38); }`, { uTime: U.uTime, uWind: U.uWind, uLight }, true);
  const snow = fall(SNOW, 0, `uniform float uTime, uWind, uH; varying float vA;
    void main(){ vec3 B = vec3(46.0, 22.0, 46.0); float t = uTime*(1.1 + position.x*0.7);
      vec3 p = position*B + vec3(uTime*uWind*1.6 + sin(t + position.z*50.0)*0.5, -t*1.25, uTime*uWind*0.8 + cos(t*0.8 + position.x*50.0)*0.5);
      vec3 o = cameraPosition - B*vec3(0.5, 0.4, 0.5); p = mod(p - o, B) + o; vec4 m = viewMatrix*vec4(p, 1.0);
      gl_Position = projectionMatrix*m; gl_PointSize = clamp((0.03 + position.y*0.03)*uH/max(-m.z, 0.4), 1.0, 26.0); vA = smoothstep(23.0, 12.0, -m.z); }`,
    `uniform float uLight, uA; varying float vA; void main(){ float d = length(gl_PointCoord-0.5)*2.0; gl_FragColor = vec4(vec3(0.94,0.96,1.0)*uLight, (1.0-smoothstep(0.3,1.0,d))*vA*uA); }`, { uTime: U.uTime, uWind: U.uWind, uH, uLight, uA }, false);

  const blank = () => ({ top:new THREE.Color(), hor:new THREE.Color(), sun:new THREE.Color(), fog:new THREE.Color(), sunI:1, amb:1, day:1, dir:new THREE.Vector3(0,1,0), cover:0.3, fogD:0.005, wind:0.5, snow:0 });
  const tgt = blank(), cur = blank(), grey = new THREE.Color();
  const sky = { hour: 9 };
  function refresh(){
    const h = ((sky.hour % 24) + 24) % 24, W = WEATHER[world.weatherKey];
    let i = 0; while(i < HOURS.length - 2 && HOURS[i+1].h <= h) i++;
    const a = HOURS[i], b = HOURS[i+1], k = (h - a.h)/(b.h - a.h);
    for(const c of ['top','hor','sun','fog']) tgt[c].copy(a[c]).lerp(b[c], k);
    for(const c of ['sunI','amb','day']) tgt[c] = a[c] + (b[c] - a[c])*k;
    // sun up from 5.4 to 20.2, then the moon takes the light over
    const isSun = h > 5.4 && h < 20.3, r = isSun ? (h - 5.4)/14.9 : ((h - 20.3 + 24) % 24)/9.1, ang = Math.PI*r;
    tgt.dir.set(Math.cos(ang)*0.9, Math.max(0.13, Math.sin(ang)*(isSun ? 0.95 : 0.75)), isSun ? 0.42 : -0.5).normalize();
    tgt.cover = W.cover; tgt.fogD = W.fog; tgt.wind = W.wind; tgt.snow = W.snow;
    // heavy cloud drains the colour out of the sky
    const g = THREE.MathUtils.smoothstep(W.cover, 0.62, 0.95)*0.72;
    for(const c of ['top','hor','fog']){ const l = tgt[c].r*0.3 + tgt[c].g*0.5 + tgt[c].b*0.2; grey.setRGB(l*0.80, l*0.86, l*0.92); tgt[c].lerp(grey, g); }
  }
  function snap(){ refresh(); for(const c of ['top','hor','sun','fog']) cur[c].copy(tgt[c]); cur.dir.copy(tgt.dir); for(const c of ['sunI','amb','day','cover','fogD','wind','snow']) cur[c] = tgt[c]; }
  snap();

  let splash = 0;
  function updateWeather(dt, height){
    if(world.cycle) sky.hour = (sky.hour + dt*24/600) % 24;          // a full day in ten minutes
    refresh();
    const k = 1 - Math.exp(-dt*(world.cycle ? 3 : 1.3));
    for(const c of ['top','hor','sun','fog']) cur[c].lerp(tgt[c], k);
    if(cur.dir.dot(tgt.dir) < 0.2 && cur.sunI > 0.3 && !world.cycle) cur.dir.lerp(tgt.dir, k*1.5).normalize(); else cur.dir.lerp(tgt.dir, k).normalize();
    if(cur.dir.y < 0.1){ cur.dir.y = 0.1; cur.dir.normalize(); }
    for(const c of ['sunI','amb','day','cover','fogD','wind']) cur[c] += (tgt[c] - cur[c])*k;
    cur.snow += (tgt.snow - cur.snow)*(1 - Math.exp(-dt*0.35));       // snow settles and melts slowly
    const wet = world.rainLevel*(1 - tgt.snow);
    U.uWet.value += (Math.min(1, wet*1.6) - U.uWet.value)*(1 - Math.exp(-dt*(wet > 0.05 ? 0.5 : 0.12)));
    U.uSnow.value = cur.snow;
    uLight.value = 0.22 + 0.78*cur.day; uH.value = height;
    const n = Math.floor(RAIN*wet); rain.visible = n > 0; rain.geometry.setDrawRange(0, n*2);
    uA.value = Math.min(1, cur.snow*1.6)*(tgt.snow ? 1 : cur.snow); snow.visible = uA.value > 0.02;
    // rings where the rain hits the sea near the camera
    splash += wet*dt*26;
    const c = world.camera.position;
    while(splash >= 1){ splash--; const a = Math.random()*6.28, d = Math.random()*26, x = c.x + Math.cos(a)*d, z = c.z + Math.sin(a)*d; if(groundHeight(x, z) < SEA_Y - 0.25) fx.ring(x, z, 0.28); }
  }
  return { WEATHER, cur, clock24: sky, updateWeather, snapWeather: snap };
}
