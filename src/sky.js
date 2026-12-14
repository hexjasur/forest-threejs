import * as THREE from 'three';

// sky: built from main.js in order; state comes in on `world`, exports go back on it
export async function buildSky(world){
  const { report, scene } = world;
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

  return { sky, skyU };
}
