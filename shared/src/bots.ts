/**
 * Simple AI for bot players (fills empty slots, takes over disconnected
 * players, and controls teammates in local mode). Bots act through the very
 * same input/action API as humans, so they obey all game rules.
 */
import { BALL_R, DIFFICULTY, PHYS, PLAYER_R, SQUARES, STACK } from './constants';
import { clamp, dist, gauss } from './rng';
import type { Game, PlayerState } from './engine';

export interface BotMemory {
  nextDecision: number;
  heldSince: number;
  wantsHide: boolean;
  wanderX: number;
  wanderY: number;
  aimSkill: number;
}

function mem(game: Game, p: PlayerState): BotMemory {
  let m = game.botMemory.get(p.id);
  if (!m) {
    m = {
      nextDecision: 0,
      heldSince: -1,
      wantsHide: false,
      wanderX: 900,
      wanderY: 450,
      aimSkill: DIFFICULTY[game.cfg.difficulty].botAim * (0.8 + game.rng() * 0.4),
    };
    game.botMemory.set(p.id, m);
  }
  return m;
}

function steer(game: Game, p: PlayerState, tx: number, ty: number, avoid: { x: number; y: number } = { x: 0, y: 0 }, aim?: { x: number; y: number }, sprint?: boolean) {
  let dx = tx - p.x;
  let dy = ty - p.y;
  const d = Math.hypot(dx, dy);
  if (d > 6) {
    dx /= d;
    dy /= d;
  } else {
    dx = 0;
    dy = 0;
  }
  dx += avoid.x;
  dy += avoid.y;
  // sprint for long runs or when danger is close (and the stamina allows it)
  const far = d > 260 && p.stamina > 45;
  const danger = Math.hypot(avoid.x, avoid.y) > 0.6;
  game.setInput(p.id, { mx: dx, my: dy, ax: aim?.x ?? tx, ay: aim?.y ?? ty, sprint: sprint ?? (far || danger) });
}

export function runBots(game: Game, h: number) {
  for (const p of game.players) {
    if (!p.isBot || p.status !== 'active') continue;
    if (game.phase === 'throwing') botThrowing(game, p);
    else if (game.phase === 'chase') {
      if (p.team === game.rebuildTeam) botRebuilder(game, p, h);
      else botDefender(game, p, h);
    }
  }
}

function botThrowing(game: Game, p: PlayerState) {
  const t = game.turn;
  if (!t || t.playerId !== p.id || t.thrown) return;
  const m = mem(game, p);
  game.setInput(p.id, { mx: 0, my: clamp((STACK.y - p.y) / 40, -1, 1), ax: STACK.x, ay: STACK.y });
  if (game.time - t.startedAt < 1.1 + game.rng() * 0.02) return;
  const d = DIFFICULTY[game.cfg.difficulty];
  const need = dist(p.x, p.y, STACK.x, STACK.y) + 80 + game.rng() * 120;
  const v = Math.sqrt(2 * PHYS.rollFriction * need);
  const power = clamp((v - PHYS.minRoll) / (d.maxRollSpeed - PHYS.minRoll) + gauss(game.rng) * 0.05, 0.05, 1);
  const err = gauss(game.rng) * 20 * (1.2 - m.aimSkill);
  game.action(p.id, { type: 'throw', power, ax: STACK.x, ay: STACK.y + err });
}

function threatAvoid(game: Game, p: PlayerState) {
  const b = game.ball;
  const out = { x: 0, y: 0 };
  // dodge a ball in the air heading at us
  if (b.state === 'air' && b.kind === 'attack') {
    const rx = p.x - b.x;
    const ry = p.y - b.y;
    const vv = b.vx * b.vx + b.vy * b.vy;
    const tca = vv > 0 ? (rx * b.vx + ry * b.vy) / vv : 0;
    if (tca > 0 && tca < 0.7) {
      const cx = b.x + b.vx * tca - p.x;
      const cy = b.y + b.vy * tca - p.y;
      const miss = Math.hypot(cx, cy);
      if (miss < PLAYER_R + BALL_R + 22) {
        const len = Math.hypot(b.vx, b.vy);
        let px = -b.vy / len;
        let py = b.vx / len;
        if (px * -cx + py * -cy < 0) {
          px = -px;
          py = -py;
        }
        out.x += px * 2.2;
        out.y += py * 2.2;
        const m = mem(game, p);
        if (tca < 0.16 && game.rng() < 0.05 * m.aimSkill) game.action(p.id, { type: 'catch' });
        // or jump over it at the last moment
        else if (tca < 0.2 && tca > 0.08 && game.rng() < 0.06 * m.aimSkill) game.action(p.id, { type: 'jump' });
      }
    }
  }
  // keep away from whoever holds (or might hold) the ball
  const holderIds = game.hidden.active ? game.hidden.members : b.holderId ? [b.holderId] : [];
  for (const id of holderIds) {
    const hpl = game.player(id);
    if (!hpl) continue;
    const d = dist(p.x, p.y, hpl.x, hpl.y);
    if (d < 230) {
      out.x += ((p.x - hpl.x) / d) * (1 - d / 230) * 1.2;
      out.y += ((p.y - hpl.y) / d) * (1 - d / 230) * 1.2;
    }
  }
  return out;
}

function botRebuilder(game: Game, p: PlayerState, _h: number) {
  const avoid = threatAvoid(game, p);
  if (p.carryingCap !== null) {
    const free = SQUARES.filter(
      (s) => !game.caps.some((c) => c.state === 'placed' && c.squareId === s.id) && (!game.requireMatch || s.id === p.carryingCap),
    );
    const target = free.sort((a, b) => dist(a.x, a.y, p.x, p.y) - dist(b.x, b.y, p.x, p.y))[0];
    if (target) return steer(game, p, target.x, target.y, { x: avoid.x * 0.6, y: avoid.y * 0.6 });
  }
  const mates = game.activeOf(p.team).filter((m) => m.id !== p.id);
  const loose = game.caps.filter((c) => c.state === 'loose');
  if (loose.length) {
    // prefer caps no teammate is closer to
    const scored = loose
      .map((c) => {
        const mine = dist(c.x, c.y, p.x, p.y);
        const mateBetter = mates.some((m) => m.carryingCap === null && dist(c.x, c.y, m.x, m.y) < mine - 30);
        return { c, s: mine + (mateBetter ? 260 : 0) };
      })
      .sort((a, b) => a.s - b.s);
    const c = scored[0].c;
    return steer(game, p, c.x, c.y, avoid);
  }
  // nothing to collect: kick a loose ball away from the defenders or stay safe
  const b = game.ball;
  if (b.state === 'ground' && dist(b.x, b.y, p.x, p.y) < 160) {
    return steer(game, p, b.x - 10, b.y, avoid);
  }
  const m = mem(game, p);
  if (game.time > m.nextDecision) {
    m.wanderX = 300 + game.rng() * 1000;
    m.wanderY = 260 + game.rng() * 420;
    m.nextDecision = game.time + 2 + game.rng() * 2;
  }
  steer(game, p, m.wanderX, m.wanderY, { x: avoid.x * 1.5, y: avoid.y * 1.5 });
}

function botDefender(game: Game, p: PlayerState, _h: number) {
  const b = game.ball;
  const m = mem(game, p);
  const targets = game.activeOf(game.rebuildTeam!);
  if (!targets.length) return;
  const mates = game.activeOf(p.team).filter((q) => q.id !== p.id);

  if (b.state === 'held' && b.holderId === p.id) {
    if (m.heldSince < 0) {
      m.heldSince = game.time;
      m.wantsHide = mates.length > 0 && game.rng() < 0.4;
    }
    // prefer carriers, then the closest
    const tgt = [...targets].sort(
      (a, c) => dist(a.x, a.y, p.x, p.y) - (a.carryingCap !== null ? 120 : 0) - (dist(c.x, c.y, p.x, p.y) - (c.carryingCap !== null ? 120 : 0)),
    )[0];
    const d = dist(tgt.x, tgt.y, p.x, p.y);
    const nearMate = mates.find((q) => dist(q.x, q.y, p.x, p.y) < PHYS.hideRadius - 10);
    if (m.wantsHide && !game.hidden.active && game.time >= game.hidden.readyAt) {
      if (nearMate) {
        game.action(p.id, { type: 'hide' });
        m.wantsHide = false;
      } else {
        const close = mates.sort((a, c) => dist(a.x, a.y, p.x, p.y) - dist(c.x, c.y, p.x, p.y))[0];
        if (close && dist(close.x, close.y, p.x, p.y) < 400) return steer(game, p, close.x, close.y);
        m.wantsHide = false;
      }
    }
    const reaction = 0.35 + (1 - m.aimSkill) * 0.5;
    if (game.hidden.active) {
      // shuffle the ball secretly once, then walk with the huddle toward a target
      if (game.rng() < 0.01) {
        const other = game.hidden.members.find((id) => id !== p.id);
        if (other) game.action(p.id, { type: 'pass', targetId: other });
      }
      const huddleMate = game.player(game.hidden.members.find((id) => id !== p.id));
      const hiddenFor = game.time - (game.hidden.until - PHYS.hideDuration);
      // keep the deception going for a while before striking from the huddle
      if ((hiddenFor > 1.8 && d < 280) || (hiddenFor > 0.8 && d < 130)) return throwAt(game, p, tgt, m);
      if (huddleMate) return steer(game, p, (huddleMate.x + tgt.x) / 2, (huddleMate.y + tgt.y) / 2, undefined, { x: tgt.x, y: tgt.y });
    }
    if (d < 330 && game.time - m.heldSince > reaction) return throwAt(game, p, tgt, m);
    const better = mates.find((q) => dist(q.x, q.y, tgt.x, tgt.y) < d - 180 && dist(q.x, q.y, p.x, p.y) < PHYS.passRange - 60);
    if (better && game.time - m.heldSince > reaction + 0.3) {
      game.action(p.id, { type: 'pass', targetId: better.id });
      m.heldSince = -1;
      return;
    }
    return steer(game, p, tgt.x, tgt.y, undefined, { x: tgt.x, y: tgt.y });
  }
  m.heldSince = -1;

  // a hidden-ball teammate wants us close
  if (game.hidden.active && game.hidden.members.includes(p.id)) {
    const holder = game.player(game.hidden.holderId);
    if (holder) return steer(game, p, holder.x + 22 + holder.vx * 0.15, holder.y + 8 + holder.vy * 0.15);
  }

  if (b.state !== 'held') {
    // the closest defender chases a loose ball
    const all = game.activeOf(p.team);
    const closest = all.sort((a, c) => dist(a.x, a.y, b.x, b.y) - dist(c.x, c.y, b.x, b.y))[0];
    if (closest.id === p.id || (b.state === 'ground' && Math.hypot(b.vx, b.vy) < 40 && dist(b.x, b.y, p.x, p.y) < 250)) {
      const lead = b.state === 'ground' ? 0.25 : 0.1;
      return steer(game, p, b.x + b.vx * lead, b.y + b.vy * lead);
    }
  }
  // support: get to a receiving position near the nearest rebuilder (but not too close)
  const t = targets.sort((a, c) => dist(a.x, a.y, p.x, p.y) - dist(c.x, c.y, p.x, p.y))[0];
  const holder = game.player(b.holderId);
  const anchor = holder ?? p;
  const dx = t.x - anchor.x;
  const dy = t.y - anchor.y;
  const len = Math.max(1, Math.hypot(dx, dy));
  const side = p.id.charCodeAt(p.id.length - 1) % 2 ? 1 : -1;
  const gx = t.x - (dx / len) * 200 + (-dy / len) * 120 * side;
  const gy = t.y - (dy / len) * 200 + (dx / len) * 120 * side;
  steer(game, p, gx, gy);
}

function throwAt(game: Game, p: PlayerState, tgt: PlayerState, m: BotMemory) {
  const speed = PHYS.attackSpeedMin + (PHYS.attackSpeedMax - PHYS.attackSpeedMin) * 0.8;
  const d = dist(tgt.x, tgt.y, p.x, p.y);
  const t = d / speed;
  const lead = 0.5 + m.aimSkill * 0.5;
  const err = (1.15 - m.aimSkill) * 38;
  const ax = tgt.x + tgt.vx * t * lead + gauss(game.rng) * err;
  const ay = tgt.y + tgt.vy * t * lead + gauss(game.rng) * err;
  // aim a bit past the target so the ball is still flying when it arrives
  const ux = (ax - p.x) / Math.max(1, Math.hypot(ax - p.x, ay - p.y));
  const uy = (ay - p.y) / Math.max(1, Math.hypot(ax - p.x, ay - p.y));
  game.action(p.id, { type: 'throw', power: 0.8, ax: ax + ux * 60, ay: ay + uy * 60 });
  m.heldSince = -1;
}
