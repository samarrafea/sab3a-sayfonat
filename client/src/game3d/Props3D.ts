import * as THREE from 'three';
import { capTop, tennis } from './textures';

/** Bottle caps are drawn a little larger than life so they read clearly in play. */
export const CAP_RADIUS = 0.075;
export const CAP_HEIGHT = 0.032;
export const BALL_RADIUS = 0.075;

let capGeo: THREE.BufferGeometry | null = null;
function crimpedCap() {
  if (capGeo) return capGeo;
  // a cylinder whose rim is crimped into 21 teeth, like a real crown cap
  const g = new THREE.CylinderGeometry(CAP_RADIUS, CAP_RADIUS * 1.04, CAP_HEIGHT, 42, 1, false);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > CAP_RADIUS * 0.9) {
      const a = Math.atan2(z, x);
      const k = 1 + 0.06 * Math.cos(a * 21);
      pos.setX(i, x * k);
      pos.setZ(i, z * k);
    }
  }
  g.computeVertexNormals();
  capGeo = g;
  return g;
}

const rimMat = new THREE.MeshStandardMaterial({ color: '#d8ccb0', metalness: 0.8, roughness: 0.35 });
const innerMat = new THREE.MeshStandardMaterial({ color: '#cfc9bc', metalness: 0.7, roughness: 0.45 });

export function makeCap(n: number) {
  const top = new THREE.MeshStandardMaterial({ map: capTop(n), metalness: 0.35, roughness: 0.4 });
  // cylinder groups: 0 side, 1 top, 2 bottom
  const m = new THREE.Mesh(crimpedCap(), [rimMat, top, innerMat]);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function makeBall() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 24, 16), new THREE.MeshStandardMaterial({ map: tennis(), roughness: 0.95 }));
  m.castShadow = true;
  return m;
}

export function makeChalk() {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.09, 8), new THREE.MeshStandardMaterial({ color: '#fbfaf5', roughness: 1 }));
  m.castShadow = true;
  return m;
}

/** Small pooled particle bursts (chalk dust, impact puffs, dust kicked up by runners). */
export class Particles {
  points: THREE.Points;
  private n = 600;
  private pos: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private col: Float32Array;
  private idx = 0;

  constructor(scene: THREE.Scene, map: THREE.Texture) {
    this.pos = new Float32Array(this.n * 3);
    this.vel = new Float32Array(this.n * 3);
    this.life = new Float32Array(this.n);
    this.col = new Float32Array(this.n * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.07, map, vertexColors: true, transparent: true, depthWrite: false, opacity: 0.9 }));
    this.points.frustumCulled = false;
    scene.add(this.points);
    for (let i = 0; i < this.n; i++) this.pos[i * 3 + 1] = -100;
  }

  burst(at: THREE.Vector3, color: THREE.Color, count: number, speed: number, up = 1, life = 0.9) {
    for (let k = 0; k < count; k++) {
      const i = this.idx++ % this.n;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random());
      this.pos.set([at.x, at.y, at.z], i * 3);
      this.vel.set([Math.cos(a) * s, (0.3 + Math.random()) * up * speed, Math.sin(a) * s], i * 3);
      this.life[i] = life * (0.6 + Math.random() * 0.6);
      this.col.set([color.r, color.g, color.b], i * 3);
    }
  }

  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const j = i * 3;
      this.vel[j + 1] -= 2.2 * dt;
      this.vel[j] *= 0.96;
      this.vel[j + 2] *= 0.96;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] = Math.max(0.01, this.pos[j + 1] + this.vel[j + 1] * dt);
      this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.life[i] <= 0) this.pos[j + 1] = -100;
    }
    (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }
}
