import * as THREE from 'three';

// seeded random + value noise + smoothstep (deterministic, so the same world every visit)
let seed = 7;
export function rand(){ seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
export function hash(x,y){ const h = Math.sin(x*127.1 + y*311.7) * 43758.5453; return h - Math.floor(h); }
export function vnoise(x,y){
  const xi=Math.floor(x), yi=Math.floor(y), xf=x-xi, yf=y-yi;
  const u=xf*xf*(3-2*xf), v=yf*yf*(3-2*yf);
  const a=hash(xi,yi), b=hash(xi+1,yi), c=hash(xi,yi+1), d=hash(xi+1,yi+1);
  return a + (b-a)*u + (c-a)*v + (a-b-c+d)*u*v;
}
export function fbm(x,y){
  let s=0, a=0.5, f=1;
  for(let i=0;i<5;i++){ s += a*vnoise(x*f,y*f); f*=2; a*=0.5; }
  return s;
}
export const smooth = (a,b,x) => { const t = THREE.MathUtils.clamp((x-a)/(b-a),0,1); return t*t*(3-2*t); };
export const L = (a,b,k) => a + (b-a)*k;
