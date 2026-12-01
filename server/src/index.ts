import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { Server } from 'socket.io';
import { config } from './config';
import { db, seed, getUser, accountBlock, purgeOldChat } from './db';
import { verifyToken } from './auth';
import { RoomManager } from './rooms';
import { createApi } from './api';

seed();
purgeOldChat();
setInterval(purgeOldChat, 6 * 3600_000).unref();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: config.corsOrigin },
  maxHttpBufferSize: 64 * 1024,
});

const rooms = new RoomManager(io);

io.use((socket, next) => {
  const uid = verifyToken(socket.handshake.auth?.token);
  const user = uid ? getUser(uid) : undefined;
  if (!user) return next(new Error('unauthorized'));
  const block = accountBlock(user);
  if (block) return next(new Error(block));
  socket.data.userId = user.id;
  next();
});
io.on('connection', (socket) => rooms.handle(socket));

app.get('/api/health', (_req, res) => res.json({ ok: true, rooms: rooms.rooms.size }));
app.use('/api', createApi(rooms));

// Serve the built client (npm run build) — in development Vite serves it instead.
if (fs.existsSync(path.join(config.clientDist, 'index.html'))) {
  app.use(express.static(config.clientDist, { maxAge: '1h', index: false }));
  app.get(/^\/(?!api|socket\.io).*/, (_req, res) => res.sendFile(path.join(config.clientDist, 'index.html')));
} else {
  app.get('/', (_req, res) =>
    res.type('html').send('<p dir="rtl">الواجهة غير مبنية بعد. شغّل <code>npm run build</code> أو استخدم <code>npm run dev</code> وافتح http://localhost:5173</p>'),
  );
}

server.listen(config.port, () => {
  console.log(`\n  سبع سيفونات — server ready on http://localhost:${config.port}\n`);
});

const shutdown = () => {
  io.close();
  server.close();
  db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
