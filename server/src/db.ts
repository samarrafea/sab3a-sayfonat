import fs from 'node:fs';
import path from 'node:path';
import { config } from './config';
import { hashPassword } from './auth';

// node:sqlite prints an "experimental" warning on import — silence only that one.
const origEmit = process.emitWarning;
process.emitWarning = ((w: any, ...rest: any[]) => {
  if (String(w?.message ?? w).includes('SQLite')) return;
  return (origEmit as any).call(process, w, ...rest);
}) as typeof process.emitWarning;
const { DatabaseSync } = await import('node:sqlite');

fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });
export const db = new DatabaseSync(config.dbFile);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT,
  is_guest INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL DEFAULT 'player',
  avatar TEXT NOT NULL DEFAULT '{"skin":0,"hair":0,"style":0,"accent":0}',
  status TEXT NOT NULL DEFAULT 'active',          -- active | suspended | banned
  suspended_until INTEGER,
  ban_reason TEXT,
  chat_muted_until INTEGER,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  matches INTEGER NOT NULL DEFAULT 0,
  hits INTEGER NOT NULL DEFAULT 0,
  caps_placed INTEGER NOT NULL DEFAULT 0,
  catches INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_seen INTEGER
);
CREATE TABLE IF NOT EXISTS matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_code TEXT NOT NULL,
  mode TEXT NOT NULL,                    -- private | public | matchmaking
  difficulty TEXT NOT NULL,
  seed INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  winner_team TEXT,
  end_reason TEXT,
  rebuild_team TEXT,
  team_names TEXT
);
CREATE TABLE IF NOT EXISTS match_players (
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  team TEXT NOT NULL,
  is_bot INTEGER NOT NULL DEFAULT 0,
  result TEXT,                            -- win | loss
  hits INTEGER NOT NULL DEFAULT 0,
  caps_placed INTEGER NOT NULL DEFAULT 0,
  catches INTEGER NOT NULL DEFAULT 0,
  eliminated INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_mp_user ON match_players(user_id);
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_code TEXT NOT NULL,
  match_id INTEGER,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  channel TEXT NOT NULL,                  -- team | room
  team TEXT,
  text TEXT NOT NULL,                     -- original text (kept for moderation review only)
  shown_text TEXT NOT NULL,               -- what other players saw
  flagged INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0,
  categories TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_room ON chat_messages(room_code, created_at);
CREATE INDEX IF NOT EXISTS idx_chat_user ON chat_messages(user_id, created_at);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL DEFAULT 'player',  -- player | auto
  reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reporter_name TEXT NOT NULL,
  reported_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reported_name TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT,
  room_code TEXT,
  match_id INTEGER,
  evidence TEXT NOT NULL DEFAULT '[]',    -- JSON copy of the selected messages
  status TEXT NOT NULL DEFAULT 'open',    -- open | actioned | dismissed
  action TEXT,
  admin_id INTEGER,
  admin_note TEXT,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, created_at);
CREATE TABLE IF NOT EXISTS moderation_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  admin_id INTEGER,
  report_id INTEGER,
  action TEXT NOT NULL,                   -- warn | suspend | ban | unban | auto_mute
  reason TEXT,
  until INTEGER,
  acknowledged INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
`;

db.exec(SCHEMA);

export const now = () => Date.now();

export type UserRow = {
  id: number;
  username: string;
  password_hash: string | null;
  is_guest: number;
  role: string;
  avatar: string;
  status: string;
  suspended_until: number | null;
  ban_reason: string | null;
  chat_muted_until: number | null;
  wins: number;
  losses: number;
  matches: number;
  hits: number;
  caps_placed: number;
  catches: number;
  created_at: number;
  last_seen: number | null;
};

export function getUser(id: number) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
}
export function getUserByName(name: string) {
  return db.prepare('SELECT * FROM users WHERE username = ?').get(name) as UserRow | undefined;
}

export function publicUser(u: UserRow) {
  return {
    id: u.id,
    username: u.username,
    isGuest: !!u.is_guest,
    role: u.role,
    avatar: JSON.parse(u.avatar),
    stats: { wins: u.wins, losses: u.losses, matches: u.matches, hits: u.hits, capsPlaced: u.caps_placed, catches: u.catches },
    createdAt: u.created_at,
  };
}

/** Returns a reason string if the account may not play right now. */
export function accountBlock(u: UserRow): string | null {
  if (u.status === 'banned') return `هذا الحساب محظور. ${u.ban_reason ?? ''}`.trim();
  if (u.status === 'suspended') {
    if (u.suspended_until && u.suspended_until > now()) {
      return `الحساب موقوف مؤقتاً حتى ${new Date(u.suspended_until).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
    }
    db.prepare("UPDATE users SET status='active', suspended_until=NULL WHERE id=?").run(u.id);
  }
  return null;
}

export function seed() {
  const existing = getUserByName(config.adminUsername);
  if (!existing) {
    db.prepare(
      "INSERT INTO users (username, password_hash, role, avatar, created_at) VALUES (?, ?, 'admin', ?, ?)",
    ).run(config.adminUsername, hashPassword(config.adminPassword), JSON.stringify({ skin: 1, hair: 0, style: 2, accent: 1 }), now());
    console.log(`[db] created admin account "${config.adminUsername}"`);
  }
  if (config.seedTestAccounts) {
    const tests = [
      ['ahmed', { skin: 1, hair: 0, style: 0, accent: 2 }],
      ['zainab', { skin: 0, hair: 1, style: 3, accent: 4 }],
      ['ali', { skin: 2, hair: 0, style: 1, accent: 3 }],
      ['noor', { skin: 3, hair: 2, style: 3, accent: 1 }],
    ] as const;
    for (const [name, av] of tests) {
      if (!getUserByName(name)) {
        db.prepare('INSERT INTO users (username, password_hash, avatar, created_at) VALUES (?, ?, ?, ?)').run(
          name,
          hashPassword('test1234'),
          JSON.stringify(av),
          now(),
        );
      }
    }
  }
}

/** Privacy: delete old chat messages that are not attached to an open report. */
export function purgeOldChat() {
  const cutoff = now() - config.chatRetentionDays * 86400_000;
  const r = db.prepare('DELETE FROM chat_messages WHERE created_at < ?').run(cutoff);
  if (Number(r.changes) > 0) console.log(`[db] purged ${r.changes} old chat messages`);
}
