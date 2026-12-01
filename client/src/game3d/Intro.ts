/**
 * CINEMATIC PRE-MATCH INTRO — "the childhood memory" (≈28 s, in-engine).
 *
 *  Scene 1  0.0–13.4  a boy walks into the quiet street at golden hour, kneels,
 *                     and chalks the seven squares (close-ups on chalk & dust)
 *  Scene 2 13.4–21.4  stacking the seven caps in the head square: the first
 *                     attempt wobbles and collapses (simulated with gravity and
 *                     ground collisions), he is frustrated, gathers them and
 *                     succeeds on the second try
 *  Scene 3 21.4–25.0  the real match players arrive and gather; one picks up the ball
 *  Scene 4 25.0–28.0  camera pulls back from the stack, title + "the street is ready"
 *
 * The timeline is a pure function of the shared server clock and a shared seed
 * (only the collapse physics is integrated, deterministically), so every
 * player sees the same moment and late joiners/skippers stay in sync.
 */
import * as THREE from 'three';
import { SQUARES, STACK, mulberry32, type TeamId } from '@shared/index';
import { toV } from './coords';
import { Kid3D } from './Kid3D';
import { CAP_HEIGHT, CAP_RADIUS, makeChalk, type Particles } from './Props3D';
import type { CameraRig } from './CameraRig';
import type { World3D } from './World3D';
import { sfx } from '../game/audio';

export const INTRO_LENGTH = 28;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const ease = (x: number) => x * x * (3 - 2 * x);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

interface CapPhys {
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  w: THREE.Vector3;
}

export interface IntroCtx {
  scene: THREE.Scene;
  world: World3D;
  rig: CameraRig;
  particles: Particles;
  kids: Map<string, Kid3D>;
  roster: { id: string; team: TeamId }[];
  caps: THREE.Mesh[];
  ball: THREE.Mesh;
  groundAt: (z: number) => number;
}

export class Intro {
  boy: Kid3D;
  private chalk = makeChalk();
  private rng: () => number;
  private base = toV(STACK.x, STACK.y);
  private gridCenter: THREE.Vector3;
  private pile: THREE.Vector3[] = [];
  private jitter: THREE.Vector2[] = [];
  private phys: CapPhys[] = [];
  private physT = -1;
  private collapseDir = new THREE.Vector3(1, 0, 0);
  private lastT = -1;
  private stepAcc = 0;
  private chalkAcc = 0;
  private chatterAcc = 0;
  private placedSound = new Set<string>();
  private boyRoot = new THREE.Vector3();
  private friendStart = new Map<string, THREE.Vector3>();
  private friendEnd = new Map<string, THREE.Vector3>();
  private musicStarted = false;
  done = false;

  constructor(
    private c: IntroCtx,
    seed: number,
  ) {
    this.rng = mulberry32(seed || 1);
    this.boy = new Kid3D({
      avatar: { skin: 1, hair: 0, style: 0, accent: 0 },
      team: null,
      shirt: '#ece4cf',
      stripe: '#c24a3a',
      shorts: '#3b4f7a',
      sandals: true,
    });
    c.scene.add(this.boy.root);
    c.scene.add(this.chalk);
    this.chalk.visible = false;
    const xs = SQUARES.map((s) => s.x);
    const ys = SQUARES.map((s) => s.y);
    this.gridCenter = toV((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2);
    for (let i = 0; i < 7; i++) {
      // spare caps wait beside the head square (outside every chalk square)
      this.pile.push(this.base.clone().add(V(-1.25 + (i % 3) * 0.17, CAP_HEIGHT / 2, -0.42 + Math.floor(i / 3) * 0.16)));
      // nobody stacks caps perfectly
      this.jitter.push(new THREE.Vector2((this.rng() - 0.5) * 0.012, (this.rng() - 0.5) * 0.012));
      this.phys.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3() });
    }
    const a = this.rng() * Math.PI * 2;
    this.collapseDir.set(Math.cos(a), 0, Math.sin(a));
    // friends: team A from the mouth of the lane (west), team B from the dead end (east)
    const n = c.roster.length;
    c.roster.forEach((r, i) => {
      const ang = Math.PI * 0.45 + (i / Math.max(1, n - 1)) * Math.PI * 1.15;
      const end = this.gridCenter.clone().add(V(Math.cos(ang) * 2.5, 0, Math.sin(ang) * 2.1));
      end.z = Math.max(-5.3, Math.min(5.0, end.z));
      const start = r.team === 'A' ? V(-6 - i * 0.8, 0, end.z + (this.rng() - 0.5) * 2) : V(15.2 + (i % 2) * 0.6, 0, end.z * 0.6 + (this.rng() - 0.5) * 2);
      this.friendStart.set(r.id, start);
      this.friendEnd.set(r.id, end);
    });
    c.world.grid.reset();
  }

  /** caption overlays for the React layer */
  overlay(t: number) {
    return {
      place: t > 0.6 && t < 3.8,
      title: t > 25.3,
      message: t > 26.2,
      fade: seg(t, 27.3, 28),
      fadeIn: 1 - seg(t, 0, 0.8),
    };
  }

  // ------------------------------------------------------------- caps
  private stackPos(k: number, tilt: number) {
    // a cap's position in a (possibly wobbling) stack, pivoting about the base
    const y = CAP_HEIGHT / 2 + k * CAP_HEIGHT * 0.96;
    const j = this.jitter[k];
    const off = V(j.x, y, j.y);
    off.applyAxisAngle(V(-this.collapseDir.z, 0, this.collapseDir.x), tilt * (0.4 + k * 0.12));
    return this.base.clone().add(off);
  }

  private wobble(t: number) {
    // attempt 1: growing wobble until collapse; attempt 2: a small wobble the boy steadies
    if (t > 16.2 && t < 17.0) {
      const k = seg(t, 16.2, 17.0);
      return Math.sin((t - 16.2) * 13) * 0.22 * k * k;
    }
    if (t > 20.9 && t < 21.5) return Math.sin((t - 20.9) * 15) * 0.06 * (1 - seg(t, 20.9, 21.5));
    return 0;
  }

  private simulateCollapse(t: number) {
    const start = 17.0;
    if (t < start) {
      this.physT = -1;
      return;
    }
    if (this.physT < 0) {
      // initial conditions: the wobbling stack tips over in collapseDir
      for (let k = 0; k < 5; k++) {
        const ph = this.phys[k];
        ph.p.copy(this.stackPos(k, this.wobble(start - 0.001)));
        const r = mulberry32(k * 97 + 13);
        ph.v.copy(this.collapseDir).multiplyScalar(0.25 + k * 0.22 + r() * 0.2).add(V((r() - 0.5) * 0.3, 0.1 + r() * 0.15, (r() - 0.5) * 0.3));
        ph.q.identity();
        ph.w.set((r() - 0.5) * 14, (r() - 0.5) * 6, (r() - 0.5) * 14);
      }
      this.physT = start;
    }
    const h = 1 / 120;
    const groundY = CAP_HEIGHT / 2;
    while (this.physT + h <= t) {
      this.physT += h;
      for (let k = 0; k < 5; k++) {
        const ph = this.phys[k];
        ph.v.y -= 9.8 * h;
        ph.p.addScaledVector(ph.v, h);
        const dq = new THREE.Quaternion().setFromEuler(new THREE.Euler(ph.w.x * h, ph.w.y * h, ph.w.z * h));
        ph.q.multiply(dq);
        if (ph.p.y < groundY) {
          ph.p.y = groundY;
          if (ph.v.y < -0.35) this.clink(ph.p, Math.min(1, -ph.v.y));
          ph.v.y = -ph.v.y * 0.32;
          ph.v.x *= 0.62;
          ph.v.z *= 0.62;
          ph.w.multiplyScalar(0.55);
          // contact pushes the cap to lie flat (face up or down)
          const up = V(0, 1, 0).applyQuaternion(ph.q);
          const flat = new THREE.Quaternion().setFromUnitVectors(up, V(0, up.y >= 0 ? 1 : -1, 0)).multiply(ph.q);
          ph.q.slerp(flat, 0.35);
        }
        // simple cap-cap separation on the ground
        for (let m = 0; m < k; m++) {
          const o = this.phys[m];
          const d = ph.p.distanceTo(o.p);
          if (d < CAP_RADIUS * 2 && d > 1e-4) {
            const push = ph.p.clone().sub(o.p).setY(0).normalize().multiplyScalar((CAP_RADIUS * 2 - d) / 2);
            ph.p.add(push);
            o.p.sub(push);
          }
        }
      }
    }
  }

  private clink(at: THREE.Vector3, k: number) {
    sfx.play('capClink', at.x * 50 + 800);
    if (k > 0.6) this.c.particles.burst(at, new THREE.Color('#d9cbb0'), 3, 0.4, 0.6, 0.4);
  }

  private placeCap(i: number, from: THREE.Vector3, to: THREE.Vector3, k: number, cap: THREE.Mesh) {
    const p = from.clone().lerp(to, ease(k));
    p.y += Math.sin(k * Math.PI) * 0.18;
    cap.position.copy(p);
    cap.quaternion.identity();
    cap.rotation.y = i * 0.7;
  }

  private updateCaps(t: number) {
    const caps = this.c.caps;
    const handL = new THREE.Vector3();
    this.boy.handL.getWorldPosition(handL);
    const tilt = this.wobble(t);
    for (let i = 0; i < 7; i++) {
      const cap = caps[i];
      cap.visible = true;
      if (t < 4.5) {
        // carried in the boy's left hand
        cap.position.copy(handL).add(V(0, -0.03 + i * 0.012, 0.03));
        cap.quaternion.identity();
        continue;
      }
      // attempt 1 (five caps)
      const t1 = 13.6 + i * 0.5;
      const t2 = 19.0 + i * 0.3;
      if (i < 5 && t >= t1 && t < 17.0) {
        const k = seg(t, t1, t1 + 0.4);
        if (k < 1) this.placeCap(i, this.pile[i], this.stackPos(i, 0), k, cap);
        else {
          cap.position.copy(this.stackPos(i, tilt));
          cap.quaternion.setFromAxisAngle(V(-this.collapseDir.z, 0, this.collapseDir.x), tilt * (0.4 + i * 0.12));
          this.soundOnce(`a${i}`, cap.position);
        }
        continue;
      }
      if (i < 5 && t >= 17.0 && t < 18.2) {
        cap.position.copy(this.phys[i].p);
        cap.quaternion.copy(this.phys[i].q);
        continue;
      }
      if (i < 5 && t >= 18.2 && t < t2) {
        // gathered back to the pile
        const k = ease(seg(t, 18.2 + i * 0.08, 18.75 + i * 0.08));
        cap.position.copy(this.phys[i].p.clone().lerp(this.pile[i], k));
        cap.quaternion.copy(this.phys[i].q.clone().slerp(new THREE.Quaternion(), k));
        continue;
      }
      if (t >= t2) {
        const k = seg(t, t2, t2 + 0.28);
        if (k < 1) this.placeCap(i, this.pile[i], this.stackPos(i, 0), k, cap);
        else {
          cap.position.copy(this.stackPos(i, tilt));
          cap.quaternion.setFromAxisAngle(V(-this.collapseDir.z, 0, this.collapseDir.x), tilt * (0.4 + i * 0.12));
          this.soundOnce(`b${i}`, cap.position);
        }
        continue;
      }
      cap.position.copy(this.pile[i]);
      cap.quaternion.identity();
    }
  }

  private soundOnce(key: string, at: THREE.Vector3) {
    if (this.placedSound.has(key)) return;
    this.placedSound.add(key);
    if (this.lastT >= 0) sfx.play('capClink', at.x * 50 + 800);
  }

  // ------------------------------------------------------------ update
  update(t: number, dt: number) {
    const c = this.c;
    if (!this.musicStarted) {
      this.musicStarted = true;
      sfx.startIntroMusic(t, INTRO_LENGTH);
    }
    if (t < this.lastT - 0.5) {
      // time went backwards (shouldn't happen) — restart deterministic state
      this.physT = -1;
      c.world.grid.reset();
    }
    const boy = this.boy;
    const st = {
      speed: 0,
      sprinting: false,
      airborne: false,
      charging: 0,
      chargeStyle: 'overhand' as const,
      holdingBall: false,
      carrying: false,
      catching: false,
      eliminated: false,
      huddle: false,
      mood: 'none' as 'none' | 'celebrate' | 'sad',
      kneel: 0,
      reach: 0,
      wave: 0,
      frustrated: 0,
      lookDown: 0,
    };

    // ---------------- boy
    const drawF = ease(seg(t, 5.0, 12.0));
    const chalkPt = c.world.grid.pointAt(drawF);
    const chalkV = toV(chalkPt.x, chalkPt.y);
    const walkFrom = V(-2.6, 0, -0.6);
    const walkTo = toV(SQUARES[0].x - 50, SQUARES[0].y - 30);
    let facing = Math.PI / 2;
    let rootTarget: THREE.Vector3;
    if (t < 4.2) {
      const k = seg(t, 0, 4.2);
      rootTarget = walkFrom.clone().lerp(walkTo, k);
      st.speed = walkFrom.distanceTo(walkTo) / 4.2;
      st.holdingBall = true;
      st.carrying = false;
      facing = Math.atan2(walkTo.x - walkFrom.x, walkTo.z - walkFrom.z);
      this.stepAcc += dt;
      if (this.stepAcc > 0.34) {
        this.stepAcc = 0;
        sfx.play('step', rootTarget.x * 50 + 800);
      }
    } else if (t < 13.4) {
      st.kneel = seg(t, 4.2, 5.0);
      st.reach = t > 4.9 ? 1 : 0;
      st.lookDown = 1;
      rootTarget = this.boyRoot.clone();
    } else if (t < 21.5) {
      st.kneel = 1;
      st.lookDown = 0.6;
      // reaching to place caps / steadying the stack
      const placing = [...Array(5)].some((_, i) => t > 13.6 + i * 0.5 && t < 14.1 + i * 0.5) || [...Array(7)].some((_, i) => t > 19.0 + i * 0.3 && t < 19.3 + i * 0.3);
      st.reach = placing || (t > 20.9 && t < 21.3) ? 1 : 0;
      st.frustrated = t > 17.2 && t < 18.2 ? 1 : 0;
      rootTarget = this.base.clone().add(V(-0.6, 0, 0.12));
    } else {
      // stands up and wanders off to sit on the curb and watch
      const k = seg(t, 22.4, 26.5);
      const from = this.base.clone().add(V(-0.6, 0, 0.12));
      const to = V(12.5, 0.12, -5.25);
      rootTarget = from.clone().lerp(to, ease(k));
      st.speed = k > 0 && k < 1 ? from.distanceTo(to) / 4.1 : 0;
      st.wave = t > 21.6 && t < 22.4 ? 1 : 0;
      facing = k > 0 && k < 1 ? Math.atan2(to.x - from.x, to.z - from.z) : -Math.PI / 2;
    }
    boy.root.rotation.y = facing;
    boy.update(dt, st);
    boy.root.updateMatrixWorld(true);
    if (t >= 4.6 && t < 13.4) {
      // keep the drawing hand on the chalk point: slide the kneeling body accordingly
      const hand = new THREE.Vector3();
      boy.handR.getWorldPosition(hand);
      const off = hand.sub(boy.root.position);
      const want = chalkV.clone().sub(off).setY(0);
      if (this.boyRoot.lengthSq() === 0 || t < 5.1) this.boyRoot.copy(want);
      this.boyRoot.x += (want.x - this.boyRoot.x) * (1 - Math.exp(-25 * dt));
      this.boyRoot.z += (want.z - this.boyRoot.z) * (1 - Math.exp(-25 * dt));
      rootTarget = this.boyRoot.clone();
    } else if (t < 4.6) this.boyRoot.copy(rootTarget);
    boy.root.position.set(rootTarget.x, c.groundAt(rootTarget.z), rootTarget.z);
    boy.showTag(false);

    // chalk stick + live drawing + dust
    this.chalk.visible = t > 4.8 && t < 12.3;
    if (this.chalk.visible) {
      const hand = new THREE.Vector3();
      boy.handR.getWorldPosition(hand);
      const tip = chalkV.clone().setY(0.005);
      const mid = hand.clone().lerp(tip, 0.5);
      const len = Math.min(0.12, hand.distanceTo(tip));
      this.chalk.position.copy(tip.clone().lerp(mid, 0.5));
      this.chalk.scale.set(1, len / 0.09 + 0.2, 1);
      this.chalk.quaternion.setFromUnitVectors(V(0, 1, 0), hand.clone().sub(tip).normalize());
      if (c.world.grid.drawTo(drawF)) {
        this.chalkAcc += dt;
        if (this.chalkAcc > 0.08) {
          this.chalkAcc = 0;
          sfx.chalk();
          c.particles.burst(tip.clone().setY(0.02), new THREE.Color('#fbf9f0'), 3, 0.12, 0.5, 0.7);
        }
      }
    } else if (t >= 12.3) c.world.grid.drawTo(1);

    // ---------------- caps & ball
    this.simulateCollapse(t);
    this.updateCaps(t);
    const ballRest = this.base.clone().add(V(-1.55, 0.075, 0.1));
    const firstId = c.roster[0]?.id;
    const holder = firstId ? c.kids.get(firstId) : undefined;
    if (t < 4.5) {
      const h = new THREE.Vector3();
      boy.handR.getWorldPosition(h);
      c.ball.position.copy(h).add(V(0, -0.02, 0.03));
    } else if (t < 24.0 || !holder) c.ball.position.copy(ballRest);
    else {
      const h = new THREE.Vector3();
      holder.handR.getWorldPosition(h);
      c.ball.position.copy(ballRest.clone().lerp(h, ease(seg(t, 24.0, 24.35))));
    }
    c.ball.visible = true;

    // ---------------- friends (the actual match players)
    c.roster.forEach((r, i) => {
      const kid = c.kids.get(r.id);
      if (!kid) return;
      const start = this.friendStart.get(r.id)!;
      const end = this.friendEnd.get(r.id)!;
      const t0 = 21.4 + i * 0.3;
      const k = seg(t, t0, t0 + 2.6);
      const p = start.clone().lerp(end, ease(k));
      kid.root.visible = t > t0 - 0.05;
      kid.root.position.set(p.x, c.groundAt(p.z), p.z);
      const moving = k > 0 && k < 1;
      const face = moving ? Math.atan2(end.x - start.x, end.z - start.z) : Math.atan2(this.base.x - p.x, this.base.z - p.z);
      kid.root.rotation.y = face;
      const gesture = Math.sin(t * 1.3 + i * 2.1) > 0.75 && !moving;
      kid.update(dt, {
        speed: moving ? (start.distanceTo(end) / 2.6) * 1.4 * Math.sin(k * Math.PI) + 0.5 : 0,
        sprinting: false,
        airborne: false,
        charging: 0,
        chargeStyle: 'overhand',
        holdingBall: i === 0 && t > 24.2,
        carrying: false,
        catching: false,
        eliminated: false,
        huddle: false,
        mood: t > 25.5 && i % 3 === 0 ? 'celebrate' : 'none',
        wave: gesture && i % 2 === 1 ? 1 : 0,
      });
      if (i === 0 && t > 23.9 && t < 24.0 && !kid.isActing('pickup')) kid.trigger('pickup');
      kid.showTag(t > 23);
      kid.setOverlay({});
    });
    if (t > 21.4 && t < 25) {
      this.chatterAcc += dt;
      if (this.chatterAcc > 0.7) {
        this.chatterAcc = 0;
        sfx.chatter();
      }
    }

    // ---------------- camera
    const stackTop = this.base.clone().add(V(0, 0.14, 0));
    const boyHead = boy.root.position.clone().add(V(0, 1.0, 0));
    if (t < 4.2) {
      // low angle, backlit by the setting sun, the boy walks towards us
      const k = seg(t, 0, 4.2);
      c.rig.cinematic(V(8.6 - k * 0.8, 0.2 + k * 0.25, -0.3), boyHead.clone().lerp(V(walkTo.x, 0.7, walkTo.z), 0.2), 42);
    } else if (t < 5.0) {
      c.rig.cinematic(boy.root.position.clone().add(V(1.5, 0.9, 1.4)), boy.root.position.clone().add(V(0, 0.5, 0)), 40);
    } else if (t < 8.0) {
      // extreme close-up on the chalk scraping the asphalt
      c.rig.cinematic(chalkV.clone().add(V(-0.3, 0.2, 0.42)), chalkV.clone().add(V(0, 0.02, 0)), 34);
    } else if (t < 10.2) {
      c.rig.cinematic(boy.root.position.clone().add(V(-1.3, 1.15, 0.9)), chalkV, 44);
    } else if (t < 12.0) {
      c.rig.cinematic(V(this.gridCenter.x - 0.4, 3.3, this.gridCenter.z + 3.0), this.gridCenter, 44);
    } else if (t < 13.4) {
      const a = (t - 12) * 0.25;
      c.rig.cinematic(this.gridCenter.clone().add(V(Math.sin(a) * 0.6, 6.2, 0.6 + Math.cos(a) * 0.4)), this.gridCenter, 40);
    } else if (t < 17.0) {
      c.rig.cinematic(this.base.clone().add(V(0.2, 0.09, 0.62)), stackTop, 30);
    } else if (t < 18.6) {
      c.rig.cinematic(this.base.clone().add(V(0.9, 0.85, 1.7)), this.base.clone().add(V(-0.3, 0.35, 0)), 40);
    } else if (t < 21.4) {
      const a = 0.9 + (t - 18.6) * 0.18;
      c.rig.cinematic(this.base.clone().add(V(Math.cos(a) * 0.6, 0.13, Math.sin(a) * 0.6)), stackTop, 30);
    } else if (t < 25.0) {
      const k = seg(t, 21.4, 25);
      c.rig.cinematic(V(3.2 + k * 1.4, 2.9 - k * 0.6, 3.6 - k * 0.4), this.gridCenter.clone().add(V(-0.6, 0.6, 0)), 46);
    } else {
      const k = ease(seg(t, 25, 28));
      const from = this.base.clone().add(V(0.25, 0.12, 0.4));
      const to = V(3.0, 2.9, 4.4);
      c.rig.cinematic(from.lerp(to, k), stackTop.clone().lerp(this.gridCenter.clone().add(V(-0.5, 0.8, 0)), k), 34 + k * 14);
    }
    if (this.lastT < 0) c.rig.cut();
    this.lastT = t;
  }

  /** hand over to gameplay: the boy sits on the curb as a spectator */
  finish() {
    if (this.done) return;
    this.done = true;
    sfx.stopMusic();
    this.chalk.visible = false;
    this.c.world.grid.drawTo(1);
    this.boy.root.position.set(16.8, 0.12, -5.35);
    this.boy.root.rotation.y = 0.2;
  }

  /** while the match runs, the boy just watches from the curb */
  spectate(dt: number) {
    this.boy.update(dt, {
      speed: 0,
      sprinting: false,
      airborne: false,
      charging: 0,
      chargeStyle: 'overhand',
      holdingBall: false,
      carrying: false,
      catching: false,
      eliminated: false,
      sitting: true,
      huddle: false,
      mood: 'none',
    });
  }

  dispose() {
    this.c.scene.remove(this.boy.root);
    this.c.scene.remove(this.chalk);
    sfx.stopMusic();
  }
}
