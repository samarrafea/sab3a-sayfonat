import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '../..');

function secret() {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 16) return process.env.AUTH_SECRET;
  // generate a local secret once so tokens survive restarts in development
  const file = path.join(ROOT, 'data', '.auth-secret');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'));
  return fs.readFileSync(file, 'utf8').trim();
}

export const config = {
  port: Number(process.env.PORT) || 3000,
  dbFile: path.resolve(ROOT, process.env.DB_FILE || 'data/sab3a.db'),
  authSecret: secret(),
  tokenDays: Number(process.env.TOKEN_DAYS) || 30,
  adminUsername: process.env.ADMIN_USERNAME || 'admin',
  adminPassword: process.env.ADMIN_PASSWORD || 'admin1234',
  seedTestAccounts: (process.env.SEED_TEST_ACCOUNTS ?? 'true') !== 'false',
  chatRetentionDays: Number(process.env.CHAT_RETENTION_DAYS) || 30,
  matchmakingBotFillSeconds: Number(process.env.MATCHMAKING_BOT_FILL_SECONDS) || 20,
  /** length of the synchronized pre-match cinematic (0 disables it) */
  introSeconds: process.env.INTRO_SECONDS !== undefined && process.env.INTRO_SECONDS !== '' ? Number(process.env.INTRO_SECONDS) : 28,
  /** team introductions + countdown before control is given */
  countdownSeconds: process.env.COUNTDOWN_SECONDS ? Number(process.env.COUNTDOWN_SECONDS) : 5,
  corsOrigin: process.env.CORS_ORIGIN || '*',
  clientDist: path.join(ROOT, 'client', 'dist'),
};
