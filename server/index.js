import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import express from 'express';
import { loadEnv, ROOT, nowISO, randomId, hashPassword, parseJSON, clamp, todayStr, truncate } from './util.js';

loadEnv();

const { db, DATA_DIR, getUserById, getUserByUsername, createUser, toPublicUser, getGroupRoom, getRoom, isRoomMember, addRoomMember, findOrCreateDM, insertMessage, hydrateMessage, roomMemberIds, addNotification, setMessageMatrixEventId, findMessageByClientId } = await import('./db.js');
const { initWS, onlineUserIds } = await import('./ws.js');
const { FIELDS, FIELD_MAP, FIELD_IDS, publicFields } = await import('./fields.js');
const bili = await import('./bilibili.js');
const feeds = await import('./feeds.js');
const digestMod = await import('./digest.js');
const media = await import('./media.js');
const friday = await import('./friday.js');
const home = await import('./home.js');
const game = await import('./game.js');
const hardwareMod = await import('./hardware.js');
const translateMod = await import('./translate.js');
const feedbackMod = await import('./feedback.js');
const githubRadar = await import('./github-trending.js');
const { bus } = await import('./bus.js');
const { FIXED_INVITES, findFixedInvite, normalizeInviteCode } = await import('./fixed-invites.js');
const matrixMod = await import('./matrix.js');
const mipush = await import('./mipush.js');
const webpush = await import('./webpush.js');

const app = express();
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(ROOT, 'public');
const STICKER_DIR = path.join(DATA_DIR, 'uploads', 'stickers');

app.disable('x-powered-by');
app.use(express.json({ limit: '16mb' }));

// 基础安全头
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  if (!req.path.startsWith('/api/')) {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: https:; media-src 'self' https: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' blob:; connect-src 'self' https: blob: ws: wss:; worker-src 'self' blob:; frame-src https://player.bilibili.com; font-src 'self' data:"
    );
  }
  next();
});

// ---------- 鉴权 ----------
function getToken(req) {
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ')) return h.slice(7).trim();
  return '';
}

function auth(req, res, next) {
  const token = getToken(req);
  if (!token) return res.status(401).json({ error: '没登录' });
  const session = db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
  if (!session) return res.status(401).json({ error: '登录已失效' });
  const created = new Date(session.created_at).getTime();
  if (Date.now() - created > 45 * 86400_000) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return res.status(401).json({ error: '登录已过期，重新登一下' });
  }
  const user = getUserById(session.user_id);
  if (!user) return res.status(401).json({ error: '账号不存在' });
  req.user = user;
  req.token = token;
  db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(nowISO(), user.id);
  next();
}

function createSession(userId) {
  const token = randomId(24);
  db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, userId, nowISO());
  return token;
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function roomSummary(room, meId) {
  const memberIds = roomMemberIds(room.id);
  const lastRow = db.prepare('SELECT * FROM messages WHERE room_id = ? ORDER BY id DESC LIMIT 1').get(room.id);
  const meRow = db.prepare('SELECT last_read_id FROM room_members WHERE room_id = ? AND user_id = ?').get(room.id, meId);
  const lastRead = meRow?.last_read_id || 0;
  const unread = db
    .prepare('SELECT COUNT(*) AS n FROM messages WHERE room_id = ? AND id > ? AND (user_id IS NULL OR user_id != ?) AND revoked = 0')
    .get(room.id, lastRead, meId).n;
  const online = new Set(onlineUserIds());
  if (room.type === 'group') {
    return {
      id: room.id,
      type: 'group',
      name: room.name || '群聊',
      avatar: '🐭',
      color: '#c8f560',
      memberCount: memberIds.length,
      onlineCount: memberIds.filter((id) => online.has(id)).length,
      lastMessage: lastRow ? hydrateMessage(lastRow) : null,
      unread,
      lastRead,
      updatedAt: lastRow?.created_at || room.created_at
    };
  }
  const peerId = memberIds.find((id) => id !== meId);
  const peer = peerId ? getUserById(peerId) : null;
  return {
    id: room.id,
    type: 'dm',
    name: peer?.nickname || '私聊',
    avatar: peer?.avatar || '🐭',
    color: peer?.color || '#c8f560',
    peerId: peer?.id || null,
    peerOnline: peer ? online.has(peer.id) : false,
    lastMessage: lastRow ? hydrateMessage(lastRow) : null,
    unread,
    lastRead,
    updatedAt: lastRow?.created_at || room.created_at
  };
}

function requireRoom(req, res) {
  const roomId = Number(req.params.id);
  const room = getRoom(roomId);
  if (!room) {
    res.status(404).json({ error: '房间不存在' });
    return null;
  }
  if (!isRoomMember(roomId, req.user.id)) {
    res.status(403).json({ error: '你不在这个房间里' });
    return null;
  }
  return room;
}

async function createMessage(room, user, type, content, opts = {}) {
  const clientId = opts.clientId || `m-${randomId(12)}`;
  const row = insertMessage({ roomId: room.id, userId: user.id, type, content, clientId });
  const message = hydrateMessage(row);
  bus.emit('room:message', { roomId: room.id, message });
  if (room.type === 'group') {
    // 先尝试小米推送；如果没配/失败，用外部离线推送兜底；配置了“始终同时发送”则两条都发
    (async () => {
      let mi = { ok: false, skipped: true };
      try {
        mi = await mipush.notifyChatMessage({ roomId: room.id, sender: user, message });
      } catch {}
      const wpCfg = webpush.readWebPushConfig();
      if (!webpush.isWebPushConfigured(wpCfg)) return;
      if (mi?.ok && wpCfg.when !== 'always') return;
      try {
        await webpush.notifyChatMessage({ roomId: room.id, sender: user, message });
      } catch {}
    })().catch(() => {});
  }
  let syncError = null;
  if (room.type === 'group') {
    try {
      const r = await matrixMod.sendChatMessage(user, { type, content, clientId });
      if (r?.eventId) setMessageMatrixEventId(row.id, r.eventId);
      else if (r?.error) syncError = r.error;
    } catch (e) {
      syncError = matrixMod.friendlyError(e);
    }
  }
  return { message, syncError };
}

// ---------- 认证 ----------
app.get('/api/health', (req, res) => res.json({ ok: true, name: 'nest', time: nowISO(), radar: feeds.lastFetchInfo() }));

app.post('/api/auth/login', (req, res) => {
  res.status(403).json({ error: '账号密码登录已关闭，请用邀请码进窝' });
});

function handleInviteAuth(req, res) {
  const body = req.body || {};
  const preset = findFixedInvite(body.code ?? body.invite);
  if (!preset) return res.status(400).json({ error: '邀请码不对，找窝主要一个' });
  let user = getUserByUsername(preset.username);
  if (!user) {
    try {
      user = createUser({
        username: preset.username,
        nickname: preset.nickname,
        avatar: preset.avatar,
        color: preset.color,
        passwordHash: hashPassword(randomId(24)),
        role: preset.role,
        fields: ['battery', 'ai', 'digital']
      });
    } catch (e) {
      user = getUserByUsername(preset.username);
      if (!user) throw e;
    }
    const group = getGroupRoom();
    if (group) addRoomMember(group.id, user.id);
  }
  if (user.role !== preset.role) {
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(preset.role, user.id);
    user = getUserById(user.id);
  }
  if (preset.role === 'admin') {
    db.prepare("UPDATE users SET role = 'member' WHERE id != ? AND role = 'admin'").run(user.id);
  }
  const token = createSession(user.id);
  res.json({ token, user: toPublicUser(user, { private: true }) });
}

app.post('/api/auth/invite', handleInviteAuth);
app.post('/api/auth/register', handleInviteAuth);

app.post('/api/auth/logout', auth, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(req.token);
  res.json({ ok: true });
});

// ---------- 我 / 成员 ----------
app.get('/api/me', auth, (req, res) => {
  const unreadNotif = db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL').get(req.user.id).n;
  res.json({ user: toPublicUser(req.user, { private: true }), unreadNotifications: unreadNotif });
});

app.patch('/api/me', auth, (req, res) => {
  const b = req.body || {};
  const cur = req.user;
  let nickname = cur.nickname;
  let avatar = cur.avatar;
  let color = cur.color;
  let fields = parseJSON(cur.fields, []);
  let keywords = cur.keywords || '';
  let notifyTime = cur.notify_time || '08:00';
  let webhook = cur.webhook || '';

  const curPaperRaw = cur.paper_fields ?? '';
  const curFeedRaw = cur.feed_fields ?? '';
  let splitMode = curPaperRaw !== '' || curFeedRaw !== '';
  let paperFields = splitMode ? parseJSON(curPaperRaw || '[]', []) : fields;
  let feedFields = splitMode ? parseJSON(curFeedRaw || '[]', []) : fields;
  paperFields = paperFields.filter((f) => FIELD_IDS.includes(f));
  feedFields = feedFields.filter((f) => FIELD_IDS.includes(f));

  if (b.nickname !== undefined) {
    nickname = String(b.nickname).trim().slice(0, 16);
    if (!nickname) return res.status(400).json({ error: '昵称不能空' });
  }
  if (b.avatar !== undefined) avatar = String(b.avatar).trim().slice(0, 8) || '🐭';
  if (b.color !== undefined) color = /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color : cur.color;
  if (b.paperFields !== undefined) {
    if (!Array.isArray(b.paperFields)) return res.status(400).json({ error: '论文领域格式不对' });
    paperFields = [...new Set(b.paperFields.filter((f) => FIELD_IDS.includes(f)))];
    splitMode = true;
  }
  if (b.feedFields !== undefined) {
    if (!Array.isArray(b.feedFields)) return res.status(400).json({ error: '推文领域格式不对' });
    feedFields = [...new Set(b.feedFields.filter((f) => FIELD_IDS.includes(f)))];
    splitMode = true;
  }
  if (b.fields !== undefined) {
    if (!Array.isArray(b.fields)) return res.status(400).json({ error: '领域格式不对' });
    if (b.paperFields === undefined && b.feedFields === undefined) {
      fields = [...new Set(b.fields.filter((f) => FIELD_IDS.includes(f)))];
      paperFields = fields;
      feedFields = fields;
      splitMode = false;
    }
  }
  if (splitMode) {
    fields = [...new Set([...paperFields, ...feedFields])];
  }
  if (b.keywords !== undefined) keywords = String(b.keywords).slice(0, 400);
  if (b.notify_time !== undefined) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(b.notify_time))) return res.status(400).json({ error: '推送时间格式像 08:00' });
    notifyTime = String(b.notify_time);
  }
  if (b.webhook !== undefined) {
    const w = String(b.webhook).trim();
    if (w && !/^https?:\/\//i.test(w)) return res.status(400).json({ error: 'Webhook 要是 http(s) 链接' });
    webhook = w.slice(0, 500);
  }

  db.prepare(
    'UPDATE users SET nickname = ?, avatar = ?, color = ?, fields = ?, paper_fields = ?, feed_fields = ?, keywords = ?, notify_time = ?, webhook = ? WHERE id = ?'
  ).run(
    nickname, avatar, color, JSON.stringify(fields),
    splitMode ? JSON.stringify(paperFields) : '',
    splitMode ? JSON.stringify(feedFields) : '',
    keywords, notifyTime, webhook, cur.id
  );
  res.json({ user: toPublicUser(getUserById(cur.id), { private: true }) });
});

app.get('/api/members', auth, (req, res) => {
  const online = new Set(onlineUserIds());
  const group = getGroupRoom();
  const memberIds = new Set(group ? roomMemberIds(group.id) : []);
  const rows = db.prepare('SELECT * FROM users ORDER BY id ASC').all();
  res.json({
    members: rows.map((u) => ({
      ...toPublicUser(u),
      online: online.has(u.id),
      inGroup: memberIds.has(u.id)
    }))
  });
});

app.get('/api/fields', auth, (req, res) => res.json({ fields: publicFields() }));

// ---------- Matrix 同步（只同步群聊 + 周五夜） ----------
app.get('/api/matrix/status', auth, (req, res) => res.json(matrixMod.status(req.user)));

app.post('/api/matrix/login', auth, wrap(async (req, res) => {
  const b = req.body || {};
  const status = await matrixMod.login({
    homeserver: b.homeserver,
    username: b.username,
    password: b.password,
    localUser: req.user,
    displayName: '鼠窝 Nest'
  });
  res.json(status);
}));

app.post('/api/matrix/register/start', auth, wrap(async (req, res) => {
  const b = req.body || {};
  const out = await matrixMod.registerStart({
    homeserver: b.homeserver,
    username: b.username,
    password: b.password,
    email: b.email,
    localUser: req.user,
    displayName: '鼠窝 Nest'
  });
  res.json(out);
}));

app.post('/api/matrix/register/complete', auth, wrap(async (req, res) => {
  const status = await matrixMod.registerComplete({ localUser: req.user });
  res.json(status);
}));

app.post('/api/matrix/logout', auth, (req, res) => {
  res.json(matrixMod.logout());
});

app.get('/api/matrix/rooms', auth, wrap(async (req, res) => {
  res.json(await matrixMod.listRooms(req.user));
}));

app.post('/api/matrix/room/select', auth, wrap(async (req, res) => {
  const b = req.body || {};
  res.json(await matrixMod.selectRoom(req.user, b.roomId));
}));

app.get('/api/matrix/users/search', auth, wrap(async (req, res) => {
  res.json(await matrixMod.searchUsers(req.user, req.query.q || ''));
}));

app.post('/api/matrix/room/create', auth, wrap(async (req, res) => {
  const b = req.body || {};
  const status = await matrixMod.createNestRoom(req.user, {
    name: b.name || '鼠窝',
    invites: Array.isArray(b.invites) ? b.invites : []
  });
  res.json(status);
}));

app.post('/api/matrix/room/invite', auth, wrap(async (req, res) => {
  const b = req.body || {};
  res.json(await matrixMod.inviteToRoom(req.user, { userId: b.userId, username: b.username }));
}));

// ---------- 云端更新推送（Matrix 房间事件） ----------
app.get('/api/update/status', auth, (req, res) => res.json(matrixMod.updateStatus()));

// ---------- 小米推送（群聊离线通知） ----------
app.get('/api/push/status', auth, (req, res) => res.json(mipush.pushStatus()));

app.post('/api/push/config', auth, (req, res) => {
  try {
    res.json(mipush.savePushConfig(req.body || {}));
  } catch (e) {
    res.status(400).json({ error: e.message || '保存小米推送配置失败' });
  }
});

app.delete('/api/push/config', auth, (req, res) => res.json(mipush.clearPushConfig()));

app.post('/api/push/test', auth, async (req, res) => {
  try {
    res.json(await mipush.testPush(req.user));
  } catch (e) {
    res.status(502).json({ error: e.message || '测试推送失败' });
  }
});

// ---------- 外部离线推送（飞书 / 企微 / 钉钉 / WxPusher / 通用 Webhook） ----------
app.get('/api/webpush/status', auth, (req, res) => res.json(webpush.webPushStatus()));

app.post('/api/webpush/config', auth, async (req, res) => {
  try {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: '只有窝主能设置全员离线推送' });
    const saved = webpush.saveWebPushConfig(req.body || {}, req.user);
    const cfg = webpush.readWebPushConfig();
    let sync = { skipped: true };
    try {
      sync = await matrixMod.pushWebPushConfig(req.user, 'save', cfg);
    } catch (e) {
      sync = { error: matrixMod.friendlyError?.(e) || e.message || String(e) };
    }
    res.json({ ...saved, sync });
  } catch (e) {
    res.status(400).json({ error: e.message || '保存离线推送配置失败' });
  }
});

app.delete('/api/webpush/config', auth, async (req, res) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: '只有窝主能清除全员离线推送' });
  const now = Math.max(Date.now(), webpush.readWebPushConfig().updatedAt + 1);
  const cleared = webpush.clearWebPushConfig({ updatedAt: now, updatedBy: req.user.username, source: 'local' });
  let sync = { skipped: true };
  try {
    sync = await matrixMod.pushWebPushConfig(req.user, 'clear', { updatedAt: now });
  } catch (e) {
    sync = { error: matrixMod.friendlyError?.(e) || e.message || String(e) };
  }
  res.json({ ...cleared, sync });
});

app.post('/api/webpush/test', auth, async (req, res) => {
  try {
    res.json(await webpush.testWebPush(req.user));
  } catch (e) {
    res.status(502).json({ error: e.message || '测试推送失败' });
  }
});

app.post('/api/update/invite-bot', auth, wrap(async (req, res) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: '只有窝主能拉更新助手进房' });
  res.json(await matrixMod.inviteUpdateBot(req.user));
}));

// 本机 Android 前台服务轮询的系统通知队列（只在 127.0.0.1 本地可达）
app.get('/api/native/notifications', (req, res) => {
  const limit = clamp(Number(req.query.limit) || 20, 1, 50);
  const head = Number(db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM native_notifications').get().m) || 0;
  if (req.query.init === '1') return res.json({ items: [], head, lastId: head });
  const after = Math.max(0, Number(req.query.after) || 0);
  const items = db
    .prepare('SELECT id, kind, title, body, room_id AS roomId, friday, created_at AS createdAt FROM native_notifications WHERE id > ? ORDER BY id ASC LIMIT ?')
    .all(after, limit);
  const lastId = items.length ? Number(items[items.length - 1].id) : Math.max(after, head);
  res.json({ items, head, lastId });
});

// ---------- 邀请码（固定三个：gby / pxj / mxc） ----------
app.get('/api/invites', auth, (req, res) => {
  const isAdmin = req.user.role === 'admin';
  const myName = String(req.user.username || '').toLowerCase();
  const rows = FIXED_INVITES.filter((inv) => isAdmin || inv.code === myName).map((inv) => {
    const u = getUserByUsername(inv.code);
    return {
      code: inv.code,
      role: inv.role,
      created_at: u?.created_at || null,
      used_by: u ? { id: u.id, nickname: u.nickname, avatar: u.avatar } : null,
      used_at: u?.created_at || null
    };
  });
  res.json({ invites: rows, fixed: true });
});

app.post('/api/invites', auth, (req, res) => {
  res.status(403).json({ error: '邀请码固定为 gby、pxj、mxc，不能再生成新邀请码' });
});

// ---------- 房间 / 消息 ----------
app.get('/api/rooms', auth, (req, res) => {
  const me = req.user.id;
  const rows = db
    .prepare(
      `SELECT r.* FROM rooms r JOIN room_members m ON m.room_id = r.id WHERE m.user_id = ?`
    )
    .all(me);
  const rooms = rows.filter((r) => r.type === 'group').map((r) => roomSummary(r, me));
  rooms.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  res.json({ rooms });
});

app.post('/api/dm/:userId', auth, (req, res) => {
  res.status(410).json({ error: '私聊功能已关闭' });
});

app.get('/api/rooms/:id', auth, (req, res) => {
  const room = requireRoom(req, res);
  if (!room) return;
  const summary = roomSummary(room, req.user.id);
  const members = roomMemberIds(room.id)
    .map((id) => getUserById(id))
    .filter(Boolean)
    .map((u) => ({ ...toPublicUser(u), online: onlineUserIds().includes(u.id) }));
  res.json({ room: { ...summary, members } });
});

app.get('/api/rooms/:id/messages', auth, (req, res) => {
  const room = requireRoom(req, res);
  if (!room) return;
  const limit = clamp(Number(req.query.limit) || 40, 1, 100);
  const before = Number(req.query.before) || 0;
  const rows = before
    ? db.prepare('SELECT * FROM messages WHERE room_id = ? AND id < ? ORDER BY id DESC LIMIT ?').all(room.id, before, limit)
    : db.prepare('SELECT * FROM messages WHERE room_id = ? ORDER BY id DESC LIMIT ?').all(room.id, limit);
  const hasMore = rows.length === limit;
  const messages = rows.reverse().map(hydrateMessage);
  res.json({ messages, hasMore });
});

app.post('/api/rooms/:id/read', auth, (req, res) => {
  const room = requireRoom(req, res);
  if (!room) return;
  const lastId = Number(req.body?.lastId) || 0;
  const maxId = db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM messages WHERE room_id = ?').get(room.id).m;
  const target = Math.min(lastId || maxId, maxId);
  db.prepare(
    'UPDATE room_members SET last_read_id = MAX(last_read_id, ?) WHERE room_id = ? AND user_id = ?'
  ).run(target, room.id, req.user.id);
  bus.emit('room:read', { roomId: room.id, userId: req.user.id, lastId: target });
  res.json({ ok: true, lastId: target });
});

app.post('/api/rooms/:id/messages', auth, async (req, res) => {
  const room = requireRoom(req, res);
  if (!room) return;
  const type = req.body?.type || 'text';
  if (type === 'sticker') {
    const stickerId = Number(req.body?.stickerId);
    const sticker = stickerId ? db.prepare('SELECT * FROM stickers WHERE id = ?').get(stickerId) : null;
    if (!sticker) return res.status(404).json({ error: '这个表情找不到了，重新导入一下' });
    const content = {
      stickerId: sticker.id,
      name: sticker.name || '',
      url: `/uploads/stickers/${sticker.file}`,
      mime: sticker.mime || 'image/gif'
    };
    const { message, syncError } = await createMessage(room, req.user, 'sticker', content);
    return res.json(syncError ? { message, syncError } : { message });
  }
  if (type !== 'text') return res.status(400).json({ error: '这类消息走对应的分享接口' });
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: '消息不能为空' });
  if (text.length > 4000) return res.status(400).json({ error: '消息太长了，拆开发' });
  const { message, syncError } = await createMessage(room, req.user, 'text', { text });
  res.json(syncError ? { message, syncError } : { message });
});

// ---------- 聊天表情包（导入 QQ / 微信表情图片或 GIF） ----------
function stickerPublic(row) {
  return {
    id: row.id,
    name: row.name || '',
    url: `/uploads/stickers/${row.file}`,
    mime: row.mime || 'image/gif',
    createdAt: row.created_at
  };
}

app.get('/api/stickers', auth, (req, res) => {
  const rows = db.prepare('SELECT * FROM stickers ORDER BY id ASC').all();
  res.json({ stickers: rows.map(stickerPublic) });
});

app.post('/api/stickers', auth, (req, res) => {
  const b = req.body || {};
  const m = /^data:image\/(gif|png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(b.image || ''));
  if (!m) return res.status(400).json({ error: '只支持 GIF / PNG / JPG / WebP 表情图片' });
  const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
  const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (!buf.length) return res.status(400).json({ error: '表情文件是空的' });
  if (buf.length > 6 * 1024 * 1024) return res.status(400).json({ error: '单个表情别超过 6MB' });
  const count = Number(db.prepare('SELECT COUNT(*) AS n FROM stickers').get().n) || 0;
  if (count >= 300) return res.status(400).json({ error: '表情包到 300 个了，先删几个再导' });
  const sha1 = crypto.createHash('sha1').update(buf).digest('hex');
  const existed = db.prepare('SELECT * FROM stickers WHERE sha1 = ? ORDER BY id ASC LIMIT 1').get(sha1);
  if (existed) return res.json({ sticker: stickerPublic(existed), duplicate: true });
  fs.mkdirSync(STICKER_DIR, { recursive: true });
  const file = `${sha1.slice(0, 20)}.${ext}`;
  fs.writeFileSync(path.join(STICKER_DIR, file), buf);
  const name = String(b.name || '').trim().replace(/\.[^.]+$/, '').slice(0, 24) || `表情 ${count + 1}`;
  const mime = `image/${m[1].toLowerCase() === 'jpg' ? 'jpeg' : m[1].toLowerCase()}`;
  const r = db.prepare('INSERT INTO stickers (name, file, mime, sha1, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(name, file, mime, sha1, req.user.id, nowISO());
  const row = db.prepare('SELECT * FROM stickers WHERE id = ?').get(Number(r.lastInsertRowid));
  res.json({ sticker: stickerPublic(row) });
});

app.delete('/api/stickers/:id', auth, (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM stickers WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: '这个表情已经不存在了' });
  db.prepare('DELETE FROM stickers WHERE id = ?').run(id);
  try { fs.unlinkSync(path.join(STICKER_DIR, row.file)); } catch {}
  res.json({ ok: true });
});

app.post(
  '/api/rooms/:id/share-video',
  auth,
  wrap(async (req, res) => {
    const room = requireRoom(req, res);
    if (!room) return;
    const { url, bvid, note } = req.body || {};
    let video;
    if (bvid && /^BV[0-9A-Za-z]{10}$/.test(bvid)) video = await bili.fetchVideoInfo(bvid);
    else video = await bili.resolveBvid(url || '');
    bili.saveVideo(video, req.user.id);
    const { message, syncError } = await createMessage(room, req.user, 'video', {
      bvid: video.bvid,
      note: truncate(String(note || ''), 100),
      title: video.title || '',
      cover: video.cover || '',
      author: video.author || '',
      duration: video.duration || 0,
      aid: video.aid || 0,
      cid: video.cid || 0,
      tname: video.tname || '',
      stat: video.stat || {}
    });
    res.json(syncError ? { message, video, syncError } : { message, video });
  })
);

app.post('/api/rooms/:id/share-item', auth, async (req, res) => {
  const room = requireRoom(req, res);
  if (!room) return;
  const itemId = Number(req.body?.itemId);
  const item = db.prepare('SELECT * FROM feed_items WHERE id = ?').get(itemId);
  if (!item) return res.status(404).json({ error: '这条进展找不到了' });
  const f = feeds.publicFeedItem(item);
  const { message, syncError } = await createMessage(room, req.user, 'item', {
    itemId: f.id,
    kind: f.kind,
    sourceName: f.sourceName,
    title: f.title,
    url: f.url,
    summary: f.summary,
    image: f.image,
    authors: f.authors,
    venue: f.venue,
    publishedAt: f.publishedAt,
    fields: f.fields
  });
  res.json(syncError ? { message, syncError } : { message });
});

app.delete('/api/messages/:id', auth, async (req, res) => {
  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: '消息不存在' });
  if (row.user_id !== req.user.id) return res.status(403).json({ error: '只能撤回自己的消息' });
  db.prepare("UPDATE messages SET revoked = 1, content = '{}' WHERE id = ?").run(row.id);
  bus.emit('message:revoked', { roomId: row.room_id, messageId: row.id });
  let syncError = null;
  try {
    const room = getRoom(row.room_id);
    if (room?.type === 'group') {
      const r = await matrixMod.revokeMessage(row);
      if (r?.error) syncError = r.error;
    }
  } catch (e) { syncError = '撤回同步失败'; }
  res.json(syncError ? { ok: true, syncError } : { ok: true });
});

// ---------- 视频墙 & B站 ----------
app.post(
  '/api/bilibili/resolve',
  auth,
  wrap(async (req, res) => {
    const input = req.body?.url || req.body?.bvid || '';
    let video;
    if (/^BV[0-9A-Za-z]{10}$/.test(String(input).trim())) video = await bili.fetchVideoInfo(String(input).trim());
    else video = await bili.resolveBvid(input);
    res.json({ video });
  })
);

app.get(
  '/api/bilibili/search',
  auth,
  wrap(async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ results: [] });
    const results = await bili.searchBili(q, Number(req.query.page) || 1);
    res.json({ results });
  })
);

// ---------- B站账号登录（扫码）/ 取流 / 弹幕 / 代理 ----------
app.get(
  '/api/bilibili/account',
  auth,
  wrap(async (req, res) => {
    const info = await bili.getBiliAccountInfo(req.query.refresh === '1');
    res.json(info);
  })
);

app.post(
  '/api/bilibili/login/qr',
  auth,
  wrap(async (req, res) => {
    res.json(await bili.createBiliQrLogin());
  })
);

app.get(
  '/api/bilibili/login/poll',
  auth,
  wrap(async (req, res) => {
    res.json(await bili.pollBiliQrLogin(req.query.key));
  })
);

app.post('/api/bilibili/logout', auth, (req, res) => {
  bili.clearBiliLogin();
  res.json({ ok: true });
});

app.post(
  '/api/bilibili/play',
  auth,
  wrap(async (req, res) => {
    const bvid = String(req.body?.bvid || '').trim();
    const cid = Number(req.body?.cid) || 0;
    const qn = clamp(Number(req.body?.qn) || 127, 1, 127);
    const mode = String(req.body?.mode || '');
    let origin = String(req.body?.origin || '');
    if (!/^https?:\/\/[^/\s]+$/i.test(origin)) origin = `${req.protocol}://${req.get('host')}`;
    const info = await bili.getBiliPlayInfo({ bvid, cid, qn, mode, origin });
    res.json(info);
  })
);

app.get(
  '/api/bilibili/danmaku',
  auth,
  wrap(async (req, res) => {
    const cid = String(req.query.cid || '').trim();
    const bvid = String(req.query.bvid || '').trim();
    const data = await bili.getBiliDanmaku(cid, /^BV[0-9A-Za-z]{10}$/.test(bvid) ? bvid : '');
    res.json(data);
  })
);

const biliProxyHandler = wrap(async (req, res) => {
  await bili.proxyBiliStream(req, res);
});
app.get('/api/bilibili/proxy', biliProxyHandler);
app.head('/api/bilibili/proxy', biliProxyHandler);

app.get('/api/videos', auth, (req, res) => {
  const q = String(req.query.q || '').trim();
  const limit = clamp(Number(req.query.limit) || 60, 1, 100);
  const rows = db.prepare('SELECT * FROM videos ORDER BY last_shared_at DESC LIMIT 200').all();
  const filtered = q
    ? rows.filter((v) => `${v.title} ${v.author}`.toLowerCase().includes(q.toLowerCase()))
    : rows;
  const users = new Map(db.prepare('SELECT id, nickname, avatar, color FROM users').all().map((u) => [u.id, u]));
  res.json({
    videos: filtered.slice(0, limit).map((v) => ({
      bvid: v.bvid,
      aid: v.aid,
      cid: v.cid,
      title: v.title,
      cover: v.cover,
      author: v.author,
      duration: v.duration,
      tname: v.tname,
      stat: parseJSON(v.stat, {}),
      description: v.description,
      pubdate: v.pubdate,
      shareCount: v.share_count,
      sharedBy: users.get(v.shared_by) || null,
      sharedAt: v.last_shared_at || v.shared_at,
      firstSharedAt: v.shared_at
    }))
  });
});

app.post(
  '/api/videos/:bvid/share',
  auth,
  wrap(async (req, res) => {
    const bvid = req.params.bvid;
    if (!/^BV[0-9A-Za-z]{10}$/.test(bvid)) return res.status(400).json({ error: 'BV 号不对' });
    const roomId = Number(req.body?.roomId) || getGroupRoom()?.id;
    const room = getRoom(roomId);
    if (!room) return res.status(404).json({ error: '房间不存在' });
    if (!isRoomMember(room.id, req.user.id)) return res.status(403).json({ error: '你不在这个房间里' });
    let video = bili.getVideoRow(bvid);
    let vobj;
    if (video) {
      vobj = {
        bvid: video.bvid, aid: video.aid, cid: video.cid, title: video.title, cover: video.cover,
        author: video.author, author_mid: video.author_mid, author_face: video.author_face,
        duration: video.duration, description: video.description, tname: video.tname,
        stat: parseJSON(video.stat, {}), pubdate: video.pubdate
      };
    } else {
      vobj = await bili.fetchVideoInfo(bvid);
    }
    bili.saveVideo(vobj, req.user.id);
    const row = insertMessage({
      roomId: room.id,
      userId: req.user.id,
      type: 'video',
      content: { bvid, note: truncate(String(req.body?.note || ''), 100) }
    });
    const message = hydrateMessage(row);
    bus.emit('room:message', { roomId: room.id, message });
    res.json({ message, video: vobj });
  })
);

// ---------- 进展 Feed / 速递 ----------
app.get('/api/feed', auth, (req, res) => {
  const { field, kind } = req.query;
  const limit = clamp(Number(req.query.limit) || 60, 1, 200);
  res.json({ items: feeds.queryFeed({ field: field || undefined, kind: kind || undefined, limit }) });
});

app.get('/api/feed/item/:id', auth, (req, res) => {
  const row = db.prepare('SELECT * FROM feed_items WHERE id = ?').get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: '这条进展找不到了' });
  res.json({ item: feeds.publicFeedItem(row) });
});

app.get(
  '/api/digest',
  auth,
  wrap(async (req, res) => {
    await Promise.race([
      translateMod.translateMissingTitles(24).catch(() => 0),
      new Promise((r) => setTimeout(r, 8000))
    ]);
    const date = req.query.date || todayStr();
    const digest = digestMod.getDigest(req.user.id, date);
    res.json({ digest, fetch: feeds.lastFetchInfo(), fields: publicFields() });
  })
);

app.post('/api/digest/read', auth, (req, res) => {
  digestMod.markDigestRead(req.user.id, req.body?.date || todayStr());
  db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(nowISO(), req.user.id);
  res.json({ ok: true });
});

app.post(
  '/api/digest/refresh',
  auth,
  wrap(async (req, res) => {
    let warning = null;
    const info = feeds.lastFetchInfo();
    const lastAt = info.last ? new Date(info.last.at).getTime() : 0;
    // 60 秒内刚抓过就不重复折腾数据源
    if (Date.now() - lastAt > 60_000) {
      try {
        await feeds.refreshFeeds();
      } catch (e) {
        warning = e.message;
      }
    }
    await Promise.race([
      translateMod.translateMissingTitles(24).catch(() => 0),
      new Promise((r) => setTimeout(r, 12000))
    ]);
    const digest = await digestMod.generateAndPush(req.user.id, { force: true });
    digestMod.markDigestRead(req.user.id);
    res.json({ digest, fetch: feeds.lastFetchInfo(), warning });
  })
);

app.post(
  '/api/digest/generate',
  auth,
  wrap(async (req, res) => {
    const digest = await digestMod.generateAndPush(req.user.id, { force: true });
    digestMod.markDigestRead(req.user.id);
    res.json({ digest, fetch: feeds.lastFetchInfo() });
  })
);

app.post(
  '/api/digest/rebuild',
  auth,
  wrap(async (req, res) => {
    const date = req.body?.date || todayStr();
    digestMod.buildDigest(req.user.id, date);
    const digest = digestMod.getDigest(req.user.id, date, false);
    digest.read = true;
    digestMod.markDigestRead(req.user.id, date);
    res.json({ digest, fetch: feeds.lastFetchInfo() });
  })
);

// ---------- 信息源 ----------
app.get('/api/sources', auth, (req, res) => res.json({ sources: feeds.listSources() }));

app.post('/api/sources', auth, (req, res) => {
  const { name, url, kind, fields } = req.body || {};
  const n = String(name || '').trim().slice(0, 30);
  const u = String(url || '').trim();
  if (!n) return res.status(400).json({ error: '给信息源起个名字' });
  if (!/^https?:\/\//i.test(u)) return res.status(400).json({ error: 'RSS 链接要是 http(s) 开头' });
  const k = ['wechat', 'tech', 'paper'].includes(kind) ? kind : 'wechat';
  const fs = Array.isArray(fields) ? fields.filter((f) => FIELD_IDS.includes(f)) : [];
  try {
    db.prepare('INSERT INTO custom_sources (name, url, kind, fields, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      n, u, k, JSON.stringify(fs), req.user.id, nowISO()
    );
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(409).json({ error: '这个源已经加过了' });
    throw e;
  }
  res.json({ sources: feeds.listSources() });
});

app.delete('/api/sources/:id', auth, (req, res) => {
  const id = Number(String(req.params.id).replace(/^custom_/, ''));
  const row = db.prepare('SELECT * FROM custom_sources WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: '信息源不存在' });
  if (row.added_by !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: '只能删自己加的源' });
  db.prepare('DELETE FROM custom_sources WHERE id = ?').run(id);
  res.json({ sources: feeds.listSources() });
});

// ---------- 通知 ----------
app.get('/api/notifications', auth, (req, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30').all(req.user.id);
  res.json({
    notifications: rows.map((r) => ({ id: r.id, type: r.type, payload: parseJSON(r.payload, {}), created_at: r.created_at, read: !!r.read_at }))
  });
});

app.post('/api/notifications/read', auth, (req, res) => {
  db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(nowISO(), req.user.id);
  res.json({ ok: true });
});

app.post(
  '/api/admin/refresh',
  auth,
  (req, res, next) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: '只有管理员能刷新' });
    next();
  },
  wrap(async (req, res) => {
    try {
      const summary = await feeds.refreshFeeds();
      res.json({ ok: true, summary });
    } catch (e) {
      res.status(502).json({ error: e.message });
    }
  })
);

// ---------- Friday Night 打卡 ----------
app.get('/api/friday', auth, (req, res) => {
  try {
    res.json(friday.getFridayData({ date: req.query.date, userId: req.user.id }));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/friday/checkin', auth, wrap(async (req, res) => {
  try {
    const data = friday.upsertCheckin(req.user.id, req.body || {});
    bus.emit('friday:update', { friday: data.friday, userId: req.user.id });
    let syncError = null;
    try {
      const r = await matrixMod.pushFridayCheckin(req.user, data.friday, data.me);
      if (r?.error) syncError = r.error;
    } catch (e) { syncError = '同步失败'; }
    res.json(syncError ? { ...data, syncError } : data);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}));

app.delete('/api/friday/checkin', auth, wrap(async (req, res) => {
  try {
    const date = req.query.friday || req.body?.friday;
    const data = friday.deleteCheckin(req.user.id, date);
    bus.emit('friday:update', { friday: data.friday, userId: req.user.id });
    let syncError = null;
    try {
      const r = await matrixMod.pushFridayCheckinDelete(req.user, data.friday || date);
      if (r?.error) syncError = r.error;
    } catch (e) { syncError = '同步失败'; }
    res.json(syncError ? { ...data, syncError } : data);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}));

app.get('/api/friday/review', auth, (req, res) => {
  try {
    res.json({ items: friday.getFridayReview(req.user.id) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/friday/reserve', auth, wrap(async (req, res) => {
  try {
    const data = friday.reserveFriday(req.user.id, req.body?.friday || '');
    bus.emit('friday:update', { friday: data.reservation_friday, userId: req.user.id, kind: 'reserve' });
    let syncError = null;
    try {
      const r = await matrixMod.pushFridayReserve(req.user, data.reservation_friday);
      if (r?.error) syncError = r.error;
    } catch (e) { syncError = '同步失败'; }
    res.json({ data, friday: data.reservation_friday, ...(syncError ? { syncError } : {}) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}));

app.delete('/api/friday/reserve', auth, wrap(async (req, res) => {
  try {
    const r = friday.cancelFridayReservation(req.user.id, req.query.friday || req.body?.friday || '');
    let message = null;
    let syncError = null;
    if (r.cancelled) {
      const group = getGroupRoom();
      let clientId = null;
      let cancelText = '';
      if (group) {
        const [, mm, dd] = r.friday.split('-');
        const label = `${Number(mm)}月${Number(dd)}日`;
        clientId = `m-${randomId(12)}`;
        cancelText = `${req.user.nickname} 反悔了，取消 ${label}（周五）的周五夜预约，全体哥们知悉`;
        const row = insertMessage({
          roomId: group.id,
          userId: req.user.id,
          type: 'friday_cancel',
          content: { friday: r.friday, text: cancelText },
          clientId
        });
        message = hydrateMessage(row);
        bus.emit('room:message', { roomId: group.id, message });
      }
      bus.emit('friday:update', { friday: r.friday, userId: req.user.id, kind: 'reserve_cancel' });
      try {
        const mr = await matrixMod.pushFridayCancel(req.user, r.friday, {
          clientId,
          text: cancelText,
          createdAt: message?.createdAt || nowISO()
        });
        if (mr?.error) syncError = mr.error;
      } catch (e) { syncError = '同步失败'; }
    }
    res.json({ data: r.data, cancelled: r.cancelled, announced: !!message, message, ...(syncError ? { syncError } : {}) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}));

app.post('/api/friday/photos', auth, wrap(async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.image) return res.status(400).json({ error: '没收到照片' });
    const clientId = `p-${randomId(14)}`;
    const data = friday.saveFridayPhoto(req.user.id, b.friday, b.image, b.caption || '', clientId);
    bus.emit('friday:update', { friday: data.friday, userId: req.user.id, kind: 'photo' });
    let syncError = null;
    try {
      const photoRow = friday.getFridayPhotoByClientId(clientId);
      const mr = await matrixMod.pushFridayPhoto(req.user, photoRow);
      if (mr?.error) syncError = mr.error;
    } catch (e) { syncError = '照片同步失败'; }
    res.json(syncError ? { ...data, syncError } : data);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}));

app.delete('/api/friday/photos/:id', auth, wrap(async (req, res) => {
  try {
    const photoId = Number(req.params.id);
    const photoRow = db.prepare('SELECT * FROM friday_photos WHERE id = ?').get(photoId);
    const data = friday.deleteFridayPhoto(req.user.id, req.params.id, req.user.role === 'admin');
    bus.emit('friday:update', { friday: data.friday, userId: req.user.id, kind: 'photo' });
    let syncError = null;
    try {
      const mr = await matrixMod.pushFridayPhotoDelete(req.user, photoRow);
      if (mr?.error) syncError = mr.error;
    } catch (e) { syncError = '同步失败'; }
    res.json(syncError ? { ...data, syncError } : data);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}));

// ---------- 首页：硬件行情 + 数码科技推荐 ----------
app.get(
  '/api/hardware/search',
  auth,
  wrap(async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 60);
    if (!q) return res.json(hardwareMod.searchHardware(''));
    try {
      await hardwareMod.ensureHardware();
    } catch {}
    res.json(hardwareMod.searchHardware(q));
  })
);

app.get(
  '/api/home',
  auth,
  wrap(async (req, res) => {
    res.json(await home.getHomeData());
  })
);

app.get(
  '/api/game',
  auth,
  wrap(async (req, res) => {
    res.json(await game.getGameData({ force: req.query.refresh === '1' }));
  })
);

app.get(
  '/api/game/detail/:id',
  auth,
  wrap(async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d{4,20}$/.test(id)) return res.status(400).json({ error: '帖子 ID 不对' });
    try {
      res.json(await game.getGameDetail(id, { force: req.query.refresh === '1' }));
    } catch (e) {
      res.status(502).json({ error: e.message || '小黑盒详情暂时拉取失败' });
    }
  })
);

// ---------- 功能意见（大家都能看见；Matrix 房间同步） ----------
app.get('/api/feedback', auth, (req, res) => {
  res.json({ items: feedbackMod.listFeedback(), count: feedbackMod.countFeedback() });
});

app.post(
  '/api/feedback',
  auth,
  wrap(async (req, res) => {
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: '写点建议再发' });
    if (text.length > 500) return res.status(400).json({ error: '建议最多 500 字' });
    const clientId = `fb-${Date.now()}-${randomId(8)}`;
    const { item } = feedbackMod.createFeedback(req.user, text, clientId);
    const count = feedbackMod.countFeedback();
    bus.emit('feedback:update', { count, item });
    let syncError = null;
    try {
      const r = await matrixMod.pushFeedback(req.user, item);
      if (r?.error) syncError = r.error;
    } catch (e) {
      syncError = '同步失败，意见已保存在本机';
    }
    res.json(syncError ? { item, count, syncError } : { item, count });
  })
);

// ---------- GitHub 开源雷达（每天自动采集 star 飙升项目） ----------
app.get(
  '/api/github/overview',
  auth,
  wrap(async (req, res) => {
    res.json(githubRadar.getOverview(req.query.date || ''));
  })
);

app.post(
  '/api/github/refresh',
  auth,
  wrap(async (req, res) => {
    try {
      res.json(await githubRadar.refreshGithubTrending());
    } catch (e) {
      res.status(502).json({ error: e.message || 'GitHub 榜单采集失败' });
    }
  })
);

app.get(
  '/api/github/detail',
  auth,
  wrap(async (req, res) => {
    try {
      res.json(await githubRadar.getRepoDetail(req.query.repo, { refresh: req.query.refresh === '1' }));
    } catch (e) {
      res.status(e.status || 502).json({ error: e.message || 'GitHub 项目详情拉取失败' });
    }
  })
);

app.post(
  '/api/home/refresh',
  auth,
  wrap(async (req, res) => {
    res.json(await home.refreshHomeData());
  })
);

app.post(
  '/api/home/share-video',
  auth,
  wrap(async (req, res) => {
    const b = req.body || {};
    const bvid = String(b.bvid || '');
    if (!/^BV[0-9A-Za-z]{10}$/.test(bvid)) return res.status(400).json({ error: 'BV 号不对' });
    const roomId = Number(b.roomId) || getGroupRoom()?.id;
    const room = getRoom(roomId);
    if (!room) return res.status(404).json({ error: '房间不存在' });
    if (!isRoomMember(room.id, req.user.id)) return res.status(403).json({ error: '你不在这个房间里' });
    let vobj;
    try {
      vobj = await bili.fetchVideoInfo(bvid);
    } catch {
      vobj = {
        bvid,
        aid: Number(b.aid) || 0,
        cid: Number(b.cid) || 0,
        title: truncate(String(b.title || 'B站视频'), 200),
        cover: String(b.cover || ''),
        author: String(b.author || ''),
        author_mid: 0,
        author_face: '',
        duration: Number(b.duration) || 0,
        description: String(b.description || '').slice(0, 300),
        tname: '',
        stat: { view: Number(b.play) || 0 },
        pubdate: b.pubdate ? Number(new Date(b.pubdate).getTime() / 1000) : Math.floor(Date.now() / 1000)
      };
    }
    bili.saveVideo(vobj, req.user.id);
    const { message, syncError } = await createMessage(room, req.user, 'video', {
      bvid,
      note: truncate(String(b.note || ''), 100),
      title: vobj.title || '',
      cover: vobj.cover || '',
      author: vobj.author || '',
      duration: vobj.duration || 0,
      aid: vobj.aid || 0,
      cid: vobj.cid || 0,
      tname: vobj.tname || '',
      stat: vobj.stat || {}
    });
    res.json(syncError ? { message, video: vobj, syncError } : { message, video: vobj });
  })
);

// ---------- 片库（内置影视源） ----------
function mediaSourceOf(req) {
  return String(req.query.source || '').trim().toLowerCase() === 'hlw' ? 'hlw' : 'mdtv';
}

app.get(
  '/api/media/channels',
  auth,
  wrap(async (req, res) => {
    try {
      const source = mediaSourceOf(req);
      res.json({ channels: await media.channels(source), source: { ...media.sourceInfo(source), key: source } });
    } catch (e) {
      res.status(502).json({ error: e.message });
    }
  })
);

// 片库封面/频道图代理：CDN 返回 data:image/...;base64 文本，这里解码成真实图片字节
// 不挂 auth：<img> 加载不会带 Authorization 头；仅允许 n123dx.xyz 及其子域，避免 SSRF
app.get(
  '/api/media/image',
  wrap(async (req, res) => {
    try {
      const img = await media.fetchMediaImage(req.query.url);
      res.setHeader('Content-Type', img.type);
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.send(img.bytes);
    } catch (e) {
      res.status(502).json({ error: e.message || '片库图片加载失败' });
    }
  })
);

app.get(
  '/api/media/list',
  auth,
  wrap(async (req, res) => {
    try {
      const source = mediaSourceOf(req);
      const rawChannel = String(req.query.channel || '').trim();
      if (!rawChannel) return res.status(400).json({ error: '缺少频道' });
      if (source !== 'hlw' && !Number.isFinite(Number(rawChannel))) return res.status(400).json({ error: '缺少频道' });
      const data = await media.listVideos({
        source,
        channel: source === 'hlw' ? rawChannel : Number(rawChannel),
        page: Number(req.query.page) || 1,
        size: Number(req.query.size) || 24
      });
      res.json(data);
    } catch (e) {
      res.status(502).json({ error: e.message });
    }
  })
);

app.get(
  '/api/media/search',
  auth,
  wrap(async (req, res) => {
    try {
      const source = mediaSourceOf(req);
      const keyword = String(req.query.q || '').trim();
      if (!keyword) return res.status(400).json({ error: '缺少搜索关键词' });
      const data = await media.searchVideos({
        source,
        keyword,
        page: Number(req.query.page) || 1,
        size: Number(req.query.size) || 24
      });
      res.json({ ...data, keyword });
    } catch (e) {
      res.status(502).json({ error: e.message });
    }
  })
);

app.get(
  '/api/media/resolve',
  auth,
  wrap(async (req, res) => {
    try {
      const source = mediaSourceOf(req);
      const video = await media.resolveVideo({
        source,
        id: req.query.id,
        channel: req.query.channel,
        keyword: req.query.keyword || '',
        page: Number(req.query.page) || 1,
        size: Number(req.query.size) || 24
      });
      res.json({ video });
    } catch (e) {
      res.status(502).json({ error: e.message });
    }
  })
);

// 用户上传的周五夜照片
app.use('/uploads', express.static(path.join(DATA_DIR, 'uploads'), { maxAge: '30d', immutable: true, fallthrough: true }));

// API 404
app.use('/api', (req, res) => res.status(404).json({ error: '接口不存在' }));

app.use(express.static(PUBLIC_DIR, { maxAge: 0, etag: true, index: 'index.html' }));
app.get('*', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

// 错误处理
app.use((err, req, res, next) => {
  console.error('[error]', err);
  if (res.headersSent) return next(err);
  const msg = err?.type === 'entity.parse.failed' ? '请求体不是合法 JSON' : err.message || '服务器开小差了';
  res.status(400).json({ error: msg });
});

const { seedIfEmpty, warmupFeeds } = await import('./seed.js');
await seedIfEmpty();

// 老版本种子账号迁移到固定邀请码账号：456→gby(管理员)、laok→pxj、azhe→mxc，多余演示账号合并后清理
function mergeLegacyUser(fromId, toId) {
  if (!fromId || !toId || fromId === toId) return;
  db.prepare('UPDATE messages SET user_id = ? WHERE user_id = ?').run(toId, fromId);
  db.prepare('UPDATE videos SET shared_by = ? WHERE shared_by = ?').run(toId, fromId);
  db.prepare('UPDATE videos SET last_shared_by = ? WHERE last_shared_by = ?').run(toId, fromId);
  db.prepare('UPDATE notifications SET user_id = ? WHERE user_id = ?').run(toId, fromId);
  db.prepare('UPDATE custom_sources SET added_by = ? WHERE added_by = ?').run(toId, fromId);
  db.prepare('UPDATE rooms SET created_by = ? WHERE created_by = ?').run(toId, fromId);
  db.prepare(
    'INSERT OR IGNORE INTO room_members (room_id, user_id, joined_at, last_read_id) SELECT room_id, ?, joined_at, last_read_id FROM room_members WHERE user_id = ?'
  ).run(toId, fromId);
  db.prepare('DELETE FROM room_members WHERE user_id = ?').run(fromId);
  db.prepare('UPDATE OR IGNORE friday_checkins SET user_id = ? WHERE user_id = ?').run(toId, fromId);
  db.prepare('DELETE FROM friday_checkins WHERE user_id = ?').run(fromId);
  db.prepare('UPDATE OR IGNORE digests SET user_id = ? WHERE user_id = ?').run(toId, fromId);
  db.prepare('DELETE FROM digests WHERE user_id = ?').run(fromId);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(fromId);
  db.prepare('DELETE FROM users WHERE id = ?').run(fromId);
}

function migrateLegacyInviteAccounts() {
  const legacyMap = [
    ['456', 'gby'],
    ['laok', 'pxj'],
    ['azhe', 'mxc'],
    ['dapeng', 'mxc'],
    ['xiaolu', 'gby']
  ];
  for (const [oldName, targetName] of legacyMap) {
    const oldUser = getUserByUsername(oldName);
    if (!oldUser) continue;
    const preset = FIXED_INVITES.find((x) => x.code === targetName);
    const targetUser = getUserByUsername(targetName);
    if (!targetUser) {
      db.prepare('UPDATE users SET username = ?, nickname = ?, role = ? WHERE id = ?').run(
        targetName,
        preset.nickname,
        preset.role,
        oldUser.id
      );
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(oldUser.id);
      db.prepare('DELETE FROM invites WHERE lower(code) = ?').run(oldName);
    } else {
      mergeLegacyUser(oldUser.id, targetUser.id);
    }
  }
  db.prepare("UPDATE users SET role = 'admin' WHERE lower(username) = 'gby'").run();
  db.prepare("UPDATE users SET role = 'member' WHERE lower(username) != 'gby' AND role = 'admin'").run();
  db.prepare("DELETE FROM invites WHERE lower(code) NOT IN ('gby', 'pxj', 'mxc')").run();
}
migrateLegacyInviteAccounts();

const server = http.createServer(app);
initWS(server);
matrixMod.initMatrix();

server.listen(PORT, HOST, () => {
  console.log(`🐭 鼠窝 Nest 跑起来了: http://localhost:${PORT}`);
  console.log(`   数据目录: ${process.env.NEST_DATA_DIR || path.join(ROOT, 'data')}`);
  console.log(`   Rust 雷达: ${feeds.findRadarBin() || '未找到（先 npm run radar:build）'}`);
  if (process.env.NEST_NO_AUTO_FETCH !== '1') warmupFeeds().catch((e) => console.warn('[warmup]', e.message));
  digestMod.startScheduler();
  githubRadar.startScheduler();
});

export { app, server };