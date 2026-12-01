/**
 * Third-person follow camera with free orbit, wall avoidance, auto-alignment
 * behind the runner, an over-the-shoulder throwing view, optional first
 * person, screen shake, and blending into scripted cinematic shots.
 */
import * as THREE from 'three';
import { damp, dampAngle } from './coords';

export type CamMode = 'tpp' | 'fpp';

export class CameraRig {
  camera: THREE.PerspectiveCamera;
  yaw = Math.PI / 2; // looking down +X (towards the stack) by default
  pitch = 0.32;
  mode: CamMode = 'tpp';
  aim = 0; // 0..1 blend into the throwing view
  private target = new THREE.Vector3();
  private pos = new THREE.Vector3();
  private ray = new THREE.Raycaster();
  private shakeT = 0;
  private shakeAmp = 0;
  private lastLook = 0;
  private initialized = false;
  private cine: { pos: THREE.Vector3; look: THREE.Vector3; fov: number; w: number } = {
    pos: new THREE.Vector3(),
    look: new THREE.Vector3(),
    fov: 50,
    w: 0,
  };
  private cineTarget = 0;
  baseFov = 62;

  constructor(
    aspect: number,
    private colliders: THREE.Object3D[],
  ) {
    this.camera = new THREE.PerspectiveCamera(this.baseFov, aspect, 0.05, 600);
  }

  look(dx: number, dy: number) {
    this.yaw -= dx;
    this.pitch = Math.max(-0.55, Math.min(1.1, this.pitch + dy));
    this.lastLook = performance.now();
  }

  shake(amount: number) {
    this.shakeAmp = Math.max(this.shakeAmp, amount);
    this.shakeT = 0.35;
  }

  /** request a scripted shot for this frame (call every frame while active) */
  cinematic(pos: THREE.Vector3, look: THREE.Vector3, fov = 45) {
    this.cine.pos.copy(pos);
    this.cine.look.copy(look);
    this.cine.fov = fov;
    this.cineTarget = 1;
  }
  /** jump straight into the cinematic (no blend) */
  cut() {
    this.cine.w = this.cineTarget;
  }

  forward() {
    return { x: Math.sin(this.yaw), z: Math.cos(this.yaw) };
  }

  /**
   * @param focus feet position of the followed character
   * @param moveDir horizontal velocity (m/s) for auto-alignment
   */
  update(dt: number, focus: THREE.Vector3 | null, moveDir: { x: number; z: number } | null) {
    const cam = this.camera;
    if (focus) {
      const head = new THREE.Vector3(focus.x, focus.y + (this.mode === 'fpp' ? 1.24 : 1.35), focus.z);
      if (!this.initialized) {
        this.target.copy(head);
        this.initialized = true;
      }
      this.target.x = damp(this.target.x, head.x, 14, dt);
      this.target.y = damp(this.target.y, head.y, 9, dt);
      this.target.z = damp(this.target.z, head.z, 14, dt);

      // drift behind a running player when the mouse/touch is idle
      if (moveDir && this.mode === 'tpp' && performance.now() - this.lastLook > 1400 && this.aim < 0.1) {
        const sp = Math.hypot(moveDir.x, moveDir.z);
        if (sp > 1.5) {
          const want = Math.atan2(moveDir.x, moveDir.z);
          let d = want - this.yaw;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          if (Math.abs(d) < 2.2) this.yaw = dampAngle(this.yaw, want, 0.9, dt);
        }
      }
    }
    const fwd = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), -Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    let desired: THREE.Vector3;
    let lookAt: THREE.Vector3;
    let fov = this.baseFov;
    if (this.mode === 'fpp') {
      desired = this.target.clone().addScaledVector(fwd, 0.12);
      lookAt = desired.clone().add(fwd);
      fov = this.baseFov + 6 - this.aim * 12;
    } else {
      const dist = THREE.MathUtils.lerp(4.4, 2.1, this.aim);
      const shoulder = THREE.MathUtils.lerp(0.25, 0.62, this.aim);
      const pivot = this.target.clone().addScaledVector(right, shoulder);
      desired = pivot.clone().addScaledVector(fwd, -dist);
      desired.y += THREE.MathUtils.lerp(0.25, 0.05, this.aim);
      // keep the camera out of walls and above the ground
      const dir = desired.clone().sub(pivot);
      const len = dir.length();
      dir.normalize();
      this.ray.set(pivot, dir);
      this.ray.far = len + 0.3;
      const hit = this.ray.intersectObjects(this.colliders, false)[0];
      if (hit) desired = pivot.clone().addScaledVector(dir, Math.max(0.35, hit.distance - 0.3));
      desired.y = Math.max(desired.y, 0.35);
      lookAt = pivot.clone().addScaledVector(fwd, 6);
      fov = THREE.MathUtils.lerp(this.baseFov, 50, this.aim);
    }
    if (!this.initialized) this.pos.copy(desired);
    // position smoothing (tighter in FPP so aiming feels direct)
    const lam = this.mode === 'fpp' ? 40 : 18;
    this.pos.set(damp(this.pos.x, desired.x, lam, dt), damp(this.pos.y, desired.y, lam, dt), damp(this.pos.z, desired.z, lam, dt));

    // cinematic blend
    this.cine.w = damp(this.cine.w, this.cineTarget, 3.2, dt);
    this.cineTarget = 0;
    const w = this.cine.w;
    const p = this.pos.clone().lerp(this.cine.pos, w);
    const l = lookAt.clone().lerp(this.cine.look, w);
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const a = this.shakeAmp * (this.shakeT / 0.35);
      p.x += (Math.random() - 0.5) * a;
      p.y += (Math.random() - 0.5) * a;
      p.z += (Math.random() - 0.5) * a;
    } else this.shakeAmp = 0;
    cam.position.copy(p);
    cam.lookAt(l);
    cam.fov = THREE.MathUtils.lerp(fov, this.cine.fov, w);
    cam.updateProjectionMatrix();
  }

  /** point on the ground the camera centre is looking at (for aiming), or null if above the horizon */
  groundAim(from: THREE.Vector3) {
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    if (dir.y > -0.02) return null;
    const t = (from.y * 0 - this.camera.position.y) / dir.y;
    return this.camera.position.clone().addScaledVector(dir, t);
  }
}
