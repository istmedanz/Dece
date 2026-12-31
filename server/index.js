// Obrolin backend: akun, server, channel, dan pesan real-time.
// Jalankan: node server/index.js   (butuh Node 22.13+)
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const express = require('express');
const { Server } = require('socket.io');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const SECRET = process.env.OBROLIN_SECRET || crypto.randomBytes(32).toString('hex');
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'obrolin.db');

const db = new DatabaseSync(DB_FILE);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL COLLATE NOCASE,
    pass_hash TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now')));
  CREATE TABLE IF NOT EXISTS servers (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, owner_id INTEGER NOT NULL,
    invite_code TEXT UNIQUE NOT NULL, created_at TEXT DEFAULT (datetime('now')));
  CREATE TABLE IF NOT EXISTS members (
    server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (server_id, user_id));
  CREATE TABLE IF NOT EXISTS channels (
    id INTEGER PRIMARY KEY, server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    name TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY, channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id), text TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')));
  CREATE INDEX IF NOT EXISTS idx_messages_channel ON messages(channel_id, id);
`);

const q = (sql) => db.prepare(sql);

// ---------- Kata sandi (scrypt bawaan Node) ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(pw, salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

// ---------- Token sederhana (HMAC). Untuk produksi, ganti dengan JWT + masa berlaku. ----------
function makeToken(userId) {
  const body = Buffer.from(String(userId)).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}
function readToken(token) {
  if (typeof token !== 'string') return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const id = Number(Buffer.from(body, 'base64url').toString());
  return Number.isInteger(id) ? id : null;
}
function authUser(req) {
  const h = req.headers.authorization || '';
  const id = readToken(h.startsWith('Bearer ') ? h.slice(7) : '');
  return id ? q('SELECT id, username FROM users WHERE id = ?').get(id) : undefined;
}
const isMember = (serverId, userId) =>
  !!q('SELECT 1 FROM members WHERE server_id = ? AND user_id = ?').get(serverId, userId);
const channelServer = (channelId) =>
  q('SELECT server_id FROM channels WHERE id = ?').get(channelId)?.server_id;

// ---------- HTTP API ----------
const app = express();
app.use(express.json({ limit: '16kb' }));
app.use(express.static(path.join(__dirname, '..', 'www')));

const requireAuth = (req, res, next) => {
  const user = authUser(req);
  if (!user) return res.status(401).json({ error: 'Belum masuk' });
  req.user = user;
  next();
};

const cleanName = (s, max) => (typeof s === 'string' ? s.trim().slice(0, max) : '');

app.post('/api/register', (req, res) => {
  const username = cleanName(req.body?.username, 32);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!/^[a-zA-Z0-9_.]{3,32}$/.test(username)) return res.status(400).json({ error: 'Nama pengguna 3-32 karakter (huruf, angka, _ atau .)' });
  if (password.length < 8) return res.status(400).json({ error: 'Kata sandi minimal 8 karakter' });
  if (q('SELECT 1 FROM users WHERE username = ?').get(username)) return res.status(409).json({ error: 'Nama pengguna sudah dipakai' });
  const info = q('INSERT INTO users (username, pass_hash) VALUES (?, ?)').run(username, hashPassword(password));
  res.status(201).json({ token: makeToken(info.lastInsertRowid), user: { id: Number(info.lastInsertRowid), username } });
});

app.post('/api/login', (req, res) => {
  const username = cleanName(req.body?.username, 32);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const row = q('SELECT id, username, pass_hash FROM users WHERE username = ?').get(username);
  if (!row || !checkPassword(password, row.pass_hash)) return res.status(401).json({ error: 'Nama pengguna atau kata sandi salah' });
  res.json({ token: makeToken(row.id), user: { id: row.id, username: row.username } });
});

app.get('/api/me', requireAuth, (req, res) => res.json({ user: req.user }));

app.get('/api/servers', requireAuth, (req, res) => {
  const rows = q(`SELECT s.id, s.name, s.invite_code FROM servers s
                  JOIN members m ON m.server_id = s.id WHERE m.user_id = ? ORDER BY s.id`).all(req.user.id);
  res.json({ servers: rows });
});

app.post('/api/servers', requireAuth, (req, res) => {
  const name = cleanName(req.body?.name, 60);
  if (!name) return res.status(400).json({ error: 'Nama server wajib diisi' });
  const invite = crypto.randomBytes(4).toString('hex');
  const info = q('INSERT INTO servers (name, owner_id, invite_code) VALUES (?, ?, ?)').run(name, req.user.id, invite);
  const serverId = Number(info.lastInsertRowid);
  q('INSERT INTO members (server_id, user_id) VALUES (?, ?)').run(serverId, req.user.id);
  q('INSERT INTO channels (server_id, name) VALUES (?, ?)').run(serverId, 'umum');
  res.status(201).json({ server: { id: serverId, name, invite_code: invite } });
});

app.post('/api/join', requireAuth, (req, res) => {
  const code = cleanName(req.body?.code, 16);
  const server = q('SELECT id, name, invite_code FROM servers WHERE invite_code = ?').get(code);
  if (!server) return res.status(404).json({ error: 'Kode undangan tidak valid' });
  q('INSERT OR IGNORE INTO members (server_id, user_id) VALUES (?, ?)').run(server.id, req.user.id);
  res.json({ server });
});

app.get('/api/servers/:id/channels', requireAuth, (req, res) => {
  const serverId = Number(req.params.id);
  if (!isMember(serverId, req.user.id)) return res.status(403).json({ error: 'Bukan anggota server ini' });
  res.json({ channels: q('SELECT id, name FROM channels WHERE server_id = ? ORDER BY id').all(serverId) });
});

app.post('/api/servers/:id/channels', requireAuth, (req, res) => {
  const serverId = Number(req.params.id);
  if (!isMember(serverId, req.user.id)) return res.status(403).json({ error: 'Bukan anggota server ini' });
  const name = cleanName(req.body?.name, 32).toLowerCase().replace(/\s+/g, '-');
  if (!name) return res.status(400).json({ error: 'Nama channel wajib diisi' });
  const info = q('INSERT INTO channels (server_id, name) VALUES (?, ?)').run(serverId, name);
  res.status(201).json({ channel: { id: Number(info.lastInsertRowid), name } });
});

app.get('/api/channels/:id/messages', requireAuth, (req, res) => {
  const channelId = Number(req.params.id);
  const serverId = channelServer(channelId);
  if (!serverId || !isMember(serverId, req.user.id)) return res.status(403).json({ error: 'Tidak punya akses' });
  const rows = q(`SELECT m.id, m.text, m.created_at, u.username FROM messages m
                  JOIN users u ON u.id = m.user_id WHERE m.channel_id = ?
                  ORDER BY m.id DESC LIMIT 50`).all(channelId);
  res.json({ messages: rows.reverse() });
});

// ---------- Real-time (Socket.IO) ----------
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

io.use((socket, next) => {
  const id = readToken(socket.handshake.auth?.token);
  const user = id && q('SELECT id, username FROM users WHERE id = ?').get(id);
  if (!user) return next(new Error('unauthorized'));
  socket.data.user = user;
  next();
});

io.on('connection', (socket) => {
  const user = socket.data.user;

  socket.on('channel:join', (channelId, ack) => {
    const serverId = channelServer(Number(channelId));
    if (!serverId || !isMember(serverId, user.id)) return ack?.({ error: 'Tidak punya akses' });
    for (const room of socket.rooms) if (room.startsWith('channel:')) socket.leave(room);
    socket.join(`channel:${channelId}`);
    ack?.({ ok: true });
  });

  socket.on('message:send', (payload, ack) => {
    const channelId = Number(payload?.channelId);
    const text = cleanName(payload?.text, 2000);
    const serverId = channelServer(channelId);
    if (!text) return ack?.({ error: 'Pesan kosong' });
    if (!serverId || !isMember(serverId, user.id)) return ack?.({ error: 'Tidak punya akses' });
    const info = q('INSERT INTO messages (channel_id, user_id, text) VALUES (?, ?, ?)').run(channelId, user.id, text);
    const message = { id: Number(info.lastInsertRowid), text, username: user.username, created_at: new Date().toISOString() };
    io.to(`channel:${channelId}`).emit('message:new', { channelId, message });
    ack?.({ ok: true });
  });
});

server.listen(PORT, () => console.log(`Obrolin jalan di http://localhost:${PORT}`));
