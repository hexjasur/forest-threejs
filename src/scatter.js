import * as THREE from 'three';
import { SEA_Y, SHORE_START } from './config.js';
import { PATH_X, groundHeight, groundNormal, inBeach, inBridgeZone } from './terrain.js';
import { rand } from './noise.js';
import { Pool } from './pool.js';
import { bakedParts, loadModel } from './load.js';
import { patch } from './shared.js';

// Rocks (ez-tree), fallen logs and the red mushrooms you can collect.
const ROCKS = 95, LOGS = 22, MUSHROOMS = 12;

export async function buildScatter(world){
  const { barkTex, nearCamp, report, scene } = world;
  await report('Rocks & logs');
  const Y = new THREE.Vector3(0,1,0), q = new THREE.Quaternion(), tilt = new THREE.Quaternion(), n = new THREE.Vector3(), s3 = new THREE.Vector3(), p = new THREE.Vector3();
  const free = (x, z, camp, path) => groundHeight(x,z) > SEA_Y + 0.5 && !inBridgeZone(x,z) && !nearCamp(x,z,camp) && Math.abs(x - PATH_X(z)) > path;

  // ---------- rocks ----------
  const wetSnow = (m, key) => patch(m, key, sh => {
    sh.vertexShader = 'varying vec3 vNW;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      vNW = mat3(instanceMatrix) * normal;
      #else
      vNW = normal;
      #endif`);
    sh.fragmentShader = 'varying vec3 vNW; uniform float uWet, uSnow;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      diffuseColor.rgb *= mix(1.0, 0.6, uWet);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.90, 0.96), uSnow * smoothstep(0.35, 0.75, normalize(vNW).y));`);
  });
  const models = await Promise.all([1, 2, 3].map(i => loadModel(`nature/rock${i}.glb`)));
  const kinds = models.map(g => bakedParts(g.scene, b => 1 / Math.max(b.max.x - b.min.x, b.max.z - b.min.z)).map(({ geo, src }) => {
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    return { geo, mat: wetSnow(new THREE.MeshLambertMaterial({ map: src.map, normalMap: src.normalMap, color: 0xffffff }), 'rock') };
  }));
  const items = kinds.map(() => []), rocks = [];
  let count = 0;
  for(let t = 0; count < ROCKS && t < 5000; t++){
    const a = rand()*Math.PI*2, d = 6 + Math.sqrt(rand())*(SHORE_START + 4), x = Math.cos(a)*d, z = Math.sin(a)*d;
    if(!free(x, z, 9.5, 3.2)) continue;
    const big = rand() < 0.16, s = big ? 2.6 + rand()*2.4 : 0.6 + rand()*1.3;
    if(rocks.some(r => Math.hypot(r.x - x, r.z - z) < (r.s + s)*0.55)) continue;
    const k = Math.floor(rand()*3), geo = kinds[k][0].geo, y = groundHeight(x, z);
    tilt.setFromUnitVectors(Y, groundNormal(x, z, n));
    q.setFromAxisAngle(Y, rand()*Math.PI*2).premultiply(tilt);
    const sc = s3.set(s*(0.85 + rand()*0.3), s*(0.75 + rand()*0.4), s*(0.85 + rand()*0.3)).clone();
    const py = y - geo.boundingBox.min.y*sc.y*0.62;     // a good part of the rock is underground
    items[k].push({ m: new THREE.Matrix4().compose(p.set(x, py, z), q, sc), x, y: py, z, r: s*0.75, cy: 0 });
    rocks.push({ x, y: py, z, s, q: q.clone(), geo, sc });
    count++;
  }
  const pools = kinds.map((parts, k) => new Pool(scene, items[k], [{ parts }], parts));

  // ---------- fallen logs ----------
  const logR = 0.26, logL = 3.4;
  const logGeo = new THREE.CylinderGeometry(logR*0.88, logR, logL, 12, 4); logGeo.rotateZ(Math.PI/2);
  const endMat = new THREE.MeshLambertMaterial({ color: 0xb08d5e }), logMat = wetSnow(new THREE.MeshLambertMaterial({ map: barkTex, color: 0xd8cbb8 }), 'log');
  const logs = [];
  for(let t = 0; logs.length < LOGS && t < 3000; t++){
    const a = rand()*Math.PI*2, d = 10 + Math.sqrt(rand())*(SHORE_START - 14), x = Math.cos(a)*d, z = Math.sin(a)*d;
    if(!free(x, z, 11, 3.6) || inBeach(x,z)) continue;
    const ang = rand()*Math.PI*2, dx = Math.cos(ang), dz = -Math.sin(ang), h1 = groundHeight(x + dx*1.5, z + dz*1.5), h0 = groundHeight(x - dx*1.5, z - dz*1.5);
    if(Math.abs(h1 - h0) > 1.2) continue;
    const m = new THREE.Mesh(logGeo, [logMat, endMat, endMat]);
    m.position.set(x, Math.max((h0 + h1)/2, groundHeight(x,z)) + logR*0.72, z);
    m.quaternion.setFromAxisAngle(Y, ang).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1), Math.atan2(h1 - h0, 3)));
    m.castShadow = m.receiveShadow = true; m.updateMatrix(); m.matrixAutoUpdate = false;
    scene.add(m);
    logs.push({ x, z, pos: m.position.clone(), q: m.quaternion.clone(), r: logR, len: logL });
  }

  // ---------- mushrooms ----------
  const capGeo = new THREE.SphereGeometry(0.13, 18, 8, 0, Math.PI*2, 0, Math.PI*0.52); capGeo.scale(1, 0.8, 1); capGeo.translate(0, 0.15, 0);
  const underGeo = new THREE.CircleGeometry(0.128, 18).rotateX(Math.PI/2).translate(0, 0.147, 0);
  const stemGeo = new THREE.CylinderGeometry(0.030, 0.048, 0.17, 10).translate(0, 0.075, 0);
  const dots = document.createElement('canvas'); dots.width = 256; dots.height = 64;
  { const g = dots.getContext('2d'); g.fillStyle = '#c4201a'; g.fillRect(0,0,256,64); g.fillStyle = '#fff4e2';
    for(let i = 0; i < 30; i++){ g.beginPath(); g.ellipse(rand()*256, 6 + rand()*52, 4 + rand()*5, 2 + rand()*3, 0, 0, 7); g.fill(); } }
  const dotT = new THREE.CanvasTexture(dots); dotT.colorSpace = THREE.SRGBColorSpace;
  const capM = new THREE.MeshLambertMaterial({ map: dotT, emissive: 0x3a0502 }), stemM = new THREE.MeshLambertMaterial({ color: 0xf1e6cf, side: THREE.DoubleSide });
  const mushrooms = [];
  const spots = world.trunks.filter(t => Math.hypot(t.x, t.z) < 92);
  for(let t = 0; mushrooms.length < MUSHROOMS && t < 4000; t++){
    const tr = spots[Math.floor(rand()*spots.length)], a = rand()*Math.PI*2, d = tr.r + 0.5 + rand()*0.8, x = tr.x + Math.cos(a)*d, z = tr.z + Math.sin(a)*d;
    if(!free(x, z, 8, 1) || rocks.some(r => Math.hypot(r.x - x, r.z - z) < r.s*0.8) || mushrooms.some(o => Math.hypot(o.x - x, o.z - z) < 17)) continue;
    const g = new THREE.Group();
    for(const [ox, oz, k] of [[0, 0, 1.7], [0.24, 0.10, 1.15], [-0.13, 0.22, 0.85]]){
      const one = new THREE.Group(); one.add(new THREE.Mesh(capGeo, capM), new THREE.Mesh(underGeo, stemM), new THREE.Mesh(stemGeo, stemM));
      one.position.set(ox, groundHeight(x + ox, z + oz) - groundHeight(x, z), oz); one.scale.setScalar(k); one.rotation.set((rand()-0.5)*0.3, rand()*6, (rand()-0.5)*0.3);
      g.add(one);
    }
    g.traverse(o => { if(o.isMesh) o.castShadow = true; });
    g.position.set(x, groundHeight(x, z), z);
    scene.add(g);
    mushrooms.push({ g, x, z, taken: false });
  }

  function updateScatter(frustum, cam, focus, Q){
    for(const pl of pools) pl.update(frustum, cam, [Q.leafDist], focus, Q.shadowR);
    for(const m of mushrooms) m.g.visible = !m.taken && Math.hypot(m.x - cam.x, m.z - cam.z) < 60;
  }
  return { logs, mushrooms, rocks, updateScatter };
}
