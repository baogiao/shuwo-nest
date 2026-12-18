// 功能意见：每人提交的软件修改建议，本地 SQLite 保存，并通过 Matrix 房间事件同步给所有哥们
import { db, getUserById, addNotification } from './db.js';
import { nowISO } from './util.js';

function publicItem(row) {
  if (!row) return null;
  const u = row.user_id ? getUserById(row.user_id) : null;
  return {
    id: row.id,
    clientId: row.client_id || '',
    text: row.text,
    createdAt: row.created_at,
    user: u
      ? { id: u.id, username: u.username, nickname: u.nickname, avatar: u.avatar, color: u.color }
      : { id: 0, username: 'box', nickname: '盒友', avatar: '🐭', color: '#c8f560' }
  };
}

export function countFeedback() {
  return Number(db.prepare('SELECT COUNT(*) AS n FROM feedback').get()?.n) || 0;
}

export function listFeedback(limit = 100) {
  const rows = db.prepare('SELECT * FROM feedback ORDER BY id DESC LIMIT ?').all(Math.max(1, Math.min(200, Number(limit) || 100)));
  return rows.map(publicItem);
}

export function getFeedbackByClientId(clientId) {
  if (!clientId) return null;
  return db.prepare('SELECT * FROM feedback WHERE client_id = ?').get(String(clientId)) || null;
}

export function createFeedback(user, text, clientId) {
  const clean = String(text || '').trim().slice(0, 500);
  if (!clean) throw new Error('写点建议再发');
  const cid = String(clientId || '').trim() || `fb-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const existing = getFeedbackByClientId(cid);
  if (existing) return { row: existing, item: publicItem(existing), duplicate: true };
  const r = db
    .prepare('INSERT INTO feedback (client_id, user_id, text, created_at) VALUES (?, ?, ?, ?)')
    .run(cid, user.id, clean, nowISO());
  const row = db.prepare('SELECT * FROM feedback WHERE id = ?').get(Number(r.lastInsertRowid));
  return { row, item: publicItem(row), duplicate: false };
}

export function applyRemoteFeedback(userId, c) {
  const clientId = String(c?.clientId || c?.client_id || '').trim().slice(0, 80);
  const text = String(c?.text || '').trim().slice(0, 500);
  if (!clientId || !text) return { changed: false };
  if (getFeedbackByClientId(clientId)) return { changed: false };
  const createdAt = String(c?.created_at || c?.createdAt || '').trim() || nowISO();
  const r = db
    .prepare('INSERT OR IGNORE INTO feedback (client_id, user_id, text, created_at) VALUES (?, ?, ?, ?)')
    .run(clientId, userId || null, text, createdAt);
  if (!r.changes) return { changed: false };
  const row = db.prepare('SELECT * FROM feedback WHERE id = ?').get(Number(r.lastInsertRowid));
  return { changed: true, item: publicItem(row) };
}

export { publicItem };
