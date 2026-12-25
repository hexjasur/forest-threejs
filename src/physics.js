import * as THREE from 'three';
import { SEA_Y } from './config.js';
import { GRID, TERRAIN_SEG, TERRAIN_SIZE, groundHeight, heights } from './terrain.js';

// Rigid-body world (Rapier). Static: terrain, trunks, rocks, logs, bridge, camp, car. Dynamic: props.
// Fixed 60 Hz steps; meshes are interpolated between the last two steps.
export const STEP = 1/60;

export async function buildPhysics(world){
  const { decks, logs, obstacles, report, rocks, walls } = world;
  await report('Physics');
  const R = (await import('@dimforge/rapier3d-compat')).default;
  await R.init();
  const w = new R.World({ x: 0, y: -19, z: 0 });
  w.timestep = STEP;
  const fix = (desc, x = 0, y = 0, z = 0, q) => {
    desc.setTranslation(x, y, z).setFriction(0.85);
    if(q) desc.setRotation(q);
    return w.createCollider(desc);
  };

  // terrain: Rapier stores the grid column by column
  const h = new Float32Array(GRID*GRID);
  for(let r = 0; r < GRID; r++) for(let c = 0; c < GRID; c++) h[r + c*GRID] = heights[r*GRID + c];
  fix(R.ColliderDesc.heightfield(TERRAIN_SEG, TERRAIN_SEG, h, { x: TERRAIN_SIZE, y: 1, z: TERRAIN_SIZE }));

  for(const o of obstacles){
    const g = groundHeight(o.x, o.z) - 0.6, top = o.top !== undefined && o.top !== Infinity ? o.top : g + (o.tree ? 9 : o.h || 2.4), hh = (top - g)/2;
    fix(R.ColliderDesc.cylinder(hh, o.r), o.x, g + hh, o.z);
  }
  for(const r of rocks){
    const P = r.geo.attributes.position, pts = new Float32Array(P.count*3);
    for(let i = 0; i < P.count; i++){ pts[i*3] = P.getX(i)*r.sc.x; pts[i*3+1] = P.getY(i)*r.sc.y; pts[i*3+2] = P.getZ(i)*r.sc.z; }
    const d = R.ColliderDesc.convexHull(pts);
    if(d) fix(d, r.x, r.y, r.z, r.q);
  }
  const zToY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1), Math.PI/2);
  for(const l of logs) fix(R.ColliderDesc.cylinder(l.len/2, l.r), l.pos.x, l.pos.y, l.pos.z, l.q.clone().multiply(zToY));
  for(const d of decks) fix(R.ColliderDesc.cuboid((d.x1-d.x0)/2, d.h/2, (d.z1-d.z0)/2), (d.x0+d.x1)/2, d.y - d.h/2, (d.z0+d.z1)/2);
  const addWall = b => fix(R.ColliderDesc.cuboid((b.x1-b.x0)/2, ((b.y1 ?? 8)-(b.y0 ?? 0))/2, (b.z1-b.z0)/2), (b.x0+b.x1)/2, ((b.y0 ?? 0)+(b.y1 ?? 8))/2, (b.z0+b.z1)/2);
  walls.forEach(addWall);

  // ---------- dynamic bodies ----------
  const dynamics = [];
  // shape: ColliderDesc; o: { mass, vol (0..1 how much water it displaces compared to its weight), friction, bounce, ang, kind }
  function addDynamic(mesh, shape, o = {}){
    const b = w.createRigidBody(R.RigidBodyDesc.dynamic()
      .setTranslation(mesh.position.x, mesh.position.y, mesh.position.z).setRotation(mesh.quaternion)
      .setLinearDamping(0.08).setAngularDamping(o.ang ?? 0.6).setCcdEnabled(true));
    w.createCollider(shape.setMass(o.mass ?? 5).setFriction(o.friction ?? 0.7).setRestitution(o.bounce ?? 0.1)
      .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold((o.mass ?? 5) * 55), b);
    const d = { body: b, mesh, r: o.r ?? 0.3, mass: o.mass ?? 5, float: o.float ?? 2, kind: o.kind || 'wood', name: o.name || 'Object', heavy: !!o.heavy,
      home: mesh.position.clone(), p0: mesh.position.clone(), p1: mesh.position.clone(), q0: mesh.quaternion.clone(), q1: mesh.quaternion.clone(), wet: false };
    dynamics.push(d);
    return d;
  }

  const events = new R.EventQueue(true), byBody = new Map();
  const hits = [];                                 // { x, y, z, force, kind } since the last frame, for sounds and dust
  const J = { x: 0, y: 0, z: 0 };
  function buoyancy(d, t){
    const b = d.body, p = b.translation();
    const sea = SEA_Y + Math.sin(p.x*0.045 + t*0.9)*0.12 + Math.sin(p.z*0.06 - t*1.2)*0.10;
    const sub = THREE.MathUtils.clamp((sea - (p.y - d.r)) / (2*d.r), 0, 1), wasWet = d.wet;
    d.wet = sub > 0.05 && groundHeight(p.x, p.z) < SEA_Y;
    if(!d.wet) return;
    const v = b.linvel(), a = b.angvel();
    if(!wasWet && v.y < -1.2) hits.push({ x: p.x, y: SEA_Y, z: p.z, force: Math.min(1, -v.y/8), kind: 'splash' });
    J.x = -v.x*d.mass*sub*1.4*STEP; J.z = -v.z*d.mass*sub*1.4*STEP;
    J.y = (19*d.float*sub - v.y*3.2*sub)*d.mass*STEP;
    b.applyImpulse(J, true);
    b.setAngvel({ x: a.x*(1 - 0.03*sub), y: a.y*(1 - 0.03*sub), z: a.z*(1 - 0.03*sub) }, true);
  }

  let acc = 0, time = 0;
  const phys = {
    R, w, addDynamic, addWall, dynamics, hits, alpha: 0,
    // runs as many fixed steps as the frame needs; pre(STEP) moves the player and carried things
    step(dt, pre){
      acc = Math.min(acc + dt, STEP*6);
      while(acc >= STEP){
        acc -= STEP; time += STEP;
        pre(STEP, time);
        for(const d of dynamics){
          const awake = !d.body.isSleeping();
          d.p0.copy(d.p1); d.q0.copy(d.q1);
          if(awake) buoyancy(d, time);
        }
        w.step(events);
        events.drainContactForceEvents(e => {
          const c = w.getCollider(e.collider1())?.parent() ?? w.getCollider(e.collider2())?.parent(), d = c && byBody.get(c.handle);
          if(d && hits.length < 6){ const p = d.body.translation(); hits.push({ x: p.x, y: p.y, z: p.z, force: Math.min(1, e.totalForceMagnitude()/(d.mass*600)), kind: d.kind }); }
        });
        for(const d of dynamics){
          if(d.body.isSleeping() && d.p0.equals(d.p1)) continue;
          const p = d.body.translation(), q = d.body.rotation();
          d.p1.set(p.x, p.y, p.z); d.q1.set(q.x, q.y, q.z, q.w);
          if(p.y < -9 || Math.hypot(p.x, p.z) > 205){     // lost at sea: bring it home
            d.body.setTranslation({ x: d.home.x, y: d.home.y + 0.5, z: d.home.z }, true); d.body.setLinvel({ x:0, y:0, z:0 }, true);
            d.p1.copy(d.home); d.p0.copy(d.home);
          }
        }
      }
      phys.alpha = acc/STEP;
      for(const d of dynamics){ d.mesh.position.lerpVectors(d.p0, d.p1, phys.alpha); d.mesh.quaternion.slerpQuaternions(d.q0, d.q1, phys.alpha); }
    },
    index(){ byBody.clear(); for(const d of dynamics) byBody.set(d.body.handle, d); },
    dynamicOf: col => { const b = col?.parent(); return b ? byBody.get(b.handle) : null; },
  };
  return { phys };
}
