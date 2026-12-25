import * as THREE from 'three';

// Uniforms shared by every nature material (grass, leaves, terrain, rocks, water).
// main.js writes them once per frame; materials only hold references.
export const U = {
  uTime:    { value: 0 },
  uWind:    { value: 0.5 },
  uWet:     { value: 0 },                          // 0..1 rain darkening
  uSnow:    { value: 0 },                          // 0..1 snow cover
  uSunCol:  { value: new THREE.Color(1, 1, 1) },   // colour * intensity
  uSunDirV: { value: new THREE.Vector3(0, 1, 0) }, // sun direction in view space
  uGrassDist: { value: 60 },
  // things that bend the grass: xyz + radius (player, then the nearest moving props)
  uPush:    { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, -999, 0, 0.001)) },
};

// adds the shared uniforms to a material and lets the caller patch its shader
export function patch(mat, key, fn){
  mat.onBeforeCompile = sh => { Object.assign(sh.uniforms, U); fn(sh); };
  mat.customProgramCacheKey = () => key;
  return mat;
}

// keeps alpha-tested foliage from dissolving in the distance (mip levels average the alpha away)
export const MIP_ALPHA = /* glsl */`
  {
    vec2 tx = vMapUv * vec2(textureSize(map, 0));
    float lod = max(0.0, 0.5 * log2(max(dot(dFdx(tx), dFdx(tx)), dot(dFdy(tx), dFdy(tx)))));
    diffuseColor.a *= 1.0 + lod * 0.28;
  }`;

// foliage lights both faces the same way: a back face keeps the front normal
export const FOLIAGE_NORMAL = /* glsl */`
  #include <normal_fragment_begin>
  normal = normalize(vNormal); nonPerturbedNormal = normal;`;
