/**
 * End-to-end test of the online stack: REST auth, room creation/join, team
 * selection, bots, server-authoritative match over Socket.IO with scripted
 * clients, chat moderation, reporting and admin moderation.
 * Starts a real server on a random port with a temporary database.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc, type Socket } from 'socket.io-client';
import { SQUARES, type Snapshot } from '../shared/src/index';

const PORT = 3700 + Math.floor(Math.random() * 200);
const BASE = `http://localhost:${PORT}`;
let proc: ChildProcess;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sab3a-'));

async function api(p: string, body?: unknown, token?: string, method?: string) {
  const r = await fetch(BASE + '/api' + p, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, data: (await r.json()) as any };
}

function connect(token: string): Promise<Socket> {
  return new Promise((res, rej) => {
    const s = ioc(BASE, { auth: { token }, transports: ['websocket'] });
    s.on('connect', () => res(s));
    s.on('connect_error', rej);
  });
}
const emit = (s: Socket, ev: string, data?: unknown) => new Promise<any>((res) => s.emit(ev, data, res));

before(async () => {
  proc = spawn(process.execPath, ['--import', 'tsx', 'server/src/index.ts'], {
    env: { ...process.env, MATCHMAKING_BOT_FILL_SECONDS: '3', INTRO_SECONDS: '30', COUNTDOWN_SECONDS: '1', PORT: String(PORT), DB_FILE: path.join(tmp, 'test.db'), ADMIN_PASSWORD: 'adminpass', AUTH_SECRET: 'test-secret-1234567890' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise<void>((res) => proc.stdout!.on('data', (d) => String(d).includes('server ready') && res()));
});
after(() => proc.kill());

/** A scripted client that plays through the network protocol only. */
function autoplay(s: Socket, myId: string) {
  let snap: Snapshot | null = null;
  let lastAct = 0;
  s.on('game:snap', (sn: Snapshot) => {
    snap = sn;
    const me = sn.players.find((p) => p.id === myId);
    if (!me || me.status !== 'active') return;
    const t = Date.now();
    if (sn.phase === 'throwing' && sn.throwTurn?.playerId === myId && t - lastAct > 800) {
      lastAct = t;
      s.emit('game:action', { type: 'throw', power: 0.55, ax: 1000, ay: me.y });
      return;
    }
    if (sn.phase !== 'chase') return;
    let tx = me.x;
    let ty = me.y;
    if (me.team === sn.rebuildTeam) {
      if (me.carryingCap) {
        const free = SQUARES.filter((q) => !sn.caps.some((c) => c.state === 'placed' && c.squareId === q.id) && (!sn.requireMatch || q.id === me.carryingCap));
        const q = free.sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
        if (q) [tx, ty] = [q.x, q.y];
      } else {
        const c = sn.caps.filter((c) => c.state === 'loose').sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
        if (c) [tx, ty] = [c.x, c.y];
      }
    } else {
      const target = sn.players.filter((p) => p.team === sn.rebuildTeam && p.status === 'active')[0];
      if (me.hasBall && target && t - lastAct > 500) {
        lastAct = t;
        s.emit('game:action', { type: 'throw', power: 0.9, ax: target.x, ay: target.y });
      } else if (sn.ball.visible && !sn.ball.holderId) [tx, ty] = [sn.ball.x, sn.ball.y];
      else if (target) [tx, ty] = [target.x, target.y];
    }
    const d = Math.hypot(tx - me.x, ty - me.y) || 1;
    s.emit('game:input', { mx: (tx - me.x) / d, my: (ty - me.y) / d, ax: tx, ay: ty });
  });
  return () => snap;
}

test('full online flow', { timeout: 300_000 }, async () => {
  // ---- accounts
  const reg = await api('/auth/register', { username: 'host_player', password: 'secret12', avatar: { skin: 1, hair: 2, style: 0, accent: 3 } });
  assert.equal(reg.status, 200, JSON.stringify(reg.data));
  const dupe = await api('/auth/register', { username: 'host_player', password: 'secret12' });
  assert.equal(dupe.status, 409);
  const bad = await api('/auth/login', { username: 'host_player', password: 'wrong' });
  assert.equal(bad.status, 401);
  const guest = await api('/auth/guest', { name: 'زائر' });
  assert.equal(guest.status, 200);
  assert.ok(guest.data.user.isGuest);
  const hostTok = reg.data.token as string;
  const guestTok = guest.data.token as string;

  // ---- unauthenticated socket rejected
  await assert.rejects(connect('nope'));

  const host = await connect(hostTok);
  const guestS = await connect(guestTok);

  // ---- room
  const created = await emit(host, 'room:create', { name: 'حارتنا', isPublic: true, difficulty: 'easy', maxPerTeam: 3 });
  assert.equal(created.ok, true);
  const code = created.code as string;
  const pub = await api('/rooms/public');
  assert.ok(pub.data.rooms.some((r: any) => r.code === code));
  assert.equal((await emit(guestS, 'room:join', { code: 'XXXXX' })).ok, false);
  const joined = await emit(guestS, 'room:join', { code });
  assert.equal(joined.ok, true);
  const hostId = `u${reg.data.user.id}`;
  const guestId = `u${guest.data.user.id}`;
  // put both humans on the same team
  assert.equal((await emit(guestS, 'room:team', { team: 'A' })).ok, true);
  assert.equal((await emit(host, 'room:team', { team: 'A' })).ok, true);
  // not enough players yet
  assert.equal((await emit(host, 'room:start')).ok, false);
  // non-host cannot add bots
  assert.equal((await emit(guestS, 'room:addBot', { team: 'B' })).ok, false);
  await emit(host, 'room:addBot', { team: 'B' });
  await emit(host, 'room:addBot', { team: 'B' });
  // guest not ready yet
  const nr = await emit(host, 'room:start');
  assert.equal(nr.ok, false);
  await emit(guestS, 'room:ready', { ready: true });

  // ---- chat + moderation
  const msgs: any[] = [];
  guestS.on('chat:msg', (m) => msgs.push(m));
  const notices: any[] = [];
  host.on('notice', (n) => notices.push(n));
  assert.equal((await emit(host, 'chat:send', { channel: 'team', text: 'يلا شباب!' })).ok, true);
  assert.equal((await emit(host, 'chat:send', { channel: 'room', text: 'انت غبي' })).ok, true);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(msgs[0].text, 'يلا شباب!');
  assert.notEqual(msgs[1].text, 'انت غبي', 'insult masked for other players');

  // ---- play the match through the network
  const getSnapHost = autoplay(host, hostId);
  autoplay(guestS, guestId);
  const over = new Promise<any>((res) => host.once('game:over', res));
  const states: string[] = [];
  host.on('room:state', (st: any) => states.push(st.status));
  const introState = new Promise<any>((res) => host.on('room:state', (st: any) => st.status === 'intro' && res(st)));
  assert.equal((await emit(host, 'room:start')).ok, true);
  // synchronized cinematic intro: server timestamps + shared seed
  const intro = await introState;
  assert.ok(intro.introEndsAt - intro.introStartedAt === 30_000 && intro.introSeed > 0 && intro.serverNow > 0);
  assert.equal(await emit(host, 'game:action', { type: 'jump' }).then((r) => r.ok), false, 'no control during the intro');
  // one player skipping does not start the match for everyone…
  await emit(host, 'room:skipIntro');
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!states.includes('countdown'), 'still waiting for the other player');
  // …but when every human skipped, everybody moves on together
  const countdownSnap = new Promise<any>((res) => guestS.once('game:snap', res));
  await emit(guestS, 'room:skipIntro');
  const cs = await countdownSnap;
  assert.equal(cs.phase, 'throwing', 'lineup snapshot is sent during the countdown');
  // client cannot act for someone else or cheat a result
  const result = await over;
  assert.ok(result.winner === 'A' || result.winner === 'B');
  assert.ok(['rebuilt', 'eliminated', 'time'].includes(result.reason));
  assert.equal(result.players.length, 4);
  const last = getSnapHost()!;
  assert.equal(last.phase, 'ended');
  console.log('online match result:', result.reason, 'winner', result.winner, 'in', result.duration.toFixed(1), 's');

  // ---- persistence
  const prof = await api('/profile/host_player');
  assert.equal(prof.data.user.stats.matches, 1);
  assert.equal(prof.data.history.length, 1);
  const lb = await api('/leaderboard');
  assert.ok(lb.data.leaderboard.some((r: any) => r.username === 'host_player'));

  // ---- report with evidence
  const roomMsgs = await api(`/rooms/${code}/messages`, undefined, guestTok);
  const evidenceId = roomMsgs.data.messages.find((m: any) => m.username === 'host_player' && m.channel === 'room').id;
  const rep = await api('/reports', { reportedUsername: 'host_player', reason: 'bullying', details: 'شتمني', roomCode: code, matchId: result.matchId, messageIds: [evidenceId] }, guestTok);
  assert.equal(rep.status, 200, JSON.stringify(rep.data));
  const rep2 = await api('/reports', { reportedUsername: 'host_player', reason: 'bullying', roomCode: code }, guestTok);
  assert.equal(rep2.status, 409, 'duplicate report blocked');

  // ---- admin
  assert.equal((await api('/admin/reports', undefined, guestTok)).status, 403);
  const adm = await api('/auth/login', { username: 'admin', password: 'adminpass' });
  const at = adm.data.token;
  const list = await api('/admin/reports', undefined, at);
  const r = list.data.reports.find((x: any) => x.id === rep.data.id);
  assert.equal(r.evidence.length, 1);
  assert.equal(r.evidence[0].text, 'انت غبي', 'admin sees the original message');
  const detail = await api(`/admin/reports/${r.id}`, undefined, at);
  assert.ok(detail.data.context.length >= 2);
  // warn → delivered live
  const warned = new Promise<any>((res) => host.once('notice', res));
  assert.equal((await api(`/admin/reports/${r.id}/action`, { action: 'warn', note: 'التزم بالأدب' }, at)).status, 200);
  assert.match((await warned).text, /التزم بالأدب/);
  // suspend → login blocked, socket kicked
  const userId = reg.data.user.id;
  assert.equal((await api(`/admin/users/${userId}/action`, { action: 'suspend', hours: 2, note: 'test' }, at)).status, 200);
  const blocked = await api('/auth/login', { username: 'host_player', password: 'secret12' });
  assert.equal(blocked.status, 403);
  assert.equal((await api('/me', undefined, hostTok)).status, 403);
  await assert.rejects(connect(hostTok));
  // unban
  await api(`/admin/users/${userId}/action`, { action: 'unban' }, at);
  assert.equal((await api('/auth/login', { username: 'host_player', password: 'secret12' })).status, 200);
  // dismiss
  const g2 = await api('/auth/guest', {});
  await api('/reports', { reportedUsername: 'host_player', reason: 'cheating' }, g2.data.token);
  const open = await api('/admin/reports?status=open', undefined, at);
  const toDismiss = open.data.reports.find((x: any) => x.reason === 'cheating');
  await api(`/admin/reports/${toDismiss.id}/action`, { action: 'dismiss', note: 'بلاغ غير صحيح' }, at);
  const dismissed = await api('/admin/reports?status=dismissed', undefined, at);
  assert.ok(dismissed.data.reports.some((x: any) => x.id === toDismiss.id));

  host.close();
  guestS.close();
});

test('matchmaking fills with bots and starts a match', { timeout: 60_000 }, async () => {
  const a = await api('/auth/guest', { name: 'mm' });
  const s = await connect(a.data.token);
  const found = new Promise<any>((res) => s.once('mm:found', res));
  assert.equal((await emit(s, 'mm:join', { difficulty: 'easy' })).ok, true);
  const f = await found;
  assert.ok(f.code);
  s.on('room:state', (st) => st.status === 'intro' && s.emit('room:skipIntro'));
  const state = await new Promise<any>((res) => s.on('room:state', (st) => st.status === 'playing' && res(st)));
  assert.equal(state.players.length, 4);
  assert.equal(state.players.filter((p: any) => p.isBot).length, 3);
  s.close();
});
