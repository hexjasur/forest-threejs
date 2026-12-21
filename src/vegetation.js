import * as CFG from './config.js';
const { FLOWER_COUNT, FOAM_COUNT, GRASS_COUNT, GRASS_SCALE, LOG_COUNT, ROCK_COUNT, SEA_Y, SHORE_START } = CFG;
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PATH_X, getHeight, inBeach, inBridgeZone } from './terrain.js';
import * as THREE from 'three';
import { Tree } from '@dgreenheck/ez-tree';
import { Y } from './geom.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { rand, vnoise } from './noise.js';

// vegetation: built from main.js in order; state comes in on `world`, exports go back on it
export async function buildVegetation(world){
  const { addWind, barkTex, nearCamp, obstacles, report, ry, scene } = world;
  await report('Trees');
  // ================= trees (ez-tree, procedural, with built-in wind) =================
  const ONE = new THREE.Vector3(1, 1, 1);
  const trunkMat = new THREE.MeshStandardMaterial({ map: barkTex, bumpMap: barkTex, bumpScale: 2.5, roughness: 0.95 });

  // tree kinds: one generated base tree each; forest trees are cheap clones that share geometry + material
  const TREE_KINDS = [
    { preset: 'Oak Medium',   seed: 101, r: 0.45, w: 3, sc: 0.42 },
    { preset: 'Oak Large',    seed: 202, r: 0.5,  w: 1, sc: 0.38 },
    { preset: 'Ash Medium',   seed: 303, r: 0.4,  w: 2, sc: 0.42 },
    { preset: 'Aspen Medium', seed: 404, r: 0.3,  w: 2, sc: 0.42 },
    { preset: 'Pine Medium',  seed: 505, r: 0.35, w: 2, sc: 0.42 },
    { preset: 'Bush 1',       seed: 606, r: 0.2,  w: 1, sc: 0.8  }
  ];
  const kindBases = TREE_KINDS.map(k => {
    const t = new Tree();
    t.loadPreset(k.preset);
    t.options.seed = k.seed;
    t.generate();
    return t;
  });
  const WEIGHT_SUM = TREE_KINDS.reduce((a, k) => a + k.w, 0);
  function pickKind(){
    let r = rand() * WEIGHT_SUM;
    for(let i = 0; i < TREE_KINDS.length; i++){
      r -= TREE_KINDS[i].w;
      if(r <= 0) return i;
    }
    return 0;
  }

  const forestTrees = [];   // {x, z} for minimap
  const TREE_TOTAL = 200;
  const treeSpots = TREE_KINDS.map(() => []);   // per kind: placements, turned into InstancedMeshes below
  while(forestTrees.length < TREE_TOTAL){
    const a = rand()*Math.PI*2, d = 8 + Math.sqrt(rand())*(SHORE_START - 12);
    const x = Math.cos(a)*d, z = Math.sin(a)*d;
    const y = getHeight(x,z);
    if(y < SEA_Y + 1.5 || (inBeach(x,z) || inBridgeZone(x,z))) continue;
    if(nearCamp(x,z,13)) continue;
    if(Math.abs(x - PATH_X(z)) < 3) continue;
    const k = pickKind();
    const s = TREE_KINDS[k].sc * (0.85 + rand()*0.3);
    const r = TREE_KINDS[k].r * s;
    treeSpots[k].push({ x, y, z, ry: rand()*Math.PI*2, s });
    forestTrees.push({ x, z });
    obstacles.push({ x, z, r });
  }

  // trunks and branches: one InstancedMesh per tree kind (few draw calls).
  // leaves stay as one mesh per tree: instancing the leaf material crashed the headless GPU test
  {
    const T = new THREE.Matrix4(), R = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), M = new THREE.Matrix4();
    kindBases.forEach((base, k) => {
      const spots = treeSpots[k];
      if(!spots.length) return;
      const part = base.branchesMesh;
      part.updateMatrix();
      const im = new THREE.InstancedMesh(part.geometry, part.material, spots.length);
      spots.forEach((t, i) => {
        P.set(t.x, t.y, t.z); R.setFromAxisAngle(Y, t.ry); S.setScalar(t.s);
        T.compose(P, R, S);
        im.setMatrixAt(i, M.multiplyMatrices(T, part.matrix));
      });
      im.instanceMatrix.needsUpdate = true;
      im.frustumCulled = false;
      scene.add(im);
      const leaves = base.leavesMesh;
      leaves.updateMatrix();
      for(const t of spots){
        const m = new THREE.Mesh(leaves.geometry, leaves.material);
        m.position.set(t.x, t.y, t.z); m.rotation.y = t.ry; m.scale.setScalar(t.s);
        scene.add(m);
      }
    });
  }

  await report('Rocks & logs');
  // ================= rocks & fallen logs =================
  {
    // merged vertices give smooth, seamless normals; the displacement depends only on position, so shared vertices agree
    const rockGeo = mergeVertices(new THREE.IcosahedronGeometry(1, 3).deleteAttribute('normal').deleteAttribute('uv'));
    const p = rockGeo.attributes.position, vtx = new THREE.Vector3();
    for(let i=0;i<p.count;i++){
      vtx.fromBufferAttribute(p,i);
      const k = 0.78 + 0.28*vnoise(vtx.x*2.0, vtx.z*2.0) + 0.1*vnoise(vtx.x*6.5+3, vtx.y*6.5+1);
      p.setXYZ(i, vtx.x*k, vtx.y*k*0.72, vtx.z*k);
    }
    rockGeo.computeVertexNormals();
    const rockMat = new THREE.MeshStandardMaterial({ color:0xffffff, roughness:0.92, metalness:0 });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, ROCK_COUNT);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), c = new THREE.Color();
    let placed = 0;
    while(placed < ROCK_COUNT){
      const a = rand()*Math.PI*2, d = 6 + Math.sqrt(rand())*(SHORE_START-8);
      const x = Math.cos(a)*d, z = Math.sin(a)*d, y = getHeight(x,z);
      if(y < SEA_Y + 0.5 || (inBeach(x,z) || inBridgeZone(x,z)) || nearCamp(x,z,11) || Math.abs(x-PATH_X(z)) < 3) continue;
      const s = 0.5 + rand()*1.3;
      pos.set(x, y + s*0.15, z);
      q.setFromAxisAngle(Y, rand()*Math.PI*2);
      sc.set(s, s*0.7, s);
      m.compose(pos, q, sc);
      rocks.setMatrixAt(placed, m);
      c.setHSL(0.1+rand()*0.05, 0.08, 0.38+rand()*0.2);
      rocks.setColorAt(placed, c);
      obstacles.push({ x, z, r: s*0.85, top: y + s*0.8 });
      placed++;
    }
    rocks.instanceMatrix.needsUpdate = true;
    if(rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    scene.add(rocks);

    const logGeo = new THREE.CylinderGeometry(0.22, 0.26, 3.2, 8);
    logGeo.rotateZ(Math.PI/2);
    const logs = new THREE.InstancedMesh(logGeo, trunkMat, LOG_COUNT);
    placed = 0;
    while(placed < LOG_COUNT){
      const a = rand()*Math.PI*2, d = 10 + Math.sqrt(rand())*(SHORE_START-14);
      const x = Math.cos(a)*d, z = Math.sin(a)*d, y = getHeight(x,z);
      if(y < SEA_Y + 1 || (inBeach(x,z) || inBridgeZone(x,z)) || nearCamp(x,z,12) || Math.abs(x-PATH_X(z)) < 3) continue;
      const ang = rand()*Math.PI*2;
      pos.set(x, y + 0.24, z);
      q.setFromAxisAngle(Y, ang);
      m.compose(pos, q, ONE);
      logs.setMatrixAt(placed, m);
      const dx = Math.cos(ang), dz = -Math.sin(ang);
      for(const o of [-1.1, 0, 1.1]) obstacles.push({ x: x+dx*o, z: z+dz*o, r: 0.35, top: y + 0.52 });
      placed++;
    }
    logs.instanceMatrix.needsUpdate = true;
    scene.add(logs);
  }

  await report('Grass & flowers');
  // ================= grass & flowers =================
  {
    // one clump = 3 tapered, bent blades with vertex shading (dark root, light tip)
    const blade = (ang, dx, dz, lean, h, w) => {
      const seg = 4, pos = [], col = [], uv = [], idx = [];
      for(let i=0;i<=seg;i++){
        const t = i/seg, ww = w*(1 - t*0.85), y = h*t, z = lean*t*t;
        pos.push(-ww,y,z, ww,y,z);
        uv.push(0,t, 1,t);
        const sh = 0.35 + 0.65*t;
        col.push(sh*0.82,sh,sh*0.7, sh*0.82,sh,sh*0.7);
      }
      for(let i=0;i<seg;i++){ const a = i*2; idx.push(a,a+1,a+2, a+1,a+3,a+2); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos,3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col,3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
      g.setIndex(idx);
      g.rotateY(ang); g.translate(dx, 0, dz);
      return g;
    };
    // grass from models/grass.glb (ez-tree, MIT); falls back to the procedural blades if it cannot load
    let gMesh = null;
    try {
      const gltf = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'models/grass.glb');
      gltf.scene.traverse(o => { if(o.isMesh && !gMesh) gMesh = o; });
    } catch(err) { console.warn('grass.glb not loaded, using procedural grass', err); }
    let grassGeo, grassMat;
    if(gMesh){
      grassGeo = gMesh.geometry.clone().scale(GRASS_SCALE, GRASS_SCALE, GRASS_SCALE);
      const src = gMesh.material;
      if(src.map) src.map.colorSpace = THREE.SRGBColorSpace;
      grassMat = addWind(new THREE.MeshStandardMaterial({
        map: src.map || null, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85
      }));
    } else {
      grassGeo = mergeGeometries([
        blade(0.0,   0.00, 0.00,  0.10, 0.50, 0.045),
        blade(2.1,   0.04, 0.02, -0.08, 0.42, 0.040),
        blade(4.3,  -0.03, 0.03,  0.06, 0.36, 0.035)
      ]);
      grassGeo.computeVertexNormals();
      grassMat = addWind(new THREE.MeshStandardMaterial({
        vertexColors: true, side: THREE.DoubleSide, roughness: 0.85
      }));
    }
    const grass = new THREE.InstancedMesh(grassGeo, grassMat, GRASS_COUNT);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), c = new THREE.Color();
    let placed = 0, tries = 0;
    while(placed < GRASS_COUNT && tries < GRASS_COUNT*4){
      tries++;
      const a = rand()*Math.PI*2, d = 2 + Math.sqrt(rand())*(SHORE_START);
      const x = Math.cos(a)*d, z = Math.sin(a)*d, y = getHeight(x,z);
      if(y < SEA_Y + 0.6 || (inBeach(x,z) || inBridgeZone(x,z))) continue;
      pos.set(x, y, z);
      q.setFromAxisAngle(Y, rand()*Math.PI*2);
      const s = 0.7 + rand()*0.9;
      sc.set(s, s*(0.8+rand()*0.5), s);
      m.compose(pos, q, sc);
      grass.setMatrixAt(placed, m);
      c.setHSL(0.22+rand()*0.1, 0.5, 0.3+rand()*0.2);
      grass.setColorAt(placed, c);
      placed++;
    }
    grass.count = placed;
    grass.instanceMatrix.needsUpdate = true;
    if(grass.instanceColor) grass.instanceColor.needsUpdate = true;
    grass.frustumCulled = false;
    scene.add(grass);

    // flower = stem standing on the ground + a head on top (no floating heads)
    const stemMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.008, 0.012, 0.42, 5).translate(0, 0.21, 0),
      addWind(new THREE.MeshStandardMaterial({ color:0x3f7a32, roughness:0.8 })), FLOWER_COUNT);
    const headMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.06, 8, 6),
      addWind(new THREE.MeshStandardMaterial({ roughness:0.6 })), FLOWER_COUNT);
    const palette = [0xf6f1e7, 0xf2c94c, 0xe98fb4, 0xb48cf0, 0xf08a5a];
    placed = 0; tries = 0;
    while(placed < FLOWER_COUNT && tries < FLOWER_COUNT*6){
      tries++;
      const a = rand()*Math.PI*2, d = 4 + Math.sqrt(rand())*(SHORE_START-6);
      const x = Math.cos(a)*d, z = Math.sin(a)*d, y = getHeight(x,z);
      if(y < SEA_Y + 0.8 || (inBeach(x,z) || inBridgeZone(x,z))) continue;
      const f = 0.8 + rand()*0.4;
      pos.set(x, y, z);
      q.setFromAxisAngle(Y, rand()*Math.PI*2);
      sc.set(f, f, f);
      m.compose(pos, q, sc);
      stemMesh.setMatrixAt(placed, m);
      pos.y = y + 0.42*f;
      sc.set(f, f, f);
      m.compose(pos, q, sc);
      headMesh.setMatrixAt(placed, m);
      c.setHex(palette[Math.floor(rand()*palette.length)]);
      headMesh.setColorAt(placed, c);
      placed++;
    }
    for(const im of [stemMesh, headMesh]){
      im.count = placed;
      im.instanceMatrix.needsUpdate = true;
      im.frustumCulled = false;
      scene.add(im);
    }
    headMesh.instanceColor.needsUpdate = true;
  }

  await report('Shore foam');
  // ================= shore foam =================
  const foamMat = new THREE.MeshBasicMaterial({ color:0xf2faff, transparent:true, opacity:0.5, depthWrite:false });
  const foam = new THREE.InstancedMesh(new THREE.CircleGeometry(0.7, 8).rotateX(-Math.PI/2) || new THREE.CircleGeometry(0.7,8), foamMat, FOAM_COUNT);
  {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
    let placed = 0, tries = 0;
    while(placed < FOAM_COUNT && tries < 40000){
      tries++;
      const a = rand()*Math.PI*2, d = 95 + rand()*70;
      const x = Math.cos(a)*d, z = Math.sin(a)*d, y = getHeight(x,z);
      if(Math.abs(y - SEA_Y) > 0.5) continue;
      pos.set(x, SEA_Y + 0.25, z);
      q.setFromAxisAngle(Y, rand()*Math.PI*2);
      const s = 0.6 + rand()*1.4;
      sc.set(s, 1, s*(0.5+rand()*0.6));
      m.compose(pos, q, sc);
      foam.setMatrixAt(placed, m);
      placed++;
    }
    foam.count = placed;
    foam.instanceMatrix.needsUpdate = true;
    scene.add(foam);
  }

  // ================= bushes (CC0, flo-bit/low-poly-asset-packs, public/models/bushes) =================
  // added last so the random stream used by the trees above is not shifted by this section
  {
    const BUSH_FILES = ['bush_1', 'bush_2', 'bush_3', 'bush_4', 'bush_5', 'bush_berries_1', 'bush_berries_2'];
    const BUSH_COUNT = 420;
    const kinds = [];   // per bush model: its meshes, baked to a 1.3 m tall unit bush
    for(const name of BUSH_FILES){
      try{
        const gltf = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'models/bushes/' + name + '.glb');
        gltf.scene.updateMatrixWorld(true);
        const b = new THREE.Box3().setFromObject(gltf.scene);
        const c = b.getCenter(new THREE.Vector3());
        const k = 1.3 / Math.max(b.getSize(new THREE.Vector3()).y, 0.01);
        const fix = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-c.x, -b.min.y, -c.z));
        const parts = [];
        gltf.scene.traverse(o => {
          if(!o.isMesh) return;
          const mat = Array.isArray(o.material) ? o.material[0] : o.material;
          const geo = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(fix, o.matrixWorld));
          if(mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;
          parts.push({ geo, mat: addWind(Object.assign(mat.clone(), { side: THREE.DoubleSide })) });
        });
        if(parts.length) kinds.push(parts);
      } catch(err) { console.warn(name + '.glb not loaded', err); }
    }
    if(kinds.length){
      const placements = kinds.map(() => []);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), Yup = new THREE.Vector3(0, 1, 0);
      let placed = 0, tries = 0;
      while(placed < BUSH_COUNT && tries < BUSH_COUNT * 6){
        tries++;
        const a = rand()*Math.PI*2, d = 6 + Math.sqrt(rand())*(SHORE_START - 8);
        const x = Math.cos(a)*d, z = Math.sin(a)*d, y = getHeight(x,z);
        const k = Math.floor(rand()*kinds.length), s = 0.7 + rand()*0.7, ry = rand()*Math.PI*2;
        if(y < SEA_Y + 0.6 || inBeach(x,z) || inBridgeZone(x,z) || nearCamp(x,z,6) || Math.abs(x - PATH_X(z)) < 2.5) continue;
        q.setFromAxisAngle(Yup, ry);
        m.compose(pos.set(x, y, z), q, sc.set(s, s, s));
        placements[k].push(m.clone());
        placed++;
      }
      kinds.forEach((parts, k) => {
        const list = placements[k];
        if(!list.length) return;
        for(const part of parts){
          const inst = new THREE.InstancedMesh(part.geo, part.mat, list.length);
          list.forEach((mx, i) => inst.setMatrixAt(i, mx));
          inst.instanceMatrix.needsUpdate = true;
          scene.add(inst);
        }
      });
    }
  }

  return { forestTrees, kindBases, trunkMat };
}
