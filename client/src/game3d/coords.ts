import * as THREE from 'three';
import { WORLD_H, WORLD_W } from '@shared/index';

/** 1 game-world unit = 2 cm. The street (1600×900 units) becomes 32 m × 18 m. */
export const S = 0.02;
export const CX = WORLD_W / 2;
export const CY = WORLD_H / 2;

export const wx = (x: number) => (x - CX) * S;
export const wz = (y: number) => (y - CY) * S;
export const toV = (x: number, y: number, h = 0, out = new THREE.Vector3()) => out.set(wx(x), h * S, wz(y));
export const fromV = (v: THREE.Vector3) => ({ x: v.x / S + CX, y: v.z / S + CY });

/** game facing angle (in the x/y plane) → rotation.y for a model looking down +Z */
export const yawFromFacing = (a: number) => Math.atan2(Math.cos(a), Math.sin(a));
/** camera/model yaw → direction in game coordinates */
export const dirFromYaw = (yaw: number) => ({ x: Math.sin(yaw), y: Math.cos(yaw) });

export const damp = (a: number, b: number, lambda: number, dt: number) => a + (b - a) * (1 - Math.exp(-lambda * dt));
export function dampAngle(a: number, b: number, lambda: number, dt: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * (1 - Math.exp(-lambda * dt));
}
