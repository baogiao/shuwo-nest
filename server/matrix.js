import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  db,
  DATA_DIR,
  getMeta,
  setMeta,
  getUserByUsername,
  getUserById,
  createUser,
  getGroupRoom,
  addRoomMember,
  insertMessage,
  hydrateMessage,
  findMessageByClientId,
  findMessageByMatrixEventId,
  setMessageMatrixEventId
} from './db.js';
import { bus } from './bus.js';
import { nowISO, hashPassword, randomId, sleep } from './util.js';
import { FIXED_INVITES } from './fixed-invites.js';
import * as friday from './friday.js';
import * as feedback from './feedback.js';
import * as webpush from './webpush.js';

const DEFAULT_HOMESERVER = 'https://exarius.org';
const PHOTO_DIR = path.join(DATA_DIR, 'uploads', 'friday');
const STICKER_DIR = path.join(DATA_DIR, 'uploads', 'stickers');
const MATRIX_COMMENT_EVENT = 'com.shuwo.friday';
const MATRIX_UPDATE_EVENT = 'com.shuwo.update';
const MATRIX_FEEDBACK_EVENT = 'com.shuwo.feedback';
const MATRIX_WEBPUSH_EVENT = 'com.shuwo.webpush';
const UPDATE_BOT_USER_ID = '@shuwo_updater_e3a6:exarius.org';

let syncAbort = null;
let syncRunning = false;
let syncLoopPromise = null;
let pendingRegistration = null;
let syncStatus = { state: 'disabled', error: '', lastSyncAt: null };

function readCfg() {
  const hs = getMeta('matrix.homeserver', '');
  const token = getMeta('matrix.access_token', '');
  const userId = getMeta('matrix.user_id', '');
  if (!hs || !token || !userId) return null;
  return {
    hs: hs.replace(/\/+$/, ''),
    token,
    userId,
    deviceId: getMeta('matrix.device_id', ''),
    roomId: getMeta('matrix.room_id', ''),
    roomName: getMeta('matrix.room_name', ''),
    since: getMeta('matrix.since', ''),
    localUsername: getMeta('matrix.local_username', ''),
    roomMissing: getMeta('matrix.room_missing', '') === '1'
  };
}

function saveCfg(cfg) {
  setMeta('matrix.homeserver', cfg.hs || '');
  setMeta('matrix.access_token', cfg.token || '');
  setMeta('matrix.user_id', cfg.userId || '');
  setMeta('matrix.device_id', cfg.deviceId || '');
  if (cfg.roomId !== undefined) setMeta('matrix.room_id', cfg.roomId || '');
  if (cfg.roomName !== undefined) setMeta('matrix.room_name', cfg.roomName || '');
  if (cfg.since !== undefined) setMeta('matrix.since', cfg.since || '');
  if (cfg.localUsername !== undefined) setMeta('matrix.local_username', cfg.localUsername || '');
  if (cfg.roomMissing !== undefined) setMeta('matrix.room_missing', cfg.roomMissing ? '1' : '');
}

function clearCfg() {
  for (const k of [
    'matrix.homeserver',
    'matrix.access_token',
    'matrix.user_id',
    'matrix.device_id',
    'matrix.room_id',
    'matrix.room_name',
    'matrix.since',
    'matrix.local_username',
    'matrix.room_missing',
    'matrix.last_error',
    'matrix.last_sync'
  ]) {
    try { db.prepare('DELETE FROM meta WHERE k = ?').run(k); } catch {}
  }
}

class MatrixError extends Error {
  constructor(message, status = 0, errcode = '', body = null) {
    super(message);
    this.name = 'MatrixError';
    this.status = status;
    this.errcode = errcode;
    this.body = body;
  }
}

export function friendlyError(err) {
  if (!err) return '同步出错了';
  const code = err.errcode || '';
  const map = {
    M_FORBIDDEN: 'Matrix 服务器拒绝了这次操作（权限或账号状态不够）',
    M_UNKNOWN_TOKEN: 'Matrix 登录已失效，请在设置里重新登录',
    M_MISSING_TOKEN: 'Matrix 登录已失效，请重新登录',
    M_USER_DEACTIVATED: '这个 Matrix 账号已停用',
    M_USER_IN_USE: '这个用户名已经有人注册了，换一个',
    M_INVALID_USERNAME: '用户名格式不对，尽量用小写字母、数字和下划线',
    M_EXCLUSIVE: '这个邮箱已经被注册过了',
    M_THREEPID_IN_USE: '这个邮箱已经注册过 Matrix 账号',
    M_PASSWORD_NO_UPPERCASE: 'exarius 要求密码至少 15 位，且同时包含大写字母、小写字母、数字和符号',
    M_PASSWORD_NO_LOWERCASE: 'exarius 要求密码至少 15 位，且同时包含大写字母、小写字母、数字和符号',
    M_PASSWORD_NO_DIGIT: 'exarius 要求密码至少 15 位，且同时包含大写字母、小写字母、数字和符号',
    M_PASSWORD_NO_SYMBOL: 'exarius 要求密码至少 15 位，且同时包含大写字母、小写字母、数字和符号',
    M_WEAK_PASSWORD: 'exarius 要求密码至少 15 位，且同时包含大写字母、小写字母、数字和符号',
    M_LIMIT_EXCEEDED: '操作太频繁了，等一分钟再试',
    M_UNKNOWN: 'Matrix 服务器没返回有效结果，稍后再试',
    M_NOT_FOUND: '没找到这个房间或用户',
    M_UNRECOGNIZED: 'Matrix 服务器不支持这个操作'
  };
  if (map[code]) return map[code];
  if (err.name === 'AbortError' || err.name === 'TimeoutError') return '连接 Matrix 超时，检查一下网络';
  if (err instanceof TypeError && /fetch|network|Failed/i.test(err.message || '')) return '连不上 Matrix 服务器，检查网络或换个时间再试';
  if (err.message === 'invalid request' || err.message === 'Invalid request') {
    return '请求被服务器拒绝了：exarius 密码需至少 15 位，并同时包含大小写字母、数字和符号';
  }
  return err.message || '同步出错了';
}

function normalizeHomeserver(raw) {
  let s = String(raw || '').trim();
  if (!s) s = DEFAULT_HOMESERVER;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { throw new Error('服务器地址格式不对'); }
  if (!u.hostname) throw new Error('服务器地址格式不对');
  return `${u.protocol}//${u.host}`;
}

async function resolveHomeserver(raw) {
  const base = normalizeHomeserver(raw);
  // 常见 Matrix 服务器走 .well-known 发现；失败就用填写的地址本身
  try {
    const res = await fetchWithTimeout(`${base}/.well-known/matrix/client`, { timeout: 4500 });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      const url = data?.['m.homeserver']?.base_url;
      if (url && /^https?:\/\//i.test(url)) return url.replace(/\/+$/, '');
    }
  } catch {}
  return base;
}

function validateExariusPassword(hs, password) {
  if (!String(hs || '').includes('exarius.org')) return;
  const p = String(password || '');
  const ok = p.length >= 15 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /[0-9]/.test(p) && /[^A-Za-z0-9]/.test(p);
  if (!ok) throw new Error('exarius.org 密码至少 15 位，且必须同时包含大写字母、小写字母、数字和符号，例如 ShuwoNest@2026!');
}

async function fetchWithTimeout(url, { method = 'GET', headers = {}, body, timeout = 15000, signal } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort(); } catch {} }, timeout);
  const onAbort = () => { try { ctrl.abort(); } catch {} };
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    return await fetch(url, { method, headers, body, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

async function mxRequest(hs, token, method, pathname, body, opts = {}) {
  const headers = { Accept: 'application/json', ...(opts.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (body !== undefined && body !== null) {
    if (opts.rawBody) payload = body;
    else {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
  }
  const res = await fetchWithTimeout(`${hs}${pathname}`, {
    method,
    headers,
    body: payload,
    timeout: opts.timeout || 15000,
    signal: opts.signal
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch {}
  if (!res.ok) {
    const errcode = data?.errcode || '';
    const msg = data?.error || `HTTP ${res.status}`;
    throw new MatrixError(msg, res.status, errcode, data);
  }
  return data;
}

function ensureFixedUsers() {
  let group = getGroupRoom();
  if (!group) {
    const info = db
      .prepare("INSERT INTO rooms (type, name, created_by, created_at) VALUES ('group', ?, NULL, ?)")
      .run('鼠窝大本营', nowISO());
    group = db.prepare('SELECT * FROM rooms WHERE id = ?').get(Number(info.lastInsertRowid));
  }
  for (const preset of FIXED_INVITES) {
    let u = getUserByUsername(preset.username);
    if (!u) {
      try {
        u = createUser({
          username: preset.username,
          nickname: preset.nickname,
          avatar: preset.avatar,
          color: preset.color,
          passwordHash: hashPassword(randomId(24)),
          role: preset.role,
          fields: ['battery', 'ai', 'digital']
        });
      } catch (e) {
        u = getUserByUsername(preset.username);
      }
    }
    if (u) addRoomMember(group.id, u.id);
  }
  return group;
}

function localpartOf(userId) {
  const s = String(userId || '');
  const m = /^@([^:]+):/.exec(s);
  return (m ? m[1] : s).toLowerCase();
}

function resolveLocalUser(cfg, sender, nest = {}, isOwnSender = false) {
  ensureFixedUsers();
  let username = '';
  if (nest && nest.username) username = String(nest.username).trim().toLowerCase();
  if (!username && isOwnSender) username = String(cfg.localUsername || '').trim().toLowerCase();
  if (!username) username = localpartOf(sender);
  username = username.replace(/[^a-z0-9_.-]/g, '');
  if (!username) username = 'mx_' + crypto.createHash('sha1').update(String(sender || '')).digest('hex').slice(0, 8);
  let u = getUserByUsername(username);
  if (u) return u;
  const preset = FIXED_INVITES.find((x) => x.username === username);
  if (preset) {
    try {
      u = createUser({
        username: preset.username,
        nickname: preset.nickname,
        avatar: preset.avatar,
        color: preset.color,
        passwordHash: hashPassword(randomId(24)),
        role: preset.role,
        fields: ['battery', 'ai', 'digital']
      });
    } catch { u = getUserByUsername(preset.username); }
  } else {
    const colors = ['#b48cff', '#ff8fa3', '#8ed0ff', '#ffd166'];
    const avatars = ['🐧', '🐰', '🐻', '🐱'];
    try {
      u = createUser({
        username: username.slice(0, 24),
        nickname: nest?.nickname || username.slice(0, 16),
        avatar: nest?.avatar || avatars[Math.floor(Math.random() * avatars.length)],
        color: nest?.color || colors[Math.floor(Math.random() * colors.length)],
        passwordHash: hashPassword(randomId(24)),
        role: 'member',
        fields: ['ai', 'digital']
      });
    } catch { u = getUserByUsername(username.slice(0, 24)); }
  }
  if (u) {
    const g = getGroupRoom();
    if (g) addRoomMember(g.id, u.id);
  }
  return u || null;
}

function roomNameFromJoined(joined) {
  const events = joined?.state?.events || [];
  let name = '';
  for (const ev of events) {
    if (ev?.type === 'm.room.name' && ev?.content?.name) name = String(ev.content.name);
  }
  if (name) return name;
  try {
    if (joined?.summary?.['m.heroes']?.length) return joined.summary['m.heroes'].join('、');
  } catch {}
  return '';
}

function pickJoinedRoom(joinMap) {
  const entries = Object.entries(joinMap || {});
  if (!entries.length) return null;
  const named = entries.find(([, room]) => /鼠窝|nest/i.test(roomNameFromJoined(room)));
  if (named) return { roomId: named[0], name: roomNameFromJoined(named[1]) || '鼠窝' };
  if (entries.length === 1) return { roomId: entries[0][0], name: roomNameFromJoined(entries[0][1]) || '鼠窝' };
  entries.sort((a, b) => {
    const ta = Number(a[1]?.timeline?.events?.slice(-1)?.[0]?.origin_server_ts || 0);
    const tb = Number(b[1]?.timeline?.events?.slice(-1)?.[0]?.origin_server_ts || 0);
    return tb - ta;
  });
  return { roomId: entries[0][0], name: roomNameFromJoined(entries[0][1]) || '鼠窝' };
}

function syncFilter() {
  return JSON.stringify({
    room: {
      timeline: { limit: 50 },
      state: { lazy_load_members: true },
      ephemeral: { not_types: ['*'] },
      account_data: { not_types: ['*'] }
    },
    presence: { not_types: ['*'] },
    account_data: { not_types: ['*'] }
  });
}

async function joinRoom(cfg, roomId) {
  const data = await mxRequest(cfg.hs, cfg.token, 'POST', `/_matrix/client/v3/join/${encodeURIComponent(roomId)}`, {});
  return data?.room_id || roomId;
}

function isFreshEvent(event) {
  const ts = Number(event?.origin_server_ts) || 0;
  if (!ts) return true;
  return Math.abs(Date.now() - ts) < 5 * 60_000;
}

function eventSeen(eventId) {
  if (!eventId) return false;
  return !!db.prepare('SELECT 1 AS ok FROM matrix_seen_events WHERE event_id = ?').get(eventId);
}

function markEventSeen(eventId) {
  if (!eventId) return;
  try {
    db.prepare('INSERT OR IGNORE INTO matrix_seen_events (event_id, ts) VALUES (?, ?)').run(eventId, nowISO());
  } catch {}
}

function cleanupSeenEvents() {
  try {
    const n = db.prepare('SELECT COUNT(*) AS n FROM matrix_seen_events').get().n;
    if (n > 4000) {
      db.exec("DELETE FROM matrix_seen_events WHERE event_id IN (SELECT event_id FROM matrix_seen_events ORDER BY ts ASC LIMIT 1500)");
    }
  } catch {}
}

export function queueNativeNotification({ kind = 'info', title = '', body = '', roomId = null, friday = null, dedupeKey = null } = {}) {
  try {
    if (!title && !body) return;
    db.prepare(
      'INSERT OR IGNORE INTO native_notifications (kind, title, body, room_id, friday, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(kind, String(title).slice(0, 60), String(body).slice(0, 200), roomId ?? null, friday || null, dedupeKey || null, nowISO());
    try {
      const maxRow = db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM native_notifications').get();
      if (Number(maxRow?.m) > 260) {
        db.prepare('DELETE FROM native_notifications WHERE id <= ?').run(Number(maxRow.m) - 220);
      }
    } catch {}
  } catch (e) {
    console.warn('[matrix] queue notification:', e.message);
  }
}

function previewOfContent(type, content = {}) {
  if (type === 'video') return `🎬 ${content.title || content.bvid || 'B站视频'}`;
  if (type === 'item') return `📰 ${content.title || '进展分享'}`;
  if (type === 'sticker') return `[表情] ${content.name || '表情包'}`;
  if (type === 'friday_cancel') return content.text || '取消了周五夜预约';
  return String(content.text || '').slice(0, 120);
}

async function applyIncomingChat(cfg, event) {
  const evId = event?.event_id;
  if (!evId) return;
  if (eventSeen(evId)) return;
  const content = event.content || {};
  const nest = content.nest && typeof content.nest === 'object' ? content.nest : null;
  const clientId = nest?.clientId ? String(nest.clientId) : null;

  if (clientId) {
    const existing = findMessageByClientId(clientId);
    if (existing) {
      if (!existing.matrix_event_id) setMessageMatrixEventId(existing.id, evId);
      markEventSeen(evId);
      return;
    }
  }
  const existingByEvent = findMessageByMatrixEventId(evId);
  if (existingByEvent) {
    markEventSeen(evId);
    return;
  }

  let type = 'text';
  let msgContent = null;
  if (nest) {
    const k = String(nest.kind || 'text');
    if (!['text', 'video', 'item', 'friday_cancel', 'sticker'].includes(k)) return;
    type = k;
    msgContent = nest.content && typeof nest.content === 'object' ? { ...nest.content } : {};
  } else if (content.msgtype === 'm.text' || content.msgtype === 'm.emote' || content.msgtype === 'm.notice') {
    type = 'text';
    msgContent = { text: String(content.body || '').slice(0, 4000) };
  } else {
    // 不认识的图片/文件等事件先忽略，避免污染聊天记录
    return;
  }
  if (type === 'text' && !String(msgContent.text || '').trim()) {
    markEventSeen(evId);
    return;
  }
  if (type === 'sticker') {
    if (msgContent.mxc) {
      try {
        msgContent.url = await downloadMxcSticker(cfg, msgContent.mxc, msgContent.mime || '');
      } catch (e) {
        console.warn('[matrix] sticker download:', e.message);
        markEventSeen(evId);
        return;
      }
    }
    delete msgContent.mxc;
    if (!/^\/uploads\/stickers\//.test(String(msgContent.url || ''))) {
      markEventSeen(evId);
      return;
    }
    msgContent.stickerId = 0;
  }

  const isOwnSender = event.sender === cfg.userId;
  const user = resolveLocalUser(cfg, event.sender, nest || {}, isOwnSender);
  if (!user) return;
  const room = getGroupRoom();
  if (!room) return;
  const tsNum = Number(event.origin_server_ts) || Date.now();
  const createdAt = new Date(tsNum).toISOString();
  const row = insertMessage({
    roomId: room.id,
    userId: user.id,
    type,
    content: msgContent,
    clientId,
    matrixEventId: evId,
    createdAt
  });
  const message = hydrateMessage(row);
  bus.emit('room:message', { roomId: room.id, message });
  if (!isOwnSender && isFreshEvent(event)) {
    queueNativeNotification({
      kind: 'message',
      title: user.nickname || user.username,
      body: previewOfContent(type, msgContent),
      roomId: room.id,
      dedupeKey: `mx-msg-${evId}`
    });
  }
  markEventSeen(evId);
}

function applyRedaction(cfg, event) {
  const target = event?.redacts || event?.content?.redacts;
  if (!target) return;
  if (eventSeen(event.event_id)) return;
  const row = findMessageByMatrixEventId(target);
  if (row && !row.revoked) {
    db.prepare("UPDATE messages SET revoked = 1, content = '{}' WHERE id = ?").run(row.id);
    bus.emit('message:revoked', { roomId: row.room_id, messageId: row.id });
  }
  markEventSeen(event.event_id);
}

async function downloadMxcSticker(cfg, mxc, hintMime = '') {
  const m = /^mxc:\/\/([^/]+)\/(.+)$/.exec(String(mxc || ''));
  if (!m) throw new Error('表情地址格式不对');
  const serverName = m[1];
  const mediaId = m[2];
  const url = `${cfg.hs}/_matrix/client/v1/media/download/${encodeURIComponent(serverName)}/${encodeURIComponent(mediaId)}`;
  const res = await fetchWithTimeout(url, {
    headers: { Authorization: `Bearer ${cfg.token}` },
    timeout: 30000
  });
  if (!res.ok) throw new Error(`下载表情失败 HTTP ${res.status}`);
  const ct = String(res.headers.get('content-type') || hintMime || 'image/gif').toLowerCase();
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error('表情是空的');
  if (buf.length > 8 * 1024 * 1024) throw new Error('表情超过 8MB');
  const ext = ct.includes('gif') ? 'gif' : ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
  fs.mkdirSync(STICKER_DIR, { recursive: true });
  const hash = crypto.createHash('sha1').update(`${serverName}/${mediaId}`).digest('hex').slice(0, 20);
  const name = `mx-${hash}.${ext}`;
  const fp = path.join(STICKER_DIR, name);
  if (!fs.existsSync(fp)) fs.writeFileSync(fp, buf);
  return `/uploads/stickers/${name}`;
}

async function downloadMxc(cfg, mxc) {
  const m = /^mxc:\/\/([^/]+)\/(.+)$/.exec(String(mxc || ''));
  if (!m) throw new Error('图片地址格式不对');
  const serverName = m[1];
  const mediaId = m[2];
  const url = `${cfg.hs}/_matrix/client/v1/media/download/${encodeURIComponent(serverName)}/${encodeURIComponent(mediaId)}`;
  const res = await fetchWithTimeout(url, {
    headers: { Authorization: `Bearer ${cfg.token}` },
    timeout: 30000
  });
  if (!res.ok) throw new Error(`下载照片失败 HTTP ${res.status}`);
  const ct = String(res.headers.get('content-type') || 'image/jpeg').toLowerCase();
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error('照片是空的');
  if (buf.length > 8 * 1024 * 1024) throw new Error('照片超过 8MB');
  const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
  fs.mkdirSync(PHOTO_DIR, { recursive: true });
  const hash = crypto.createHash('sha1').update(`${serverName}/${mediaId}`).digest('hex').slice(0, 16);
  const name = `mx-${hash}-${Date.now().toString(36)}.${ext}`;
  fs.writeFileSync(path.join(PHOTO_DIR, name), buf);
  return `/uploads/friday/${name}`;
}

async function uploadMxc(cfg, buf, contentType = 'image/jpeg', filename = 'photo.jpg') {
  const res = await fetchWithTimeout(`${cfg.hs}/_matrix/media/v3/upload?filename=${encodeURIComponent(filename)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': contentType
    },
    body: buf,
    timeout: 30000
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.content_uri) throw new Error(data?.error || `上传媒体失败 HTTP ${res.status}`);
  return data.content_uri;
}

function fridayLabel(fridayStr) {
  const parts = String(fridayStr || '').split('-');
  if (parts.length < 3) return String(fridayStr || '');
  return `${Number(parts[1])}月${Number(parts[2])}日`;
}

async function applyFridayEvent(cfg, event) {
  const evId = event?.event_id;
  if (!evId || eventSeen(evId)) return;
  const c = event.content || {};
  const action = String(c.action || '');
  const isOwnSender = event.sender === cfg.userId;
  const user = resolveLocalUser(cfg, event.sender, c, isOwnSender);
  if (!user) { markEventSeen(evId); return; }
  const label = fridayLabel(c.friday);
  let changed = false;
  let kind = action;

  try {
    if (action === 'checkin_upsert') {
      changed = friday.applyRemoteCheckin(user.id, c);
      if (changed) {
        bus.emit('friday:update', { friday: c.friday, userId: user.id, kind: 'checkin' });
        if (!isOwnSender && isFreshEvent(event)) {
          const bits = [];
          if (Number(c.bottles) > 0) bits.push(`${c.bottles} 瓶`);
          if (Number(c.eat_minutes) > 0) bits.push(`${c.eat_minutes} 分钟`);
          if (c.food) bits.push(String(c.food));
          queueNativeNotification({
            kind: 'friday',
            title: `${user.nickname} 更新了 ${label} 战况`,
            body: bits.join(' · ') || '点进来看看',
            friday: c.friday,
            dedupeKey: `mx-fri-${evId}`
          });
        }
      }
    } else if (action === 'checkin_delete') {
      changed = friday.applyRemoteDeleteCheckin(user.id, c.friday);
      if (changed) {
        bus.emit('friday:update', { friday: c.friday, userId: user.id, kind: 'checkin' });
        if (!isOwnSender && isFreshEvent(event)) {
          queueNativeNotification({
            kind: 'friday',
            title: `${user.nickname} 删除了 ${label} 的打卡`,
            body: '周五夜战况已更新',
            friday: c.friday,
            dedupeKey: `mx-fri-${evId}`
          });
        }
      }
    } else if (action === 'reserve') {
      changed = friday.applyRemoteReservation(user.id, c.friday, true);
      bus.emit('friday:update', { friday: c.friday, userId: user.id, kind: 'reserve' });
      if (changed && !isOwnSender && isFreshEvent(event)) {
        queueNativeNotification({
          kind: 'friday',
          title: `${user.nickname} 预约了 ${label} 周五夜`,
          body: '点击打开鼠窝看看战况',
          friday: c.friday,
          dedupeKey: `mx-fri-${evId}`
        });
      }
    } else if (action === 'reserve_cancel') {
      changed = friday.applyRemoteReservation(user.id, c.friday, false);
      const room = getGroupRoom();
      let announcedRow = null;
      const clientId = c.message?.clientId || null;
      if (room && c.message?.text) {
        const exists = clientId ? findMessageByClientId(clientId) : null;
        if (!exists) {
          announcedRow = insertMessage({
            roomId: room.id,
            userId: user.id,
            type: 'friday_cancel',
            content: { friday: c.friday, text: String(c.message.text) },
            clientId,
            createdAt: c.message.createdAt || nowISO()
          });
          const message = hydrateMessage(announcedRow);
          bus.emit('room:message', { roomId: room.id, message });
          if (!isOwnSender && isFreshEvent(event)) {
            queueNativeNotification({
              kind: 'message',
              title: user.nickname,
              body: previewOfContent('friday_cancel', { text: String(c.message.text) }),
              roomId: room.id,
              friday: c.friday,
              dedupeKey: `mx-msg-${evId}`
            });
          }
        }
      }
      bus.emit('friday:update', { friday: c.friday, userId: user.id, kind: 'reserve_cancel' });
    } else if (action === 'photo') {
      const clientId = String(c.client_id || '').trim();
      const mxc = String(c.mxc || '').trim();
      if (clientId && mxc && !friday.getFridayPhotoByClientId(clientId)) {
        const localUrl = await downloadMxc(cfg, mxc);
        changed = friday.applyRemotePhoto({
          userId: user.id,
          friday: c.friday,
          clientId,
          url: localUrl,
          caption: c.caption || '',
          createdAt: c.created_at || new Date(Number(event.origin_server_ts) || Date.now()).toISOString(),
          mxc
        });
      }
      if (changed) {
        bus.emit('friday:update', { friday: c.friday, userId: user.id, kind: 'photo' });
        if (!isOwnSender && isFreshEvent(event)) {
          queueNativeNotification({
            kind: 'friday',
            title: `${user.nickname} 上传了 ${label} 精彩回顾`,
            body: c.caption || '新照片来了，点进来看看',
            friday: c.friday,
            dedupeKey: `mx-fri-${evId}`
          });
        }
      }
    } else if (action === 'photo_delete') {
      changed = friday.applyRemoteDeletePhoto(c.client_id);
      if (changed) {
        bus.emit('friday:update', { friday: c.friday, userId: user.id, kind: 'photo' });
      }
    }
  } catch (e) {
    console.warn('[matrix] apply friday event:', action, e.message);
  }
  markEventSeen(evId);
}

async function applyFeedbackEvent(cfg, event) {
  const evId = event?.event_id;
  if (!evId || eventSeen(evId)) return;
  const c = event.content || {};
  const isOwnSender = event.sender === cfg.userId;
  const user = resolveLocalUser(cfg, event.sender, c, isOwnSender);
  if (!user) { markEventSeen(evId); return; }
  try {
    const res = feedback.applyRemoteFeedback(user.id, c);
    if (res.changed) {
      bus.emit('feedback:update', { count: feedback.countFeedback(), item: res.item });
    }
  } catch (e) {
    console.warn('[matrix] apply feedback event:', e.message);
  }
  markEventSeen(evId);
}

async function applyWebPushEvent(cfg, event) {
  const evId = event?.event_id;
  if (!evId || eventSeen(evId)) return;
  const c = event.content || {};
  const isOwnSender = event.sender === cfg.userId;
  const user = resolveLocalUser(cfg, event.sender, c, isOwnSender);
  // 只接受窝主同步的离线推送配置，普通成员的事件直接忽略
  if (!user || user.role !== 'admin') {
    markEventSeen(evId);
    return;
  }
  try {
    const res = webpush.applyRemoteWebPushConfig(c, user.username);
    if (res.changed) {
      bus.emit('webpush:update', {
        action: res.action || 'save',
        updatedBy: user.username,
        updatedAt: c.updatedAt || 0
      });
    }
  } catch (e) {
    console.warn('[matrix] apply webpush event:', e.message);
  }
  markEventSeen(evId);
}

async function applyRoomEvent(cfg, roomId, event) {
  if (!event || !event.type) return;
  if (event.type === 'm.room.message') {
    await applyIncomingChat(cfg, event);
  } else if (event.type === 'm.room.redaction') {
    applyRedaction(cfg, event);
  } else if (event.type === MATRIX_COMMENT_EVENT) {
    await applyFridayEvent(cfg, event);
  } else if (event.type === MATRIX_FEEDBACK_EVENT) {
    await applyFeedbackEvent(cfg, event);
  } else if (event.type === MATRIX_WEBPUSH_EVENT) {
    await applyWebPushEvent(cfg, event);
  } else if (event.type === MATRIX_UPDATE_EVENT) {
    applyUpdateEvent(event);
  }
}

function normalizeUpdateManifest(input = {}, event = null) {
  const versionCode = Math.floor(Number(input.versionCode) || 0);
  const versionName = String(input.versionName || '').trim().slice(0, 24);
  const apkUrl = String(input.apkUrl || '').trim().slice(0, 1000);
  if (!versionCode || versionCode < 1 || !versionName || !/^https:\/\//i.test(apkUrl)) return null;
  const sha256 = String(input.sha256 || '').trim().toLowerCase();
  return {
    versionCode,
    versionName,
    apkUrl,
    sha256: /^[a-f0-9]{64}$/.test(sha256) ? sha256 : '',
    size: Math.max(0, Math.floor(Number(input.size) || 0)),
    changelog: String(input.changelog || '').trim().slice(0, 800),
    publishedAt: Math.floor(Number(input.publishedAt) || Number(event?.origin_server_ts) || Date.now()),
    eventId: String(input.eventId || event?.event_id || '')
  };
}

function readLatestUpdate() {
  try {
    const raw = getMeta('update.latest', '');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return normalizeUpdateManifest(parsed, null);
  } catch {
    return null;
  }
}

function applyUpdateEvent(event) {
  const evId = event?.event_id;
  if (!evId || eventSeen(evId)) return;
  // 只信任鼠窝更新助手发到同步房间的事件，避免普通成员伪造升级弹窗
  if (event.sender !== UPDATE_BOT_USER_ID) {
    markEventSeen(evId);
    return;
  }
  const latest = normalizeUpdateManifest(event.content || {}, event);
  if (!latest) return;
  const cur = readLatestUpdate();
  const newer = !cur
    || latest.versionCode > cur.versionCode
    || (latest.versionCode === cur.versionCode && (latest.publishedAt || 0) >= (cur.publishedAt || 0));
  if (newer) {
    setMeta('update.latest', JSON.stringify(latest));
    queueNativeNotification({
      kind: 'update',
      title: `发现新版本 v${latest.versionName}`,
      body: latest.changelog || '点开鼠窝下载安装新版本',
      dedupeKey: `update:${latest.versionCode}:${latest.eventId}`
    });
    bus.emit('update:available', { latest });
  }
  markEventSeen(evId);
}

export function updateStatus() {
  const cfg = readCfg();
  return {
    latest: readLatestUpdate(),
    botUserId: UPDATE_BOT_USER_ID,
    matrixLoggedIn: !!cfg,
    matrixRoomId: cfg?.roomId || '',
    matrixRoomName: cfg?.roomName || ''
  };
}

export async function inviteUpdateBot(currentUser = null) {
  const cfg = readCfg();
  if (!cfg) throw new Error('先登录 Matrix');
  if (!cfg.roomId) throw new Error('还没选中同步房间，先选一个已有房间');
  if (cfg.userId === UPDATE_BOT_USER_ID) throw new Error('当前就是更新助手账号，不用邀请自己');
  try {
    await mxRequest(cfg.hs, cfg.token, 'POST', `/_matrix/client/v3/rooms/${encodeURIComponent(cfg.roomId)}/invite`, { user_id: UPDATE_BOT_USER_ID }, { timeout: 15000 });
  } catch (e) {
    const code = e?.errcode || '';
    const rawMsg = String(e?.message || '');
    if (code === 'M_FORBIDDEN' && /already|in room|member/i.test(rawMsg)) {
      return { ok: true, already: true, botUserId: UPDATE_BOT_USER_ID, ...status(currentUser) };
    }
    if (code === 'M_FORBIDDEN') {
      throw new Error(`拉更新助手失败：房间权限受限或助手账号不存在（服务器原话：${rawMsg || 'M_FORBIDDEN'}）`);
    }
    if (code === 'M_UNKNOWN_TOKEN' || code === 'M_MISSING_TOKEN') throw new Error('Matrix 登录已失效，请断开同步账号后重新登录');
    throw new Error(friendlyError(e));
  }
  return { ok: true, already: false, botUserId: UPDATE_BOT_USER_ID, ...status(currentUser) };
}

export async function publishUpdate(currentUser = null, input = {}) {
  const cfg = readCfg();
  if (!cfg) throw new Error('先登录 Matrix');
  if (!cfg.roomId) throw new Error('还没选中同步房间，先选一个已有房间');
  const latest = normalizeUpdateManifest(input, null);
  if (!latest) throw new Error('更新信息不完整：版本号、版本名和 https APK 地址都要有');
  const txid = `nest-upd-${Date.now()}-${randomId(6)}`;
  let data;
  try {
    data = await mxRequest(
      cfg.hs,
      cfg.token,
      'PUT',
      `/_matrix/client/v3/rooms/${encodeURIComponent(cfg.roomId)}/send/${encodeURIComponent(MATRIX_UPDATE_EVENT)}/${encodeURIComponent(txid)}`,
      latest,
      { timeout: 15000 }
    );
  } catch (e) {
    if (e?.errcode === 'M_FORBIDDEN') throw new Error('当前账号没有在这个房间发更新消息的权限');
    throw new Error(friendlyError(e));
  }
  latest.eventId = data?.event_id || latest.eventId;
  latest.publishedAt = Date.now();
  const cur = readLatestUpdate();
  if (!cur || latest.versionCode >= cur.versionCode) {
    setMeta('update.latest', JSON.stringify(latest));
    bus.emit('update:available', { latest });
    return { ok: true, latest };
  }
  return { ok: true, latest: cur, olderIgnored: true };
}

async function fetchFreshRoom(cfg, roomId) {
  try {
    const qs = new URLSearchParams();
    qs.set('timeout', '0');
    qs.set('filter', syncFilter());
    const fresh = await mxRequest(cfg.hs, cfg.token, 'GET', `/_matrix/client/v3/sync?${qs.toString()}`, null, { timeout: 20000 });
    const joined = fresh?.rooms?.join?.[roomId];
    if (joined) {
      if (!cfg.roomName) {
        cfg.roomName = roomNameFromJoined(joined) || '鼠窝';
        setMeta('matrix.room_name', cfg.roomName);
      }
      const timeline = joined.timeline?.events || [];
      for (const ev of timeline.slice(-100)) await applyRoomEvent(cfg, roomId, ev);
    }
    if (fresh?.next_batch) {
      setMeta('matrix.since', fresh.next_batch);
      cfg.since = fresh.next_batch;
      return fresh.next_batch;
    }
  } catch (e) {
    console.warn('[matrix] 新加入房间补历史失败:', friendlyError(e));
  }
  return null;
}

async function processSync(cfg, data) {
  let overrideSince = null;
  const inviteIds = Object.keys(data?.rooms?.invite || {});
  for (const invRoomId of inviteIds) {
    if (cfg.roomId && cfg.roomId !== invRoomId) continue;
    try {
      const joinedId = await joinRoom(cfg, invRoomId);
      if (!cfg.roomId) {
        cfg.roomId = joinedId;
        cfg.roomMissing = false;
        saveCfg(cfg);
        console.log('[matrix] 已自动接受邀请并加入房间', joinedId);
        overrideSince = await fetchFreshRoom(cfg, joinedId);
      }
    } catch (e) {
      console.warn('[matrix] 自动加入邀请房间失败:', friendlyError(e));
    }
  }

  const joinMap = data?.rooms?.join || {};
  if (!cfg.roomId) {
    const picked = pickJoinedRoom(joinMap);
    if (picked) {
      cfg.roomId = picked.roomId;
      cfg.roomName = picked.name || '鼠窝';
      cfg.roomMissing = false;
      saveCfg(cfg);
      console.log('[matrix] 发现房间:', cfg.roomId, cfg.roomName);
    } else if (!cfg.roomId) {
      cfg.roomMissing = true;
      setMeta('matrix.room_missing', '1');
    }
  }

  if (cfg.roomId) {
    const joined = joinMap[cfg.roomId];
    if (joined) {
      if (cfg.roomMissing) {
        cfg.roomMissing = false;
        setMeta('matrix.room_missing', '');
      }
      if (!cfg.roomName) {
        cfg.roomName = roomNameFromJoined(joined) || '鼠窝';
        setMeta('matrix.room_name', cfg.roomName);
      }
      const timeline = joined.timeline?.events || [];
      for (const ev of timeline) {
        await applyRoomEvent(cfg, cfg.roomId, ev);
      }
    } else {
      // 增量 sync 在没有新事件时不会返回已加入房间，这里不能误判为掉房
      const picked = pickJoinedRoom(joinMap);
      if (picked && picked.roomId !== cfg.roomId) {
        cfg.roomId = picked.roomId;
        cfg.roomName = picked.name || '鼠窝';
        cfg.roomMissing = false;
        saveCfg(cfg);
        const timeline = joinMap[picked.roomId]?.timeline?.events || [];
        for (const ev of timeline) await applyRoomEvent(cfg, cfg.roomId, ev);
      }
    }
  }

  if (overrideSince) {
    // 刚补过新房间的历史，since 已经写入 fresh next_batch
    cfg.since = overrideSince;
  } else if (data?.next_batch) {
    setMeta('matrix.since', data.next_batch);
    cfg.since = data.next_batch;
  }
  cleanupSeenEvents();
}

function stopSyncLoop() {
  syncRunning = false;
  if (syncAbort) {
    try { syncAbort.abort(); } catch {}
    syncAbort = null;
  }
}

function startSyncLoop() {
  stopSyncLoop();
  const cfg0 = readCfg();
  if (!cfg0) {
    syncStatus = { state: 'disabled', error: '', lastSyncAt: null };
    return;
  }
  const ctrl = new AbortController();
  syncAbort = ctrl;
  syncRunning = true;
  syncStatus = { state: 'connecting', error: getMeta('matrix.last_error', '') || '', lastSyncAt: getMeta('matrix.last_sync', null) || null };
  syncLoopPromise = (async () => {
    while (!ctrl.signal.aborted && syncRunning) {
      const cfg = readCfg();
      if (!cfg) break;
      try {
        const qs = new URLSearchParams();
        qs.set('timeout', '25000');
        if (cfg.since) qs.set('since', cfg.since);
        qs.set('filter', syncFilter());
        const data = await mxRequest(cfg.hs, cfg.token, 'GET', `/_matrix/client/v3/sync?${qs.toString()}`, null, {
          timeout: 40000,
          signal: ctrl.signal
        });
        if (ctrl.signal.aborted) break;
        await processSync(cfg, data || {});
        const latest = readCfg();
        syncStatus = {
          state: 'connected',
          error: '',
          lastSyncAt: nowISO(),
          roomMissing: !!latest?.roomMissing
        };
        setMeta('matrix.last_sync', nowISO());
        setMeta('matrix.last_error', '');
      } catch (e) {
        if (ctrl.signal.aborted || e?.name === 'AbortError') break;
        const msg = friendlyError(e);
        console.warn('[matrix] sync:', msg);
        syncStatus = { state: 'error', error: msg, lastSyncAt: syncStatus.lastSyncAt || getMeta('matrix.last_sync', null) || null };
        try { setMeta('matrix.last_error', msg); } catch {}
        if (e?.errcode === 'M_UNKNOWN_TOKEN' || e?.errcode === 'M_MISSING_TOKEN') {
          stopSyncLoop();
          syncStatus = { state: 'error', error: msg, lastSyncAt: syncStatus.lastSyncAt || null };
          break;
        }
        await sleep(3000);
      }
    }
    syncRunning = false;
  })();
}

async function initialSync(cfg, { applyEvents = true } = {}) {
  const qs = new URLSearchParams();
  qs.set('timeout', '0');
  qs.set('filter', syncFilter());
  let data = await mxRequest(cfg.hs, cfg.token, 'GET', `/_matrix/client/v3/sync?${qs.toString()}`, null, { timeout: 20000 });

  const inviteIds = Object.keys(data?.rooms?.invite || {});
  for (const invRoomId of inviteIds) {
    if (cfg.roomId && cfg.roomId !== invRoomId) continue;
    try {
      const joinedId = await joinRoom(cfg, invRoomId);
      console.log('[matrix] 初始同步：已加入邀请房间', joinedId);
      // 加入后再同步一次，拿完整房间状态和最近消息
      data = await mxRequest(cfg.hs, cfg.token, 'GET', `/_matrix/client/v3/sync?${qs.toString()}`, null, { timeout: 20000 });
      break;
    } catch (e) {
      console.warn('[matrix] 初始同步加入房间失败:', friendlyError(e));
    }
  }

  const joinMap = data?.rooms?.join || {};
  if (!cfg.roomId) {
    const picked = pickJoinedRoom(joinMap);
    if (picked) {
      cfg.roomId = picked.roomId;
      cfg.roomName = picked.name || '鼠窝';
      cfg.roomMissing = false;
      saveCfg(cfg);
    } else if (inviteIds.length) {
      // 有邀请但加入失败，保留邀请中
      cfg.roomMissing = true;
      setMeta('matrix.room_missing', '1');
    } else {
      cfg.roomMissing = true;
      setMeta('matrix.room_missing', '1');
    }
  } else if (!joinMap[cfg.roomId]) {
    // 填过 roomId 但当前 sync 没给 join，可能还没加入；尝试主动 join
    try {
      await joinRoom(cfg, cfg.roomId);
      data = await mxRequest(cfg.hs, cfg.token, 'GET', `/_matrix/client/v3/sync?${qs.toString()}`, null, { timeout: 20000 });
    } catch {}
  }

  const finalJoin = data?.rooms?.join || {};
  if (applyEvents) {
    const target = cfg.roomId ? finalJoin[cfg.roomId] : null;
    if (target) {
      const timeline = target.timeline?.events || [];
      // 只应用最近 100 条，避免第一次拉取太慢
      for (const ev of timeline.slice(-100)) {
        await applyRoomEvent(cfg, cfg.roomId, ev);
      }
    }
  }
  if (data?.next_batch) {
    setMeta('matrix.since', data.next_batch);
    cfg.since = data.next_batch;
  }
  return { data, cfg };
}

export function status(currentUser = null) {
  const cfg = readCfg();
  const enabled = !!cfg;
  return {
    enabled,
    loggedIn: enabled,
    homeserver: cfg?.hs || DEFAULT_HOMESERVER,
    userId: cfg?.userId || '',
    deviceId: cfg?.deviceId || '',
    roomId: cfg?.roomId || '',
    roomName: cfg?.roomName || '',
    roomMissing: !!cfg?.roomMissing,
    localUsername: cfg?.localUsername || currentUser?.username || '',
    serverName: cfg?.userId ? (cfg.userId.split(':')[1] || '') : '',
    sync: {
      state: cfg ? (syncStatus.state === 'disabled' ? 'connecting' : syncStatus.state) : 'disabled',
      running: syncRunning,
      error: syncStatus.error || getMeta('matrix.last_error', '') || '',
      lastSyncAt: syncStatus.lastSyncAt || getMeta('matrix.last_sync', null) || null
    },
    registration: pendingRegistration && pendingRegistration.hs
      ? { pending: true, hs: pendingRegistration.hs, username: pendingRegistration.username, email: pendingRegistration.email }
      : { pending: false }
  };
}

export async function login({ homeserver, username, password, localUser, displayName } = {}) {
  const user = String(username || '').trim().replace(/^@/, '');
  if (!user) throw new Error('填一下 Matrix 用户名');
  if (!password) throw new Error('填一下 Matrix 密码');
  const localPart = user.includes(':') ? user.split(':')[0] : user;
  if (!/^[a-z0-9._=\-/]+$/i.test(localPart)) throw new Error('Matrix 用户名只能包含字母、数字和 . _ = - /');

  const hs = await resolveHomeserver(homeserver);
  validateExariusPassword(hs, password);

  let data;
  try {
    data = await mxRequest(hs, '', 'POST', '/_matrix/client/v3/login', {
      type: 'm.login.password',
      identifier: { type: 'm.id.user', user: localPart },
      password: String(password),
      initial_device_display_name: displayName || '鼠窝 Nest'
    }, { timeout: 20000 });
  } catch (e) {
    if (e?.errcode === 'M_FORBIDDEN') {
      throw new Error('账号或密码不对；如果密码没问题，也可能是账号还没完成邮箱验证');
    }
    throw new Error(friendlyError(e));
  }
  if (!data?.access_token || !data?.user_id) throw new Error('Matrix 登录没返回 token，稍后再试');

  ensureFixedUsers();
  stopSyncLoop();
  clearCfg();
  const cfg = {
    hs,
    token: data.access_token,
    userId: data.user_id,
    deviceId: data.device_id || '',
    roomId: '',
    roomName: '',
    since: '',
    localUsername: localUser?.username || getMeta('matrix.local_username', '') || '',
    roomMissing: false
  };
  saveCfg(cfg);
  syncStatus = { state: 'connecting', error: '', lastSyncAt: null };

  let warning = '';
  try {
    await initialSync(cfg, { applyEvents: true });
  } catch (e) {
    warning = friendlyError(e);
    syncStatus = { state: 'error', error: warning, lastSyncAt: null };
    try { setMeta('matrix.last_error', warning); } catch {}
  }
  startSyncLoop();
  return { ...status(localUser), warning };
}

export function logout() {
  stopSyncLoop();
  clearCfg();
  pendingRegistration = null;
  syncStatus = { state: 'disabled', error: '', lastSyncAt: null };
  return status();
}

export async function listRooms(currentUser = null) {
  const cfg = readCfg();
  if (!cfg) throw new Error('先登录 Matrix');
  let data;
  try {
    const qs = new URLSearchParams();
    qs.set('timeout', '0');
    qs.set('filter', syncFilter());
    data = await mxRequest(cfg.hs, cfg.token, 'GET', `/_matrix/client/v3/sync?${qs.toString()}`, null, { timeout: 20000 });
  } catch (e) {
    throw new Error(friendlyError(e));
  }
  const rooms = [];
  const joinMap = data?.rooms?.join || {};
  for (const [roomId, room] of Object.entries(joinMap)) {
    const name = roomNameFromJoined(room) || roomId;
    const timeline = room?.timeline?.events || [];
    const last = timeline[timeline.length - 1];
    rooms.push({
      roomId,
      name,
      memberCount: Number(room?.summary?.['m.joined_member_count']) || 0,
      invited: false,
      selected: roomId === cfg.roomId,
      lastActivity: Number(last?.origin_server_ts) || 0
    });
  }
  const inviteMap = data?.rooms?.invite || {};
  for (const [roomId, room] of Object.entries(inviteMap)) {
    const name = roomNameFromJoined({ state: { events: room?.invite_state?.events || [] } }) || '待接受邀请';
    rooms.push({
      roomId,
      name,
      memberCount: 0,
      invited: true,
      selected: roomId === cfg.roomId,
      lastActivity: 0
    });
  }
  rooms.sort((a, b) => (Number(b.selected) - Number(a.selected)) || ((b.lastActivity || 0) - (a.lastActivity || 0)));
  return { rooms, selectedRoomId: cfg.roomId || '', homeserver: cfg.hs, userId: cfg.userId };
}

export async function selectRoom(currentUser, roomIdInput) {
  const cfg = readCfg();
  if (!cfg) throw new Error('先登录 Matrix');
  const raw = String(roomIdInput || '').trim();
  if (!raw) throw new Error('先选一个房间');
  let joinedId = raw;
  try {
    const data = await mxRequest(cfg.hs, cfg.token, 'POST', `/_matrix/client/v3/join/${encodeURIComponent(raw)}`, {}, { timeout: 15000 });
    joinedId = data?.room_id || raw;
  } catch (e) {
    if (e?.errcode === 'M_FORBIDDEN') throw new Error('进不了这个房间：你还没被邀请，或者邀请还没接受');
    if (e?.errcode === 'M_NOT_FOUND') throw new Error('没找到这个房间，检查房间 ID 或别名');
    throw new Error(friendlyError(e));
  }
  if (cfg.roomId === joinedId) return { ...status(currentUser), selected: true };
  let name = '';
  try {
    const d = await mxRequest(cfg.hs, cfg.token, 'GET', `/_matrix/client/v3/rooms/${encodeURIComponent(joinedId)}/state/m.room.name/`, null, { timeout: 10000 });
    name = String(d?.name || '').trim();
  } catch {}
  cfg.roomId = joinedId;
  cfg.roomName = name || '未命名房间';
  cfg.roomMissing = false;
  cfg.since = '';
  saveCfg(cfg);
  try { await initialSync(cfg, { applyEvents: true }); } catch (e) { console.warn('[matrix] 切换房间补历史失败:', friendlyError(e)); }
  startSyncLoop();
  return { ...status(currentUser), selected: true };
}

export async function searchUsers(currentUser, query) {
  const cfg = readCfg();
  if (!cfg) throw new Error('先登录 Matrix');
  const term = String(query || '').trim().replace(/^@/, '').split(':')[0];
  if (!term) return { results: [] };
  let data;
  try {
    data = await mxRequest(cfg.hs, cfg.token, 'POST', '/_matrix/client/v3/user_directory/search', {
      search_term: term,
      limit: 8
    }, { timeout: 12000 });
  } catch (e) {
    if (e?.status === 404 || e?.errcode === 'M_UNRECOGNIZED' || e?.errcode === 'M_FORBIDDEN') {
      return { results: [], unavailable: true, error: '服务器没开用户搜索，直接填完整 @用户名:exarius.org 邀请' };
    }
    throw new Error(friendlyError(e));
  }
  const results = (data?.results || [])
    .map((r) => ({ userId: r.user_id || '', displayName: r.display_name || '', avatarUrl: r.avatar_url || '' }))
    .filter((r) => r.userId);
  return { results };
}

export async function createNestRoom(currentUser, { name = '鼠窝', invites = [] } = {}) {
  const cfg = readCfg();
  if (!cfg) throw new Error('先登录 Matrix');
  if (cfg.roomId) return { ...status(currentUser), already: true };

  const body = {
    name: String(name || '鼠窝').slice(0, 40),
    preset: 'private_chat',
    visibility: 'private',
    invite: Array.isArray(invites) ? invites.filter(Boolean).slice(0, 10) : [],
    initial_state: [
      {
        type: 'm.room.history_visibility',
        state_key: '',
        content: { history_visibility: 'shared' }
      }
    ]
  };
  let data;
  try {
    data = await mxRequest(cfg.hs, cfg.token, 'POST', '/_matrix/client/v3/createRoom', body, { timeout: 20000 });
  } catch (e) {
    throw new Error(friendlyError(e));
  }
  if (!data?.room_id) throw new Error('创建房间失败');
  cfg.roomId = data.room_id;
  cfg.roomName = body.name;
  cfg.roomMissing = false;
  cfg.since = '';
  saveCfg(cfg);
  // 拉一次初始状态并开始同步
  try { await initialSync(cfg, { applyEvents: true }); } catch {}
  startSyncLoop();
  return status(currentUser);
}

export async function inviteToRoom(currentUser, { userId, username } = {}) {
  const cfg = readCfg();
  if (!cfg) throw new Error('先登录 Matrix');
  if (!cfg.roomId) throw new Error('还没选中同步房间，先选一个已有房间或创建一个');
  let target = String(userId || username || '').trim();
  if (!target) throw new Error('填对方的 Matrix ID（如 @pxj:exarius.org）');
  if (!target.startsWith('@')) {
    const serverName = cfg.userId.split(':')[1] || 'exarius.org';
    target = `@${target.replace(/^@/, '')}:${serverName}`;
  }
  if (target === cfg.userId) throw new Error('这是你自己的 Matrix 账号，不用邀请自己');
  const serverName = cfg.userId.split(':')[1] || 'exarius.org';
  const roomName = cfg.roomName || '当前房间';
  try {
    await mxRequest(cfg.hs, cfg.token, 'POST', `/_matrix/client/v3/rooms/${encodeURIComponent(cfg.roomId)}/invite`, { user_id: target }, { timeout: 15000 });
  } catch (e) {
    const code = e?.errcode || '';
    const rawMsg = String(e?.message || '');
    if (code === 'M_FORBIDDEN') {
      if (/not found|unknown|does not exist|no such|invalid user/i.test(rawMsg)) {
        throw new Error(`对方 ${target} 还没在 ${serverName} 注册 Matrix 账号，或用户名写错。让对方先注册并完成邮箱验证，再回来邀请。`);
      }
      if (/already|in room|member/i.test(rawMsg)) {
        throw new Error(`对方 ${target} 已经在「${roomName}」里了`);
      }
      throw new Error(`「${roomName}」不允许邀请 ${target}：对方可能还没注册、没验证邮箱，或房间权限受限（服务器原话：${rawMsg || 'M_FORBIDDEN'}）。这不是你登录密码的问题。`);
    }
    if (code === 'M_UNKNOWN_TOKEN' || code === 'M_MISSING_TOKEN') {
      throw new Error('Matrix 登录已失效，请断开同步账号后重新登录');
    }
    if (code === 'M_NOT_FOUND') {
      throw new Error(`没找到对方 ${target} 或当前房间，确认用户名和房间还在`);
    }
    throw new Error(friendlyError(e));
  }
  return { ok: true, invitedUserId: target, ...status(currentUser) };
}

function validateMatrixLocalname(username) {
  const s = String(username || '').trim().toLowerCase();
  if (!/^[a-z0-9._=\-/]{2,32}$/.test(s)) throw new Error('用户名用 2-32 位小写字母、数字、下划线或 . _ -');
  return s;
}

export async function registerStart({ homeserver, username, password, email, localUser, displayName } = {}) {
  const hs = await resolveHomeserver(homeserver);
  const uname = validateMatrixLocalname(username);
  const mail = String(email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw new Error('填一个能收邮件的邮箱');
  validateExariusPassword(hs, password);

  let first;
  try {
    first = await mxRequest(hs, '', 'POST', '/_matrix/client/v3/register', {
      username: uname,
      password: String(password),
      device_id: '',
      initial_device_display_name: displayName || '鼠窝 Nest',
      inhibit_login: true
    }, { timeout: 20000 });
  } catch (e) {
    // 正常会返回 401 UIA，需要检查 body
    if (e instanceof MatrixError && e.status === 401 && e.body) {
      first = e.body;
    } else {
      throw new Error(friendlyError(e));
    }
  }
  if (first?.access_token) {
    // 有的服务器允许直接注册成功
    const cfg = {
      hs,
      token: first.access_token,
      userId: first.user_id,
      deviceId: first.device_id || '',
      roomId: '',
      roomName: '',
      since: '',
      localUsername: localUser?.username || '',
      roomMissing: false
    };
    saveCfg(cfg);
    return await finishLoginFromConfig(cfg, localUser);
  }
  const session = first?.session || '';
  if (!session) {
    if (first?.errcode === 'M_USER_IN_USE') throw new Error('这个用户名已经被注册了，换一个');
    throw new Error('服务器没有返回注册会话，稍后再试（或先去 app.cinny.in 注册）');
  }
  const clientSecret = randomId(18);
  let req;
  try {
    req = await mxRequest(hs, '', 'POST', '/_matrix/client/v3/register/email/requestToken', {
      client_secret: clientSecret,
      email: mail,
      send_attempt: 1
    }, { timeout: 20000 });
  } catch (e) {
    throw new Error(friendlyError(e));
  }
  const sid = req?.sid || '';
  if (!sid) throw new Error('验证邮件发送失败，稍后再试');
  pendingRegistration = {
    hs,
    username: uname,
    password: String(password),
    email: mail,
    session,
    clientSecret,
    sid,
    localUsername: localUser?.username || '',
    displayName: displayName || '鼠窝 Nest',
    startedAt: Date.now()
  };
  return {
    ok: true,
    sid,
    email: mail,
    username: uname,
    homeserver: hs,
    message: '验证邮件已经发出去，去邮箱点确认链接，再回来点「我验证好了」'
  };
}

async function finishLoginFromConfig(cfg, localUser) {
  ensureFixedUsers();
  stopSyncLoop();
  syncStatus = { state: 'connecting', error: '', lastSyncAt: null };
  let warning = '';
  try {
    await initialSync(cfg, { applyEvents: true });
  } catch (e) {
    warning = friendlyError(e);
    try { setMeta('matrix.last_error', warning); } catch {}
  }
  startSyncLoop();
  return { ...status(localUser), warning };
}

export async function registerComplete({ localUser } = {}) {
  if (!pendingRegistration?.session) throw new Error('还没有发过验证邮件，先点「发送验证邮件」');
  const p = pendingRegistration;
  if (Date.now() - p.startedAt > 30 * 60_000) {
    pendingRegistration = null;
    throw new Error('验证等了太久失效了，重新发一次验证邮件');
  }
  let data;
  try {
    data = await mxRequest(p.hs, '', 'POST', '/_matrix/client/v3/register', {
      username: p.username,
      password: p.password,
      device_id: '',
      initial_device_display_name: p.displayName || '鼠窝 Nest',
      inhibit_login: false,
      auth: {
        type: 'm.login.email.identity',
        session: p.session,
        threepid_creds: {
          sid: p.sid,
          client_secret: p.clientSecret
        }
      }
    }, { timeout: 20000 });
  } catch (e) {
    if (e instanceof MatrixError && e.status === 401) {
      throw new Error('邮箱还没验证成功：去邮箱点确认链接，等页面显示验证成功后再回来点「我验证好了」');
    }
    throw new Error(friendlyError(e));
  }
  if (!data?.access_token || !data?.user_id) throw new Error('注册还没完成，稍等几秒再点一次「我验证好了」');
  ensureFixedUsers();
  stopSyncLoop();
  clearCfg();
  const cfg = {
    hs: p.hs,
    token: data.access_token,
    userId: data.user_id,
    deviceId: data.device_id || '',
    roomId: '',
    roomName: '',
    since: '',
    localUsername: localUser?.username || p.localUsername || '',
    roomMissing: false
  };
  saveCfg(cfg);
  pendingRegistration = null;
  return await finishLoginFromConfig(cfg, localUser);
}

export async function sendChatMessage(user, { type = 'text', content = {}, clientId } = {}) {
  const cfg = readCfg();
  if (!cfg) return { skipped: true };
  if (!cfg.roomId) return { error: '还没加入鼠窝房间，请在设置页加入或创建房间' };
  const cid = clientId || `m-${randomId(12)}`;
  let sendContent = content;
  if (type === 'sticker') {
    sendContent = { ...content };
    let mxc = String(sendContent.mxc || '');
    if (!mxc && sendContent.url) {
      const file = path.basename(String(sendContent.url).split('?')[0]);
      const fp = path.join(STICKER_DIR, file);
      if (fs.existsSync(fp)) {
        try {
          const buf = fs.readFileSync(fp);
          mxc = await uploadMxc(cfg, buf, sendContent.mime || 'image/gif', file);
        } catch (e) {
          return { error: `表情同步上传失败：${e.message || e}`, clientId: cid };
        }
      }
    }
    delete sendContent.url;
    sendContent.mxc = mxc;
    if (!mxc) return { error: '表情文件不在本机，没法同步到群里', clientId: cid };
  }
  const body = previewOfContent(type, sendContent);
  const nest = {
    v: 1,
    kind: type,
    content: sendContent,
    username: user.username,
    nickname: user.nickname,
    avatar: user.avatar,
    color: user.color,
    clientId: cid,
    createdAt: nowISO()
  };
  const eventContent = { msgtype: 'm.text', body, nest };
  if (type === 'text') eventContent.format = 'org.matrix.custom.html';
  try {
    const txnId = `nest-${Date.now()}-${randomId(5)}`;
    const data = await mxRequest(
      cfg.hs,
      cfg.token,
      'PUT',
      `/_matrix/client/v3/rooms/${encodeURIComponent(cfg.roomId)}/send/m.room.message/${encodeURIComponent(txnId)}`,
      eventContent,
      { timeout: 12000 }
    );
    return { eventId: data?.event_id || '', clientId: cid };
  } catch (e) {
    const msg = friendlyError(e);
    console.warn('[matrix] send chat:', msg);
    return { error: msg, clientId: cid };
  }
}

export async function revokeMessage(row) {
  const cfg = readCfg();
  if (!cfg || !cfg.roomId) return { skipped: true };
  if (!row?.matrix_event_id) return { skipped: true };
  try {
    const txnId = `redact-${Date.now()}-${randomId(4)}`;
    await mxRequest(
      cfg.hs,
      cfg.token,
      'PUT',
      `/_matrix/client/v3/rooms/${encodeURIComponent(cfg.roomId)}/redact/${encodeURIComponent(row.matrix_event_id)}/${encodeURIComponent(txnId)}`,
      {},
      { timeout: 10000 }
    );
    return { ok: true };
  } catch (e) {
    return { error: friendlyError(e) };
  }
}

export async function pushFeedback(user, item) {
  const cfg = readCfg();
  if (!cfg) return { skipped: true };
  if (!cfg.roomId) return { error: '还没选同步房间，意见只保存在本机' };
  const txnId = `nest-fb-${Date.now()}-${randomId(5)}`;
  const content = {
    v: 1,
    clientId: item.clientId || '',
    text: item.text,
    created_at: item.createdAt || nowISO(),
    username: user.username,
    nickname: user.nickname,
    avatar: user.avatar,
    color: user.color
  };
  try {
    const data = await mxRequest(
      cfg.hs,
      cfg.token,
      'PUT',
      `/_matrix/client/v3/rooms/${encodeURIComponent(cfg.roomId)}/send/${encodeURIComponent(MATRIX_FEEDBACK_EVENT)}/${encodeURIComponent(txnId)}`,
      content,
      { timeout: 12000 }
    );
    return { eventId: data?.event_id || '' };
  } catch (e) {
    const msg = friendlyError(e);
    console.warn('[matrix] send feedback:', msg);
    return { error: msg };
  }
}

export async function pushWebPushConfig(user, action, config) {
  const cfg = readCfg();
  if (!cfg) return { skipped: true };
  if (!cfg.roomId) return { error: '还没选择同步房间，配置只保存在本机' };
  const txnId = `nest-wp-${Date.now()}-${randomId(5)}`;
  const content = action === 'clear'
    ? { v: 1, action: 'clear', updatedAt: Number(config?.updatedAt) || Date.now(), username: user.username, updatedBy: user.username }
    : {
        v: 1,
        action: 'save',
        provider: config.provider,
        url: config.url,
        appToken: config.appToken,
        topicIds: config.topicIds,
        pushplusToken: config.pushplusToken,
        pushplusTopic: config.pushplusTopic,
        when: config.when,
        enabled: true,
        updatedAt: Number(config.updatedAt) || Date.now(),
        username: user.username,
        updatedBy: user.username
      };
  try {
    const data = await mxRequest(
      cfg.hs,
      cfg.token,
      'PUT',
      `/_matrix/client/v3/rooms/${encodeURIComponent(cfg.roomId)}/send/${encodeURIComponent(MATRIX_WEBPUSH_EVENT)}/${encodeURIComponent(txnId)}`,
      content,
      { timeout: 12000 }
    );
    return { ok: true, eventId: data?.event_id || '' };
  } catch (e) {
    const msg = friendlyError(e);
    console.warn('[matrix] send webpush:', msg);
    return { error: msg };
  }
}

async function sendFridayEvent(cfg, user, action, payload = {}) {
  const txnId = `nest-fri-${Date.now()}-${randomId(5)}`;
  const content = {
    v: 1,
    action,
    username: user.username,
    nickname: user.nickname,
    avatar: user.avatar,
    color: user.color,
    created_at: nowISO(),
    ...payload
  };
  try {
    const data = await mxRequest(
      cfg.hs,
      cfg.token,
      'PUT',
      `/_matrix/client/v3/rooms/${encodeURIComponent(cfg.roomId)}/send/${encodeURIComponent(MATRIX_COMMENT_EVENT)}/${encodeURIComponent(txnId)}`,
      content,
      { timeout: 12000 }
    );
    return { eventId: data?.event_id || '' };
  } catch (e) {
    const msg = friendlyError(e);
    console.warn('[matrix] send friday:', action, msg);
    return { error: msg };
  }
}

export async function pushFridayCheckin(user, fridayDate, meRecord) {
  const cfg = readCfg();
  if (!cfg) return { skipped: true };
  if (!cfg.roomId) return { error: '还没加入鼠窝房间' };
  const rec = meRecord || {};
  return sendFridayEvent(cfg, user, 'checkin_upsert', {
    friday: fridayDate || rec.friday,
    bottles: Number(rec.bottles) || 0,
    drink_types: Array.isArray(rec.drink_types) ? rec.drink_types : [],
    food: rec.food || '',
    eat_minutes: Number(rec.eat_minutes) || 0,
    updated_at: rec.updated_at || nowISO()
  });
}

export async function pushFridayCheckinDelete(user, fridayDate) {
  const cfg = readCfg();
  if (!cfg) return { skipped: true };
  if (!cfg.roomId) return { error: '还没加入鼠窝房间' };
  return sendFridayEvent(cfg, user, 'checkin_delete', { friday: fridayDate });
}

export async function pushFridayReserve(user, fridayDate) {
  const cfg = readCfg();
  if (!cfg) return { skipped: true };
  if (!cfg.roomId) return { error: '还没加入鼠窝房间' };
  return sendFridayEvent(cfg, user, 'reserve', { friday: fridayDate });
}

export async function pushFridayCancel(user, fridayDate, message = null) {
  const cfg = readCfg();
  if (!cfg) return { skipped: true };
  if (!cfg.roomId) return { error: '还没加入鼠窝房间' };
  return sendFridayEvent(cfg, user, 'reserve_cancel', { friday: fridayDate, message });
}

export async function pushFridayPhoto(user, photoRow) {
  const cfg = readCfg();
  if (!cfg) return { skipped: true };
  if (!cfg.roomId) return { error: '还没加入鼠窝房间' };
  if (!photoRow) return { skipped: true };
  try {
    const filename = path.basename(photoRow.url || 'photo.jpg');
    const filePath = path.join(DATA_DIR, 'uploads', 'friday', filename);
    if (!fs.existsSync(filePath)) return { error: '本地照片文件找不到了' };
    const buf = fs.readFileSync(filePath);
    const ext = path.extname(filename).toLowerCase();
    const ct = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    const mxc = await uploadMxc(cfg, buf, ct, filename);
    db.prepare('UPDATE friday_photos SET mxc = ? WHERE id = ?').run(mxc, photoRow.id);
    return sendFridayEvent(cfg, user, 'photo', {
      friday: photoRow.friday,
      client_id: photoRow.remote_id,
      caption: photoRow.caption || '',
      created_at: photoRow.created_at,
      mxc
    });
  } catch (e) {
    const msg = friendlyError(e);
    console.warn('[matrix] push photo:', msg);
    return { error: msg };
  }
}

export async function pushFridayPhotoDelete(user, photoRow) {
  const cfg = readCfg();
  if (!cfg) return { skipped: true };
  if (!cfg.roomId) return { error: '还没加入鼠窝房间' };
  if (!photoRow?.remote_id) return { skipped: true };
  return sendFridayEvent(cfg, user, 'photo_delete', {
    friday: photoRow.friday,
    client_id: photoRow.remote_id
  });
}

export function initMatrix() {
  ensureFixedUsers();
  const cfg = readCfg();
  if (!cfg) {
    syncStatus = { state: 'disabled', error: '', lastSyncAt: null };
    return;
  }
  // 启动时先做一次 sync（不重放历史事件，避免重复通知），直接接着上次的 since 长轮询
  startSyncLoop();
}

export function stopMatrix() {
  stopSyncLoop();
}

export { eventSeen };
