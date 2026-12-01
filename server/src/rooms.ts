/**
 * Room management, authoritative game loop, team/room chat, matchmaking and
 * WebRTC voice signalling relay.
 */
import type { Server, Socket } from 'socket.io';
import {
  DEFAULT_TEAM_NAMES,
  Game,
  MAX_PER_TEAM,
  MIN_PER_TEAM,
  type Avatar,
  type Difficulty,
  type GameAction,
  type Snapshot,
  type TeamId,
} from '../../shared/src/index';
import { db, getUser, now, accountBlock, type UserRow } from './db';
import { ChatGuard, moderateText } from './moderation';
import { config } from './config';

export interface RoomPlayer {
  id: string;
  userId: number | null;
  name: string;
  avatar: Avatar;
  team: TeamId;
  isBot: boolean;
  ready: boolean;
  socketId: string | null;
  connected: boolean;
  leftAt: number | null;
}

export interface RoomSettings {
  difficulty: Difficulty;
  maxPerTeam: number;
  voice: boolean;
  publicChat: boolean;
}

export interface MatchResult {
  matchId: number | null;
  winner: TeamId;
  reason: string;
  rebuildTeam: TeamId | null;
  teamNames: Record<TeamId, string>;
  duration: number;
  players: { id: string; name: string; team: TeamId; isBot: boolean; userId: number | null; avatar: Avatar; hits: number; caps: number; catches: number; eliminated: boolean }[];
}

export interface Room {
  code: string;
  name: string;
  mode: 'private' | 'public' | 'matchmaking';
  hostId: string;
  settings: RoomSettings;
  players: RoomPlayer[];
  status: 'lobby' | 'intro' | 'countdown' | 'playing' | 'finished';
  countdownEnds: number;
  introStartedAt: number;
  introEndsAt: number;
  introSeed: number;
  skipped: Set<string>;
  phaseTimer: NodeJS.Timeout | null;
  game: Game | null;
  matchId: number | null;
  startedAt: number;
  loop: NodeJS.Timeout | null;
  result: MatchResult | null;
  createdAt: number;
  voicePeers: Set<string>; // socket ids in voice
  botSeq: number;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BOT_NAMES = ['حمودي', 'سجاد', 'مصطفى', 'حيدر', 'زهراء', 'مريم', 'عباس', 'رسل', 'كرار', 'نبأ', 'يوسف', 'تبارك'];
const TICK_HZ = 30;
const SNAP_EVERY = 2; // 15 snapshots / second

type Ack = (res: any) => void;

export class RoomManager {
  rooms = new Map<string, Room>();
  bySocket = new Map<string, { code: string; playerId: string }>();
  queue: { userId: number; socketId: string; joinedAt: number; difficulty: Difficulty }[] = [];
  guard = new ChatGuard();

  constructor(private io: Server) {
    setInterval(() => this.housekeeping(), 1000);
  }

  // ----------------------------------------------------------- utilities
  private newCode() {
    let code = '';
    do {
      code = Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
    } while (this.rooms.has(code));
    return code;
  }

  private userOf(socket: Socket): UserRow | undefined {
    const id = socket.data.userId as number;
    return id ? getUser(id) : undefined;
  }

  private teamCount(room: Room, team: TeamId) {
    return room.players.filter((p) => p.team === team).length;
  }

  publicRooms() {
    return [...this.rooms.values()]
      .filter((r) => r.mode === 'public' && r.status === 'lobby')
      .map((r) => ({
        code: r.code,
        name: r.name,
        difficulty: r.settings.difficulty,
        players: r.players.length,
        max: r.settings.maxPerTeam * 2,
        teamA: this.teamCount(r, 'A'),
        teamB: this.teamCount(r, 'B'),
      }));
  }

  roomView(room: Room) {
    return {
      code: room.code,
      name: room.name,
      mode: room.mode,
      hostId: room.hostId,
      settings: room.settings,
      status: room.status,
      countdown: room.status === 'countdown' ? Math.max(0, room.countdownEnds - now()) : 0,
      // absolute server timestamps so every client plays the intro in sync
      serverNow: now(),
      introStartedAt: room.introStartedAt,
      introEndsAt: room.introEndsAt,
      introSeed: room.introSeed,
      countdownEndsAt: room.countdownEnds,
      countdownStartedAt: room.countdownEnds ? room.countdownEnds - config.countdownSeconds * 1000 : 0,
      skipped: [...room.skipped],
      players: room.players.map((p) => ({
        id: p.id, userId: p.userId, name: p.name, avatar: p.avatar, team: p.team, isBot: p.isBot, ready: p.ready, connected: p.connected,
      })),
      result: room.result,
      teamNames: DEFAULT_TEAM_NAMES,
      limits: { min: MIN_PER_TEAM, max: MAX_PER_TEAM },
    };
  }

  private broadcastRoom(room: Room) {
    this.io.to(room.code).emit('room:state', this.roomView(room));
  }

  // ------------------------------------------------------------ lifecycle
  createRoom(socket: Socket, opts: { name?: string; isPublic?: boolean; difficulty?: Difficulty; maxPerTeam?: number }, mode?: Room['mode']) {
    const user = this.userOf(socket);
    if (!user) return { ok: false, error: 'سجّل الدخول أولاً' };
    this.leave(socket);
    const code = this.newCode();
    const difficulty: Difficulty = ['easy', 'medium', 'hard'].includes(opts.difficulty as string) ? (opts.difficulty as Difficulty) : 'medium';
    const room: Room = {
      code,
      name: String(opts.name || `حارة ${user.username}`).slice(0, 30),
      mode: mode ?? (opts.isPublic ? 'public' : 'private'),
      hostId: `u${user.id}`,
      settings: {
        difficulty,
        maxPerTeam: Math.min(MAX_PER_TEAM, Math.max(MIN_PER_TEAM, Number(opts.maxPerTeam) || MAX_PER_TEAM)),
        voice: true,
        publicChat: true,
      },
      players: [],
      status: 'lobby',
      countdownEnds: 0,
      introStartedAt: 0,
      introEndsAt: 0,
      introSeed: 0,
      skipped: new Set(),
      phaseTimer: null,
      game: null,
      matchId: null,
      startedAt: 0,
      loop: null,
      result: null,
      createdAt: now(),
      voicePeers: new Set(),
      botSeq: 0,
    };
    this.rooms.set(code, room);
    this.addHuman(room, socket, user);
    return { ok: true, code, room: this.roomView(room) };
  }

  private addHuman(room: Room, socket: Socket, user: UserRow, team?: TeamId) {
    const id = `u${user.id}`;
    let p = room.players.find((x) => x.id === id);
    if (p) {
      p.socketId = socket.id;
      p.connected = true;
      p.leftAt = null;
      if (room.game) {
        room.game.setBot(id, false);
        const gp = room.game.player(id);
        if (gp) gp.connected = true;
      }
    } else {
      const a = this.teamCount(room, 'A');
      const b = this.teamCount(room, 'B');
      const chosen: TeamId = team ?? (a <= b ? 'A' : 'B');
      p = {
        id,
        userId: user.id,
        name: user.username,
        avatar: JSON.parse(user.avatar),
        team: chosen,
        isBot: false,
        ready: false,
        socketId: socket.id,
        connected: true,
        leftAt: null,
      };
      room.players.push(p);
    }
    socket.join(room.code);
    socket.join(`${room.code}:${p.team}`);
    this.bySocket.set(socket.id, { code: room.code, playerId: id });
    this.broadcastRoom(room);
    if (room.game) socket.emit('game:snap', this.compactSnap(room.game.snapshot(p.team)));
  }

  join(socket: Socket, codeRaw: string) {
    const user = this.userOf(socket);
    if (!user) return { ok: false, error: 'سجّل الدخول أولاً' };
    const block = accountBlock(user);
    if (block) return { ok: false, error: block };
    const code = String(codeRaw || '').toUpperCase().trim();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'لا توجد غرفة بهذا الرمز' };
    const existing = room.players.find((p) => p.id === `u${user.id}`);
    if (!existing) {
      if (room.status !== 'lobby') return { ok: false, error: 'المباراة بدأت بالفعل' };
      if (room.players.length >= room.settings.maxPerTeam * 2) {
        // replace a bot if the room is full of bots
        const bot = room.players.find((p) => p.isBot);
        if (!bot) return { ok: false, error: 'الغرفة ممتلئة' };
        room.players = room.players.filter((p) => p !== bot);
      }
    }
    const current = this.bySocket.get(socket.id);
    if (current && current.code !== code) this.leave(socket);
    this.addHuman(room, socket, user);
    return { ok: true, code, room: this.roomView(room) };
  }

  leave(socket: Socket) {
    const ref = this.bySocket.get(socket.id);
    this.voiceLeave(socket);
    this.queue = this.queue.filter((q) => q.socketId !== socket.id);
    if (!ref) return;
    this.bySocket.delete(socket.id);
    const room = this.rooms.get(ref.code);
    if (!room) return;
    const p = room.players.find((x) => x.id === ref.playerId);
    socket.leave(room.code);
    socket.leave(`${room.code}:A`);
    socket.leave(`${room.code}:B`);
    if (!p) return;
    if (room.status === 'playing' || room.status === 'countdown' || room.status === 'intro') {
      // keep the slot — a bot takes over until (if) the player returns
      p.connected = false;
      p.socketId = null;
      p.leftAt = now();
      if (room.game) {
        room.game.setBot(p.id, true);
        const gp = room.game.player(p.id);
        if (gp) gp.connected = false;
      }
    } else {
      room.players = room.players.filter((x) => x !== p);
    }
    this.afterMembershipChange(room);
  }

  disconnect(socket: Socket) {
    this.leave(socket);
  }

  private afterMembershipChange(room: Room) {
    const humans = room.players.filter((p) => !p.isBot && p.connected);
    if (humans.length === 0) {
      this.destroy(room);
      return;
    }
    if (!humans.some((p) => p.id === room.hostId)) room.hostId = humans[0].id;
    this.broadcastRoom(room);
  }

  private destroy(room: Room) {
    if (room.loop) clearInterval(room.loop);
    if (room.phaseTimer) clearTimeout(room.phaseTimer);
    if (room.game && room.status === 'playing') this.finish(room, true);
    this.rooms.delete(room.code);
  }

  private ref(socket: Socket) {
    const ref = this.bySocket.get(socket.id);
    if (!ref) return null;
    const room = this.rooms.get(ref.code);
    if (!room) return null;
    const player = room.players.find((p) => p.id === ref.playerId);
    if (!player) return null;
    return { room, player };
  }

  // --------------------------------------------------------- lobby actions
  setTeam(socket: Socket, team: TeamId) {
    const r = this.ref(socket);
    if (!r) return { ok: false, error: 'لست في غرفة' };
    if (r.room.status !== 'lobby') return { ok: false, error: 'لا يمكن تغيير الفريق الآن' };
    if (team !== 'A' && team !== 'B') return { ok: false, error: 'فريق غير صالح' };
    if (r.player.team === team) return { ok: true };
    if (this.teamCount(r.room, team) >= r.room.settings.maxPerTeam) return { ok: false, error: 'الفريق ممتلئ' };
    socket.leave(`${r.room.code}:${r.player.team}`);
    r.player.team = team;
    r.player.ready = false;
    socket.join(`${r.room.code}:${team}`);
    this.voiceLeave(socket);
    this.broadcastRoom(r.room);
    return { ok: true };
  }

  setReady(socket: Socket, ready: boolean) {
    const r = this.ref(socket);
    if (!r) return { ok: false };
    r.player.ready = !!ready;
    this.broadcastRoom(r.room);
    return { ok: true };
  }

  updateSettings(socket: Socket, s: Partial<RoomSettings>) {
    const r = this.ref(socket);
    if (!r) return { ok: false };
    if (r.room.hostId !== r.player.id) return { ok: false, error: 'فقط صاحب الغرفة' };
    if (r.room.status !== 'lobby') return { ok: false };
    if (s.difficulty && ['easy', 'medium', 'hard'].includes(s.difficulty)) r.room.settings.difficulty = s.difficulty;
    if (s.maxPerTeam) {
      const m = Math.min(MAX_PER_TEAM, Math.max(MIN_PER_TEAM, Number(s.maxPerTeam)));
      if (this.teamCount(r.room, 'A') <= m && this.teamCount(r.room, 'B') <= m) r.room.settings.maxPerTeam = m;
    }
    if (typeof s.voice === 'boolean') r.room.settings.voice = s.voice;
    if (typeof s.publicChat === 'boolean') r.room.settings.publicChat = s.publicChat;
    this.broadcastRoom(r.room);
    return { ok: true };
  }

  addBot(room: Room, team: TeamId) {
    if (this.teamCount(room, team) >= room.settings.maxPerTeam) return { ok: false, error: 'الفريق ممتلئ' };
    room.botSeq++;
    const used = new Set(room.players.map((p) => p.name));
    const name = BOT_NAMES.find((n) => !used.has(`${n} 🤖`)) ?? `بوت ${room.botSeq}`;
    room.players.push({
      id: `bot${room.botSeq}`,
      userId: null,
      name: `${name} 🤖`,
      avatar: { skin: room.botSeq % 5, hair: room.botSeq % 5, style: room.botSeq % 4, accent: room.botSeq % 6 },
      team,
      isBot: true,
      ready: true,
      socketId: null,
      connected: true,
      leftAt: null,
    });
    this.broadcastRoom(room);
    return { ok: true };
  }

  hostAddBot(socket: Socket, team: TeamId) {
    const r = this.ref(socket);
    if (!r || r.room.hostId !== r.player.id || r.room.status !== 'lobby') return { ok: false, error: 'فقط صاحب الغرفة' };
    return this.addBot(r.room, team === 'B' ? 'B' : 'A');
  }

  hostRemove(socket: Socket, playerId: string) {
    const r = this.ref(socket);
    if (!r || r.room.hostId !== r.player.id || r.room.status !== 'lobby') return { ok: false, error: 'فقط صاحب الغرفة' };
    const target = r.room.players.find((p) => p.id === playerId);
    if (!target || target.id === r.player.id) return { ok: false };
    r.room.players = r.room.players.filter((p) => p !== target);
    if (target.socketId) {
      const s = this.io.sockets.sockets.get(target.socketId);
      if (s) {
        this.bySocket.delete(s.id);
        s.leave(r.room.code);
        s.leave(`${r.room.code}:A`);
        s.leave(`${r.room.code}:B`);
        s.emit('room:kicked', { code: r.room.code });
      }
    }
    this.broadcastRoom(r.room);
    return { ok: true };
  }

  canStart(room: Room): string | null {
    const a = this.teamCount(room, 'A');
    const b = this.teamCount(room, 'B');
    if (a < MIN_PER_TEAM || b < MIN_PER_TEAM) return `كل فريق يحتاج ${MIN_PER_TEAM} لاعبين على الأقل`;
    if (a > MAX_PER_TEAM || b > MAX_PER_TEAM) return `الحد الأقصى ${MAX_PER_TEAM} لاعبين لكل فريق`;
    return null;
  }

  start(socket: Socket) {
    const r = this.ref(socket);
    if (!r) return { ok: false, error: 'لست في غرفة' };
    if (r.room.hostId !== r.player.id) return { ok: false, error: 'فقط صاحب الغرفة يبدأ المباراة' };
    if (r.room.status !== 'lobby') return { ok: false, error: 'المباراة قائمة' };
    const err = this.canStart(r.room);
    if (err) return { ok: false, error: err };
    const notReady = r.room.players.filter((p) => !p.isBot && !p.ready && p.id !== r.player.id);
    if (notReady.length) return { ok: false, error: `بانتظار جاهزية: ${notReady.map((p) => p.name).join('، ')}` };
    this.startSequence(r.room);
    return { ok: true };
  }

  /** lobby → synchronized cinematic intro → team introductions/countdown → match */
  private startSequence(room: Room) {
    room.result = null;
    room.skipped = new Set();
    if (config.introSeconds <= 0) return this.beginCountdown(room);
    room.status = 'intro';
    room.introStartedAt = now();
    room.introEndsAt = room.introStartedAt + config.introSeconds * 1000;
    room.introSeed = Math.floor(Math.random() * 1e9);
    this.broadcastRoom(room);
    room.phaseTimer = setTimeout(() => {
      if (this.rooms.get(room.code) === room && room.status === 'intro') this.beginCountdown(room);
    }, config.introSeconds * 1000);
  }

  /** A player skipped the intro locally. When every connected human skipped, start early for everyone together. */
  skipIntro(socket: Socket) {
    const r = this.ref(socket);
    if (!r || r.room.status !== 'intro') return { ok: false };
    r.room.skipped.add(r.player.id);
    const humans = r.room.players.filter((p) => !p.isBot && p.connected);
    if (humans.every((p) => r.room.skipped.has(p.id))) {
      if (r.room.phaseTimer) clearTimeout(r.room.phaseTimer);
      this.beginCountdown(r.room);
    } else this.broadcastRoom(r.room);
    return { ok: true };
  }

  private beginCountdown(room: Room) {
    const seconds = config.countdownSeconds;
    // the match state exists from now on (players see the lineup), but the clock starts at launch
    const seed = Math.floor(Math.random() * 2 ** 31);
    const firstTeam: TeamId = Math.random() < 0.5 ? 'A' : 'B';
    room.game = new Game(
      { difficulty: room.settings.difficulty, firstTeam, teamNames: { ...DEFAULT_TEAM_NAMES } },
      room.players.map((p) => ({ id: p.id, name: p.name, team: p.team, avatar: p.avatar, isBot: p.isBot || !p.connected, userId: p.userId })),
      seed,
    );
    for (const p of room.players) if (!p.isBot && !p.connected) room.game.player(p.id)!.connected = false;
    room.game.drainEvents();
    room.status = 'countdown';
    room.countdownEnds = now() + seconds * 1000;
    this.broadcastRoom(room);
    for (const team of ['A', 'B'] as TeamId[]) {
      this.io.to(`${room.code}:${team}`).emit('game:snap', this.compactSnap(room.game.snapshot(team)));
    }
    room.phaseTimer = setTimeout(() => {
      if (this.rooms.get(room.code) === room && room.status === 'countdown') this.launch(room);
    }, seconds * 1000);
  }

  private launch(room: Room) {
    const seed = room.game!.seed;
    // re-announce the opening turn now that play really starts
    const turn = room.game!.turn;
    if (turn) room.game!.events.push({ type: 'turn', team: turn.team, playerId: turn.playerId });
    const info = db
      .prepare('INSERT INTO matches (room_code, mode, difficulty, seed, started_at, team_names) VALUES (?, ?, ?, ?, ?, ?)')
      .run(room.code, room.mode, room.settings.difficulty, seed, now(), JSON.stringify(DEFAULT_TEAM_NAMES));
    room.matchId = Number(info.lastInsertRowid);
    room.status = 'playing';
    room.startedAt = now();
    this.broadcastRoom(room);
    let last = performance.now();
    let tick = 0;
    room.loop = setInterval(() => {
      const t = performance.now();
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      const g = room.game!;
      g.step(dt);
      const events = g.drainEvents();
      if (events.length) {
        for (const team of ['A', 'B'] as TeamId[]) {
          const ev = Game.filterEvents(events, team);
          if (ev.length) this.io.to(`${room.code}:${team}`).emit('game:events', ev);
        }
      }
      tick++;
      if (tick % SNAP_EVERY === 0 || g.phase === 'ended') {
        for (const team of ['A', 'B'] as TeamId[]) {
          this.io.to(`${room.code}:${team}`).emit('game:snap', this.compactSnap(g.snapshot(team)));
        }
      }
      if (g.phase === 'ended') this.finish(room, false);
    }, 1000 / TICK_HZ);
  }

  /** round coordinates to shrink payloads */
  compactSnap(s: Snapshot) {
    const r = (v: number) => Math.round(v * 10) / 10;
    s.t = r(s.t);
    s.ball.x = r(s.ball.x);
    s.ball.y = r(s.ball.y);
    s.ball.z = Math.round(s.ball.z * 100) / 100;
    s.ball.h = r(s.ball.h);
    for (const p of s.players) {
      p.x = r(p.x);
      p.y = r(p.y);
      p.z = r(p.z);
      p.stamina = Math.round(p.stamina);
      p.vx = r(p.vx);
      p.vy = r(p.vy);
      p.facing = Math.round(p.facing * 100) / 100;
    }
    for (const c of s.caps) {
      c.x = r(c.x);
      c.y = r(c.y);
    }
    return s;
  }

  private finish(room: Room, aborted: boolean) {
    if (room.loop) clearInterval(room.loop);
    room.loop = null;
    const g = room.game!;
    if (g.phase !== 'ended') {
      // everyone left — the remaining (if any) side wins by forfeit
      g.end(g.defendTeam ?? 'A', 'forfeit');
    }
    const winner = g.winner!;
    const duration = (now() - room.startedAt) / 1000;
    const result: MatchResult = {
      matchId: room.matchId,
      winner,
      reason: g.endReason!,
      rebuildTeam: g.rebuildTeam,
      teamNames: g.cfg.teamNames,
      duration,
      players: g.players.map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        isBot: room.players.find((rp) => rp.id === p.id)?.isBot ?? true,
        userId: p.userId,
        avatar: p.avatar,
        hits: p.stats.hits,
        caps: p.stats.caps,
        catches: p.stats.catches,
        eliminated: p.status === 'eliminated',
      })),
    };
    // persist (server-side results only)
    db.prepare('UPDATE matches SET ended_at=?, winner_team=?, end_reason=?, rebuild_team=? WHERE id=?').run(
      now(), winner, g.endReason, g.rebuildTeam, room.matchId,
    );
    const ins = db.prepare(
      'INSERT INTO match_players (match_id, user_id, name, team, is_bot, result, hits, caps_placed, catches, eliminated) VALUES (?,?,?,?,?,?,?,?,?,?)',
    );
    const upd = db.prepare(
      'UPDATE users SET matches=matches+1, wins=wins+?, losses=losses+?, hits=hits+?, caps_placed=caps_placed+?, catches=catches+? WHERE id=?',
    );
    for (const p of result.players) {
      const won = p.team === winner;
      ins.run(room.matchId, p.userId, p.name, p.team, p.isBot ? 1 : 0, won ? 'win' : 'loss', p.hits, p.caps, p.catches, p.eliminated ? 1 : 0);
      if (p.userId && !p.isBot) upd.run(won ? 1 : 0, won ? 0 : 1, p.hits, p.caps, p.catches, p.userId);
    }
    room.result = result;
    room.status = 'finished';
    if (!aborted) {
      this.io.to(room.code).emit('game:over', result);
      // drop humans who left during the match
      room.players = room.players.filter((p) => p.isBot || p.connected);
      for (const p of room.players) p.ready = p.isBot;
      this.broadcastRoom(room);
    }
  }

  rematch(socket: Socket) {
    const r = this.ref(socket);
    if (!r) return { ok: false };
    if (r.room.status !== 'finished') return { ok: false, error: 'المباراة لم تنته' };
    if (r.room.hostId !== r.player.id) return { ok: false, error: 'فقط صاحب الغرفة' };
    r.room.status = 'lobby';
    r.room.game = null;
    r.room.result = null;
    this.broadcastRoom(r.room);
    return { ok: true };
  }

  // --------------------------------------------------------------- in-game
  input(socket: Socket, data: any) {
    const r = this.ref(socket);
    if (!r || r.room.status !== 'playing' || !r.room.game) return;
    // basic flood protection
    const nowMs = Date.now();
    const s = socket.data as { inWin?: number; inCount?: number };
    if (!s.inWin || nowMs - s.inWin > 1000) {
      s.inWin = nowMs;
      s.inCount = 0;
    }
    if ((s.inCount = (s.inCount ?? 0) + 1) > 90) return;
    if (!data || typeof data !== 'object') return;
    r.room.game.setInput(r.player.id, {
      mx: Number(data.mx),
      my: Number(data.my),
      ax: Number(data.ax),
      ay: Number(data.ay),
      sprint: data.sprint === true,
      charging: data.charging === true,
    });
  }

  action(socket: Socket, a: GameAction) {
    const r = this.ref(socket);
    if (!r || r.room.status !== 'playing' || !r.room.game) return { ok: false, error: 'لا توجد مباراة' };
    if (!a || typeof a !== 'object' || !['throw', 'pass', 'hide', 'catch', 'jump'].includes((a as any).type)) return { ok: false, error: 'bad action' };
    // the server never trusts the client for anything but intent — the engine validates everything
    const clean: GameAction =
      a.type === 'throw'
        ? { type: 'throw', power: Number(a.power), ax: Number(a.ax), ay: Number(a.ay) }
        : a.type === 'pass'
          ? { type: 'pass', targetId: typeof a.targetId === 'string' ? a.targetId : undefined, ax: Number(a.ax), ay: Number(a.ay) }
          : { type: a.type };
    return r.room.game.action(r.player.id, clean);
  }

  // ------------------------------------------------------------------ chat
  chat(socket: Socket, data: { channel?: string; text?: string }) {
    const r = this.ref(socket);
    const user = this.userOf(socket);
    if (!r || !user) return { ok: false, error: 'لست في غرفة' };
    const text = String(data?.text ?? '').trim();
    if (!text) return { ok: false };
    if (text.length > 200) return { ok: false, error: 'الرسالة طويلة جداً (200 حرف كحد أقصى)' };
    if (user.chat_muted_until && user.chat_muted_until > now()) {
      return { ok: false, error: `الدردشة موقوفة لديك حتى ${new Date(user.chat_muted_until).toLocaleTimeString('ar-IQ')}` };
    }
    const channel = data?.channel === 'room' && r.room.settings.publicChat ? 'room' : 'team';
    const g = this.guard.check(user.id, text);
    if (!g.ok) return { ok: false, error: g.reason };
    const mod = moderateText(text);
    const info = db
      .prepare(
        'INSERT INTO chat_messages (room_code, match_id, user_id, username, channel, team, text, shown_text, flagged, score, categories, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      )
      .run(r.room.code, r.room.matchId, user.id, user.username, channel, r.player.team, text, mod.shown, mod.flagged ? 1 : 0, mod.score, mod.categories.join(','), now());
    const msg = {
      id: Number(info.lastInsertRowid),
      userId: user.id,
      playerId: r.player.id,
      name: user.username,
      team: r.player.team,
      channel,
      text: mod.shown,
      filtered: mod.shown !== text,
      ts: now(),
    };
    this.io.to(channel === 'room' ? r.room.code : `${r.room.code}:${r.player.team}`).emit('chat:msg', msg);
    if (mod.flagged && mod.score >= 2) {
      const count = this.guard.addViolation(user.id);
      if (mod.blocked || count >= 3) {
        // automatic report for human review
        db.prepare(
          "INSERT INTO reports (source, reporter_name, reported_id, reported_name, reason, details, room_code, match_id, evidence, created_at) VALUES ('auto', 'نظام الإشراف', ?, ?, ?, ?, ?, ?, ?, ?)",
        ).run(
          user.id,
          user.username,
          mod.categories.includes('threat') ? 'threats' : mod.categories.includes('harassment') ? 'harassment' : 'offensive_language',
          `تم رصد رسالة مخالفة تلقائياً (${mod.categories.join(', ')}) — عدد المخالفات خلال 10 دقائق: ${count}`,
          r.room.code,
          r.room.matchId,
          JSON.stringify([{ id: msg.id, text, shown: mod.shown, ts: msg.ts, channel }]),
          now(),
        );
      }
      if (count >= 3) {
        const until = now() + 10 * 60_000;
        db.prepare('UPDATE users SET chat_muted_until=? WHERE id=?').run(until, user.id);
        db.prepare("INSERT INTO moderation_actions (user_id, action, reason, until, created_at) VALUES (?, 'auto_mute', ?, ?, ?)").run(
          user.id, 'كتم تلقائي بسبب تكرار الرسائل المخالفة', until, now(),
        );
        socket.emit('notice', { kind: 'muted', text: 'تم إيقاف الدردشة لديك 10 دقائق بسبب تكرار الرسائل المخالفة.' });
      } else {
        socket.emit('notice', { kind: 'warning', text: 'رسالتك تحتوي على كلمات غير لائقة. حافظ على روح اللعب النظيف 🙏' });
      }
    } else if (mod.shown !== text && mod.categories.some((c) => c === 'insult' || c === 'profanity')) {
      socket.emit('notice', { kind: 'warning', text: 'تم إخفاء كلمة غير لائقة من رسالتك 🙏' });
    }
    return { ok: true };
  }

  // ----------------------------------------------------------- voice relay
  voiceJoin(socket: Socket) {
    const r = this.ref(socket);
    if (!r) return { ok: false, error: 'لست في غرفة' };
    if (!r.room.settings.voice) return { ok: false, error: 'الصوت معطّل في هذه الغرفة' };
    // voice is team-only (players should not hear strangers from the other team)
    const peers = [...r.room.voicePeers].filter((sid) => {
      const ref = this.bySocket.get(sid);
      const p = r.room.players.find((x) => x.id === ref?.playerId);
      return p && p.team === r.player.team && sid !== socket.id;
    });
    r.room.voicePeers.add(socket.id);
    const peerInfo = peers.map((sid) => {
      const ref = this.bySocket.get(sid)!;
      const p = r.room.players.find((x) => x.id === ref.playerId)!;
      return { socketId: sid, playerId: p.id, name: p.name };
    });
    for (const sid of peers) {
      this.io.to(sid).emit('voice:peer-joined', { socketId: socket.id, playerId: r.player.id, name: r.player.name });
    }
    return { ok: true, peers: peerInfo };
  }

  voiceLeave(socket: Socket) {
    for (const room of this.rooms.values()) {
      if (room.voicePeers.delete(socket.id)) {
        for (const sid of room.voicePeers) this.io.to(sid).emit('voice:peer-left', { socketId: socket.id });
      }
    }
  }

  voiceSignal(socket: Socket, data: { to?: string; signal?: unknown }) {
    const r = this.ref(socket);
    if (!r || !data?.to || !r.room.voicePeers.has(socket.id) || !r.room.voicePeers.has(data.to)) return;
    const ref = this.bySocket.get(data.to);
    const target = r.room.players.find((p) => p.id === ref?.playerId);
    if (!target || target.team !== r.player.team) return;
    this.io.to(data.to).emit('voice:signal', { from: socket.id, signal: data.signal });
  }

  // ----------------------------------------------------------- matchmaking
  mmJoin(socket: Socket, difficulty?: Difficulty) {
    const user = this.userOf(socket);
    if (!user) return { ok: false, error: 'سجّل الدخول أولاً' };
    const block = accountBlock(user);
    if (block) return { ok: false, error: block };
    this.leave(socket);
    this.queue = this.queue.filter((q) => q.userId !== user.id);
    this.queue.push({ userId: user.id, socketId: socket.id, joinedAt: now(), difficulty: difficulty ?? 'medium' });
    this.emitQueue();
    return { ok: true };
  }

  mmLeave(socket: Socket) {
    this.queue = this.queue.filter((q) => q.socketId !== socket.id);
    this.emitQueue();
    return { ok: true };
  }

  private emitQueue() {
    for (const q of this.queue) {
      this.io.to(q.socketId).emit('mm:status', {
        waiting: this.queue.length,
        waitedMs: now() - q.joinedAt,
        botFillIn: Math.max(0, config.matchmakingBotFillSeconds * 1000 - (now() - this.queue[0].joinedAt)),
      });
    }
  }

  private runMatchmaking() {
    this.queue = this.queue.filter((q) => this.io.sockets.sockets.has(q.socketId));
    if (!this.queue.length) return;
    const oldest = now() - this.queue[0].joinedAt;
    const full = this.queue.length >= 8;
    const enough = this.queue.length >= 4 && oldest > 5000; // wait a few seconds for more players
    const fill = oldest > config.matchmakingBotFillSeconds * 1000;
    if (!full && !enough && !fill) return this.emitQueue();
    const group = this.queue.splice(0, 8);
    const first = this.io.sockets.sockets.get(group[0].socketId)!;
    const created = this.createRoom(first, { name: 'مباراة عامة', difficulty: group[0].difficulty, maxPerTeam: 4 }, 'matchmaking');
    if (!created.ok) return;
    const room = this.rooms.get(created.code!)!;
    for (const q of group.slice(1)) {
      const s = this.io.sockets.sockets.get(q.socketId);
      const u = getUser(q.userId);
      if (s && u) this.addHuman(room, s, u);
    }
    // balance teams, then fill with bots up to at least 2v2 (or the bigger side)
    const humans = room.players.filter((p) => !p.isBot);
    humans.forEach((p, i) => (p.team = i % 2 === 0 ? 'A' : 'B'));
    for (const p of humans) {
      const s = p.socketId ? this.io.sockets.sockets.get(p.socketId) : null;
      if (s) {
        s.leave(`${room.code}:A`);
        s.leave(`${room.code}:B`);
        s.join(`${room.code}:${p.team}`);
      }
    }
    const target = Math.max(MIN_PER_TEAM, this.teamCount(room, 'A'), this.teamCount(room, 'B'));
    while (this.teamCount(room, 'A') < target) this.addBot(room, 'A');
    while (this.teamCount(room, 'B') < target) this.addBot(room, 'B');
    for (const p of room.players) p.ready = true;
    for (const q of group) this.io.to(q.socketId).emit('mm:found', { code: room.code });
    this.startSequence(room);
  }

  private housekeeping() {
    this.runMatchmaking();
    for (const room of this.rooms.values()) {
      if (room.status === 'lobby' || room.status === 'finished') {
        // drop rooms nobody is connected to
        if (!room.players.some((p) => !p.isBot && p.connected)) this.destroy(room);
      }
      if (room.status === 'playing' && !room.players.some((p) => !p.isBot && p.connected)) {
        // nobody left to watch — end the match (no result for bots-only rooms)
        this.destroy(room);
      }
    }
  }

  /** used by admin actions: disconnect a sanctioned user everywhere */
  kickUser(userId: number, message: string) {
    for (const s of this.io.sockets.sockets.values()) {
      if (s.data.userId === userId) {
        s.emit('notice', { kind: 'sanction', text: message });
        this.leave(s);
        s.disconnect(true);
      }
    }
  }

  notifyUser(userId: number, payload: unknown) {
    for (const s of this.io.sockets.sockets.values()) if (s.data.userId === userId) s.emit('notice', payload);
  }

  handle(socket: Socket) {
    const wrap = (fn: (...a: any[]) => any) => (...args: any[]) => {
      const ack = typeof args[args.length - 1] === 'function' ? (args.pop() as Ack) : null;
      try {
        const res = fn(...args);
        ack?.(res ?? { ok: true });
      } catch (e) {
        console.error('[socket]', e);
        ack?.({ ok: false, error: 'خطأ في الخادم' });
      }
    };
    socket.on('room:create', wrap((o) => this.createRoom(socket, o ?? {})));
    socket.on('room:join', wrap((o) => this.join(socket, o?.code)));
    socket.on('room:leave', wrap(() => this.leave(socket)));
    socket.on('room:team', wrap((o) => this.setTeam(socket, o?.team)));
    socket.on('room:ready', wrap((o) => this.setReady(socket, o?.ready)));
    socket.on('room:settings', wrap((o) => this.updateSettings(socket, o ?? {})));
    socket.on('room:addBot', wrap((o) => this.hostAddBot(socket, o?.team)));
    socket.on('room:remove', wrap((o) => this.hostRemove(socket, o?.playerId)));
    socket.on('room:start', wrap(() => this.start(socket)));
    socket.on('room:rematch', wrap(() => this.rematch(socket)));
    socket.on('room:skipIntro', wrap(() => this.skipIntro(socket)));
    socket.on('game:input', (d) => this.input(socket, d));
    socket.on('game:action', wrap((a) => this.action(socket, a)));
    socket.on('chat:send', wrap((d) => this.chat(socket, d)));
    socket.on('voice:join', wrap(() => this.voiceJoin(socket)));
    socket.on('voice:leave', wrap(() => this.voiceLeave(socket)));
    socket.on('voice:signal', (d) => this.voiceSignal(socket, d));
    socket.on('mm:join', wrap((o) => this.mmJoin(socket, o?.difficulty)));
    socket.on('mm:leave', wrap(() => this.mmLeave(socket)));
    socket.on('disconnect', () => this.disconnect(socket));
  }
}
