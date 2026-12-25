import * as THREE from 'three';

// sky dome: gradient, sun or moon, lit clouds, stars. Drawn after the solid scene at the far plane,
// so pixels hidden behind trees cost nothing. Output is display colour (like the fog), not tone mapped.
export async function buildSky(world){
  const { report, scene } = world;
  await report('Sky');
  const skyU = {
    uTop:{value:new THREE.Color()}, uHor:{value:new THREE.Color()}, uSunCol:{value:new THREE.Color()},
    uSunI:{value:1}, uSunDir:{value:new THREE.Vector3(0,1,0)}, uCover:{value:0.3},
    uTime:{value:0}, uFlash:{value:0}, uDay:{value:1}
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(500, 32, 20),
    new THREE.ShaderMaterial({
      uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
      vertexShader: `
        varying vec3 vDir;
        void main(){
          vDir = position;
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: `
        precision highp float;
        uniform vec3 uTop, uHor, uSunCol, uSunDir;
        uniform float uSunI, uCover, uTime, uFlash, uDay;
        varying vec3 vDir;
        float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float n(vec2 p){
          vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1.0,0.0)), f.x), mix(h(i+vec2(0.0,1.0)), h(i+vec2(1.0,1.0)), f.x), f.y);
        }
        const mat2 R = mat2(0.80, 0.60, -0.60, 0.80);
        float fbm(vec2 p){
          float s = 0.0, a = 0.5;
          for(int i=0;i<5;i++){ s += a*n(p); p = R * p * 2.03; a *= 0.5; }
          return s;
        }
        void main(){
          vec3 d = normalize(vDir), sd3 = normalize(uSunDir);
          float up = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(uHor, uTop, pow(up, 0.5));
          float sd = max(dot(d, sd3), 0.0);
          float night = 1.0 - smoothstep(0.0, 0.35, uDay);
          // stars
          if(night > 0.01 && d.y > 0.0){
            vec2 sp = d.xz / (d.y + 0.35) * 90.0; vec2 id = floor(sp);
            float r = h(id); vec2 q = fract(sp) - 0.5;
            float st = step(0.965, r) * smoothstep(0.32, 0.0, length(q + (vec2(h(id+3.1), h(id+7.7)) - 0.5) * 0.4));
            col += st * night * (0.55 + 0.45 * sin(uTime * (1.0 + r * 3.0) + r * 60.0)) * smoothstep(0.0, 0.25, d.y) * 0.9;
          }
          // sun: wide haze, tight glow, disc; at night the same light is a small moon
          float disc = mix(smoothstep(0.99965, 0.99985, sd), smoothstep(0.99930, 0.99950, sd), night);
          col += uSunCol * (pow(sd, 5.0)*0.16 + pow(sd, 60.0)*0.25 + pow(sd, 700.0)*0.6) * uSunI * mix(1.0, 0.7, night);
          float cl = 0.0;
          if(d.y > 0.015){
            vec2 p = d.xz/(d.y+0.16)*1.35 + vec2(uTime*0.012, uTime*0.004);
            float c = fbm(p);
            cl = smoothstep(0.92-uCover, 1.18-uCover*0.9, c + 0.18);
            if(cl > 0.0){
              float c2 = fbm(p + normalize(sd3.xz + 1e-4) * 0.16);          // thickness toward the sun
              float lit = clamp(0.62 + (c - c2) * 2.6, 0.0, 1.0);
              vec3 shade = mix(uHor, uTop, 0.35) * mix(0.86, 0.62, uCover);
              vec3 light = mix(uHor, vec3(1.0), 0.72) * (0.30 + 0.72 * min(uSunI, 1.0));
              vec3 cc = mix(shade, light, lit) + uSunCol * pow(sd, 12.0) * 0.25 * uSunI;
              col = mix(col, cc, cl*0.94*smoothstep(0.015, 0.22, d.y));
            }
          }
          col += disc * mix(vec3(1.0, 0.95, 0.82), vec3(0.75, 0.82, 0.95), night) * (1.0 - cl * 0.9);
          col += uFlash * vec3(0.5, 0.55, 0.7) * (0.3 + cl);
          col = pow(max(col, 0.0), vec3(1.0/2.2));
          col += (h(gl_FragCoord.xy) - 0.5) / 255.0;                        // no banding
          gl_FragColor = vec4(col, 1.0);
        }`
    })
  );
  sky.renderOrder = 5;
  sky.frustumCulled = false;
  scene.add(sky);
  return { sky, skyU };
}
