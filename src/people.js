import * as THREE from 'three';
import { CAMP } from './config.js';
import { loadCharacter, seatCharacter, restHeight } from './characters.js';

const lam = new Map();                    // flat-coloured characters do not need the PBR material
function lambert(m){ if(!lam.has(m)) lam.set(m, new THREE.MeshLambertMaterial({ color: m.color, map: m.map })); return lam.get(m); }

// Two fallen tree trunks as benches on opposite sides of the fire, with four seated people.
// Each person is a rigged character (Quaternius, CC0) set in a seated pose on the log.
// ctx: { scene, obstacles, getHeight, logMat }
export async function buildPeople(ctx){
  const { scene, obstacles, getHeight, logMat } = ctx;
  const people_out = [];

  // two benches (they do not move)
  const BENCH_Z = CAMP.z + 2.6;            // south bench (bench A)
  const BENCH2_Z = CAMP.z - 2.6;           // north bench (bench B)
  function makeBench(z){
    const h = getHeight(CAMP.x, z);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 4.6, 10), logMat);
    m.rotation.z = Math.PI/2;
    m.position.set(CAMP.x, h + 0.3, z);
    scene.add(m);
    for(const o of [-2.1, 0, 2.1]) obstacles.push({ x: CAMP.x + o, z, r: 0.4, top: h + 0.64 });
    return h + 0.64;                       // top surface height
  }
  const BENCH_TOP = makeBench(BENCH_Z);
  const BENCH2_TOP = makeBench(BENCH2_Z);

  const PEOPLE = [
    { bench:'A', x:-0.9, model:'men_casual',       girl:false },
    { bench:'A', x: 0.6, model:'women_casual',     girl:true  },
    { bench:'B', x:-0.8, model:'men_hoodie',       girl:false },
    { bench:'B', x: 0.7, model:'women_adventurer', girl:true  }
  ];

  // a rigged character sitting on the log
  async function makeModelPerson(name, girl){
    const char = await loadCharacter(name);
    const h = restHeight(char);
    const s = (girl ? 1.45 : 1.6) / h;                 // scale to a person's height
    const info = seatCharacter(char);                  // seated pose, at scale 1
    char.scale.setScalar(s);
    char.position.y = 0.03 - s * info.hipY;            // seat rests on the log top (hip joint sits ~0.1 above the seat)
    const g = new THREE.Group();
    char.traverse(o => { if(o.isMesh){ o.material = lambert(o.material); o.castShadow = o.receiveShadow = true; } });
    g.add(char);
    return { group: g, head: info.head };
  }

  for(const pp of PEOPLE){
    const isA = pp.bench === 'A';
    const sz = isA ? BENCH_Z : BENCH2_Z;
    const sx = CAMP.x + pp.x;
    const seatY = isA ? BENCH_TOP : BENCH2_TOP;
    const person = await makeModelPerson(pp.model, pp.girl);
    person.group.position.set(sx, seatY, sz);
    person.group.lookAt(CAMP.x, seatY, CAMP.z);
    scene.add(person.group);
    obstacles.push({ x: sx, z: sz, r: 0.40, h: 2.1 });
    people_out.push({ group: person.group, head: person.head, yaw: Math.atan2(CAMP.x - sx, CAMP.z - sz), wait: 0, lookK: 0, near: false, speed: 0.8 + Math.random()*1.4 });
  }

  // free places on the logs where the player can sit
  const seats = [
    { x: CAMP.x + 1.75, z: BENCH_Z, y: BENCH_TOP }, { x: CAMP.x - 1.95, z: BENCH_Z, y: BENCH_TOP },
    { x: CAMP.x + 1.85, z: BENCH2_Z, y: BENCH2_TOP }, { x: CAMP.x - 1.90, z: BENCH2_Z, y: BENCH2_TOP },
  ].map(s => ({ ...s, yaw: Math.atan2(CAMP.x - s.x, CAMP.z - s.z) }));
  return { people: people_out, seats };
}
