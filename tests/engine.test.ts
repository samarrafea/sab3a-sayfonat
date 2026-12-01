import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, STACK, SQUARES, PRISON, type PlayerInit, type Difficulty } from '../shared/src/index';

const avatar = { skin: 0, hair: 0, style: 0, accent: 0 };
function players(n: number, bots = true): PlayerInit[] {
  const out: PlayerInit[] = [];
  for (let i = 0; i < n; i++) out.push({ id: `a${i}`, name: `A${i}`, team: 'A', avatar, isBot: bots });
  for (let i = 0; i < n; i++) out.push({ id: `b${i}`, name: `B${i}`, team: 'B', avatar, isBot: bots });
  return out;
}

test('bot-only matches always finish with a valid winner on every difficulty', () => {
  const results: Record<string, number> = {};
  for (const diff of ['easy', 'medium', 'hard'] as Difficulty[]) {
    for (let seed = 1; seed <= 12; seed++) {
      const g = new Game({ difficulty: diff }, players(2 + (seed % 3)), seed);
      let steps = 0;
      while (g.phase !== 'ended' && steps < 60 * 60 * 6) {
        g.step(1 / 30);
        steps++;
      }
      assert.equal(g.phase, 'ended', `match ${diff}/${seed} did not end`);
      assert.ok(g.winner === 'A' || g.winner === 'B');
      const key = `${diff}:${g.endReason}`;
      results[key] = (results[key] ?? 0) + 1;
      if (g.endReason === 'rebuilt') {
        assert.equal(g.caps.filter((c) => c.state === 'placed').length, 7);
        assert.equal(g.winner, g.rebuildTeam);
        const used = new Set(g.caps.map((c) => c.squareId));
        assert.equal(used.size, 7, 'each square holds exactly one cap');
        if (diff === 'hard') for (const c of g.caps) assert.equal(c.squareId, c.id, 'hard requires matching squares');
      }
      if (g.endReason === 'eliminated') {
        assert.equal(g.activeOf(g.rebuildTeam!).length, 0);
        for (const p of g.teamPlayers(g.rebuildTeam!)) {
          assert.ok(p.x >= PRISON.x && p.x <= PRISON.x + PRISON.w, 'eliminated players sit in the prison');
        }
      }
    }
  }
  console.log('outcomes', results);
});

test('a straight, well-powered throw knocks the stack and starts the chase', () => {
  const g = new Game({ difficulty: 'easy' }, players(2, false), 42);
  const thrower = g.turn!.playerId;
  assert.equal(g.ball.holderId, thrower);
  // only the current thrower may throw
  const other = g.players.find((p) => p.id !== thrower)!;
  assert.equal(g.action(other.id, { type: 'throw', power: 1, ax: STACK.x, ay: STACK.y }).ok, false);
  assert.equal(g.action(thrower, { type: 'throw', power: 0.5, ax: STACK.x, ay: STACK.y }).ok, true);
  for (let i = 0; i < 200 && g.phase === 'throwing'; i++) g.step(1 / 60);
  assert.equal(g.phase, 'chase');
  assert.equal(g.rebuildTeam, g.player(thrower)!.team);
  assert.ok(g.caps.every((c) => c.state === 'loose'));
});

test('a weak throw misses and the turn passes to the other team', () => {
  const g = new Game({ difficulty: 'hard' }, players(2, false), 7);
  const first = g.turn!;
  g.action(first.playerId, { type: 'throw', power: 0, ax: STACK.x, ay: STACK.y });
  for (let i = 0; i < 600 && g.turn?.playerId === first.playerId; i++) g.step(1 / 60);
  assert.equal(g.phase, 'throwing');
  assert.notEqual(g.turn!.team, first.team);
});

test('attack throw eliminates a rebuilder, catch window intercepts, hidden trick hides holder', () => {
  const g = new Game({ difficulty: 'easy' }, players(2, false), 3);
  g.action(g.turn!.playerId, { type: 'throw', power: 0.5, ax: STACK.x, ay: STACK.y });
  for (let i = 0; i < 200 && g.phase === 'throwing'; i++) g.step(1 / 60);
  const reb = g.activeOf(g.rebuildTeam!);
  const def = g.activeOf(g.defendTeam!);
  // give ball to defender 0 directly by walking onto it
  g.ball.state = 'ground';
  g.ball.vx = g.ball.vy = 0;
  def[0].x = g.ball.x;
  def[0].y = g.ball.y;
  g.step(1 / 60);
  assert.equal(g.ball.holderId, def[0].id);
  // hidden trick needs a teammate close by
  def[1].x = 100;
  def[1].y = 300;
  assert.equal(g.action(def[0].id, { type: 'hide' }).ok, false);
  def[1].x = def[0].x + 40;
  def[1].y = def[0].y;
  assert.equal(g.action(def[0].id, { type: 'hide' }).ok, true);
  const snapR = g.snapshot(g.rebuildTeam!);
  assert.equal(snapR.ball.visible, false);
  assert.ok(snapR.players.every((p) => !p.hasBall), 'rebuilders cannot see the holder');
  const snapD = g.snapshot(g.defendTeam!);
  assert.equal(snapD.players.find((p) => p.hasBall)?.id, def[0].id);
  // secret hand-off
  assert.equal(g.action(def[0].id, { type: 'pass', targetId: def[1].id }).ok, false, 'pickup delay');
  for (let i = 0; i < 20; i++) g.step(1 / 60);
  assert.equal(g.action(def[0].id, { type: 'pass', targetId: def[1].id }).ok, true);
  assert.equal(g.ball.holderId, def[1].id);
  assert.equal(g.ball.state, 'held');
  for (let i = 0; i < 20; i++) g.step(1 / 60);
  // throw at a standing rebuilder
  const victim = reb[0];
  victim.x = def[1].x + 200;
  victim.y = def[1].y;
  def[0].x = def[1].x - 60;
  assert.equal(g.action(def[1].id, { type: 'throw', power: 1, ax: victim.x + 50, ay: victim.y }).ok, true);
  assert.equal(g.hidden.active, false, 'throwing reveals the ball');
  for (let i = 0; i < 60 && victim.status === 'active'; i++) g.step(1 / 60);
  assert.equal(victim.status, 'eliminated');
  assert.equal(g.player(def[1].id)!.stats.hits, 1);
  // second rebuilder catches a throw
  for (let i = 0; i < 120 && g.ball.state !== 'held'; i++) {
    def[0].x = g.ball.x;
    def[0].y = g.ball.y;
    g.step(1 / 60);
  }
  const holder = g.player(g.ball.holderId)!;
  for (let i = 0; i < 20; i++) g.step(1 / 60);
  const r2 = reb[1];
  r2.x = holder.x + 150;
  r2.y = holder.y;
  assert.equal(g.action(r2.id, { type: 'catch' }).ok, true);
  g.action(holder.id, { type: 'throw', power: 1, ax: r2.x + 40, ay: r2.y });
  for (let i = 0; i < 20; i++) g.step(1 / 60);
  assert.equal(r2.status, 'active', 'caught ball does not eliminate');
  assert.equal(r2.stats.catches, 1);
});

test('rebuilders place carried caps into empty squares and win', () => {
  const g = new Game({ difficulty: 'medium' }, players(2, false), 9);
  g.action(g.turn!.playerId, { type: 'throw', power: 0.6, ax: STACK.x, ay: STACK.y });
  for (let i = 0; i < 200 && g.phase === 'throwing'; i++) g.step(1 / 60);
  const r = g.activeOf(g.rebuildTeam!)[0];
  for (const c of g.caps) {
    c.vx = c.vy = 0;
    r.x = c.x;
    r.y = c.y;
    g.step(1 / 60);
    assert.equal(r.carryingCap, c.id);
    const sq = SQUARES.find((s) => !g.caps.some((k) => k.state === 'placed' && k.squareId === s.id))!;
    r.x = sq.x;
    r.y = sq.y;
    g.step(1 / 60);
    if (g.phase === 'ended') break;
    assert.equal(c.state, 'placed');
  }
  assert.equal(g.phase, 'ended');
  assert.equal(g.winner, g.rebuildTeam);
  assert.equal(g.endReason, 'rebuilt');
});

test('jumping over a flat throw dodges it; sprint is faster and drains stamina', () => {
  const g = new Game({ difficulty: 'easy' }, players(2, false), 11);
  g.action(g.turn!.playerId, { type: 'throw', power: 0.5, ax: STACK.x, ay: STACK.y });
  for (let i = 0; i < 300 && g.phase === 'throwing'; i++) g.step(1 / 60);
  assert.equal(g.phase, 'chase');
  const def = g.activeOf(g.defendTeam!);
  const reb = g.activeOf(g.rebuildTeam!);
  g.ball.state = 'ground';
  g.ball.vx = g.ball.vy = 0;
  def[0].x = g.ball.x;
  def[0].y = g.ball.y;
  g.step(1 / 60);
  for (let i = 0; i < 20; i++) g.step(1 / 60);
  const victim = reb[0];
  victim.x = Math.min(def[0].x + 150, 1500);
  victim.y = def[0].y;
  def[1].x = 100;
  def[1].y = 700;
  g.action(def[0].id, { type: 'throw', power: 0.5, ax: victim.x + 100, ay: victim.y });
  // jump as the ball is released (~0.15s flight at 820 u/s)
  assert.equal(g.action(victim.id, { type: 'jump' }).ok, true);
  assert.equal(g.action(victim.id, { type: 'jump' }).ok, false, 'no double jump');
  for (let i = 0; i < 40; i++) g.step(1 / 60);
  assert.equal(victim.status, 'active', 'jumped over the ball');
  assert.equal(victim.z, 0, 'landed');

  // sprint
  const r = reb[1];
  r.x = 300;
  r.y = 450;
  g.setInput(r.id, { mx: 1, my: 0, sprint: true });
  const x0 = r.x;
  g.step(0.5);
  const sprintDist = r.x - x0;
  assert.ok(r.stamina < 100);
  g.setInput(r.id, { mx: 1, my: 0, sprint: false });
  const x1 = r.x;
  g.step(0.5);
  assert.ok(sprintDist > (r.x - x1) * 1.25, 'sprint is faster');
  const snap = g.snapshot('all');
  assert.ok(typeof snap.players[0].z === 'number' && typeof snap.ball.h === 'number');
});
