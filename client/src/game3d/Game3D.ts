/**
 * The 3D presentation layer for سبع سيفونات. It renders the authoritative game
 * state (server snapshots online, the local engine offline), turns the
 * player's camera-relative input into the same intents the 2D client sends,
 * and adds the cinematic layer: intro, team introductions, event cameras,
 * and victory/defeat sequences.
 */
import * as THREE from 'three';
import {
  PHYS,
  SQUARES,
  STACK,
  TEAM_COLORS,
  dist,
  lineXFor,
  type Avatar,
  type Difficulty,
  type GameAction,
  type GameEvent,
  type Snapshot,
  type TeamId,
} from '@shared/index';
import { damp, dampAngle, fromV, toV, wx, wz, yawFromFacing, S } from './coords';
import { World3D, groundHeightAt, type Quality } from './World3D';
import { Kid3D, type KidState } from './Kid3D';
import { BALL_RADIUS, CAP_HEIGHT, Particles, makeBall, makeCap } from './Props3D';
import { CameraRig, type CamMode } from './CameraRig';
import { Input3D } from './Input3D';
import { Intro } from './Intro';
import { softDot } from './textures';
import { sfx } from '../game/audio';
import type { Transport } from '../game/GameView';

export type Stage = 'intro' | 'countdown' | 'playing' | 'ended';
export interface RosterEntry {
  id: string;
  name: string;
  team: TeamId;
  avatar: Avatar;
}
export interface Game3DOptions {
  canvas: HTMLCanvasElement;
  difficulty: Difficulty;
  roster: RosterEntry[];
  myId: string | null;
  transport: Transport;
  quality: Quality;
  camMode: CamMode;
  sensitivity: number;
  invertY: boolean;
  introSeed: number;
  inputHz?: number;
  onEvent?: (e: GameEvent, s: Snapshot | null) => void;
  onToast?: (text: string) => void;
}

const pingpong = (t: number) => {
  const p = (t / 0.9) % 2;
  return p < 1 ? p : 2 - p;
};
const ERRORS: Record<string, string> = {
  'need a teammate close by': 'لازم زميل قريب منك حتى تخبّي الكرة',
  cooldown: 'انتظر قليلاً قبل المحاولة مرة أخرى',
  'no teammate': 'ما عندك زميل تمرر له',
  'too soon': 'لحظة… استلم الكرة أولاً',
  'already hidden': 'الكرة مخبأة أصلاً',
};

export class Game3D {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  world: World3D;
  rig: CameraRig;
  input: Input3D;
  particles: Particles;
  kids = new Map<string, Kid3D>();
  caps: THREE.Mesh[] = [];
  ball: THREE.Mesh;
  intro: Intro;
  stage: Stage | null = null;
  snap: Snapshot | null = null;
  private chargeStart: number | null = null;
  private chargeVis = new Map<string, number>();
  private hitHold = new Map<string, { until: number; pos: THREE.Vector3 }>();
  private capSpin = new Map<number, { last: THREE.Vector3; rot: number }>();
  private ballLast = new THREE.Vector3();
  private cine: { kind: 'stack' | 'me-hit'; until: number; at: THREE.Vector3 } | null = null;
  private highlight: THREE.Mesh[] = [];
  private inputAcc = 0;
  private stepAcc = 0;
  private stageT = 0;
  private endT = 0;
  private spectateIdx = 0;
  private time = 0;
  private disposed = false;
  private stackBase = toV(STACK.x, STACK.y);

  constructor(private o: Game3DOptions) {
    const r = new THREE.WebGLRenderer({ canvas: o.canvas, antialias: o.quality === 'high', powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, o.quality === 'high' ? 1.75 : 1));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    this.renderer = r;
    this.world = new World3D(this.scene, lineXFor(o.difficulty), o.quality);
    this.world.applyEnvironment(r);
    this.rig = new CameraRig(1, this.world.colliders);
    this.rig.mode = o.camMode;
    this.particles = new Particles(this.scene, softDot());
    for (let i = 1; i <= 7; i++) {
      const c = makeCap(i);
      c.position.copy(this.stackBase).setY(CAP_HEIGHT / 2 + (i - 1) * CAP_HEIGHT);
      this.scene.add(c);
      this.caps.push(c);
    }
    this.ball = makeBall();
    this.scene.add(this.ball);
    for (const s of SQUARES) {
      const q = new THREE.Mesh(
        new THREE.PlaneGeometry(1.2, 1.2),
        new THREE.MeshBasicMaterial({ color: '#ffe08a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      q.rotation.x = -Math.PI / 2;
      q.position.set(wx(s.x), 0.012, wz(s.y));
      q.visible = false;
      this.scene.add(q);
      this.highlight.push(q);
    }
    for (const p of o.roster) this.kid(p.id, p.name, p.team, p.avatar);
    this.intro = new Intro(
      {
        scene: this.scene,
        world: this.world,
        rig: this.rig,
        particles: this.particles,
        kids: this.kids,
        roster: o.roster.map((p) => ({ id: p.id, team: p.team })),
        caps: this.caps,
        ball: this.ball,
        groundAt: groundHeightAt,
      },
      o.introSeed,
    );
    this.input = new Input3D({
      throwDown: () => this.throwDown(),
      throwUp: () => this.throwUp(),
      pass: () => this.pass(),
      hide: () => this.act({ type: 'hide' }),
      jump: () => this.act({ type: 'jump' }),
      catchBall: () => this.act({ type: 'catch' }),
      toggleCamera: () => this.toggleCamera(),
      nextSpectate: () => this.spectateIdx++,
      look: (dx, dy) => this.rig.look(dx, dy),
    });
    this.input.sensitivity = 0.0024 * o.sensitivity;
    this.input.invertY = o.invertY;
    this.input.attach(o.canvas);
  }

  private kid(id: string, name: string, team: TeamId, avatar: Avatar) {
    let k = this.kids.get(id);
    if (!k) {
      k = new Kid3D({ avatar, team });
      k.setLabel(name, TEAM_COLORS[team].dark);
      this.scene.add(k.root);
      this.kids.set(id, k);
    }
    return k;
  }

  setMyId(id: string | null) {
    if (id !== this.o.myId) {
      this.chargeStart = null;
      this.o.myId = id;
    }
  }

  setOptions(p: { camMode?: CamMode; sensitivity?: number; invertY?: boolean }) {
    if (p.camMode) this.rig.mode = p.camMode;
    if (p.sensitivity) this.input.sensitivity = 0.0024 * p.sensitivity;
    if (p.invertY !== undefined) this.input.invertY = p.invertY;
  }

  // ------------------------------------------------------------- actions
  private me() {
    return this.snap?.players.find((p) => p.id === this.o.myId);
  }
  private canThrow() {
    const s = this.snap;
    const me = this.me();
    if (!s || !me || me.status !== 'active' || this.stage !== 'playing') return false;
    if (s.phase === 'throwing') return s.throwTurn?.playerId === me.id;
    return s.phase === 'chase' && s.ball.holderId === me.id;
  }
  async act(a: GameAction) {
    if (!this.o.myId || this.stage !== 'playing') return;
    const res = await this.o.transport.action(this.o.myId, a);
    if (res && !res.ok && res.error && ERRORS[res.error]) this.o.onToast?.(ERRORS[res.error]);
  }
  throwDown() {
    sfx.ensure();
    if (this.canThrow()) this.chargeStart = performance.now();
    else {
      const s = this.snap;
      const me = this.me();
      if (s && me && s.phase === 'chase' && me.team === s.rebuildTeam && me.status === 'active') {
        this.kids.get(me.id)?.trigger('catch');
        this.act({ type: 'catch' });
      }
    }
  }
  throwUp() {
    if (this.chargeStart === null) return;
    const held = (performance.now() - this.chargeStart) / 1000;
    this.chargeStart = null;
    const s = this.snap;
    if (!s || !this.canThrow()) return;
    const p = pingpong(held);
    const aim = this.aimPoint();
    this.act({ type: 'throw', power: s.phase === 'throwing' ? p : 0.35 + p * 0.65, ax: aim.x, ay: aim.y });
  }
  pass() {
    const aim = this.aimPoint();
    this.act({ type: 'pass', ax: aim.x, ay: aim.y });
  }
  toggleCamera() {
    this.rig.mode = this.rig.mode === 'tpp' ? 'fpp' : 'tpp';
    return this.rig.mode;
  }

  /** where the player is aiming, in game coordinates (no guideline is ever drawn) */
  private aimPoint() {
    const me = this.me();
    const f = this.rig.forward();
    if (!me) return { x: STACK.x, y: STACK.y };
    if (this.snap?.phase === 'throwing') return { x: me.x + f.x * 400, y: me.y + f.z * 400 };
    const g = this.rig.groundAim(new THREE.Vector3());
    let ax = me.x + f.x * PHYS.attackRange;
    let ay = me.y + f.z * PHYS.attackRange;
    if (g) {
      const gp = fromV(g);
      const d = dist(me.x, me.y, gp.x, gp.y);
      const ux = (gp.x - me.x) / Math.max(1, d);
      const uy = (gp.y - me.y) / Math.max(1, d);
      const r = Math.max(70, Math.min(PHYS.attackRange, d));
      ax = me.x + ux * r;
      ay = me.y + uy * r;
    }
    return { x: ax, y: ay };
  }

  // ------------------------------------------------------------- frame
  hud() {
    const me = this.me();
    const charging = this.chargeStart !== null;
    const spect = me?.status === 'eliminated' ? this.spectateTarget()?.name : undefined;
    return {
      power: charging ? pingpong((performance.now() - this.chargeStart!) / 1000) : null,
      stamina: me?.stamina ?? 100,
      sprinting: !!me?.sprinting,
      camMode: this.rig.mode,
      spectating: spect,
      aimDot: charging && this.rig.mode === 'tpp',
    };
  }

  private spectateTarget() {
    const s = this.snap;
    const me = this.me();
    if (!s) return undefined;
    const pool = s.players.filter((p) => p.status === 'active' && (!me || p.team === me.team));
    const any = pool.length ? pool : s.players.filter((p) => p.status === 'active');
    return any.length ? any[this.spectateIdx % any.length] : undefined;
  }

  frame(dt: number, stage: Stage, stageTime: number, snap: Snapshot | null, events: GameEvent[]) {
    if (this.disposed) return;
    this.time += dt;
    const prev = this.stage;
    if (stage !== prev) {
      if (prev === 'intro' || (prev === null && stage !== 'intro')) this.intro.finish();
      if (stage === 'countdown') sfx.sting();
      if (stage === 'playing' && prev) sfx.play('whistle');
      if (stage === 'ended') this.endT = 0;
      this.stage = stage;
    }
    this.stageT = stageTime;
    if (snap) this.snap = snap;
    this.resize();

    if (stage === 'intro') {
      this.intro.update(stageTime, dt);
    } else {
      this.intro.spectate(dt);
      for (const e of events) this.onEvent(e);
      if (this.snap) this.sync(dt);
      if (stage === 'playing') this.sendInput(dt);
      this.camera(dt);
    }
    this.world.update(this.time, dt);
    this.particles.update(dt);
    if (stage === 'intro') this.rig.update(dt, null, null);
    this.renderer.render(this.scene, this.rig.camera);
  }

  private resize() {
    const c = this.o.canvas;
    const w = c.clientWidth;
    const h = c.clientHeight;
    const size = this.renderer.getSize(new THREE.Vector2());
    if (w > 0 && h > 0 && (size.x !== w || size.y !== h)) {
      this.renderer.setSize(w, h, false);
      this.rig.camera.aspect = w / h;
      this.rig.camera.updateProjectionMatrix();
    }
  }

  private sendInput(dt: number) {
    const me = this.me();
    if (!me || !this.o.myId) return;
    this.inputAcc += dt;
    const hz = this.o.inputHz;
    if (hz && this.inputAcc < 1 / hz) return;
    this.inputAcc = 0;
    const m = this.input.move();
    const yaw = this.rig.yaw;
    // camera-relative → world (game) direction
    let mx = Math.sin(yaw) * m.f - Math.cos(yaw) * m.r;
    let my = Math.cos(yaw) * m.f + Math.sin(yaw) * m.r;
    const l = Math.hypot(mx, my);
    if (l > 1) {
      mx /= l;
      my /= l;
    }
    if (me.status !== 'active') mx = my = 0;
    const aim = this.aimPoint();
    this.o.transport.setInput(this.o.myId, { mx, my, ax: aim.x, ay: aim.y, sprint: this.input.sprint(), charging: this.chargeStart !== null });
    // footsteps
    if (me.status === 'active' && (mx || my) && me.z < 1 && this.snap?.phase === 'chase') {
      this.stepAcc += 1 / (hz || 60);
      if (this.stepAcc > (me.sprinting ? 0.2 : 0.28)) {
        this.stepAcc = 0;
        sfx.play('step', me.x);
      }
    }
  }

  // ------------------------------------------------------------- events
  private onEvent(e: GameEvent) {
    const s = this.snap;
    const kid = (id: string) => this.kids.get(id);
    const now = this.time;
    switch (e.type) {
      case 'sound':
        sfx.play(e.name, e.x);
        break;
      case 'turn':
        // face the stack when it's my turn to throw
        if (e.playerId === this.o.myId) {
          const me = this.kids.get(e.playerId);
          const from = me ? me.root.position : this.stackBase;
          this.rig.yaw = Math.atan2(this.stackBase.x - from.x, this.stackBase.z - from.z);
          this.rig.pitch = 0.22;
        }
        break;
      case 'throw':
        kid(e.playerId)?.trigger(e.kind === 'stack' ? 'roll' : e.kind === 'pass' ? 'pass' : 'throw');
        break;
      case 'capPicked':
        kid(e.playerId)?.trigger('pickup');
        break;
      case 'capPlaced': {
        kid(e.playerId)?.trigger('place');
        const sq = SQUARES.find((q) => q.id === e.squareId)!;
        this.particles.burst(toV(sq.x, sq.y, 2), new THREE.Color('#fbf9f0'), 18, 0.7, 0.8);
        break;
      }
      case 'catch':
      case 'intercept':
        kid(e.playerId)?.trigger('catch');
        break;
      case 'hit': {
        const k = kid(e.victimId);
        if (k) {
          k.trigger('hit');
          this.hitHold.set(e.victimId, { until: now + 1.0, pos: k.root.position.clone() });
          this.particles.burst(k.root.position.clone().setY(0.9), new THREE.Color('#d6ef4a'), 22, 1.6, 0.6, 0.6);
          this.particles.burst(k.root.position.clone().setY(0.05), new THREE.Color('#c9b89a'), 16, 1.0, 0.3, 0.8);
          const d = k.root.position.distanceTo(this.rig.camera.position);
          this.rig.shake(Math.max(0.02, 0.22 - d * 0.012));
          if (e.victimId === this.o.myId) this.cine = { kind: 'me-hit', until: now + 1.8, at: k.root.position.clone() };
        }
        break;
      }
      case 'stackHit':
        this.cine = { kind: 'stack', until: now + 1.15, at: this.stackBase.clone() };
        this.particles.burst(this.stackBase.clone().setY(0.15), new THREE.Color('#ffb84a'), 26, 1.6, 1.2, 0.8);
        this.particles.burst(this.stackBase.clone().setY(0.05), new THREE.Color('#fbf9f0'), 20, 1.0, 0.5, 1);
        this.rig.shake(0.12);
        break;
      case 'hideStart':
        for (const id of e.members) {
          const k = kid(id);
          if (k) this.particles.burst(k.root.position.clone().setY(1), new THREE.Color('#ffffff'), 6, 0.6, 0.5, 0.5);
        }
        break;
    }
    this.o.onEvent?.(e, s);
  }

  // --------------------------------------------------------------- sync
  private sync(dt: number) {
    const s = this.snap!;
    const now = this.time;
    const myId = this.o.myId;
    const ended = this.stage === 'ended';
    for (const p of s.players) {
      const k = this.kid(p.id, p.name, p.team, p.avatar);
      k.root.visible = true;
      const target = toV(p.x, p.y, p.z);
      target.y += groundHeightAt(target.z);
      const hold = this.hitHold.get(p.id);
      if (hold) {
        if (now < hold.until) target.copy(hold.pos);
        else {
          this.hitHold.delete(p.id);
          this.particles.burst(k.root.position.clone().setY(0.5), new THREE.Color('#d8cbb0'), 14, 0.8, 0.4, 0.6);
        }
      }
      const far = k.root.position.distanceTo(target) > 3;
      if (far) {
        if (p.status === 'eliminated') this.particles.burst(target.clone().setY(0.4), new THREE.Color('#d8cbb0'), 14, 0.8, 0.4, 0.6);
        k.root.position.copy(target);
      } else {
        k.root.position.x = damp(k.root.position.x, target.x, 18, dt);
        k.root.position.z = damp(k.root.position.z, target.z, 18, dt);
        k.root.position.y = damp(k.root.position.y, target.y, 28, dt);
      }
      const speed = Math.hypot(p.vx, p.vy) * S;
      let yaw = yawFromFacing(p.facing);
      if (p.status === 'eliminated' && !hold) yaw = Math.PI; // sit facing the street
      k.root.rotation.y = far ? yaw : dampAngle(k.root.rotation.y, yaw, 12, dt);
      let ch = this.chargeVis.get(p.id) ?? 0;
      if (p.id === myId) ch = this.chargeStart !== null ? Math.min(1, (performance.now() - this.chargeStart) / 350) : 0;
      else ch = p.charging ? Math.min(1, ch + dt / 0.45) : 0;
      this.chargeVis.set(p.id, ch);
      const visibleHolder = s.ball.visible && s.ball.state === 'held' && s.ball.holderId === p.id;
      const st: KidState = {
        speed: this.stage === 'countdown' ? 0 : speed,
        sprinting: p.sprinting,
        airborne: p.z > 1,
        charging: ch,
        chargeStyle: s.phase === 'throwing' ? 'roll' : 'overhand',
        holdingBall: visibleHolder,
        carrying: p.carryingCap !== null,
        catching: p.catching,
        eliminated: p.status === 'eliminated' && !hold,
        huddle: p.inHuddle,
        mood: ended && s.winner ? (p.team === s.winner ? 'celebrate' : 'sad') : 'none',
      };
      k.update(dt, st, { x: p.vx * S, z: p.vy * S });
      k.setLabel(p.name, p.status === 'eliminated' ? '#444' : TEAM_COLORS[p.team].dark, p.status === 'eliminated' ? 'مُقصى — بالسجن' : !p.connected ? 'انقطع — يلعب عنه الكمبيوتر' : undefined);
      const hiddenQ = s.hidden.active && p.inHuddle && !visibleHolder;
      k.setOverlay({ question: hiddenQ, ring: visibleHolder && s.phase === 'chase', me: p.id === myId && p.status === 'active' && this.rig.mode === 'tpp' });
      k.setHeadVisible(!(p.id === myId && this.rig.mode === 'fpp' && p.status === 'active'));
      k.showTag(!(p.id === myId && this.rig.mode === 'fpp'));
    }

    // caps
    let stackIdx = 0;
    for (const c of s.caps) {
      const mesh = this.caps[c.id - 1];
      mesh.visible = true;
      if (c.state === 'stacked') {
        mesh.position.copy(this.stackBase).setY(CAP_HEIGHT / 2 + stackIdx * CAP_HEIGHT * 0.96);
        mesh.quaternion.identity();
        mesh.rotation.y = stackIdx * 0.6;
        stackIdx++;
        continue;
      }
      if (c.state === 'carried') {
        const k = c.carrierId ? this.kids.get(c.carrierId) : undefined;
        if (k) {
          k.handR.getWorldPosition(mesh.position);
          mesh.position.y += 0.02;
          mesh.rotation.set(0.4, k.root.rotation.y, 0);
        }
        continue;
      }
      const target = c.state === 'placed' && c.squareId ? toV(SQUARES[c.squareId - 1].x, SQUARES[c.squareId - 1].y) : toV(c.x, c.y);
      target.y = CAP_HEIGHT / 2 + groundHeightAt(target.z);
      const sp = this.capSpin.get(c.id) ?? { last: target.clone(), rot: 0 };
      const moved = sp.last.distanceTo(target);
      if (moved > 0.6 || c.state === 'placed') mesh.position.copy(target);
      else mesh.position.lerp(target, 1 - Math.exp(-20 * dt));
      if (c.state === 'loose') sp.rot += moved * 8;
      sp.last.copy(target);
      this.capSpin.set(c.id, sp);
      mesh.quaternion.identity();
      mesh.rotation.y = c.state === 'placed' ? 0 : sp.rot;
      if (c.state === 'loose' && moved > 0.01) mesh.rotation.x = Math.sin(sp.rot) * 0.3;
    }

    // ball
    const b = s.ball;
    this.ball.visible = b.visible;
    if (b.visible) {
      if (b.state === 'held') {
        const k = b.holderId ? this.kids.get(b.holderId) : undefined;
        if (k) {
          k.handR.getWorldPosition(this.ball.position);
          this.ball.position.y += 0.03;
        }
      } else {
        const target = toV(b.x, b.y, b.state === 'ground' ? 0 : b.h);
        target.y = b.state === 'ground' ? BALL_RADIUS + groundHeightAt(target.z) : Math.max(BALL_RADIUS, target.y);
        const d = this.ballLast.distanceTo(target);
        if (d > 2) this.ball.position.copy(target);
        else this.ball.position.lerp(target, 1 - Math.exp(-30 * dt));
        // rolling spin
        const mv = target.clone().sub(this.ballLast);
        if (mv.lengthSq() > 1e-6) {
          const axis = new THREE.Vector3(mv.z, 0, -mv.x).normalize();
          this.ball.rotateOnWorldAxis(axis, mv.length() / BALL_RADIUS);
        }
      }
      this.ballLast.copy(this.ball.position);
    }

    // highlight free squares for my carried cap
    const me = this.me();
    for (const [i, q] of this.highlight.entries()) {
      const sq = SQUARES[i];
      const filled = s.caps.some((c) => c.state === 'placed' && c.squareId === sq.id);
      const show = !!me?.carryingCap && !filled && (!s.requireMatch || sq.id === me.carryingCap) && s.phase === 'chase';
      q.visible = show;
      (q.material as THREE.MeshBasicMaterial).opacity = show ? 0.18 + Math.sin(now * 6) * 0.08 : 0;
    }
  }

  // -------------------------------------------------------------- camera
  private camera(dt: number) {
    const s = this.snap;
    const now = this.time;
    const meView = this.me();
    const myKid = this.o.myId ? this.kids.get(this.o.myId) : undefined;
    let focusKid = myKid;
    let moveDir: { x: number; z: number } | null = meView ? { x: meView.vx * S, z: meView.vy * S } : null;
    if (meView?.status === 'eliminated' && !this.hitHold.has(meView.id)) {
      const t = this.spectateTarget();
      focusKid = t ? this.kids.get(t.id) : myKid;
      moveDir = t ? { x: t.vx * S, z: t.vy * S } : null;
    }
    this.rig.aim = damp(this.rig.aim, this.chargeStart !== null ? 1 : 0, 9, dt);

    if (this.stage === 'countdown' && s) {
      // team introductions: sweep across each team's lineup, then settle behind the player
      const t = this.stageT;
      const team: TeamId | null = t < 1.8 ? 'A' : t < 3.6 ? 'B' : null;
      if (team) {
        const pts = s.players.filter((p) => p.team === team).map((p) => toV(p.x, p.y));
        const c = pts.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, pts.length));
        const k = (t % 1.8) / 1.8;
        this.rig.cinematic(c.clone().add(new THREE.Vector3(2.6 + k * 0.6, 1.2, (team === 'A' ? -1 : 1) * (1.4 + k))), c.clone().add(new THREE.Vector3(0, 0.9, 0)), 42);
        if (t < 0.05) this.rig.cut();
      }
      if (myKid) this.rig.yaw = Math.PI / 2; // face the stack when control starts
    }
    if (this.cine && now < this.cine.until && this.stage === 'playing') {
      const a = this.cine.at;
      if (this.cine.kind === 'stack') {
        this.rig.cinematic(a.clone().add(new THREE.Vector3(-1.6, 0.45, 1.9)), a.clone().add(new THREE.Vector3(0.6, 0.2, -0.3)), 46);
      } else {
        const ang = (1.8 - (this.cine.until - now)) * 0.8;
        this.rig.cinematic(a.clone().add(new THREE.Vector3(Math.cos(ang) * 2.4, 1.3, Math.sin(ang) * 2.4)), a.clone().add(new THREE.Vector3(0, 0.7, 0)), 45);
      }
    } else if (this.cine && now >= this.cine.until) this.cine = null;

    if (this.stage === 'ended' && s?.winner) {
      this.endT += dt;
      const win = s.players.filter((p) => p.team === s.winner).map((p) => this.kids.get(p.id)!.root.position);
      const c = win.reduce((a, b) => a.clone().add(b), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, win.length));
      const ang = this.endT * 0.35;
      this.rig.cinematic(c.clone().add(new THREE.Vector3(Math.cos(ang) * 4.2, 1.6, Math.sin(ang) * 4.2)), c.clone().add(new THREE.Vector3(0, 0.9, 0)), 44);
    }
    const focus = focusKid ? focusKid.root.position.clone() : this.stackBase.clone().add(new THREE.Vector3(-6, 0, 0));
    this.rig.update(dt, focus, moveDir);
  }

  dispose() {
    this.disposed = true;
    this.input.detach();
    this.intro.dispose();
    sfx.stopMusic();
    this.renderer.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
    });
  }
}
