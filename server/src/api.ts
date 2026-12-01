import express, { type Request, type Response, type NextFunction } from 'express';
import { db, getUser, getUserByName, publicUser, accountBlock, now, type UserRow } from './db';
import { hashPassword, signToken, tokenFromReq, verifyPassword, verifyToken } from './auth';
import type { RoomManager } from './rooms';

type AuthedReq = Request & { user: UserRow };

const REPORT_REASONS = [
  'offensive_language',
  'bullying',
  'harassment',
  'threats',
  'inappropriate_messages',
  'inappropriate_voice',
  'cheating',
  'other',
] as const;

const USERNAME_RE = /^[\p{L}\p{N}_]{3,20}$/u;

function validAvatar(a: any) {
  const n = (v: any, max: number) => (Number.isInteger(v) && v >= 0 && v < max ? v : 0);
  return { skin: n(a?.skin, 5), hair: n(a?.hair, 5), style: n(a?.style, 4), accent: n(a?.accent, 6) };
}

// tiny in-memory rate limiter (per IP + route)
const hits = new Map<string, number[]>();
function rateLimit(max: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip}:${req.baseUrl}${req.path}`;
    const t = Date.now();
    const arr = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
    if (arr.length >= max) return res.status(429).json({ error: 'محاولات كثيرة، حاول لاحقاً' });
    arr.push(t);
    hits.set(key, arr);
    next();
  };
}

export function createApi(rooms: RoomManager) {
  const api = express.Router();
  api.use(express.json({ limit: '32kb' }));

  const auth = (req: Request, res: Response, next: NextFunction) => {
    const uid = verifyToken(tokenFromReq(req));
    const user = uid ? getUser(uid) : undefined;
    if (!user) return res.status(401).json({ error: 'يجب تسجيل الدخول' });
    const block = accountBlock(user);
    if (block) return res.status(403).json({ error: block, blocked: true });
    db.prepare('UPDATE users SET last_seen=? WHERE id=?').run(now(), user.id);
    (req as AuthedReq).user = getUser(uid!)!;
    next();
  };
  const admin = (req: Request, res: Response, next: NextFunction) => {
    if ((req as AuthedReq).user.role !== 'admin') return res.status(403).json({ error: 'للمشرفين فقط' });
    next();
  };

  // ------------------------------------------------------------- auth
  api.post('/auth/register', rateLimit(10, 60_000), (req, res) => {
    const { username, password, avatar } = req.body ?? {};
    if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
      return res.status(400).json({ error: 'اسم المستخدم 3-20 حرفاً (حروف وأرقام و _ فقط)' });
    }
    if (typeof password !== 'string' || password.length < 6) return res.status(400).json({ error: 'كلمة المرور 6 أحرف على الأقل' });
    if (getUserByName(username)) return res.status(409).json({ error: 'اسم المستخدم مستخدم مسبقاً' });
    const info = db
      .prepare('INSERT INTO users (username, password_hash, avatar, created_at) VALUES (?, ?, ?, ?)')
      .run(username, hashPassword(password), JSON.stringify(validAvatar(avatar)), now());
    const user = getUser(Number(info.lastInsertRowid))!;
    res.json({ token: signToken(user.id), user: publicUser(user) });
  });

  api.post('/auth/login', rateLimit(15, 60_000), (req, res) => {
    const { username, password } = req.body ?? {};
    const user = typeof username === 'string' ? getUserByName(username) : undefined;
    if (!user || user.is_guest || !verifyPassword(String(password ?? ''), user.password_hash)) {
      return res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
    }
    const block = accountBlock(user);
    if (block) return res.status(403).json({ error: block, blocked: true });
    res.json({ token: signToken(user.id), user: publicUser(user) });
  });

  api.post('/auth/guest', rateLimit(10, 60_000), (req, res) => {
    let base = String(req.body?.name ?? '').trim();
    if (!USERNAME_RE.test(base)) base = 'ضيف';
    let name = '';
    for (let i = 0; i < 20; i++) {
      const candidate = `${base}_${Math.floor(1000 + Math.random() * 9000)}`.slice(0, 20);
      if (!getUserByName(candidate)) {
        name = candidate;
        break;
      }
    }
    if (!name) return res.status(500).json({ error: 'تعذر إنشاء حساب ضيف' });
    const info = db
      .prepare('INSERT INTO users (username, is_guest, avatar, created_at) VALUES (?, 1, ?, ?)')
      .run(name, JSON.stringify(validAvatar(req.body?.avatar)), now());
    const user = getUser(Number(info.lastInsertRowid))!;
    res.json({ token: signToken(user.id), user: publicUser(user) });
  });

  api.get('/me', auth, (req, res) => {
    res.json({ user: publicUser((req as AuthedReq).user) });
  });

  api.put('/me', auth, (req, res) => {
    const u = (req as AuthedReq).user;
    db.prepare('UPDATE users SET avatar=? WHERE id=?').run(JSON.stringify(validAvatar(req.body?.avatar)), u.id);
    res.json({ user: publicUser(getUser(u.id)!) });
  });

  /** guests can upgrade to a full account and keep their stats */
  api.post('/me/upgrade', auth, (req, res) => {
    const u = (req as AuthedReq).user;
    if (!u.is_guest) return res.status(400).json({ error: 'الحساب مسجّل مسبقاً' });
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || !USERNAME_RE.test(username)) return res.status(400).json({ error: 'اسم مستخدم غير صالح' });
    if (typeof password !== 'string' || password.length < 6) return res.status(400).json({ error: 'كلمة المرور 6 أحرف على الأقل' });
    const other = getUserByName(username);
    if (other && other.id !== u.id) return res.status(409).json({ error: 'اسم المستخدم مستخدم مسبقاً' });
    db.prepare('UPDATE users SET username=?, password_hash=?, is_guest=0 WHERE id=?').run(username, hashPassword(password), u.id);
    res.json({ user: publicUser(getUser(u.id)!) });
  });

  api.delete('/me', auth, (req, res) => {
    // privacy: players may delete their account and chat history
    const u = (req as AuthedReq).user;
    if (u.role === 'admin') return res.status(400).json({ error: 'لا يمكن حذف حساب المشرف' });
    db.prepare('DELETE FROM users WHERE id=?').run(u.id);
    res.json({ ok: true });
  });

  api.get('/me/notices', auth, (req, res) => {
    const u = (req as AuthedReq).user;
    const rows = db
      .prepare("SELECT id, action, reason, until, created_at FROM moderation_actions WHERE user_id=? AND acknowledged=0 AND action IN ('warn','auto_mute') ORDER BY id DESC")
      .all(u.id);
    res.json({ notices: rows });
  });

  api.post('/me/notices/:id/ack', auth, (req, res) => {
    db.prepare('UPDATE moderation_actions SET acknowledged=1 WHERE id=? AND user_id=?').run(Number(req.params.id), (req as AuthedReq).user.id);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------- profiles
  api.get('/profile/:username', (req, res) => {
    const u = getUserByName(req.params.username);
    if (!u) return res.status(404).json({ error: 'اللاعب غير موجود' });
    const history = db
      .prepare(
        `SELECT m.id, m.difficulty, m.started_at, m.ended_at, m.winner_team, m.end_reason, m.rebuild_team, mp.team, mp.result, mp.hits, mp.caps_placed, mp.catches, mp.eliminated
         FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.user_id = ? AND m.ended_at IS NOT NULL ORDER BY m.id DESC LIMIT 20`,
      )
      .all(u.id);
    res.json({ user: publicUser(u), history });
  });

  api.get('/leaderboard', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT id, username, avatar, is_guest, wins, losses, matches, hits, caps_placed, catches,
          (wins * 3 + hits + caps_placed + catches) AS points
         FROM users WHERE status != 'banned' AND matches > 0 ORDER BY points DESC, wins DESC LIMIT 50`,
      )
      .all() as any[];
    res.json({ leaderboard: rows.map((r) => ({ ...r, avatar: JSON.parse(r.avatar), isGuest: !!r.is_guest })) });
  });

  api.get('/matches/:id', (req, res) => {
    const m = db.prepare('SELECT * FROM matches WHERE id=?').get(Number(req.params.id));
    if (!m) return res.status(404).json({ error: 'not found' });
    const players = db.prepare('SELECT user_id, name, team, is_bot, result, hits, caps_placed, catches, eliminated FROM match_players WHERE match_id=?').all(Number(req.params.id));
    res.json({ match: m, players });
  });

  api.get('/rooms/public', (_req, res) => res.json({ rooms: rooms.publicRooms() }));

  api.get('/rooms/:code/messages', auth, (req, res) => {
    // only messages this player could have seen, used to attach report evidence
    const u = (req as AuthedReq).user;
    const code = String(req.params.code).toUpperCase();
    const mine = db.prepare('SELECT team FROM chat_messages WHERE room_code=? AND user_id=? ORDER BY id DESC LIMIT 1').get(code, u.id) as any;
    const room = rooms.rooms.get(code);
    const team = room?.players.find((p) => p.userId === u.id)?.team ?? mine?.team ?? null;
    const rows = db
      .prepare(
        "SELECT id, user_id, username, channel, team, shown_text AS text, created_at FROM chat_messages WHERE room_code=? AND (channel='room' OR team=?) ORDER BY id DESC LIMIT 100",
      )
      .all(code, team);
    res.json({ messages: rows });
  });

  // ----------------------------------------------------------- reports
  api.post('/reports', auth, rateLimit(10, 3600_000), (req, res) => {
    const me = (req as AuthedReq).user;
    const { reportedUsername, reason, details, roomCode, matchId, messageIds } = req.body ?? {};
    if (!REPORT_REASONS.includes(reason)) return res.status(400).json({ error: 'سبب غير صالح' });
    const target = typeof reportedUsername === 'string' ? getUserByName(reportedUsername) : undefined;
    if (!target) return res.status(404).json({ error: 'اللاعب غير موجود' });
    if (target.id === me.id) return res.status(400).json({ error: 'لا يمكنك الإبلاغ عن نفسك' });
    const code = typeof roomCode === 'string' ? roomCode.toUpperCase().slice(0, 8) : null;
    const dup = db
      .prepare("SELECT id FROM reports WHERE reporter_id=? AND reported_id=? AND status='open' AND IFNULL(room_code,'')=IFNULL(?,'') AND created_at > ?")
      .get(me.id, target.id, code, now() - 10 * 60_000);
    if (dup) return res.status(409).json({ error: 'لقد أبلغت عن هذا اللاعب مؤخراً، البلاغ قيد المراجعة' });
    // evidence: copy only messages actually written by the reported player
    const ids = Array.isArray(messageIds) ? messageIds.map(Number).filter(Number.isInteger).slice(0, 10) : [];
    const evidence = ids.length
      ? (db
          .prepare(`SELECT id, text, shown_text AS shown, channel, created_at AS ts FROM chat_messages WHERE user_id=? AND id IN (${ids.map(() => '?').join(',')})`)
          .all(target.id, ...ids) as any[])
      : [];
    const info = db
      .prepare(
        'INSERT INTO reports (reporter_id, reporter_name, reported_id, reported_name, reason, details, room_code, match_id, evidence, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      )
      .run(me.id, me.username, target.id, target.username, reason, String(details ?? '').slice(0, 500), code, Number.isInteger(matchId) ? matchId : null, JSON.stringify(evidence), now());
    // escalation: 3+ different reporters within 24h → temporary chat mute until reviewed
    const distinct = db
      .prepare("SELECT COUNT(DISTINCT reporter_id) AS n FROM reports WHERE reported_id=? AND status='open' AND source='player' AND created_at > ?")
      .get(target.id, now() - 86400_000) as { n: number };
    if (distinct.n >= 3 && !(target.chat_muted_until && target.chat_muted_until > now())) {
      const until = now() + 60 * 60_000;
      db.prepare('UPDATE users SET chat_muted_until=? WHERE id=?').run(until, target.id);
      db.prepare("INSERT INTO moderation_actions (user_id, action, reason, until, created_at) VALUES (?, 'auto_mute', ?, ?, ?)").run(
        target.id, 'كتم تلقائي مؤقت: بلاغات متعددة بانتظار المراجعة', until, now(),
      );
    }
    res.json({ ok: true, id: Number(info.lastInsertRowid) });
  });

  // ------------------------------------------------------------- admin
  api.get('/admin/stats', auth, admin, (_req, res) => {
    const q = (sql: string) => (db.prepare(sql).get() as any).n;
    res.json({
      users: q('SELECT COUNT(*) n FROM users'),
      openReports: q("SELECT COUNT(*) n FROM reports WHERE status='open'"),
      totalReports: q('SELECT COUNT(*) n FROM reports'),
      flaggedMessages: q('SELECT COUNT(*) n FROM chat_messages WHERE flagged=1'),
      matches: q('SELECT COUNT(*) n FROM matches WHERE ended_at IS NOT NULL'),
      suspended: q("SELECT COUNT(*) n FROM users WHERE status='suspended'"),
      banned: q("SELECT COUNT(*) n FROM users WHERE status='banned'"),
      liveRooms: rooms.rooms.size,
    });
  });

  api.get('/admin/reports', auth, admin, (req, res) => {
    const status = ['open', 'actioned', 'dismissed', 'all'].includes(String(req.query.status)) ? String(req.query.status) : 'open';
    const rows = db
      .prepare(
        `SELECT r.*, (SELECT COUNT(*) FROM reports r2 WHERE r2.reported_id = r.reported_id) AS total_against
         FROM reports r ${status === 'all' ? '' : 'WHERE r.status = ?'} ORDER BY r.created_at DESC LIMIT 200`,
      )
      .all(...(status === 'all' ? [] : [status])) as any[];
    res.json({ reports: rows.map((r) => ({ ...r, evidence: JSON.parse(r.evidence) })) });
  });

  api.get('/admin/reports/:id', auth, admin, (req, res) => {
    const r = db.prepare('SELECT * FROM reports WHERE id=?').get(Number(req.params.id)) as any;
    if (!r) return res.status(404).json({ error: 'not found' });
    const context = r.room_code
      ? db
          .prepare('SELECT id, username, channel, team, text, shown_text, flagged, created_at FROM chat_messages WHERE room_code=? ORDER BY id DESC LIMIT 60')
          .all(r.room_code)
      : [];
    const target = r.reported_id ? getUser(r.reported_id) : undefined;
    const history = r.reported_id
      ? db.prepare('SELECT * FROM moderation_actions WHERE user_id=? ORDER BY id DESC LIMIT 20').all(r.reported_id)
      : [];
    res.json({
      report: { ...r, evidence: JSON.parse(r.evidence) },
      context,
      reportedUser: target ? { ...publicUser(target), status: target.status, suspendedUntil: target.suspended_until, chatMutedUntil: target.chat_muted_until } : null,
      history,
    });
  });

  function sanction(adminUser: UserRow, userId: number, action: string, hours: number, note: string, reportId: number | null) {
    const target = getUser(userId);
    if (!target) throw new Error('user not found');
    if (target.role === 'admin' && action !== 'warn') throw new Error('لا يمكن معاقبة مشرف');
    let until: number | null = null;
    if (action === 'warn') {
      rooms.notifyUser(userId, { kind: 'warning', text: `⚠️ تحذير من الإدارة: ${note || 'يرجى الالتزام بقواعد اللعب النظيف.'}` });
    } else if (action === 'suspend') {
      until = now() + Math.max(1, Math.min(24 * 90, hours || 24)) * 3600_000;
      db.prepare("UPDATE users SET status='suspended', suspended_until=? WHERE id=?").run(until, userId);
      rooms.kickUser(userId, 'تم إيقاف حسابك مؤقتاً من قبل الإدارة.');
    } else if (action === 'ban') {
      db.prepare("UPDATE users SET status='banned', ban_reason=? WHERE id=?").run(note || null, userId);
      rooms.kickUser(userId, 'تم حظر حسابك من قبل الإدارة.');
    } else if (action === 'unban') {
      db.prepare("UPDATE users SET status='active', suspended_until=NULL, ban_reason=NULL, chat_muted_until=NULL WHERE id=?").run(userId);
    } else if (action === 'mute_chat') {
      until = now() + Math.max(1, Math.min(24 * 30, hours || 24)) * 3600_000;
      db.prepare('UPDATE users SET chat_muted_until=? WHERE id=?').run(until, userId);
    } else throw new Error('bad action');
    db.prepare('INSERT INTO moderation_actions (user_id, admin_id, report_id, action, reason, until, created_at) VALUES (?,?,?,?,?,?,?)').run(
      userId, adminUser.id, reportId, action, note || null, until, now(),
    );
  }

  api.post('/admin/reports/:id/action', auth, admin, (req, res) => {
    const me = (req as AuthedReq).user;
    const r = db.prepare('SELECT * FROM reports WHERE id=?').get(Number(req.params.id)) as any;
    if (!r) return res.status(404).json({ error: 'not found' });
    const { action, hours, note } = req.body ?? {};
    try {
      if (action === 'dismiss') {
        db.prepare("UPDATE reports SET status='dismissed', action='dismiss', admin_id=?, admin_note=?, resolved_at=? WHERE id=?").run(me.id, note ?? null, now(), r.id);
      } else {
        if (!r.reported_id) return res.status(400).json({ error: 'الحساب المُبلغ عنه محذوف' });
        sanction(me, r.reported_id, action, Number(hours), String(note ?? ''), r.id);
        db.prepare("UPDATE reports SET status='actioned', action=?, admin_id=?, admin_note=?, resolved_at=? WHERE id=?").run(action, me.id, note ?? null, now(), r.id);
      }
      res.json({ ok: true });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  api.get('/admin/users', auth, admin, (req, res) => {
    const q = `%${String(req.query.q ?? '')}%`;
    const rows = db
      .prepare(
        `SELECT id, username, is_guest, role, status, suspended_until, chat_muted_until, matches, wins, created_at, last_seen,
          (SELECT COUNT(*) FROM reports WHERE reported_id = users.id) AS reports
         FROM users WHERE username LIKE ? ORDER BY reports DESC, id DESC LIMIT 100`,
      )
      .all(q);
    res.json({ users: rows });
  });

  api.post('/admin/users/:id/action', auth, admin, (req, res) => {
    const { action, hours, note } = req.body ?? {};
    try {
      sanction((req as AuthedReq).user, Number(req.params.id), action, Number(hours), String(note ?? ''), null);
      res.json({ ok: true });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  api.get('/admin/messages', auth, admin, (_req, res) => {
    const rows = db
      .prepare('SELECT id, room_code, username, user_id, channel, text, shown_text, score, categories, created_at FROM chat_messages WHERE flagged=1 ORDER BY id DESC LIMIT 100')
      .all();
    res.json({ messages: rows });
  });

  api.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[api]', err);
    res.status(500).json({ error: 'خطأ في الخادم' });
  });

  return api;
}
