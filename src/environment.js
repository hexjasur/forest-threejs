import * as CFG from './config.js';
const { CAMP, SEA_Y } = CFG;
import { PATH_X, TERRAIN_SEG, TERRAIN_SIZE, beachMask, getHeight } from './terrain.js';
import * as THREE from 'three';
import { fbm, smooth, vnoise } from './noise.js';

// environment: built from main.js in order; state comes in on `world`, exports go back on it
export async function buildEnvironment(world){
  const { groundTex, report, scene, waterTex } = world;
  await report('Terrain');
  // ================= terrain (with path) =================
  const terrainGeo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, TERRAIN_SEG, TERRAIN_SEG);
  terrainGeo.rotateX(-Math.PI/2);
  {
    const pos = terrainGeo.attributes.position;
    const colors = new Float32Array(pos.count*3);
    const beachK = new Float32Array(pos.count);
    const cLow = new THREE.Color(0x4e6d33), cMid = new THREE.Color(0x6c8c42), cHigh = new THREE.Color(0x7f7a52);
    const cSand = new THREE.Color(0xfbf3df), cPath = new THREE.Color(0x8a7350), tmp = new THREE.Color();
    for(let i=0;i<pos.count;i++){
      const x = pos.getX(i), z = pos.getZ(i);
      const h = getHeight(x,z);
      pos.setY(i, h);
      const n = fbm(x*0.05+100, z*0.05+100);
      tmp.copy(cLow).lerp(cMid, THREE.MathUtils.clamp(n*1.5,0,1))
         .lerp(cHigh, THREE.MathUtils.clamp((h-6)/18,0,1)*0.5);
      const pd = Math.abs(x - PATH_X(z));
      tmp.lerp(cPath, (1 - smooth(1.4, 2.8, pd)) * 0.75);
      const bk = beachMask(x,z);
      beachK[i] = bk;
      tmp.lerp(cSand, bk);
      const j = (vnoise(x*0.9, z*0.9) - 0.5) * 0.08;
      colors[i*3]=tmp.r+j; colors[i*3+1]=tmp.g+j; colors[i*3+2]=tmp.b+j*0.5;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors,3));
    terrainGeo.setAttribute('beamK', new THREE.BufferAttribute(beachK,1));
    terrainGeo.computeVertexNormals();
  }
  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors:true, map:groundTex, roughness:0.95, metalness:0 });
  // on the beach the sand colour replaces the grass texture (otherwise the green texture tints the sand)
  terrainMat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute float beamK;\nvarying float vBeach;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBeach = beamK;');
    sh.fragmentShader = 'varying float vBeach;\n' +
      sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vColor.rgb * 1.35, vBeach);');
  };
  scene.add(new THREE.Mesh(terrainGeo, terrainMat));

  await report('Sea');
  // ================= sea =================
  const seaGeo = new THREE.PlaneGeometry(1400, 1400, 120, 120);
  seaGeo.rotateX(-Math.PI/2);
  const seaBase = Float32Array.from(seaGeo.attributes.position.array);
  const seaMat = new THREE.MeshStandardMaterial({
    color: 0x2a6a74, roughness: 0.08, metalness: 0.1,
    bumpMap: waterTex, bumpScale: 1.2, transparent: true, opacity: 0.94
  });
  const sea = new THREE.Mesh(seaGeo, seaMat);
  sea.position.y = SEA_Y;
  scene.add(sea);

  await report('Wind');
  // ================= wind (vertex shader) =================
  const windUniform = { value: 0 };
  const windAmt = { value: 0.5 };
  function addWind(mat){
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windUniform;
      shader.uniforms.uWindAmt = windAmt;
      shader.vertexShader = 'uniform float uTime;\nuniform float uWindAmt;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
        `#include <begin_vertex>
         float wH = max(position.y, 0.0);
         float wPh = 0.0;
         #ifdef USE_INSTANCING
         wPh = instanceMatrix[3][0]*0.35 + instanceMatrix[3][2]*0.27;
         #endif
         float wS = sin(uTime*1.4 + wPh) + 0.5*sin(uTime*3.1 + wPh*2.1);
         transformed.x += wS * 0.03 * wH * uWindAmt;
         transformed.z += wS * 0.012 * wH * uWindAmt;`);
    };
    return mat;
  }

  await report('Collision');
  // ================= obstacles (for collision) =================
  const obstacles = [];   // {x,z,r}
  function nearCamp(x,z,r){ return Math.hypot(x-CAMP.x, z-CAMP.z) < r; }

  return { addWind, nearCamp, obstacles, seaBase, seaGeo, windAmt, windUniform };
}
