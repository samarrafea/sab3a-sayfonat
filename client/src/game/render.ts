import { CAP_R, LAYOUT, PLAYER_R, SQUARES, STACK, TEAM_COLORS, WORLD_H, WORLD_W, mulberry32, type GameEvent, type Snapshot, type TeamId } from '@shared/index';
import { drawBall, drawCap, drawKid, drawStack, roundRect } from './sprites';
import { chalkLine, chalkText, paintNeighbourhood, waitForFonts } from './scene';

interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }
interface Floater { x: number; y: number; text: string; color: string; life: number }

export interface DrawOpts {
  localIds: string[]; // players controlled on this device
  activeId: string | null; // the one currently receiving keyboard/mouse
  aim: { x: number; y: number } | null;
  power: number | null;
  labels?: Record<string, string>; // e.g. { id: 'P1' }
  time: number;
}

export class Renderer {
  ctx: CanvasRenderingContext2D;
  bg: HTMLCanvasElement | null = null;
  lineLayer: { x: number; c: HTMLCanvasElement } | null = null;
  scale = 1;
  offX = 0;
  offY = 0;
  dpr = 1;
  particles: Particle[] = [];
  floats: Floater[] = [];
  shake = 0;
  anim = new Map<string, number>();
  lastT = 0;
  ready: Promise<void>;

  constructor(public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.ready = waitForFonts().then(() => {
      this.bg = paintNeighbourhood(1.25);
    });
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * this.dpr));
    const h = Math.max(1, Math.round(r.height * this.dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.scale = Math.min(w / WORLD_W, h / WORLD_H);
    this.offX = (w - WORLD_W * this.scale) / 2;
    this.offY = (h - WORLD_H * this.scale) / 2;
  }

  /** client (CSS px, relative to canvas) → world coordinates */
  toWorld(clientX: number, clientY: number) {
    const r = this.canvas.getBoundingClientRect();
    const px = (clientX - r.left) * this.dpr;
    const py = (clientY - r.top) * this.dpr;
    return { x: (px - this.offX) / this.scale, y: (py - this.offY) / this.scale };
  }

  burst(x: number, y: number, color: string, n: number, speed = 120, size = 3) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random());
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, max: 0.5 + Math.random() * 0.5, color, size });
    }
  }

  float(x: number, y: number, text: string, color = '#fff') {
    this.floats.push({ x, y, text, color, life: 0 });
  }

  handleEvents(events: GameEvent[], snap: Snapshot | null) {
    const pos = (id: string) => snap?.players.find((p) => p.id === id);
    for (const e of events) {
      switch (e.type) {
        case 'stackHit':
          this.burst(STACK.x, STACK.y, '#ffb84a', 26, 220, 4);
          this.burst(STACK.x, STACK.y, 'rgba(250,248,240,0.9)', 18, 140, 2);
          this.float(STACK.x, STACK.y - 40, 'وقعت السيفونات!', '#ffd56b');
          this.shake = 0.35;
          break;
        case 'hit': {
          const p = pos(e.victimId);
          this.burst(p?.x ?? 0, p?.y ?? 0, '#c6e033', 16, 160);
          this.float(p?.x ?? 0, (p?.y ?? 0) - 40, 'انضرب! → السجن', '#ff8a7a');
          this.shake = 0.25;
          break;
        }
        case 'capPlaced': {
          const s = SQUARES.find((q) => q.id === e.squareId)!;
          this.burst(s.x, s.y, 'rgba(250,248,240,0.95)', 14, 90, 2.5);
          this.float(s.x, s.y - 30, '+١', '#ffe08a');
          break;
        }
        case 'intercept': {
          const p = pos(e.playerId);
          if (p) this.float(p.x, p.y - 40, 'لگفها! 🧤', '#9fe6ff');
          break;
        }
        case 'hideStart':
          for (const id of e.members) {
            const p = pos(id);
            if (p) this.burst(p.x, p.y - 10, 'rgba(255,255,255,0.7)', 6, 60, 2);
          }
          break;
        case 'secretPass': {
          const p = pos(e.toId);
          if (p) this.float(p.x, p.y - 44, 'تسليم سري 🤫', '#d7c3ff');
          break;
        }
        case 'miss': {
          const p = pos(e.playerId);
          this.float(p?.x ?? STACK.x, (p?.y ?? STACK.y) - 40, e.timeout ? 'انتهى الوقت!' : 'خطأ! ما صابت', '#ffffff');
          break;
        }
      }
    }
  }

  private throwLine(x: number) {
    if (this.lineLayer?.x === x) return this.lineLayer.c;
    const c = document.createElement('canvas');
    c.width = WORLD_W;
    c.height = WORLD_H;
    const ctx = c.getContext('2d')!;
    const rng = mulberry32(Math.round(x));
    for (let y = LAYOUT.streetTop + 12; y < LAYOUT.streetBottom - 12; y += 26) chalkLine(ctx, x, y, x, y + 16, rng, 3.4);
    chalkText(ctx, 'خط الرمي', x - 2, LAYOUT.streetBottom - 26, 17, rng, -Math.PI / 2);
    this.lineLayer = { x, c };
    return c;
  }

  draw(snap: Snapshot | null, o: DrawOpts) {
    this.resize();
    const ctx = this.ctx;
    const dt = Math.min(0.05, Math.max(0, o.time - this.lastT));
    this.lastT = o.time;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#1d140e';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    let sx = 0;
    let sy = 0;
    if (this.shake > 0) {
      this.shake -= dt;
      sx = (Math.random() - 0.5) * 10 * this.shake * 3;
      sy = (Math.random() - 0.5) * 10 * this.shake * 3;
    }
    ctx.setTransform(this.scale, 0, 0, this.scale, this.offX + sx, this.offY + sy);
    if (this.bg) ctx.drawImage(this.bg, 0, 0, WORLD_W, WORLD_H);
    if (!snap) return;
    ctx.drawImage(this.throwLine(snap.lineX), 0, 0);

    const t = o.time;
    // ---- caps on the ground / in squares
    const stacked = snap.caps.filter((c) => c.state === 'stacked').length;
    for (const c of snap.caps) {
      if (c.state === 'loose' || c.state === 'placed') {
        drawCap(ctx, c.x, c.y, CAP_R, c.id, { glow: c.state === 'placed' ? 'rgba(255,240,170,0.9)' : undefined });
      }
    }
    // highlight free squares for rebuilders carrying a cap
    const me = snap.players.find((p) => p.id === o.activeId);
    if (me?.carryingCap && snap.phase === 'chase') {
      for (const s of SQUARES) {
        const filled = snap.caps.some((c) => c.state === 'placed' && c.squareId === s.id);
        if (filled || (snap.requireMatch && s.id !== me.carryingCap)) continue;
        ctx.save();
        ctx.globalAlpha = 0.25 + Math.sin(t * 6) * 0.12;
        ctx.fillStyle = '#ffe08a';
        ctx.fillRect(s.x - 28, s.y - 28, 56, 56);
        ctx.restore();
      }
    }

    // ---- players (depth-sorted) with the stack among them
    type Drawable = { y: number; fn: () => void };
    const list: Drawable[] = [];
    if (stacked > 0) list.push({ y: STACK.y, fn: () => drawStack(ctx, STACK.x, STACK.y, stacked) });
    const hiddenMembers = new Set(snap.hidden.active ? snap.hidden.members : []);
    for (const p of snap.players) {
      const moving = Math.hypot(p.vx, p.vy) > 10;
      const ph = (this.anim.get(p.id) ?? 0) + (moving ? dt : 0);
      this.anim.set(p.id, ph);
      list.push({
        y: p.y,
        fn: () => {
          const elim = p.status === 'eliminated';
          // throwing turn marker
          if (snap.phase === 'throwing' && snap.throwTurn?.playerId === p.id) {
            ctx.save();
            ctx.strokeStyle = TEAM_COLORS[p.team].light;
            ctx.lineWidth = 2.5;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.ellipse(p.x, p.y + 12, 22, 9, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
          if (p.catching) {
            ctx.save();
            ctx.strokeStyle = 'rgba(140,220,255,0.9)';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(p.x, p.y - 6, PLAYER_R + 8, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
          drawKid(ctx, p.x, p.y, { team: p.team, avatar: p.avatar, facing: p.facing, t: ph, moving: moving && !elim, eliminated: elim });
          // hidden-ball bulge under the shirt for every huddle member
          if (hiddenMembers.has(p.id)) {
            ctx.fillStyle = TEAM_COLORS[p.team].dark;
            ctx.beginPath();
            ctx.ellipse(p.x, p.y - 6, 7, 5, 0, 0, Math.PI * 2);
            ctx.fill();
          }
          if (p.carryingCap) drawCap(ctx, p.x + 12, p.y - 6, 8, p.carryingCap);
        },
      });
    }
    list.sort((a, b) => a.y - b.y).forEach((d) => d.fn());

    // ---- ball
    if (snap.ball.visible) {
      const holder = snap.players.find((p) => p.id === snap.ball.holderId);
      if (holder && snap.ball.state === 'held') {
        // possession ring
        ctx.save();
        ctx.strokeStyle = '#c6e033';
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.7 + Math.sin(t * 8) * 0.3;
        ctx.beginPath();
        ctx.ellipse(holder.x, holder.y + 12, 20, 8, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        if (hiddenMembers.has(holder.id)) {
          // defenders' view — only they see who really has it
          ctx.save();
          ctx.globalAlpha = 0.55;
          drawBall(ctx, holder.x, holder.y - 6, 0, 7);
          ctx.restore();
        } else drawBall(ctx, holder.x + Math.cos(holder.facing) * 20, holder.y + Math.sin(holder.facing) * 20 + 4, 0.15, 8);
      } else drawBall(ctx, snap.ball.x, snap.ball.y, snap.ball.z, 9, t * 12);
    }

    // ---- aim guide
    const active = snap.players.find((p) => p.id === o.activeId);
    if (active && o.aim && active.status === 'active') {
      const canThrow =
        (snap.phase === 'throwing' && snap.throwTurn?.playerId === active.id) || (snap.phase === 'chase' && (active.hasBall || (hiddenMembers.has(active.id) && snap.view === active.team && snap.ball.holderId === active.id)));
      if (canThrow) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,240,170,0.85)';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 8]);
        ctx.lineDashOffset = -t * 30;
        ctx.beginPath();
        ctx.moveTo(active.x, active.y);
        ctx.lineTo(o.aim.x, o.aim.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(o.aim.x, o.aim.y, 10, 0, Math.PI * 2);
        ctx.moveTo(o.aim.x - 15, o.aim.y);
        ctx.lineTo(o.aim.x + 15, o.aim.y);
        ctx.moveTo(o.aim.x, o.aim.y - 15);
        ctx.lineTo(o.aim.x, o.aim.y + 15);
        ctx.stroke();
        ctx.restore();
      }
    }

    // ---- name tags and markers
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const p of snap.players) {
      const elim = p.status === 'eliminated';
      const label = `${p.name}${elim ? ' · مُقصى' : ''}`;
      ctx.font = '700 11px Cairo, Tahoma, sans-serif';
      const w = ctx.measureText(label).width + 12;
      const ty = p.y - 44;
      ctx.fillStyle = elim ? 'rgba(60,60,60,0.85)' : TEAM_COLORS[p.team].dark;
      roundRect(ctx, p.x - w / 2, ty - 8, w, 16, 7);
      ctx.fill();
      ctx.fillStyle = elim ? '#cfcfcf' : '#fff';
      ctx.fillText(label, p.x, ty);
      if (!p.connected) {
        ctx.fillStyle = '#ffcf6b';
        ctx.font = '700 10px Cairo, sans-serif';
        ctx.fillText('(انقطع — يلعب عنه الكمبيوتر)', p.x, ty - 14);
      }
      if (hiddenMembers.has(p.id) && !p.hasBall) {
        // the "who has it?" bubble
        const by = ty - 18 + Math.sin(t * 5 + p.x) * 2;
        ctx.fillStyle = '#fff8e6';
        ctx.beginPath();
        ctx.arc(p.x, by, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#7a2d0c';
        ctx.font = '900 14px Cairo, sans-serif';
        ctx.fillText('؟', p.x, by + 1);
      }
      if (o.localIds.includes(p.id) && !elim) {
        const mark = o.labels?.[p.id] ?? 'أنت';
        const isActive = p.id === o.activeId;
        const my = ty - (hiddenMembers.has(p.id) ? 36 : 20) + Math.sin(t * 4) * 2;
        ctx.fillStyle = isActive ? '#ffd23f' : 'rgba(255,210,63,0.55)';
        ctx.beginPath();
        ctx.moveTo(p.x - 7, my - 6);
        ctx.lineTo(p.x + 7, my - 6);
        ctx.lineTo(p.x, my + 2);
        ctx.fill();
        ctx.font = '900 11px Cairo, sans-serif';
        ctx.fillText(mark, p.x, my - 14);
      }
    }

    // ---- particles & floaters
    this.particles = this.particles.filter((pt) => (pt.life += dt) < pt.max);
    for (const pt of this.particles) {
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.92;
      pt.vy *= 0.92;
      ctx.globalAlpha = 1 - pt.life / pt.max;
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x, pt.y, pt.size, pt.size);
    }
    ctx.globalAlpha = 1;
    this.floats = this.floats.filter((f) => (f.life += dt) < 1.6);
    for (const f of this.floats) {
      ctx.globalAlpha = Math.min(1, 2 * (1.6 - f.life));
      ctx.font = '900 20px "Reem Kufi", Cairo, sans-serif';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(40,20,10,0.8)';
      ctx.strokeText(f.text, f.x, f.y - f.life * 30);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y - f.life * 30);
    }
    ctx.globalAlpha = 1;
  }
}

/** Exponential smoothing of network snapshots for fluid motion between server ticks. */
export class Smoother {
  shown: Snapshot | null = null;
  push(_s: Snapshot) {}
  frame(target: Snapshot | null, dt: number): Snapshot | null {
    if (!target) return null;
    if (!this.shown || this.shown.players.length !== target.players.length) {
      this.shown = structuredClone(target);
      return this.shown;
    }
    const k = 1 - Math.exp(-dt * 18);
    const prev = this.shown;
    const next: Snapshot = structuredClone(target);
    for (const p of next.players) {
      const q = prev.players.find((x) => x.id === p.id);
      if (q && q.status === p.status && Math.hypot(q.x - p.x, q.y - p.y) < 120) {
        p.x = q.x + (p.x - q.x) * k;
        p.y = q.y + (p.y - q.y) * k;
      }
    }
    if (prev.ball.visible && next.ball.visible && Math.hypot(prev.ball.x - next.ball.x, prev.ball.y - next.ball.y) < 150) {
      next.ball.x = prev.ball.x + (next.ball.x - prev.ball.x) * Math.min(1, k * 1.6);
      next.ball.y = prev.ball.y + (next.ball.y - prev.ball.y) * Math.min(1, k * 1.6);
    }
    for (const c of next.caps) {
      const q = prev.caps.find((x) => x.id === c.id);
      if (q && q.state === c.state && Math.hypot(q.x - c.x, q.y - c.y) < 150) {
        c.x = q.x + (c.x - q.x) * k;
        c.y = q.y + (c.y - q.y) * k;
      }
    }
    this.shown = next;
    return next;
  }
}

export type { TeamId };
