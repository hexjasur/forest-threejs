import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
export const loadModel = path => loader.loadAsync(import.meta.env.BASE_URL + 'models/' + path);

// meshes of a model as plain float geometry in model space (undoes node transforms and quantization),
// ready for instancing. scale(box) returns the factor to apply.
export function bakedParts(root, scale = () => 1){
  root.updateMatrixWorld(true);
  const k = scale(new THREE.Box3().setFromObject(root)), out = [];
  root.traverse(o => {
    if(!o.isMesh) return;
    const P = o.geometry.attributes.position, N = o.geometry.attributes.normal, T = o.geometry.attributes.uv;
    const nm = new THREE.Matrix3().getNormalMatrix(o.matrixWorld), v = new THREE.Vector3(), geo = new THREE.BufferGeometry();
    const pos = new Float32Array(P.count*3), nor = new Float32Array(P.count*3);
    for(let i = 0; i < P.count; i++){
      v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).multiplyScalar(k).toArray(pos, i*3);
      if(N) v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize().toArray(nor, i*3);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if(N) geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    if(T) geo.setAttribute('uv', T);
    geo.setIndex(o.geometry.index);
    if(!N) geo.computeVertexNormals();
    // KHR_texture_transform from the quantized export lives on the texture and still applies
    out.push({ geo, src: o.material });
  });
  return out;
}
