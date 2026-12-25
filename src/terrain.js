import * as THREE from 'three';
import { SEA_Y, ISLAND_R, SHORE_START, FLOOR, FLAT_H, CAMP, BEACH_ANGLE, BEACH_HALF, BEACH_D, BRIDGE } from './config.js';
import { fbm, smooth, vnoise } from './noise.js';

export const PATH_X = z => 18*Math.sin(z*0.025);   // winding path through the forest

export function getHeight(x,z){
  const d = Math.hypot(x,z);
  const hills = (fbm(x*0.008+50, z*0.008+50) - 0.45) * 46 + (fbm(x*0.05, z*0.05) - 0.5) * 3.5;
  let h = THREE.MathUtils.lerp(FLAT_H, FLAT_H + hills, smooth(8, 40, d));
  const dc = Math.hypot(x-CAMP.x, z-CAMP.z);
  h = THREE.MathUtils.lerp(FLAT_H + 0.2, h, smooth(9, 16, dc));   // flat campsite
  // flat plaza at the bridge foot: flat inside the rectangle, blended into the slope over 9 m
  const qx = Math.max(Math.abs(x - BRIDGE.PLAZA_X) - BRIDGE.PLAZA_HX, 0), qz = Math.max(Math.abs(z) - BRIDGE.PLAZA_HZ, 0);
  h = THREE.MathUtils.lerp(BRIDGE.DECK_Y, h, smooth(0, 9, Math.hypot(qx, qz)));
  h = THREE.MathUtils.lerp(h, FLOOR, smooth(SHORE_START, ISLAND_R, d));
  // under the bridge's land end the ground stays below the deck, so no ground pokes through it
  const beneath = smooth(BRIDGE.X0, BRIDGE.X0 - 1, x) * (1 - smooth(BRIDGE.X0 - 16, BRIDGE.X0 - 18, x))
                * (1 - smooth(BRIDGE.HALF_W + 0.5, BRIDGE.HALF_W + 2, Math.abs(z)));
  h = THREE.MathUtils.lerp(h, Math.min(h, BRIDGE.DECK_Y - 0.8), beneath);
  return h;
}


// 0..1: how much of this spot is beach (sand band at the waterline + the open beach area)
export function beachMask(x,z){
  const band = smooth(SEA_Y+2.6, SEA_Y+0.6, getHeight(x,z));
  const d = Math.hypot(x,z);
  let a = Math.atan2(z,x) - BEACH_ANGLE; a = Math.atan2(Math.sin(a), Math.cos(a));
  const arc = (1 - smooth(BEACH_HALF-0.15, BEACH_HALF, Math.abs(a))) * smooth(BEACH_D, BEACH_D+8, d);
  return Math.max(band, arc);
}
export const inBeach = (x,z) => beachMask(x,z) > 0.35;

// the plaza and the bridge deck (plus a margin): no trees, rocks, logs or grass there
export function inBridgeZone(x,z){
  const plaza = Math.abs(x - BRIDGE.PLAZA_X) < BRIDGE.PLAZA_HX + 6 && Math.abs(z) < BRIDGE.PLAZA_HZ + 6;
  const deck = x < BRIDGE.X0 + 6 && x > BRIDGE.X1 - 6 && Math.abs(z) < BRIDGE.HALF_W + 6;
  return plaza || deck;
}

// height of the rendered ground: the terrain mesh is a grid of flat triangles, so between
// vertices it differs from getHeight(). Same split as THREE.PlaneGeometry (and as the physics heightfield).
export const TERRAIN_SIZE = 420, TERRAIN_SEG = 260;
export const CELL = TERRAIN_SIZE / TERRAIN_SEG, HALF = TERRAIN_SIZE / 2, GRID = TERRAIN_SEG + 1;
export const heights = new Float32Array(GRID * GRID);      // row = z, column = x
for(let iz = 0; iz < GRID; iz++) for(let ix = 0; ix < GRID; ix++) heights[iz*GRID + ix] = getHeight(ix*CELL - HALF, iz*CELL - HALF);

const clampI = i => i < 0 ? 0 : i > TERRAIN_SEG - 1 ? TERRAIN_SEG - 1 : i;
export function groundHeight(x,z){
  const gx = (x + HALF) / CELL, gz = (z + HALF) / CELL;
  const ix = clampI(Math.floor(gx)), iz = clampI(Math.floor(gz));
  const u = gx - ix, v = gz - iz, k = iz*GRID + ix;
  const b = heights[k + GRID], d = heights[k + 1];
  if(u + v <= 1){ const a = heights[k]; return a + (d - a)*u + (b - a)*v; }
  const c = heights[k + GRID + 1];
  return c + (b - c)*(1 - u) + (d - c)*(1 - v);
}
export function groundNormal(x, z, out){
  const e = 0.8;
  return out.set(groundHeight(x-e,z) - groundHeight(x+e,z), 2*e, groundHeight(x,z-e) - groundHeight(x,z+e)).normalize();
}

// 0..1 bare earth: the path, worn ground at the camp, and natural patches between the grass.
// The terrain texture and the grass placement both read it, so blades never stand on a dirt patch.
export function dirtMask(x,z){
  const wob = (vnoise(x*0.7, z*0.7) - 0.5) * 1.1;
  const path = 1 - smooth(0.9, 2.3, Math.abs(x - PATH_X(z)) + wob);
  const camp = 1 - smooth(3.4, 6.2, Math.hypot(x - CAMP.x, z - CAMP.z) + wob*1.5);
  const patch = smooth(0.61, 0.70, fbm(x*0.06 + 20, z*0.06 + 20));
  return Math.max(path, camp, patch);
}

// 0..1: open glades where trees stay away, so there is meadow to look across
export const gladeMask = (x,z) => Math.max(smooth(0.50, 0.60, vnoise(x*0.022 + 7, z*0.022 + 3)), 1 - smooth(20, 30, Math.hypot(x - 4, z + 2)));

export function surfaceAt(x,z,feet){                       // what the feet touch, for sounds and dust
  if(feet < SEA_Y + 0.12) return 'water';
  if(inBridgeZone(x,z) && feet > BRIDGE.DECK_Y - 0.4 && Math.abs(feet - BRIDGE.DECK_Y) < 1.2) return 'stone';
  if(inBeach(x,z)) return 'sand';
  return dirtMask(x,z) > 0.5 ? 'dirt' : 'grass';
}
