/**
 * A 3D neighbourhood kid: jointed skeleton (hips → spine → chest → neck → head,
 * shoulders → elbows → hands, thighs → knees → feet) and a layered animation
 * controller. Every frame the controller builds a target pose from blended
 * layers (locomotion, air, landing, hold/carry, wind-up, release, catch,
 * pickup, place, hit, prison-sit, huddle, celebrate, sad, intro gestures);
 * layer weights cross-fade and joints are damped toward the pose, so every
 * transition is smooth instead of snapping.
 */
import * as THREE from 'three';
import { ACCENT_COLORS, HAIR_COLORS, SKIN_TONES, TEAM_COLORS, type Avatar, type TeamId } from '@shared/index';
import { nameTag, questionBubble } from './textures';

type V3 = [number, number, number];
const JOINTS = ['hips', 'spine', 'chest', 'neck', 'head', 'shL', 'shR', 'elL', 'elR', 'thL', 'thR', 'knL', 'knR', 'ftL', 'ftR'] as const;
type Joint = (typeof JOINTS)[number];
type Pose = Record<Joint, V3> & { hipsY: number };

const zeroPose = (): Pose => {
  const p = { hipsY: 0 } as Pose;
  for (const j of JOINTS) p[j] = [0, 0, 0];
  return p;
};
const copyPose = (p: Pose): Pose => {
  const o = { hipsY: p.hipsY } as Pose;
  for (const j of JOINTS) o[j] = [...p[j]] as V3;
  return o;
};
function blend(base: Pose, layer: Partial<Pose>, w: number) {
  if (w <= 0.001) return;
  for (const k of Object.keys(layer) as (Joint | 'hipsY')[]) {
    if (k === 'hipsY') base.hipsY += ((layer.hipsY as number) - base.hipsY) * w;
    else {
      const a = base[k];
      const b = layer[k] as V3;
      a[0] += (b[0] - a[0]) * w;
      a[1] += (b[1] - a[1]) * w;
      a[2] += (b[2] - a[2]) * w;
    }
  }
}

/** Semantic helpers so poses read naturally (forward = positive). */
const arm = (fwd: number, out: number, side: 'L' | 'R', twist = 0): V3 => [-fwd, twist, side === 'L' ? out : -out];
const leg = (fwd: number, side: 'L' | 'R', out = 0): V3 => [-fwd, 0, side === 'L' ? out : -out];

export interface KidState {
  speed: number; // m/s
  sprinting: boolean;
  airborne: boolean;
  charging: number; // 0..1 wind-up
  chargeStyle: 'roll' | 'overhand';
  holdingBall: boolean;
  carrying: boolean;
  catching: boolean;
  eliminated: boolean;
  huddle: boolean;
  mood: 'none' | 'celebrate' | 'sad';
  /** sitting on the curb (prison or spectating) */
  sitting?: boolean;
  // intro-only gestures
  kneel?: number;
  reach?: number;
  wave?: number;
  frustrated?: number;
  lookDown?: number;
}

export const defaultState = (): KidState => ({
  speed: 0,
  sprinting: false,
  airborne: false,
  charging: 0,
  chargeStyle: 'overhand',
  holdingBall: false,
  carrying: false,
  catching: false,
  eliminated: false,
  huddle: false,
  mood: 'none',
});

type Action = { kind: 'throw' | 'roll' | 'pass' | 'catch' | 'pickup' | 'place' | 'hit'; t: number; dur: number };

export interface KidLook {
  avatar: Avatar;
  team: TeamId | null;
  shirt?: string;
  stripe?: string;
  shorts?: string;
  sandals?: boolean;
}

export class Kid3D {
  root = new THREE.Group();
  private j = {} as Record<Joint, THREE.Group>;
  private cur = zeroPose();
  private weights = new Map<string, number>();
  private phase = Math.random() * 10;
  private actions: Action[] = [];
  private wasAir = false;
  private landT = 9;
  private blinkAt = 2 + Math.random() * 3;
  private eyes: THREE.Mesh[] = [];
  private mouth!: THREE.Mesh;
  private headMeshes: THREE.Object3D[] = [];
  private seed = Math.random() * 100;
  private lastVel = new THREE.Vector2();
  private lean = 0;
  handR!: THREE.Object3D;
  handL!: THREE.Object3D;
  private tag: THREE.Sprite | null = null;
  private tagKey = '';
  private bubble: THREE.Sprite;
  private ring: THREE.Mesh;
  private marker: THREE.Mesh;
  private bulge: THREE.Mesh;
  time = 0;

  constructor(look: KidLook) {
    const av = look.avatar;
    const skin = new THREE.MeshStandardMaterial({ color: SKIN_TONES[av.skin % SKIN_TONES.length], roughness: 0.7 });
    const hairM = new THREE.MeshStandardMaterial({ color: HAIR_COLORS[av.hair % HAIR_COLORS.length], roughness: 0.9 });
    const shirtColor = look.shirt ?? (look.team ? TEAM_COLORS[look.team].shirt : '#d9a441');
    const shirt = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.85 });
    const stripe = new THREE.MeshStandardMaterial({ color: look.stripe ?? (look.team ? TEAM_COLORS[look.team].light : '#f3efe2'), roughness: 0.85 });
    const shorts = new THREE.MeshStandardMaterial({ color: look.shorts ?? '#2c3550', roughness: 0.9 });
    const shoe = new THREE.MeshStandardMaterial({ color: ACCENT_COLORS[av.accent % ACCENT_COLORS.length], roughness: 0.6 });
    const sock = new THREE.MeshStandardMaterial({ color: '#f2f0ea', roughness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: '#1b1410', roughness: 0.4 });
    const white = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 });

    const g = (name: Joint, parent: THREE.Object3D, x: number, y: number, z = 0) => {
      const o = new THREE.Group();
      o.position.set(x, y, z);
      parent.add(o);
      this.j[name] = o;
      return o;
    };
    const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
      const ms = new THREE.Mesh(geo, m);
      ms.position.set(x, y, z);
      ms.castShadow = true;
      parent.add(ms);
      return ms;
    };
    const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 10);

    const hips = g('hips', this.root, 0, 0.68);
    mesh(new THREE.CylinderGeometry(0.135, 0.15, 0.2, 14), shorts, hips, 0, -0.02);
    const spine = g('spine', hips, 0, 0.07);
    const chest = g('chest', spine, 0, 0.12);
    const torso = mesh(cap(0.14, 0.2), shirt, chest, 0, 0.06);
    torso.scale.set(1, 1, 0.74);
    const band = mesh(new THREE.CylinderGeometry(0.143, 0.143, 0.05, 16), stripe, chest, 0, 0.06);
    band.scale.set(1, 1, 0.76);
    this.bulge = mesh(new THREE.SphereGeometry(0.09, 10, 8), shirt, chest, 0, -0.02, 0.09);
    this.bulge.visible = false;
    const neck = g('neck', chest, 0, 0.23);
    mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.07, 10), skin, neck, 0, 0.02);
    mesh(new THREE.TorusGeometry(0.06, 0.015, 6, 14), stripe, neck, 0, -0.01).rotation.x = Math.PI / 2;
    const head = g('head', neck, 0, 0.07);
    const skull = mesh(new THREE.SphereGeometry(0.125, 20, 16), skin, head, 0, 0.12);
    skull.scale.set(1, 1.06, 1);
    for (const sx of [-1, 1]) mesh(new THREE.SphereGeometry(0.03, 8, 6), skin, head, sx * 0.123, 0.11, -0.005).scale.set(0.6, 1, 1);
    mesh(new THREE.SphereGeometry(0.02, 8, 6), skin, head, 0, 0.1, 0.125);
    for (const sx of [-1, 1]) {
      const e = mesh(new THREE.SphereGeometry(0.022, 10, 8), white, head, sx * 0.045, 0.135, 0.105);
      mesh(new THREE.SphereGeometry(0.013, 8, 6), dark, e, 0, 0, 0.014);
      this.eyes.push(e);
      const brow = mesh(new THREE.BoxGeometry(0.045, 0.01, 0.01), hairM, head, sx * 0.047, 0.17, 0.115);
      brow.rotation.z = sx * -0.12;
    }
    this.mouth = mesh(new THREE.TorusGeometry(0.025, 0.007, 6, 12, Math.PI), new THREE.MeshStandardMaterial({ color: '#8a3a32' }), head, 0, 0.07, 0.118);
    this.mouth.rotation.z = Math.PI;
    // hair styles
    const style = av.style % 4;
    if (style === 0 || style === 2) {
      const h = mesh(new THREE.SphereGeometry(0.133, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.48), hairM, head, 0, 0.13, -0.008);
      h.rotation.x = -0.18;
    }
    if (style === 1) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const r = i % 2 ? 0.08 : 0.11;
        mesh(new THREE.SphereGeometry(0.045, 8, 6), hairM, head, Math.cos(a) * r, 0.22 + (i % 3) * 0.01, Math.sin(a) * r - 0.02);
      }
      mesh(new THREE.SphereGeometry(0.06, 8, 6), hairM, head, 0, 0.25, -0.02);
    }
    if (style === 2) {
      // white crocheted skullcap (عرقچين)
      mesh(new THREE.SphereGeometry(0.128, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.32), new THREE.MeshStandardMaterial({ color: '#f4efe2', roughness: 1 }), head, 0, 0.145, -0.02);
    }
    if (style === 3) {
      const h = mesh(new THREE.SphereGeometry(0.137, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hairM, head, 0, 0.125, -0.01);
      h.rotation.x = -0.15;
      mesh(new THREE.BoxGeometry(0.24, 0.26, 0.06), hairM, head, 0, 0.03, -0.1);
      for (const sx of [-1, 1]) mesh(new THREE.BoxGeometry(0.04, 0.2, 0.08), hairM, head, sx * 0.12, 0.05, -0.04);
      mesh(new THREE.BoxGeometry(0.05, 0.02, 0.02), shoe, head, 0.07, 0.23, 0.08);
    }
    this.headMeshes = [...head.children];

    for (const side of ['L', 'R'] as const) {
      const sx = side === 'L' ? 1 : -1;
      const sh = g(side === 'L' ? 'shL' : 'shR', chest, sx * 0.165, 0.18);
      mesh(cap(0.058, 0.07), shirt, sh, 0, -0.06);
      mesh(cap(0.042, 0.16), skin, sh, 0, -0.13);
      const el = g(side === 'L' ? 'elL' : 'elR', sh, 0, -0.24);
      mesh(cap(0.038, 0.15), skin, el, 0, -0.09);
      const hand = new THREE.Group();
      hand.position.set(0, -0.21, 0.01);
      el.add(hand);
      mesh(new THREE.SphereGeometry(0.046, 10, 8), skin, hand).scale.set(0.9, 1.1, 0.8);
      if (side === 'R') this.handR = hand;
      else this.handL = hand;

      const th = g(side === 'L' ? 'thL' : 'thR', hips, sx * 0.075, -0.06);
      mesh(cap(0.072, 0.1), shorts, th, 0, -0.07);
      mesh(cap(0.058, 0.16), skin, th, 0, -0.17);
      const kn = g(side === 'L' ? 'knL' : 'knR', th, 0, -0.3);
      mesh(cap(0.052, 0.2), skin, kn, 0, -0.13);
      mesh(new THREE.CylinderGeometry(0.052, 0.05, 0.07, 10), look.sandals ? skin : sock, kn, 0, -0.25);
      const ft = g(side === 'L' ? 'ftL' : 'ftR', kn, 0, -0.3);
      const s = mesh(new THREE.SphereGeometry(0.065, 12, 8), look.sandals ? new THREE.MeshStandardMaterial({ color: '#2a5f8f' }) : shoe, ft, 0, 0.0, 0.035);
      s.scale.set(0.85, look.sandals ? 0.35 : 0.6, 1.5);
    }

    // overlays: name tag, "?" bubble, possession ring, "you" marker
    this.bubble = new THREE.Sprite(new THREE.SpriteMaterial({ map: questionBubble(), depthTest: false, transparent: true, sizeAttenuation: false }));
    this.bubble.scale.set(0.045, 0.045, 1);
    this.bubble.position.y = 2.05;
    this.bubble.visible = false;
    this.bubble.renderOrder = 10;
    this.root.add(this.bubble);
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.42, 32),
      new THREE.MeshBasicMaterial({ color: '#c6e033', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.02;
    this.ring.visible = false;
    this.root.add(this.ring);
    this.marker = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.14, 4), new THREE.MeshBasicMaterial({ color: '#ffd23f', depthTest: false }));
    this.marker.rotation.x = Math.PI;
    this.marker.position.y = 2.0;
    this.marker.visible = false;
    this.marker.renderOrder = 10;
    this.root.add(this.marker);
  }

  setLabel(text: string, color: string, sub?: string) {
    const key = text + color + (sub ?? '');
    if (key === this.tagKey) return;
    this.tagKey = key;
    if (this.tag) {
      this.root.remove(this.tag);
      (this.tag.material as THREE.SpriteMaterial).map?.dispose();
    }
    // constant on-screen size, so tags never fill the screen in close-ups
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTag(text, color, sub), depthTest: false, transparent: true, sizeAttenuation: false }));
    this.tag.scale.set(0.15, 0.0375, 1);
    this.tag.position.y = 1.68;
    this.tag.renderOrder = 9;
    this.root.add(this.tag);
  }
  showTag(v: boolean) {
    if (this.tag) this.tag.visible = v;
  }
  setOverlay(o: { question?: boolean; ring?: boolean; me?: boolean }) {
    this.bubble.visible = !!o.question;
    this.bulge.visible = !!o.question;
    this.ring.visible = !!o.ring;
    this.marker.visible = !!o.me;
  }
  /** first-person: hide own head so it doesn't block the camera */
  setHeadVisible(v: boolean) {
    for (const m of this.headMeshes) m.visible = v;
  }

  trigger(kind: Action['kind']) {
    const dur = { throw: 0.45, roll: 0.6, pass: 0.4, catch: 0.4, pickup: 0.5, place: 0.55, hit: 1.0 }[kind];
    this.actions = this.actions.filter((a) => a.kind !== kind);
    this.actions.push({ kind, t: 0, dur });
  }
  isActing(kind: Action['kind']) {
    return this.actions.some((a) => a.kind === kind);
  }

  private w(key: string, target: number, dt: number, speed = 10) {
    const v = this.weights.get(key) ?? 0;
    const n = v + (target - v) * (1 - Math.exp(-speed * dt));
    this.weights.set(key, n);
    return n;
  }

  update(dt: number, s: KidState, vel?: { x: number; z: number }) {
    this.time += dt;
    const t = this.time;
    for (const a of this.actions) a.t += dt;
    this.actions = this.actions.filter((a) => a.t < a.dur);
    const act = (k: Action['kind']) => this.actions.find((a) => a.kind === k);

    // ----- locomotion
    const sp = s.eliminated ? 0 : s.speed;
    const amp = Math.min(1, sp / 4.6) * (s.sprinting ? 1.2 : 1);
    const freq = 1.6 + sp * 0.62;
    this.phase += dt * freq * Math.PI;
    const ph = this.phase;
    const p = zeroPose();
    const legSw = Math.sin(ph) * 0.8 * amp;
    p.thL = leg(legSw, 'L');
    p.thR = leg(-legSw, 'R');
    p.knL = [0.12 + amp * (0.25 + 0.95 * Math.max(0, -Math.sin(ph + 0.5))), 0, 0];
    p.knR = [0.12 + amp * (0.25 + 0.95 * Math.max(0, Math.sin(ph + 0.5))), 0, 0];
    p.ftL = [-0.1 * amp + Math.max(0, Math.sin(ph)) * 0.2 * amp, 0, 0];
    p.ftR = [-0.1 * amp + Math.max(0, -Math.sin(ph)) * 0.2 * amp, 0, 0];
    p.hipsY = -0.025 * amp + Math.abs(Math.sin(ph)) * 0.05 * amp;
    p.shL = arm(-legSw * 0.95, 0.1, 'L');
    p.shR = arm(legSw * 0.95, 0.1, 'R');
    p.elL = [-(0.25 + amp * 1.0), 0, 0];
    p.elR = [-(0.25 + amp * 1.0), 0, 0];
    p.spine = [0.05 + amp * 0.22 + (s.sprinting ? 0.1 : 0), 0, 0];
    p.chest = [0, Math.sin(ph) * 0.16 * amp, 0];
    p.hips = [0, -Math.sin(ph) * 0.1 * amp, 0];
    // idle: breathing, weight shifts, looking around
    const idle = 1 - Math.min(1, sp / 0.6);
    p.chest[0] += Math.sin(t * 2.1 + this.seed) * 0.025 * idle;
    p.hips[2] += Math.sin(t * 0.6 + this.seed) * 0.03 * idle;
    p.head = [Math.sin(t * 0.5 + this.seed) * 0.05 * idle, Math.sin(t * 0.37 + this.seed) * 0.45 * idle * idle, 0];
    p.shL[2] += 0.05 * idle;
    p.shR[2] -= 0.05 * idle;

    // lean into turns / accelerations (dodging feels physical)
    if (vel) {
      const ax = (vel.x - this.lastVel.x) / Math.max(dt, 1e-3);
      const az = (vel.z - this.lastVel.y) / Math.max(dt, 1e-3);
      this.lastVel.set(vel.x, vel.z);
      const yaw = this.root.rotation.y;
      const lateral = ax * Math.cos(yaw) - az * Math.sin(yaw);
      this.lean += (Math.max(-0.35, Math.min(0.35, -lateral * 0.02)) - this.lean) * (1 - Math.exp(-6 * dt));
      p.spine[2] = this.lean;
    }

    // ----- air & landing
    if (s.airborne && !this.wasAir) this.landT = 9;
    if (!s.airborne && this.wasAir) this.landT = 0;
    this.wasAir = s.airborne;
    this.landT += dt;
    blend(
      p,
      {
        thL: leg(0.9, 'L'),
        thR: leg(0.35, 'R'),
        knL: [1.3, 0, 0],
        knR: [0.9, 0, 0],
        shL: arm(1.2, 0.5, 'L'),
        shR: arm(1.2, 0.5, 'R'),
        elL: [-0.5, 0, 0],
        elR: [-0.5, 0, 0],
        spine: [0.1, 0, 0],
        hipsY: 0.02,
      },
      this.w('air', s.airborne ? 1 : 0, dt, 14),
    );
    const land = this.landT < 0.32 ? 1 - this.landT / 0.32 : 0;
    blend(p, { hipsY: -0.14, thL: leg(0.55, 'L'), thR: leg(0.55, 'R'), knL: [1.1, 0, 0], knR: [1.1, 0, 0], spine: [0.35, 0, 0] }, land * 0.9);

    // ----- holding / carrying
    blend(p, { shR: arm(0.55, 0.15, 'R'), elR: [-1.45, 0, 0] }, this.w('hold', s.holdingBall && s.charging < 0.05 ? 1 : 0, dt));
    blend(p, { shR: arm(0.9, 0.05, 'R'), elR: [-1.15, 0, 0], shL: arm(0.5, 0.1, 'L'), elL: [-1.2, 0, 0] }, this.w('carry', s.carrying ? 1 : 0, dt));

    // ----- wind-up
    const c = s.charging;
    if (s.chargeStyle === 'roll') {
      blend(
        p,
        {
          hipsY: -0.14 * c,
          thL: leg(0.75 * c, 'L'),
          knL: [0.9 * c, 0, 0],
          thR: leg(-0.35 * c, 'R'),
          knR: [0.7 * c, 0, 0],
          spine: [0.5 * c, 0, 0],
          shR: arm(-1.3 * c, 0.15, 'R'),
          elR: [-0.1, 0, 0],
          shL: arm(0.6 * c, 0.3, 'L'),
          head: [-0.25 * c, 0, 0],
        },
        this.w('charge', c > 0.01 ? 1 : 0, dt, 16),
      );
    } else {
      blend(
        p,
        {
          shR: arm(2.75 * c, 0.25, 'R'),
          elR: [-1.7 * c, 0, 0],
          chest: [0, -0.65 * c, 0],
          spine: [-0.12 * c, -0.15 * c, 0],
          shL: arm(1.3 * c, 0.2, 'L'),
          elL: [-0.3, 0, 0],
          thL: leg(0.35 * c, 'L'),
          thR: leg(-0.2 * c, 'R'),
          knR: [0.35 * c, 0, 0],
          head: [0, 0.55 * c, 0],
        },
        this.w('charge', c > 0.01 ? 1 : 0, dt, 16),
      );
    }

    // ----- one-shot actions
    const th = act('throw');
    if (th) {
      const k = Math.min(1, th.t / 0.16);
      const fade = th.t > 0.25 ? 1 - (th.t - 0.25) / 0.2 : 1;
      blend(
        p,
        {
          shR: arm(2.7 - 2.3 * k, 0.15, 'R'),
          elR: [-1.6 * (1 - k) - 0.1, 0, 0],
          chest: [0, -0.6 + 1.1 * k, 0],
          spine: [-0.12 + 0.55 * k, 0, 0],
          shL: arm(0.8 - 1.2 * k, 0.35, 'L'),
          thL: leg(0.55, 'L'),
          knL: [0.35, 0, 0],
          thR: leg(-0.45 * k, 'R'),
          knR: [0.6 * k, 0, 0],
        },
        fade,
      );
    }
    const rl = act('roll');
    if (rl) {
      const k = Math.min(1, rl.t / 0.22);
      const fade = rl.t > 0.35 ? 1 - (rl.t - 0.35) / 0.25 : 1;
      blend(
        p,
        {
          hipsY: -0.16,
          thL: leg(0.85, 'L'),
          knL: [1.0, 0, 0],
          thR: leg(-0.4, 'R'),
          knR: [0.9, 0, 0],
          spine: [0.6, 0, 0],
          shR: arm(-1.2 + 2.6 * k, 0.1, 'R'),
          elR: [-0.1, 0, 0],
          shL: arm(0.3, 0.45, 'L'),
        },
        fade,
      );
    }
    const pa = act('pass');
    if (pa) {
      const k = Math.min(1, pa.t / 0.15);
      const fade = pa.t > 0.22 ? 1 - (pa.t - 0.22) / 0.18 : 1;
      blend(p, { shR: arm(0.6 + 1.0 * k, 0.15, 'R'), shL: arm(0.6 + 1.0 * k, 0.15, 'L'), elR: [-1.4 * (1 - k), 0, 0], elL: [-1.4 * (1 - k), 0, 0], spine: [0.2 * k, 0, 0] }, fade);
    }
    const ca = act('catch');
    blend(
      p,
      { shR: arm(1.75, 0.3, 'R'), shL: arm(1.75, 0.3, 'L'), elR: [-0.45, 0, 0], elL: [-0.45, 0, 0], spine: [-0.05, 0, 0], head: [-0.15, 0, 0] },
      this.w('catch', s.catching || ca ? 1 : 0, dt, 22),
    );
    const pk = act('pickup');
    if (pk) {
      const k = Math.sin((pk.t / pk.dur) * Math.PI);
      blend(p, { spine: [1.0, 0, 0], hipsY: -0.22, thL: leg(0.9, 'L'), thR: leg(0.4, 'R'), knL: [1.2, 0, 0], knR: [1.0, 0, 0], shR: arm(0.7, 0.05, 'R'), elR: [-0.2, 0, 0], head: [0.3, 0, 0] }, k);
    }
    const pl = act('place');
    if (pl) {
      const k = Math.sin((pl.t / pl.dur) * Math.PI);
      blend(p, { spine: [0.95, 0, 0], hipsY: -0.3, thL: leg(1.2, 'L'), thR: leg(0.2, 'R'), knL: [1.6, 0, 0], knR: [1.7, 0, 0], shR: arm(0.95, 0.05, 'R'), elR: [-0.1, 0, 0], head: [0.4, 0, 0] }, k);
    }
    const hit = act('hit');
    if (hit) {
      const k = Math.min(1, hit.t / 0.15);
      blend(p, { spine: [-0.55 * k, 0, 0.2], shL: arm(0.4, 1.1, 'L'), shR: arm(0.4, 1.1, 'R'), elL: [-0.3, 0, 0], elR: [-0.3, 0, 0], head: [-0.4, 0, 0], thL: leg(0.5, 'L'), knL: [0.6, 0, 0], hipsY: -0.1 * k }, 1);
    }

    // ----- states
    blend(
      p,
      {
        hipsY: -0.4,
        thL: leg(1.45, 'L', 0.15),
        thR: leg(1.45, 'R', 0.15),
        knL: [1.75, 0, 0],
        knR: [1.75, 0, 0],
        shL: arm(0.95, 0.05, 'L'),
        shR: arm(0.95, 0.05, 'R'),
        elL: [-1.05, 0, 0],
        elR: [-1.05, 0, 0],
        spine: [0.35 + Math.sin(t * 0.8) * 0.04, 0, 0],
        head: [0.35 + Math.sin(t * 0.3 + this.seed) * 0.25, Math.sin(t * 0.2 + this.seed) * 0.3, 0],
      },
      this.w('sit', (s.eliminated || s.sitting) && !hit ? 1 : 0, dt, 5),
    );
    blend(p, { spine: [0.45, 0, 0], shL: arm(0.5, -0.15, 'L'), shR: arm(0.5, -0.15, 'R'), elL: [-1.75, 0, 0], elR: [-1.75, 0, 0], head: [0.15, 0, 0] }, this.w('huddle', s.huddle ? 1 : 0, dt, 8));
    const cel = this.w('celebrate', s.mood === 'celebrate' ? 1 : 0, dt, 6);
    blend(p, { shL: arm(2.9 + Math.sin(t * 9) * 0.25, 0.35, 'L'), shR: arm(2.9 + Math.sin(t * 9 + 1) * 0.25, 0.35, 'R'), elL: [-0.2, 0, 0], elR: [-0.2, 0, 0], head: [-0.25, 0, 0], spine: [-0.1, 0, 0] }, cel);
    blend(p, { head: [0.55, 0, 0], spine: [0.3, 0, 0], shL: arm(0.1, 0.02, 'L'), shR: arm(0.1, 0.02, 'R'), elL: [-0.1, 0, 0], elR: [-0.1, 0, 0] }, this.w('sad', s.mood === 'sad' ? 1 : 0, dt, 4));

    // intro gestures
    const kneel = this.w('kneel', s.kneel ?? 0, dt, 5);
    blend(p, { hipsY: -0.33, thL: leg(1.35, 'L'), knL: [1.45, 0, 0], thR: leg(-0.05, 'R'), knR: [1.65, 0, 0], ftR: [0.6, 0, 0], spine: [0.42, 0, 0], head: [0.35, 0, 0] }, kneel);
    blend(p, { shR: arm(1.05, 0.1, 'R'), elR: [-0.15, 0, 0], spine: [0.75, 0, 0] }, this.w('reach', s.reach ?? 0, dt, 8));
    blend(p, { shR: arm(2.7, 0.4, 'R'), elR: [-0.6 - Math.sin(t * 10) * 0.45, 0, 0] }, this.w('wave', s.wave ?? 0, dt, 8));
    blend(p, { shR: arm(2.45, 0.6, 'R'), elR: [-2.1, 0, 0], head: [0.4, -0.2, 0.1], spine: [0.25, 0, 0] }, this.w('frus', s.frustrated ?? 0, dt, 6));
    blend(p, { head: [0.55, 0, 0] }, this.w('look', s.lookDown ?? 0, dt, 6));

    // celebration hop
    const hop = cel > 0.3 ? Math.abs(Math.sin(t * 5.5)) * 0.22 * cel : 0;

    // ----- apply with damping (fast actions get a stiffer spring)
    const stiff = th || pa || ca || hit ? 34 : 16;
    const k = 1 - Math.exp(-stiff * dt);
    this.cur.hipsY += (p.hipsY - this.cur.hipsY) * k;
    for (const jn of JOINTS) {
      const a = this.cur[jn];
      const b = p[jn];
      a[0] += (b[0] - a[0]) * k;
      a[1] += (b[1] - a[1]) * k;
      a[2] += (b[2] - a[2]) * k;
      this.j[jn].rotation.set(a[0], a[1], a[2]);
    }
    this.j.hips.position.y = 0.68 + this.cur.hipsY + hop;

    // face: blinking, mood
    this.blinkAt -= dt;
    const blink = this.blinkAt < 0 && this.blinkAt > -0.12;
    if (this.blinkAt < -0.12) this.blinkAt = 2.5 + Math.random() * 3.5;
    for (const e of this.eyes) e.scale.y = blink || s.eliminated ? 0.25 : 1;
    const happy = s.mood === 'celebrate' || (s.wave ?? 0) > 0.5;
    const unhappy = s.mood === 'sad' || s.eliminated || (s.frustrated ?? 0) > 0.5;
    this.mouth.rotation.z = unhappy ? 0 : Math.PI;
    this.mouth.position.y = unhappy ? 0.06 : 0.07;
    this.mouth.scale.set(happy ? 1.4 : 1, happy ? 1.6 : 1, 1);
    if (this.marker.visible) this.marker.position.y = 2.0 + Math.sin(t * 4) * 0.05;
    this.ring.rotation.z = t * 1.5;
  }

  pose(): Pose {
    return copyPose(this.cur);
  }

  dispose() {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
    });
  }
}
