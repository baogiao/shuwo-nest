import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ROOT, nowISO, parseJSON } from './util.js';

export const DATA_DIR = process.env.NEST_DATA_DIR || path.join(ROOT, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const dbPath = path.join(DATA_DIR, 'nest.db');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  nickname TEXT NOT NULL,
  avatar TEXT NOT NULL DEFAULT '🐭',
  color TEXT NOT NULL DEFAULT '#c8f560',
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  fields TEXT NOT NULL DEFAULT '[]',
  paper_fields TEXT NOT NULL DEFAULT '',
  feed_fields TEXT NOT NULL DEFAULT '',
  keywords TEXT NOT NULL DEFAULT '',
  notify_time TEXT NOT NULL DEFAULT '08:00',
  webhook TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_seen_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS invites (
  code TEXT PRIMARY KEY,
  created_by INTEGER,
  used_by INTEGER,
  created_at TEXT NOT NULL,
  used_at TEXT
);

CREATE TABLE IF NOT EXISTS rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  name TEXT,
  dm_key TEXT UNIQUE,
  created_by INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS room_members (
  room_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  joined_at TEXT NOT NULL,
  last_read_id INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (room_id, user_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id INTEGER NOT NULL,
  user_id INTEGER,
  type TEXT NOT NULL DEFAULT 'text',
  content TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_messages_room_id ON messages(room_id, id);

CREATE TABLE IF NOT EXISTS stickers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL DEFAULT '',
  file TEXT NOT NULL,
  mime TEXT NOT NULL DEFAULT 'image/gif',
  sha1 TEXT NOT NULL DEFAULT '',
  created_by INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stickers_sha1 ON stickers(sha1);

CREATE TABLE IF NOT EXISTS videos (
  bvid TEXT PRIMARY KEY,
  aid INTEGER,
  cid INTEGER,
  title TEXT NOT NULL,
  cover TEXT,
  author TEXT,
  author_mid INTEGER,
  author_face TEXT,
  duration INTEGER DEFAULT 0,
  description TEXT DEFAULT '',
  tname TEXT DEFAULT '',
  stat TEXT DEFAULT '{}',
  pubdate INTEGER DEFAULT 0,
  shared_by INTEGER,
  shared_at TEXT,
  share_count INTEGER NOT NULL DEFAULT 1,
  last_shared_by INTEGER,
  last_shared_at TEXT
);

CREATE TABLE IF NOT EXISTS feed_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  external_id TEXT UNIQUE NOT NULL,
  source_id TEXT NOT NULL,
  source_name TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  summary TEXT DEFAULT '',
  image TEXT DEFAULT '',
  authors TEXT DEFAULT '',
  venue TEXT DEFAULT '',
  published_at TEXT,
  fetched_at TEXT NOT NULL,
  fields TEXT DEFAULT '[]',
  extra TEXT DEFAULT '{}',
  title_zh TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_feed_fetched ON feed_items(fetched_at);

CREATE TABLE IF NOT EXISTS digests (
  user_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  items TEXT NOT NULL DEFAULT '{}',
  generated_at TEXT NOT NULL,
  read_at TEXT,
  PRIMARY KEY (user_id, date)
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  payload TEXT DEFAULT '{}',
  created_at TEXT NOT NULL,
  read_at TEXT
);

CREATE TABLE IF NOT EXISTS custom_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL DEFAULT 'wechat',
  fields TEXT NOT NULL DEFAULT '[]',
  added_by INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v TEXT
);

CREATE TABLE IF NOT EXISTS friday_checkins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  friday TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  bottles REAL NOT NULL DEFAULT 0,
  drink_types TEXT NOT NULL DEFAULT '[]',
  food TEXT NOT NULL DEFAULT '',
  eat_minutes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (friday, user_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_friday_checkins_day ON friday_checkins(friday);

CREATE TABLE IF NOT EXISTS friday_reservations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  friday TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (friday, user_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_friday_reservations_day ON friday_reservations(friday);

CREATE TABLE IF NOT EXISTS friday_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  friday TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_friday_photos_day ON friday_photos(friday);

CREATE TABLE IF NOT EXISTS native_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'info',
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  room_id INTEGER,
  friday TEXT,
  dedupe_key TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_native_notify_dedupe ON native_notifications(dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id TEXT UNIQUE,
  user_id INTEGER,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_feedback_created ON feedback(id);

CREATE TABLE IF NOT EXISTS matrix_seen_events (
  event_id TEXT PRIMARY KEY,
  ts TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hardware_price_daily (
  date TEXT NOT NULL,
  product_key TEXT NOT NULL,
  category TEXT NOT NULL,
  rank INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  price REAL NOT NULL,
  url TEXT DEFAULT '',
  image TEXT DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (date, product_key)
);
CREATE INDEX IF NOT EXISTS idx_hardware_key_date ON hardware_price_daily(product_key, date);
`);

// 旧库补列（SQLite 没有 ADD COLUMN IF NOT EXISTS）
try { db.exec("ALTER TABLE feed_items ADD COLUMN title_zh TEXT NOT NULL DEFAULT ''"); } catch {}
try { db.exec("ALTER TABLE users ADD COLUMN paper_fields TEXT NOT NULL DEFAULT ''"); } catch {}
try { db.exec("ALTER TABLE users ADD COLUMN feed_fields TEXT NOT NULL DEFAULT ''"); } catch {}
try { db.exec("ALTER TABLE messages ADD COLUMN client_id TEXT"); } catch {}
try { db.exec("ALTER TABLE messages ADD COLUMN matrix_event_id TEXT"); } catch {}
try { db.exec("CREATE INDEX IF NOT EXISTS idx_messages_client_id ON messages(client_id)"); } catch {}
try { db.exec("CREATE INDEX IF NOT EXISTS idx_messages_matrix_event ON messages(matrix_event_id)"); } catch {}
try { db.exec("ALTER TABLE friday_photos ADD COLUMN remote_id TEXT"); } catch {}
try { db.exec("ALTER TABLE friday_photos ADD COLUMN mxc TEXT NOT NULL DEFAULT ''"); } catch {}
try { db.exec("CREATE INDEX IF NOT EXISTS idx_friday_photos_remote ON friday_photos(remote_id)"); } catch {}

export function getMeta(k, fallback = null) {
  const row = db.prepare('SELECT v FROM meta WHERE k = ?').get(k);
  return row ? row.v : fallback;
}

export function setMeta(k, v) {
  db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, String(v));
}

function splitFields(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  return parseJSON(raw, fallback);
}

export function toPublicUser(row, opts = {}) {
  if (!row) return null;
  const fields = parseJSON(row.fields, []);
  const paperFields = splitFields(row.paper_fields, fields);
  const feedFields = splitFields(row.feed_fields, fields);
  return {
    id: row.id,
    username: row.username,
    nickname: row.nickname,
    avatar: row.avatar,
    color: row.color,
    role: row.role,
    fields,
    keywords: row.keywords || '',
    ...(opts.private
      ? {
          notify_time: row.notify_time || '08:00',
          webhook: row.webhook || '',
          paperFields,
          feedFields
        }
      : {}),
    created_at: row.created_at,
    last_seen_at: row.last_seen_at
  };
}

export function getUserById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

export function getUserByUsername(username) {
  return db.prepare('SELECT * FROM users WHERE lower(username) = lower(?)').get(String(username || '').trim());
}

export function createUser({ username, nickname, avatar = '🐭', color = '#c8f560', passwordHash, role = 'member', fields = [] }) {
  const info = db
    .prepare(
      `INSERT INTO users (username, nickname, avatar, color, password_hash, role, fields, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(username, nickname || username, avatar, color, passwordHash, role, JSON.stringify(fields), nowISO(), nowISO());
  return getUserById(Number(info.lastInsertRowid));
}

export function getGroupRoom() {
  return db.prepare("SELECT * FROM rooms WHERE type = 'group' ORDER BY id ASC LIMIT 1").get();
}

export function getRoom(roomId) {
  return db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId);
}

export function isRoomMember(roomId, userId) {
  return !!db.prepare('SELECT 1 AS ok FROM room_members WHERE room_id = ? AND user_id = ?').get(roomId, userId);
}

export function addRoomMember(roomId, userId) {
  db.prepare('INSERT OR IGNORE INTO room_members (room_id, user_id, joined_at, last_read_id) VALUES (?, ?, ?, 0)').run(
    roomId,
    userId,
    nowISO()
  );
}

export function roomMemberIds(roomId) {
  return db.prepare('SELECT user_id FROM room_members WHERE room_id = ?').all(roomId).map((r) => r.user_id);
}

export function findOrCreateDM(userA, userB) {
  const [a, b] = [userA, userB].sort((x, y) => x - y);
  const dmKey = `${a}:${b}`;
  let room = db.prepare('SELECT * FROM rooms WHERE dm_key = ?').get(dmKey);
  if (!room) {
    const info = db
      .prepare("INSERT INTO rooms (type, name, dm_key, created_by, created_at) VALUES ('dm', NULL, ?, ?, ?)")
      .run(dmKey, userA, nowISO());
    room = getRoom(Number(info.lastInsertRowid));
  }
  addRoomMember(room.id, a);
  addRoomMember(room.id, b);
  return room;
}

export function insertMessage({ roomId, userId, type = 'text', content = {}, clientId = null, matrixEventId = null, createdAt = null }) {
  const info = db
    .prepare('INSERT INTO messages (room_id, user_id, type, content, created_at, client_id, matrix_event_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(roomId, userId ?? null, type, JSON.stringify(content), createdAt || nowISO(), clientId || null, matrixEventId || null);
  return db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(info.lastInsertRowid));
}

export function findMessageByClientId(clientId) {
  if (!clientId) return null;
  return db.prepare('SELECT * FROM messages WHERE client_id = ? LIMIT 1').get(String(clientId));
}

export function findMessageByMatrixEventId(eventId) {
  if (!eventId) return null;
  return db.prepare('SELECT * FROM messages WHERE matrix_event_id = ? LIMIT 1').get(String(eventId));
}

export function setMessageMatrixEventId(id, eventId) {
  if (!id || !eventId) return;
  db.prepare('UPDATE messages SET matrix_event_id = ? WHERE id = ?').run(String(eventId), Number(id));
}

export function hydrateMessage(row) {
  if (!row) return null;
  const content = parseJSON(row.content, {});
  const user = row.user_id ? getUserById(row.user_id) : null;
  if (row.type === 'video' && content.bvid) {
    const v = db.prepare('SELECT * FROM videos WHERE bvid = ?').get(content.bvid);
    if (v) {
      content.aid = v.aid;
      content.cid = v.cid;
      content.cover = v.cover;
      content.title = v.title;
      content.author = v.author;
      content.duration = v.duration;
      content.stat = parseJSON(v.stat, {});
      content.tname = v.tname;
    }
  }
  return {
    id: row.id,
    roomId: row.room_id,
    userId: row.user_id,
    type: row.type,
    content,
    createdAt: row.created_at,
    revoked: !!row.revoked,
    user: user
      ? { id: user.id, nickname: user.nickname, avatar: user.avatar, color: user.color }
      : null
  };
}

export function addNotification(userId, type, payload = {}) {
  const info = db
    .prepare('INSERT INTO notifications (user_id, type, payload, created_at) VALUES (?, ?, ?, ?)')
    .run(userId, type, JSON.stringify(payload), nowISO());
  return Number(info.lastInsertRowid);
}