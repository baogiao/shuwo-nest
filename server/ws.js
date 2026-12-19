import { WebSocketServer } from 'ws';
import { db, getUserById, isRoomMember, roomMemberIds } from './db.js';
import { bus } from './bus.js';
import { nowISO } from './util.js';

/** @type {Map<number, Set<import('ws').WebSocket>>} */
const clients = new Map();
let wss = null;

export function onlineUserIds() {
  return [...clients.keys()];
}

export function sendToUser(userId, payload) {
  const set = clients.get(userId);
  if (!set) return;
  const data = JSON.stringify(payload);
  for (const ws of set) {
    if (ws.readyState === 1) {
      try {
        ws.send(data);
      } catch {}
    }
  }
}

function sendToUsers(userIds, payload) {
  const unique = new Set(userIds);
  for (const id of unique) sendToUser(id, payload);
}

function broadcastAll(payload) {
  sendToUsers([...clients.keys()], payload);
}

function verifyToken(token) {
  if (!token) return null;
  const session = db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
  if (!session) return null;
  if (Date.now() - new Date(session.created_at).getTime() > 45 * 86400_000) return null;
  return getUserById(session.user_id);
}

export function initWS(server) {
  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    let user = null;
    try {
      const url = new URL(req.url, 'http://localhost');
      user = verifyToken(url.searchParams.get('token'));
    } catch {}
    if (!user) {
      try {
        ws.send(JSON.stringify({ type: 'error', error: 'unauthorized' }));
      } catch {}
      ws.close(4001, 'unauthorized');
      return;
    }

    ws.userId = user.id;
    ws.isAlive = true;
    if (!clients.has(user.id)) clients.set(user.id, new Set());
    const firstSocket = clients.get(user.id).size === 0;
    clients.get(user.id).add(ws);
    db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(nowISO(), user.id);

    ws.send(JSON.stringify({ type: 'hello', userId: user.id, online: onlineUserIds(), time: nowISO() }));
    if (firstSocket) broadcastAll({ type: 'presence', userId: user.id, online: true });

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', t: Date.now() }));
        return;
      }
      if (msg.type === 'typing') {
        const roomId = Number(msg.roomId);
        if (!roomId || !isRoomMember(roomId, user.id)) return;
        bus.emit('room:typing', { roomId, userId: user.id });
        return;
      }
      if (msg.type === 'read') {
        const roomId = Number(msg.roomId);
        if (!roomId || !isRoomMember(roomId, user.id)) return;
        const maxId = db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM messages WHERE room_id = ?').get(roomId).m;
        const lastId = Math.min(Number(msg.lastId) || maxId, maxId);
        db.prepare('UPDATE room_members SET last_read_id = MAX(last_read_id, ?) WHERE room_id = ? AND user_id = ?').run(
          lastId,
          roomId,
          user.id
        );
        bus.emit('room:read', { roomId, userId: user.id, lastId });
      }
    });

    ws.on('close', () => {
      const set = clients.get(user.id);
      if (!set) return;
      set.delete(ws);
      if (set.size === 0) {
        clients.delete(user.id);
        broadcastAll({ type: 'presence', userId: user.id, online: false });
      }
    });
    ws.on('error', () => {});
  });

  // 30s 心跳，清掉死连接
  const heartbeat = setInterval(() => {
    if (!wss) return;
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      try {
        ws.ping();
      } catch {}
    }
  }, 30_000);
  heartbeat.unref?.();

  // ---- 事件总线 → WS ----
  bus.on('room:message', ({ roomId, message }) => {
    sendToUsers(roomMemberIds(roomId), { type: 'message', roomId, message });
  });
  bus.on('room:typing', ({ roomId, userId }) => {
    const ids = roomMemberIds(roomId).filter((id) => id !== userId);
    sendToUsers(ids, { type: 'typing', roomId, userId });
  });
  bus.on('room:read', ({ roomId, userId, lastId }) => {
    sendToUsers(roomMemberIds(roomId), { type: 'read', roomId, userId, lastId });
  });
  bus.on('message:revoked', ({ roomId, messageId }) => {
    sendToUsers(roomMemberIds(roomId), { type: 'message:revoked', roomId, messageId });
  });
  bus.on('notify', (userId, payload) => {
    sendToUser(userId, { ...payload, type: 'notify', notifyType: payload.type || 'info' });
  });
  bus.on('friday:update', (payload) => {
    broadcastAll({ type: 'friday:update', ...payload });
  });
  bus.on('feedback:update', (payload) => {
    broadcastAll({ type: 'feedback:update', count: payload.count, item: payload.item || null });
  });
  bus.on('webpush:update', (payload = {}) => {
    broadcastAll({ type: 'webpush:update', action: payload.action || 'save', updatedBy: payload.updatedBy || '' });
  });
}

export function closeWS() {
  if (wss) wss.close();
}