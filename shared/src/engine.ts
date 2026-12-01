/**
 * سبع سيفونات — authoritative game simulation.
 *
 * The same engine runs on the server for online rooms (the only source of truth
 * for hits, cap placement and the winner) and in the browser for local games.
 * Controllers (humans or bots) only submit *intents*: a movement vector, an aim
 * point and discrete actions. All positions, collisions and results are
 * computed here.
 */
import {
  BALL_R,
  BOUNDS,
  CAP_R,
  DEFAULT_TEAM_NAMES,
  DIFFICULTY,
  PHYS,
  PLAYER_R,
  PRISON,
  SPEED,
  JUMP,
  STAMINA,
  SQUARE,
  SQUARES,
  STACK,
  STACK_R,
  lineXFor,
} from './constants';
import { clamp, dist, gauss, mulberry32, type Rng } from './rng';
import { runBots, type BotMemory } from './bots';
import type {
  EndReason,
  GameAction,
  GameConfig,
  GameEvent,
  Phase,
  PlayerInit,
  PlayerInput,
  PlayerStats,
  Snapshot,
  SoundName,
  TeamId,
} from './types';

export interface PlayerState {
  id: string;
  name: string;
  team: TeamId;
  avatar: PlayerInit['avatar'];
  isBot: boolean;
  userId: number | null;
  connected: boolean;
  x: number;
  y: number;
  z: number;
  vz: number;
  vx: number;
  vy: number;
  facing: number;
  sprinting: boolean;
  stamina: number;
  jumpReadyAt: number;
  status: 'active' | 'eliminated';
  carryingCap: number | null;
  catchUntil: number;
  catchReadyAt: number;
  ballReadyAt: number;
  stats: PlayerStats;
  prisonSlot: number;
}

export interface BallState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  state: 'held' | 'air' | 'ground';
  holderId: string | null;
  thrownBy: string | null;
  kind: 'stack' | 'attack' | 'pass' | 'kick' | null;
  airLeft: number;
  airTotal: number;
  thrownAt: number;
  lastKickAt: number;
}

export interface CapState {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  state: 'stacked' | 'loose' | 'carried' | 'placed';
  carrierId: string | null;
  squareId: number | null;
}

export interface HiddenState {
  active: boolean;
  holderId: string | null;
  members: string[];
  until: number;
  readyAt: number;
}

export interface ThrowTurn {
  team: TeamId;
  playerId: string;
  startedAt: number;
  throwsTaken: number;
  thrown: boolean;
}

export const ZERO_INPUT: PlayerInput = { mx: 0, my: 0, ax: STACK.x, ay: STACK.y };

export interface ActionResult {
  ok: boolean;
  error?: string;
}

export class Game {
  cfg: GameConfig;
  rng: Rng;
  seed: number;
  time = 0;
  phase: Phase = 'throwing';
  phaseStartedAt = 0;
  lineX: number;
  requireMatch: boolean;
  players: PlayerState[] = [];
  ball: BallState;
  caps: CapState[] = [];
  hidden: HiddenState = { active: false, holderId: null, members: [], until: 0, readyAt: 0 };
  rebuildTeam: TeamId | null = null;
  turn: ThrowTurn | null = null;
  rotation: Record<TeamId, number> = { A: 0, B: 0 };
  totalThrows = 0;
  winner: TeamId | null = null;
  endReason: EndReason | null = null;
  inputs = new Map<string, PlayerInput>();
  events: GameEvent[] = [];
  botMemory = new Map<string, BotMemory>();

  constructor(cfg: Partial<GameConfig> & { difficulty: GameConfig['difficulty'] }, players: PlayerInit[], seed = Date.now()) {
    this.cfg = {
      chaseLimit: 240,
      turnTime: 15,
      firstTeam: 'A',
      teamNames: { ...DEFAULT_TEAM_NAMES },
      ...cfg,
    };
    this.seed = seed >>> 0;
    this.rng = mulberry32(this.seed);
    this.lineX = lineXFor(this.cfg.difficulty);
    this.requireMatch = DIFFICULTY[this.cfg.difficulty].requireMatch;
    for (const p of players) {
      this.players.push({
        id: p.id,
        name: p.name,
        team: p.team,
        avatar: p.avatar,
        isBot: p.isBot,
        userId: p.userId ?? null,
        connected: true,
        x: 0,
        y: 0,
        z: 0,
        vz: 0,
        vx: 0,
        vy: 0,
        facing: 0,
        sprinting: false,
        stamina: STAMINA.max,
        jumpReadyAt: 0,
        status: 'active',
        carryingCap: null,
        catchUntil: -1,
        catchReadyAt: 0,
        ballReadyAt: 0,
        stats: { hits: 0, caps: 0, throws: 0, catches: 0 },
        prisonSlot: -1,
      });
    }
    this.ball = {
      x: 0, y: 0, vx: 0, vy: 0, z: 0, state: 'held', holderId: null, thrownBy: null,
      kind: null, airLeft: 0, airTotal: 0, thrownAt: 0, lastKickAt: 0,
    };
    for (let i = 1; i <= 7; i++) {
      this.caps.push({ id: i, x: STACK.x, y: STACK.y, vx: 0, vy: 0, state: 'stacked', carrierId: null, squareId: null });
    }
    this.startTurn(this.cfg.firstTeam);
  }

  // ------------------------------------------------------------------ helpers
  player(id: string | null | undefined) {
    return id ? this.players.find((p) => p.id === id) : undefined;
  }
  teamPlayers(team: TeamId) {
    return this.players.filter((p) => p.team === team);
  }
  activeOf(team: TeamId) {
    return this.players.filter((p) => p.team === team && p.status === 'active');
  }
  get defendTeam(): TeamId | null {
    return this.rebuildTeam ? (this.rebuildTeam === 'A' ? 'B' : 'A') : null;
  }
  private sound(name: SoundName, x: number, y: number, visibleTo?: TeamId) {
    this.events.push({ type: 'sound', name, x, y, visibleTo });
  }
  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  setInput(playerId: string, input: Partial<PlayerInput>) {
    const p = this.player(playerId);
    if (!p) return;
    let mx = Number(input.mx) || 0;
    let my = Number(input.my) || 0;
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    const prev = this.inputs.get(playerId) ?? ZERO_INPUT;
    const ax = Number.isFinite(input.ax) ? clamp(input.ax as number, -200, 1800) : prev.ax;
    const ay = Number.isFinite(input.ay) ? clamp(input.ay as number, -200, 1100) : prev.ay;
    this.inputs.set(playerId, { mx, my, ax, ay, sprint: !!input.sprint, charging: !!input.charging });
  }

  setBot(playerId: string, isBot: boolean) {
    const p = this.player(playerId);
    if (p) p.isBot = isBot;
  }

  // ------------------------------------------------------------ throwing phase
  private startTurn(team: TeamId) {
    const members = this.teamPlayers(team);
    if (members.length === 0) return;
    const idx = this.rotation[team] % members.length;
    this.rotation[team]++;
    const thrower = members[idx];
    this.turn = { team, playerId: thrower.id, startedAt: this.time, throwsTaken: this.totalThrows, thrown: false };
    this.layoutThrowing();
    this.ball = {
      ...this.ball,
      state: 'held', holderId: thrower.id, thrownBy: null, kind: null, vx: 0, vy: 0, z: 0, airLeft: 0,
    };
    this.attachBall();
    this.events.push({ type: 'turn', team, playerId: thrower.id });
  }

  private layoutThrowing() {
    const lx = this.lineX;
    for (const team of ['A', 'B'] as TeamId[]) {
      const members = this.teamPlayers(team);
      members.forEach((p, i) => {
        p.x = lx - 95 - (i % 2) * 45;
        p.y = team === 'A' ? 250 + i * 55 : 690 - i * 55;
        p.vx = p.vy = 0;
        p.facing = 0;
      });
    }
    const t = this.player(this.turn?.playerId);
    if (t) {
      t.x = lx - 26;
      t.y = STACK.y;
    }
  }

  private attachBall() {
    const h = this.player(this.ball.holderId);
    if (!h) return;
    this.ball.x = h.x + Math.cos(h.facing) * (PLAYER_R + 4);
    this.ball.y = h.y + Math.sin(h.facing) * (PLAYER_R + 4) + 4;
    this.ball.z = 0.25;
  }

  // ------------------------------------------------------------------ actions
  action(playerId: string, a: GameAction): ActionResult {
    const p = this.player(playerId);
    if (!p) return { ok: false, error: 'unknown player' };
    if (this.phase === 'ended') return { ok: false, error: 'match over' };
    if (p.status !== 'active') return { ok: false, error: 'eliminated' };
    switch (a?.type) {
      case 'throw':
        return this.phase === 'throwing' ? this.throwAtStack(p, a.power, a.ax, a.ay) : this.throwAttack(p, a.power, a.ax, a.ay);
      case 'pass':
        return this.pass(p, a.targetId, a.ax, a.ay);
      case 'hide':
        return this.hide(p);
      case 'catch':
        return this.catchAttempt(p);
      case 'jump':
        return this.jump(p);
      default:
        return { ok: false, error: 'bad action' };
    }
  }

  private throwAtStack(p: PlayerState, power: number, ax: number, ay: number): ActionResult {
    if (!this.turn || this.turn.playerId !== p.id || this.turn.thrown) return { ok: false, error: 'not your turn' };
    if (this.ball.holderId !== p.id) return { ok: false, error: 'no ball' };
    if (!Number.isFinite(ax) || !Number.isFinite(ay)) return { ok: false, error: 'bad aim' };
    power = clamp(Number(power) || 0, 0, 1);
    const d = DIFFICULTY[this.cfg.difficulty];
    let ang = Math.atan2(ay - p.y, ax - p.x);
    // only allow throwing forward (towards the stack side)
    ang = clamp(ang, -1.2, 1.2);
    // aim wobble grows with power — a hard throw is less accurate
    ang += gauss(this.rng) * d.spread * (0.35 + power);
    const speed = PHYS.minRoll + (d.maxRollSpeed - PHYS.minRoll) * power;
    this.ball.state = 'ground';
    this.ball.holderId = null;
    this.ball.thrownBy = p.id;
    this.ball.kind = 'stack';
    this.ball.x = p.x + Math.cos(ang) * (PLAYER_R + BALL_R + 2);
    this.ball.y = p.y + Math.sin(ang) * (PLAYER_R + BALL_R + 2);
    this.ball.vx = Math.cos(ang) * speed;
    this.ball.vy = Math.sin(ang) * speed;
    this.ball.thrownAt = this.time;
    this.ball.z = 0;
    this.turn.thrown = true;
    this.events.push({ type: 'throw', playerId: p.id, kind: 'stack' });
    this.totalThrows++;
    p.stats.throws++;
    p.facing = ang;
    this.sound('throw', p.x, p.y);
    return { ok: true };
  }

  private throwAttack(p: PlayerState, power: number, ax: number, ay: number): ActionResult {
    if (this.ball.holderId !== p.id || this.ball.state !== 'held') return { ok: false, error: 'no ball' };
    if (this.time < p.ballReadyAt) return { ok: false, error: 'too soon' };
    if (!Number.isFinite(ax) || !Number.isFinite(ay)) return { ok: false, error: 'bad aim' };
    power = clamp(Number(power) || 0, 0, 1);
    let dx = ax - p.x;
    let dy = ay - p.y;
    let d = Math.hypot(dx, dy);
    if (d < 1) {
      dx = Math.cos(p.facing);
      dy = Math.sin(p.facing);
      d = 1;
    }
    const range = clamp(d, 60, PHYS.attackRange);
    const speed = PHYS.attackSpeedMin + (PHYS.attackSpeedMax - PHYS.attackSpeedMin) * power;
    this.launch(p, dx / d, dy / d, speed, range / speed, 'attack');
    p.stats.throws++;
    this.revealHidden();
    return { ok: true };
  }

  private launch(p: PlayerState, ux: number, uy: number, speed: number, airTime: number, kind: 'attack' | 'pass') {
    this.ball.state = 'air';
    this.ball.holderId = null;
    this.ball.thrownBy = p.id;
    this.ball.kind = kind;
    this.ball.x = p.x + ux * (PLAYER_R + 2);
    this.ball.y = p.y + uy * (PLAYER_R + 2);
    this.ball.vx = ux * speed;
    this.ball.vy = uy * speed;
    this.ball.airLeft = airTime;
    this.ball.airTotal = airTime;
    this.ball.thrownAt = this.time;
    p.facing = Math.atan2(uy, ux);
    this.events.push({ type: 'throw', playerId: p.id, kind });
    this.sound(kind === 'pass' ? 'swish' : 'throw', p.x, p.y);
  }

  private pass(p: PlayerState, targetId?: string, ax?: number, ay?: number): ActionResult {
    if (this.phase !== 'chase') return { ok: false, error: 'not in chase' };
    if (this.ball.holderId !== p.id || this.ball.state !== 'held') return { ok: false, error: 'no ball' };
    if (this.time < p.ballReadyAt) return { ok: false, error: 'too soon' };
    const mates = this.activeOf(p.team).filter((m) => m.id !== p.id);
    if (!mates.length) return { ok: false, error: 'no teammate' };
    let target = targetId ? mates.find((m) => m.id === targetId) : undefined;
    if (!target) {
      const rx = Number.isFinite(ax) ? (ax as number) : p.x + Math.cos(p.facing) * 200;
      const ry = Number.isFinite(ay) ? (ay as number) : p.y + Math.sin(p.facing) * 200;
      target = mates.reduce((best, m) => (dist(m.x, m.y, rx, ry) < dist(best.x, best.y, rx, ry) ? m : best), mates[0]);
    }
    // secret hand-off inside the huddle (the hidden ball trick)
    if (this.hidden.active && this.hidden.members.includes(target.id) && dist(p.x, p.y, target.x, target.y) <= PHYS.hideRadius + 15) {
      this.ball.holderId = target.id;
      this.hidden.holderId = target.id;
      target.ballReadyAt = this.time + PHYS.pickupDelay;
      this.events.push({ type: 'secretPass', fromId: p.id, toId: target.id, visibleTo: p.team });
      return { ok: true };
    }
    const lead = Math.min(0.6, dist(p.x, p.y, target.x, target.y) / PHYS.passSpeed);
    const tx = target.x + target.vx * lead;
    const ty = target.y + target.vy * lead;
    const d = Math.max(1, dist(p.x, p.y, tx, ty));
    const range = Math.min(d + 30, PHYS.passRange);
    this.launch(p, (tx - p.x) / d, (ty - p.y) / d, PHYS.passSpeed, range / PHYS.passSpeed, 'pass');
    this.revealHidden();
    return { ok: true };
  }

  private hide(p: PlayerState): ActionResult {
    if (this.phase !== 'chase') return { ok: false, error: 'not in chase' };
    if (this.ball.holderId !== p.id || this.ball.state !== 'held') return { ok: false, error: 'no ball' };
    if (this.hidden.active) return { ok: false, error: 'already hidden' };
    if (this.time < this.hidden.readyAt) return { ok: false, error: 'cooldown' };
    const near = this.activeOf(p.team).filter((m) => m.id !== p.id && dist(m.x, m.y, p.x, p.y) <= PHYS.hideRadius);
    if (!near.length) return { ok: false, error: 'need a teammate close by' };
    this.hidden = {
      active: true,
      holderId: p.id,
      members: [p.id, ...near.map((m) => m.id)],
      until: this.time + PHYS.hideDuration,
      readyAt: this.hidden.readyAt,
    };
    this.events.push({ type: 'hideStart', members: [...this.hidden.members] });
    this.sound('swish', p.x, p.y);
    return { ok: true };
  }

  private revealHidden() {
    if (!this.hidden.active) return;
    const holder = this.hidden.holderId ?? '';
    this.hidden = { active: false, holderId: null, members: [], until: 0, readyAt: this.time + PHYS.hideCooldown };
    this.events.push({ type: 'hideEnd', holderId: holder });
  }

  private jump(p: PlayerState): ActionResult {
    if (p.z > 0.5 || p.vz !== 0) return { ok: false, error: 'in the air' };
    if (this.time < p.jumpReadyAt) return { ok: false, error: 'cooldown' };
    if (this.phase === 'throwing' && this.turn?.playerId === p.id && !this.turn.thrown) return { ok: false, error: 'throwing' };
    p.vz = JUMP.velocity;
    p.jumpReadyAt = this.time + JUMP.cooldown;
    return { ok: true };
  }

  private catchAttempt(p: PlayerState): ActionResult {
    if (this.phase !== 'chase') return { ok: false, error: 'not in chase' };
    if (p.team !== this.rebuildTeam) return { ok: false, error: 'defenders catch automatically' };
    if (this.time < p.catchReadyAt) return { ok: false, error: 'cooldown' };
    p.catchUntil = this.time + PHYS.catchWindow;
    p.catchReadyAt = this.time + PHYS.catchCooldown;
    return { ok: true };
  }

  // --------------------------------------------------------------- simulation
  step(dt: number) {
    if (this.phase === 'ended') return;
    let remaining = Math.min(Math.max(dt, 0), 0.1);
    while (remaining > 1e-6) {
      const h = Math.min(remaining, 1 / 60);
      this.tick(h);
      remaining -= h;
      if ((this.phase as Phase) === 'ended') break;
    }
  }

  private tick(h: number) {
    this.time += h;
    runBots(this, h);
    for (const p of this.players) {
      if (p.z > 0 || p.vz > 0) {
        p.vz -= JUMP.gravity * h;
        p.z += p.vz * h;
        if (p.z <= 0) {
          p.z = 0;
          p.vz = 0;
        }
      }
    }
    if (this.phase === 'throwing') this.tickThrowing(h);
    else if (this.phase === 'chase') this.tickChase(h);
  }

  private tickThrowing(h: number) {
    const turn = this.turn!;
    const thrower = this.player(turn.playerId);
    // thrower may slide along the line to choose an angle
    if (thrower && !turn.thrown) {
      const inp = this.inputs.get(thrower.id) ?? ZERO_INPUT;
      thrower.y = clamp(thrower.y + inp.my * SPEED.throwerSlide * h, BOUNDS.minY + 60, BOUNDS.maxY - 70);
      thrower.vy = inp.my * SPEED.throwerSlide;
      thrower.facing = clamp(Math.atan2(inp.ay - thrower.y, inp.ax - thrower.x), -1.2, 1.2);
      this.attachBall();
      if (this.time - turn.startedAt > this.cfg.turnTime) {
        this.events.push({ type: 'miss', team: turn.team, playerId: turn.playerId, timeout: true });
        this.startTurn(turn.team === 'A' ? 'B' : 'A');
      }
      return;
    }
    // ball rolling toward the stack
    const b = this.ball;
    this.moveGroundBall(h, true);
    if (dist(b.x, b.y, STACK.x, STACK.y) <= STACK_R + BALL_R) {
      this.knockStack(turn.team, turn.playerId);
      return;
    }
    const speed = Math.hypot(b.vx, b.vy);
    if (speed < 12 || b.x > BOUNDS.maxX - 5) {
      this.events.push({ type: 'miss', team: turn.team, playerId: turn.playerId });
      this.startTurn(turn.team === 'A' ? 'B' : 'A');
    }
  }

  private knockStack(team: TeamId, throwerId: string) {
    const b = this.ball;
    const baseAng = Math.atan2(b.vy, b.vx);
    const speed = Math.hypot(b.vx, b.vy);
    for (const c of this.caps) {
      // caps fly everywhere — mostly forward, some backwards toward the throwers
      const ang = this.rng() < 0.7 ? baseAng + (this.rng() - 0.5) * 3.2 : this.rng() * Math.PI * 2;
      const sp = 380 + this.rng() * 480 + speed * 0.2;
      c.state = 'loose';
      c.x = STACK.x + (this.rng() - 0.5) * 8;
      c.y = STACK.y + (this.rng() - 0.5) * 8;
      c.vx = Math.cos(ang) * sp;
      c.vy = Math.sin(ang) * sp;
    }
    // ball deflects and keeps rolling — the defenders must go and fetch it
    const dAng = baseAng + (this.rng() - 0.5) * 1.6;
    b.vx = Math.cos(dAng) * speed * 0.55;
    b.vy = Math.sin(dAng) * speed * 0.55;
    b.kind = 'kick';
    this.rebuildTeam = team;
    this.phase = 'chase';
    this.phaseStartedAt = this.time;
    this.turn = null;
    this.events.push({ type: 'stackHit', team, playerId: throwerId });
    this.sound('capsFall', STACK.x, STACK.y);
    this.sound('whistle', STACK.x, STACK.y);
  }

  private moveGroundBall(h: number, throwingPhase = false) {
    const b = this.ball;
    b.x += b.vx * h;
    b.y += b.vy * h;
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 0) {
      const ns = Math.max(0, sp - PHYS.rollFriction * h);
      b.vx *= ns / sp;
      b.vy *= ns / sp;
    }
    b.z = 0;
    if (!throwingPhase || b.x < BOUNDS.maxX) this.bounceInBounds(b, BALL_R, 0.6);
  }

  private bounceInBounds(o: { x: number; y: number; vx: number; vy: number }, r: number, rest: number) {
    let bounced = false;
    if (o.x < BOUNDS.minX + r) { o.x = BOUNDS.minX + r; o.vx = Math.abs(o.vx) * rest; bounced = true; }
    if (o.x > BOUNDS.maxX - r) { o.x = BOUNDS.maxX - r; o.vx = -Math.abs(o.vx) * rest; bounced = true; }
    if (o.y < BOUNDS.minY + r) { o.y = BOUNDS.minY + r; o.vy = Math.abs(o.vy) * rest; bounced = true; }
    if (o.y > BOUNDS.maxY - r) { o.y = BOUNDS.maxY - r; o.vy = -Math.abs(o.vy) * rest; bounced = true; }
    return bounced;
  }

  private tickChase(h: number) {
    const rebuild = this.rebuildTeam!;
    // ---- players
    for (const p of this.players) {
      if (p.status !== 'active') {
        p.vx = p.vy = 0;
        continue;
      }
      const inp = this.inputs.get(p.id) ?? ZERO_INPUT;
      let sp = p.team === rebuild ? (p.carryingCap !== null ? SPEED.carrying : SPEED.rebuilder) : SPEED.defender;
      const moving = Math.hypot(inp.mx, inp.my) > 0.1;
      const wants = !!inp.sprint && moving && p.stamina > (p.sprinting ? 0 : STAMINA.minToSprint);
      p.sprinting = wants;
      if (wants) {
        sp *= SPEED.sprintMult;
        p.stamina = Math.max(0, p.stamina - STAMINA.drain * h);
      } else p.stamina = Math.min(STAMINA.max, p.stamina + STAMINA.regen * h);
      p.vx = inp.mx * sp;
      p.vy = inp.my * sp;
      p.x = clamp(p.x + p.vx * h, BOUNDS.minX + PLAYER_R, BOUNDS.maxX - PLAYER_R);
      p.y = clamp(p.y + p.vy * h, BOUNDS.minY + PLAYER_R, BOUNDS.maxY - PLAYER_R);
      const ax = inp.ax - p.x;
      const ay = inp.ay - p.y;
      if (this.ball.holderId === p.id && Math.hypot(ax, ay) > 4) p.facing = Math.atan2(ay, ax);
      else if (Math.hypot(p.vx, p.vy) > 5) p.facing = Math.atan2(p.vy, p.vx);
    }
    this.separatePlayers();

    // ---- caps
    for (const c of this.caps) {
      if (c.state === 'loose') {
        c.x += c.vx * h;
        c.y += c.vy * h;
        const sp = Math.hypot(c.vx, c.vy);
        if (sp > 0) {
          const ns = Math.max(0, sp - PHYS.capFriction * h);
          c.vx *= ns / sp;
          c.vy *= ns / sp;
        }
        if (this.bounceInBounds(c, CAP_R, 0.5) && sp > 120) this.sound('capClink', c.x, c.y);
      } else if (c.state === 'carried') {
        const carrier = this.player(c.carrierId);
        if (carrier) {
          c.x = carrier.x - Math.cos(carrier.facing) * 6;
          c.y = carrier.y - 4;
        }
      }
    }
    for (const p of this.activeOf(rebuild)) {
      if (p.carryingCap === null) {
        const c = this.caps.find((c) => c.state === 'loose' && dist(c.x, c.y, p.x, p.y) < PLAYER_R + CAP_R);
        if (c) {
          c.state = 'carried';
          c.carrierId = p.id;
          c.vx = c.vy = 0;
          p.carryingCap = c.id;
          this.events.push({ type: 'capPicked', playerId: p.id, capId: c.id });
          this.sound('capClink', c.x, c.y);
        }
      } else {
        const cap = this.caps.find((c) => c.id === p.carryingCap)!;
        const half = SQUARE / 2 + 4;
        const sq = SQUARES.find(
          (s) =>
            Math.abs(p.x - s.x) <= half &&
            Math.abs(p.y - s.y) <= half &&
            !this.caps.some((c) => c.state === 'placed' && c.squareId === s.id) &&
            (!this.requireMatch || s.id === cap.id),
        );
        if (sq) {
          cap.state = 'placed';
          cap.squareId = sq.id;
          cap.carrierId = null;
          cap.x = sq.x;
          cap.y = sq.y;
          p.carryingCap = null;
          p.stats.caps++;
          this.events.push({ type: 'capPlaced', playerId: p.id, capId: cap.id, squareId: sq.id });
          this.sound('place', sq.x, sq.y);
        }
      }
    }

    // ---- ball
    this.tickBall(h);

    // ---- hidden ball trick
    if (this.hidden.active) {
      const holder = this.player(this.hidden.holderId);
      const others = this.hidden.members
        .map((id) => this.player(id))
        .filter((m): m is PlayerState => !!m && m.id !== holder?.id && m.status === 'active');
      const together = holder && others.some((m) => dist(m.x, m.y, holder.x, holder.y) <= PHYS.huddleRadius);
      if (!holder || this.ball.holderId !== holder.id || this.time >= this.hidden.until || !together) this.revealHidden();
    }

    // ---- win conditions (server authoritative)
    const placed = this.caps.filter((c) => c.state === 'placed').length;
    if (placed === 7) return this.end(rebuild, 'rebuilt');
    if (this.activeOf(rebuild).length === 0) return this.end(this.defendTeam!, 'eliminated');
    if (this.time - this.phaseStartedAt >= this.cfg.chaseLimit) return this.end(this.defendTeam!, 'time');
  }

  private separatePlayers() {
    const act = this.players.filter((p) => p.status === 'active');
    for (let i = 0; i < act.length; i++) {
      for (let j = i + 1; j < act.length; j++) {
        const a = act[i];
        const b = act[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const min = PLAYER_R * 2 - 4;
        if (d > 0 && d < min) {
          const push = (min - d) / 2;
          a.x -= (dx / d) * push;
          a.y -= (dy / d) * push;
          b.x += (dx / d) * push;
          b.y += (dy / d) * push;
        }
      }
    }
  }

  private tickBall(h: number) {
    const b = this.ball;
    const rebuild = this.rebuildTeam!;
    const defend = this.defendTeam!;
    if (b.state === 'held') {
      this.attachBall();
      return;
    }
    if (b.state === 'air') {
      b.x += b.vx * h;
      b.y += b.vy * h;
      b.airLeft -= h;
      const prog = 1 - Math.max(0, b.airLeft) / Math.max(0.001, b.airTotal);
      b.z = b.kind === 'pass' ? 0.35 + Math.sin(Math.PI * prog) * 0.65 : 0.3 + Math.sin(Math.PI * prog) * 0.25;
      if (this.bounceInBounds(b, BALL_R, 0.5)) this.sound('bounce', b.x, b.y);
      const bh = this.ballHeight();
      for (const p of this.players) {
        if (p.status !== 'active') continue;
        if (p.id === b.thrownBy && this.time - b.thrownAt < 0.3) continue;
        if (dist(p.x, p.y, b.x, b.y) > PLAYER_R + BALL_R) continue;
        // jumping over a flat throw dodges it; a high lob only reaches hands near its ends
        if (bh < p.z - BALL_R || bh > p.z + JUMP.bodyHeight + 10) continue;
        if (p.team === defend) {
          if (p.id === b.thrownBy) continue;
          this.giveBall(p);
          this.events.push({ type: 'catch', playerId: p.id });
          return;
        }
        // rebuilding player
        if (p.catchUntil >= this.time) {
          // clean catch → intercept: the ball is kicked far away
          p.stats.catches++;
          const ang = p.facing + (this.rng() - 0.5) * 0.6;
          b.state = 'ground';
          b.kind = 'kick';
          b.thrownBy = p.id;
          b.vx = Math.cos(ang) * 620;
          b.vy = Math.sin(ang) * 620;
          b.lastKickAt = this.time;
          this.events.push({ type: 'intercept', playerId: p.id });
          this.sound('catch', p.x, p.y);
          return;
        }
        if (b.kind === 'attack') {
          const thrower = this.player(b.thrownBy);
          if (thrower) thrower.stats.hits++;
          this.eliminate(p, b.thrownBy ?? '');
          const d = Math.max(1, dist(p.x, p.y, b.x, b.y));
          b.state = 'ground';
          b.kind = 'kick';
          b.vx = ((b.x - p.x) / d) * 160 + b.vx * 0.15;
          b.vy = ((b.y - p.y) / d) * 160 + b.vy * 0.15;
          return;
        }
        // a pass is lobbed over rebuilders unless they catch it
      }
      if (b.airLeft <= 0) {
        b.state = 'ground';
        b.vx *= 0.45;
        b.vy *= 0.45;
        b.kind = 'kick';
        this.sound('bounce', b.x, b.y);
      }
      return;
    }
    // ground ball
    const before = Math.hypot(b.vx, b.vy);
    this.moveGroundBall(h);
    if (before > 150 && (b.x <= BOUNDS.minX + BALL_R + 1 || b.x >= BOUNDS.maxX - BALL_R - 1 || b.y <= BOUNDS.minY + BALL_R + 1 || b.y >= BOUNDS.maxY - BALL_R - 1)) {
      this.sound('bounce', b.x, b.y);
    }
    // defenders pick it up, rebuilders can kick it away
    let nearestDef: PlayerState | null = null;
    let nd = Infinity;
    for (const p of this.activeOf(defend)) {
      const d = dist(p.x, p.y, b.x, b.y);
      if (p.z < 25 && d < PLAYER_R + BALL_R + 4 && d < nd) {
        nd = d;
        nearestDef = p;
      }
    }
    if (nearestDef) {
      this.giveBall(nearestDef);
      return;
    }
    if (this.time - b.lastKickAt > 0.25) {
      for (const p of this.activeOf(rebuild)) {
        const d = dist(p.x, p.y, b.x, b.y);
        if (p.z < 20 && d < PLAYER_R + BALL_R) {
          const ux = (b.x - p.x) / Math.max(1, d);
          const uy = (b.y - p.y) / Math.max(1, d);
          b.vx = ux * 380 + p.vx * 0.8;
          b.vy = uy * 380 + p.vy * 0.8;
          b.kind = 'kick';
          b.thrownBy = p.id;
          b.lastKickAt = this.time;
          this.sound('bounce', b.x, b.y);
          break;
        }
      }
    }
  }

  /** Height of the ball above the ground in world units. */
  ballHeight() {
    const b = this.ball;
    if (b.state === 'held') {
      const h = this.player(b.holderId);
      return (h?.z ?? 0) + 34;
    }
    if (b.state === 'ground') return BALL_R;
    const prog = 1 - Math.max(0, b.airLeft) / Math.max(0.001, b.airTotal);
    if (b.kind === 'pass') return 34 + Math.sin(Math.PI * prog) * JUMP.passArc;
    // flat, fast throw: released at chest height, dipping slightly
    return JUMP.attackHeight + 6 - prog * 8 + Math.sin(Math.PI * prog) * 6;
  }

  private giveBall(p: PlayerState) {
    const b = this.ball;
    b.state = 'held';
    b.holderId = p.id;
    b.thrownBy = null;
    b.kind = null;
    b.vx = b.vy = 0;
    b.airLeft = 0;
    p.ballReadyAt = this.time + PHYS.pickupDelay;
    this.attachBall();
    this.sound('catch', p.x, p.y);
  }

  private eliminate(p: PlayerState, byId: string) {
    p.status = 'eliminated';
    if (p.carryingCap !== null) {
      const c = this.caps.find((c) => c.id === p.carryingCap)!;
      c.state = 'loose';
      c.carrierId = null;
      c.x = p.x;
      c.y = p.y;
      const a = this.rng() * Math.PI * 2;
      c.vx = Math.cos(a) * 120;
      c.vy = Math.sin(a) * 120;
      p.carryingCap = null;
    }
    const used = new Set(this.players.map((q) => q.prisonSlot));
    let slot = 0;
    while (used.has(slot)) slot++;
    p.prisonSlot = slot;
    p.x = PRISON.x + 36 + (slot % 4) * 72;
    p.y = PRISON.y + 34;
    p.z = p.vz = 0;
    p.vx = p.vy = 0;
    p.facing = -Math.PI / 2;
    this.events.push({ type: 'hit', victimId: p.id, byId });
    this.sound('hit', p.x, p.y);
  }

  end(winner: TeamId, reason: EndReason) {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.winner = winner;
    this.endReason = reason;
    this.revealHidden();
    this.events.push({ type: 'end', winner, reason });
  }

  // ---------------------------------------------------------------- snapshot
  /**
   * Build the state a given viewer is allowed to see. During the hidden ball
   * trick the rebuilding team (and neutral/shared screens) must not learn who
   * holds the ball, so that information is stripped server-side.
   */
  snapshot(view: TeamId | 'neutral' | 'all'): Snapshot {
    const hiddenFromViewer = this.hidden.active && view !== 'all' && view !== this.defendTeam;
    const b = this.ball;
    const turn = this.turn;
    return {
      t: this.time,
      phase: this.phase,
      difficulty: this.cfg.difficulty,
      requireMatch: this.requireMatch,
      lineX: this.lineX,
      rebuildTeam: this.rebuildTeam,
      throwTurn: turn
        ? { team: turn.team, playerId: turn.playerId, timeLeft: Math.max(0, this.cfg.turnTime - (this.time - turn.startedAt)), throwsTaken: this.totalThrows }
        : null,
      ball: hiddenFromViewer
        ? { visible: false, x: 0, y: 0, z: 0, h: 0, state: 'held', holderId: null, kind: null }
        : { visible: true, x: b.x, y: b.y, z: b.z, h: this.ballHeight(), state: b.state, holderId: b.holderId, kind: b.kind },
      caps: this.caps.map((c) => ({ id: c.id, x: c.x, y: c.y, state: c.state, carrierId: c.carrierId, squareId: c.squareId })),
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        avatar: p.avatar,
        isBot: p.isBot,
        connected: p.connected,
        x: p.x,
        y: p.y,
        z: p.z,
        vx: p.vx,
        vy: p.vy,
        sprinting: p.sprinting,
        stamina: p.stamina,
        // winding up gives the thrower away — hidden during the hidden-ball trick
        charging: !!this.inputs.get(p.id)?.charging && !(hiddenFromViewer && this.hidden.members.includes(p.id)),
        // the holder's facing follows the aim — hide that tell as well
        facing: hiddenFromViewer && this.hidden.members.includes(p.id) ? Math.atan2(p.vy || 0.0001, p.vx || 0.0001) : p.facing,
        status: p.status,
        carryingCap: p.carryingCap,
        catching: p.catchUntil >= this.time,
        hasBall: !hiddenFromViewer && b.state === 'held' && b.holderId === p.id,
        inHuddle: this.hidden.active && this.hidden.members.includes(p.id),
        stats: { ...p.stats },
      })),
      hidden: {
        active: this.hidden.active,
        members: [...this.hidden.members],
        timeLeft: this.hidden.active ? Math.max(0, this.hidden.until - this.time) : 0,
        ...(view === this.defendTeam || view === 'all' ? { cooldownLeft: Math.max(0, this.hidden.readyAt - this.time) } : {}),
      },
      chaseTimeLeft: this.phase === 'chase' ? Math.max(0, this.cfg.chaseLimit - (this.time - this.phaseStartedAt)) : this.cfg.chaseLimit,
      winner: this.winner,
      endReason: this.endReason,
      placedCount: this.caps.filter((c) => c.state === 'placed').length,
      teamNames: this.cfg.teamNames,
      view,
    };
  }

  /** Events filtered for a viewer (secret passes are only shown to the defenders). */
  static filterEvents(events: GameEvent[], view: TeamId | 'neutral' | 'all') {
    return events.filter((e) => !('visibleTo' in e) || !e.visibleTo || view === 'all' || e.visibleTo === view);
  }
}
