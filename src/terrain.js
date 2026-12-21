import * as THREE from 'three';
import { SEA_Y, ISLAND_R, SHORE_START, FLOOR, FLAT_H, CAMP, BEACH_ANGLE, BEACH_HALF, BEACH_D, BRIDGE } from './config.js';
import { fbm, smooth } from './noise.js';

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
