import * as THREE from 'three';
import { SEA_Y, ISLAND_R, SHORE_START, FLOOR, FLAT_H, CAMP, BEACH_ANGLE, BEACH_HALF, BEACH_D } from './config.js';
import { fbm, smooth } from './noise.js';

export const PATH_X = z => 18*Math.sin(z*0.025);   // winding path through the forest

export function getHeight(x,z){
  const d = Math.hypot(x,z);
  const hills = (fbm(x*0.008+50, z*0.008+50) - 0.45) * 46 + (fbm(x*0.05, z*0.05) - 0.5) * 3.5;
  let h = THREE.MathUtils.lerp(FLAT_H, FLAT_H + hills, smooth(8, 40, d));
  const dc = Math.hypot(x-CAMP.x, z-CAMP.z);
  h = THREE.MathUtils.lerp(FLAT_H + 0.2, h, smooth(9, 16, dc));   // flat campsite
  h = THREE.MathUtils.lerp(h, FLOOR, smooth(SHORE_START, ISLAND_R, d));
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
