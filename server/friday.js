import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, DATA_DIR } from './db.js';
import { nowISO } from './util.js';

const TZ = 'Asia/Shanghai';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DRINK_TYPES = 10;
const PHOTO_DIR = path.join(DATA_DIR, 'uploads', 'friday');
const MAX_PHOTOS_PER_FRIDAY = 80;

function datePartsInTZ(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(d);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function weekdayOf(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** 取这个日期所在 ISO 周的周五（周一到周日算一周，周末算刚过去的周五） */
export function fridayOfDate(dateStr) {
  const dow = weekdayOf(dateStr);
  const offset = dow === 0 ? -2 : 5 - dow;
  return addDays(dateStr, offset);
}

export function currentFriday(now = new Date()) {
  const today = datePartsInTZ(now);
  return { today, friday: fridayOfDate(today) };
}

/** 下一个还没过去的周五：周五当天算今天，周六周日跳到下周五 */
export function upcomingFriday(now = new Date()) {
  const { today, friday } = currentFriday(now);
  return friday >= today ? friday : addDays(friday, 7);
}

function daysBetween(fromDate, toDate) {
  const toUtc = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(toDate) - toUtc(fromDate)) / 86400_000);
}

function targetReservationFriday(value) {
  const raw = String(value || '').trim();
  if (raw) return normalizeFriday(raw);
  return upcomingFriday();
}

function normalizeFriday(value) {
  const raw = String(value || '').trim();
  if (!raw) return currentFriday().friday;
  if (!DATE_RE.test(raw)) throw new Error('日期格式不对');
  const [y, m, d] = raw.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new Error('日期不存在');
  }
  return fridayOfDate(raw);
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function rowToRecord(row, userId) {
  let drinks = [];
  try {
    const parsed = JSON.parse(row.drink_types || '[]');
    if (Array.isArray(parsed)) drinks = parsed.filter((x) => typeof x === 'string');
  } catch {}
  return {
    id: row.id,
    friday: row.friday,
    user: {
      id: row.user_id,
      nickname: row.nickname,
      avatar: row.avatar,
      color: row.color
    },
    bottles: round2(row.bottles),
    drink_types: drinks,
    food: row.food || '',
    eat_minutes: Number(row.eat_minutes) || 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
    mine: row.user_id === userId
  };
}

export function getFridayData({ date = '', userId = 0 } = {}) {
  const { today, friday: thisFriday } = currentFriday();
  const friday = normalizeFriday(date);
  const rows = db
    .prepare(
      `SELECT c.*, u.nickname, u.avatar, u.color
       FROM friday_checkins c
       JOIN users u ON u.id = c.user_id
       WHERE c.friday = ?
       ORDER BY c.bottles DESC, c.updated_at DESC, c.id ASC`
    )
    .all(friday);
  const records = rows.map((r) => rowToRecord(r, userId));
  const me = records.find((r) => r.mine) || null;
  const allUsers = db.prepare('SELECT id, nickname, avatar, color FROM users ORDER BY id ASC').all();
  const checked = new Set(records.map((r) => r.user.id));
  const members = allUsers.map((u) => ({ ...u, checked: checked.has(u.id) }));

  const count = records.length;
  const totalBottles = round2(records.reduce((n, r) => n + r.bottles, 0));
  const totalMinutes = records.reduce((n, r) => n + r.eat_minutes, 0);
  const daysUntil = Math.round(
    (Date.UTC(...friday.split('-').map((v, i) => (i === 1 ? Number(v) - 1 : Number(v)))) -
      Date.UTC(...today.split('-').map((v, i) => (i === 1 ? Number(v) - 1 : Number(v))))) /
      86400_000
  );

  const history = db
    .prepare(
      `SELECT friday,
              COUNT(*) AS count,
              ROUND(SUM(bottles), 2) AS total_bottles,
              COALESCE(SUM(eat_minutes), 0) AS total_minutes
       FROM friday_checkins
       GROUP BY friday
       ORDER BY friday DESC
       LIMIT 12`
    )
    .all()
    .map((h) => ({
      friday: h.friday,
      count: Number(h.count) || 0,
      total_bottles: round2(h.total_bottles),
      total_minutes: Number(h.total_minutes) || 0
    }));

  const reservationFriday = upcomingFriday();
  const reservations = db
    .prepare(
      `SELECT r.*, u.nickname, u.avatar, u.color
       FROM friday_reservations r
       JOIN users u ON u.id = r.user_id
       WHERE r.friday = ?
       ORDER BY r.created_at ASC, r.id ASC`
    )
    .all(reservationFriday)
    .map((r) => ({
      id: r.id,
      friday: r.friday,
      created_at: r.created_at,
      mine: r.user_id === userId,
      user: { id: r.user_id, nickname: r.nickname, avatar: r.avatar, color: r.color }
    }));

  const photos = db
    .prepare(
      `SELECT p.*, u.nickname, u.avatar, u.color
       FROM friday_photos p
       JOIN users u ON u.id = p.user_id
       WHERE p.friday = ?
       ORDER BY p.id DESC`
    )
    .all(friday)
    .map((p) => ({
      id: p.id,
      friday: p.friday,
      url: p.url,
      caption: p.caption || '',
      created_at: p.created_at,
      mine: p.user_id === userId,
      user: { id: p.user_id, nickname: p.nickname, avatar: p.avatar, color: p.color }
    }));

  return {
    friday,
    today,
    this_friday: thisFriday,
    is_current: friday === thisFriday,
    is_today: friday === today,
    days_until: daysUntil,
    me,
    records,
    photos,
    photo_count: photos.length,
    reservation_friday: reservationFriday,
    reservation_days: daysBetween(today, reservationFriday),
    reservation_today: today,
    reservations,
    reserved: reservations.some((r) => r.mine),
    members,
    summary: {
      count,
      total_bottles: totalBottles,
      total_minutes: totalMinutes,
      avg_bottles: count ? round2(totalBottles / count) : 0,
      avg_minutes: count ? Math.round(totalMinutes / count) : 0,
      max_minutes: records.reduce((n, r) => Math.max(n, r.eat_minutes), 0),
      leader: records[0]
        ? { nickname: records[0].user.nickname, bottles: records[0].bottles }
        : null
    },
    history
  };
}

export function upsertCheckin(userId, body = {}) {
  const friday = normalizeFriday(body.friday);
  let bottles = Number(body.bottles);
  if (!Number.isFinite(bottles)) bottles = 0;
  bottles = Math.min(999, Math.max(0, round2(bottles)));

  let eatMinutes = Number(body.eat_minutes ?? body.eatMinutes ?? 0);
  if (!Number.isFinite(eatMinutes)) eatMinutes = 0;
  eatMinutes = Math.round(Math.min(1440, Math.max(0, eatMinutes)));

  const food = String(body.food || '').trim().slice(0, 120);
  const rawDrinks = Array.isArray(body.drink_types ?? body.drinkTypes) ? body.drink_types ?? body.drinkTypes : [];
  const drinkTypes = [];
  for (const item of rawDrinks) {
    const name = String(item || '').trim().slice(0, 20);
    if (name && !drinkTypes.includes(name)) drinkTypes.push(name);
    if (drinkTypes.length >= MAX_DRINK_TYPES) break;
  }

  if (bottles <= 0 && !drinkTypes.length && !food && eatMinutes <= 0) {
    throw new Error('至少填一项再打卡');
  }

  const ts = nowISO();
  db.prepare(
    `INSERT INTO friday_checkins (friday, user_id, bottles, drink_types, food, eat_minutes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(friday, user_id) DO UPDATE SET
       bottles = excluded.bottles,
       drink_types = excluded.drink_types,
       food = excluded.food,
       eat_minutes = excluded.eat_minutes,
       updated_at = excluded.updated_at`
  ).run(friday, userId, bottles, JSON.stringify(drinkTypes), food, eatMinutes, ts, ts);

  return getFridayData({ date: friday, userId });
}

export function deleteCheckin(userId, date) {
  const friday = normalizeFriday(date);
  db.prepare('DELETE FROM friday_checkins WHERE friday = ? AND user_id = ?').run(friday, userId);
  return getFridayData({ date: friday, userId });
}

export function reserveFriday(userId, date = '') {
  const target = targetReservationFriday(date);
  const today = currentFriday().today;
  if (target < today) throw new Error('已经过去的周五不能预约');
  db.prepare(
    'INSERT OR IGNORE INTO friday_reservations (friday, user_id, created_at) VALUES (?, ?, ?)'
  ).run(target, userId, nowISO());
  return getFridayData({ date: target, userId });
}

export function cancelFridayReservation(userId, date = '') {
  const target = targetReservationFriday(date);
  const info = db.prepare('DELETE FROM friday_reservations WHERE friday = ? AND user_id = ?').run(target, userId);
  return {
    cancelled: Number(info.changes) > 0,
    friday: target,
    data: getFridayData({ date: target, userId })
  };
}

export function saveFridayPhoto(userId, fridayInput, dataUrl, caption = '', clientId = '') {
  const friday = normalizeFriday(fridayInput);
  const m = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(dataUrl || ''));
  if (!m) throw new Error('照片格式不对，只收 JPG / PNG / WebP');
  const ext = m[1].toLowerCase() === 'jpg' ? 'jpg' : m[1].toLowerCase();
  const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (!buf.length) throw new Error('照片是空的，换一张试试');
  if (buf.length > 6 * 1024 * 1024) throw new Error('照片超过 6MB，挑张小的');
  const count = Number(db.prepare('SELECT COUNT(*) AS n FROM friday_photos WHERE friday = ?').get(friday).n) || 0;
  if (count >= MAX_PHOTOS_PER_FRIDAY) throw new Error('这周照片够多了，先删几张再传');
  fs.mkdirSync(PHOTO_DIR, { recursive: true });
  const name = `${friday.replace(/-/g, '')}-${userId}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(PHOTO_DIR, name), buf);
  const remoteId = String(clientId || '').trim() || `p-${crypto.randomUUID()}`;
  db.prepare(
    'INSERT INTO friday_photos (friday, user_id, url, caption, created_at, remote_id) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(friday, userId, `/uploads/friday/${name}`, String(caption || '').trim().slice(0, 80), nowISO(), remoteId);
  return getFridayData({ date: friday, userId });
}

export function getFridayPhotoByClientId(clientId) {
  if (!clientId) return null;
  return db.prepare('SELECT * FROM friday_photos WHERE remote_id = ? LIMIT 1').get(String(clientId));
}

/** 应用远端 Matrix 同步来的周五打卡（不触发二次上报） */
export function applyRemoteCheckin(userId, payload = {}) {
  const friday = normalizeFriday(payload.friday);
  let bottles = Number(payload.bottles);
  if (!Number.isFinite(bottles)) bottles = 0;
  bottles = Math.min(999, Math.max(0, round2(bottles)));
  let eatMinutes = Number(payload.eat_minutes ?? payload.eatMinutes ?? 0);
  if (!Number.isFinite(eatMinutes)) eatMinutes = 0;
  eatMinutes = Math.round(Math.min(1440, Math.max(0, eatMinutes)));
  const food = String(payload.food || '').trim().slice(0, 120);
  const rawDrinks = Array.isArray(payload.drink_types ?? payload.drinkTypes) ? payload.drink_types ?? payload.drinkTypes : [];
  const drinkTypes = [];
  for (const item of rawDrinks) {
    const name = String(item || '').trim().slice(0, 20);
    if (name && !drinkTypes.includes(name)) drinkTypes.push(name);
    if (drinkTypes.length >= MAX_DRINK_TYPES) break;
  }
  if (bottles <= 0 && !drinkTypes.length && !food && eatMinutes <= 0) return false;
  const ts = String(payload.updated_at || nowISO());
  const existing = db.prepare('SELECT * FROM friday_checkins WHERE friday = ? AND user_id = ?').get(friday, userId);
  if (existing && existing.updated_at > ts) return false;
  db.prepare(
    `INSERT INTO friday_checkins (friday, user_id, bottles, drink_types, food, eat_minutes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(friday, user_id) DO UPDATE SET
       bottles = excluded.bottles,
       drink_types = excluded.drink_types,
       food = excluded.food,
       eat_minutes = excluded.eat_minutes,
       updated_at = excluded.updated_at`
  ).run(friday, userId, bottles, JSON.stringify(drinkTypes), food, eatMinutes, existing?.created_at || ts, ts);
  return true;
}

export function applyRemoteDeleteCheckin(userId, fridayInput) {
  const friday = normalizeFriday(fridayInput);
  const info = db.prepare('DELETE FROM friday_checkins WHERE friday = ? AND user_id = ?').run(friday, userId);
  return Number(info.changes) > 0;
}

export function applyRemoteReservation(userId, fridayInput, reserve = true) {
  const friday = normalizeFriday(fridayInput);
  if (reserve) {
    db.prepare(
      'INSERT OR IGNORE INTO friday_reservations (friday, user_id, created_at) VALUES (?, ?, ?)'
    ).run(friday, userId, nowISO());
    return true;
  }
  const info = db.prepare('DELETE FROM friday_reservations WHERE friday = ? AND user_id = ?').run(friday, userId);
  return Number(info.changes) > 0;
}

export function applyRemotePhoto({ userId, friday: fridayInput, clientId, url, caption = '', createdAt = '', mxc = '' }) {
  const friday = normalizeFriday(fridayInput);
  const remoteId = String(clientId || '').trim();
  if (!remoteId) return false;
  if (db.prepare('SELECT 1 AS ok FROM friday_photos WHERE remote_id = ?').get(remoteId)) return false;
  db.prepare(
    'INSERT INTO friday_photos (friday, user_id, url, caption, created_at, remote_id, mxc) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(friday, userId, url, String(caption || '').trim().slice(0, 80), createdAt || nowISO(), remoteId, String(mxc || ''));
  return true;
}

export function applyRemoteDeletePhoto(clientId) {
  const remoteId = String(clientId || '').trim();
  if (!remoteId) return false;
  const row = db.prepare('SELECT * FROM friday_photos WHERE remote_id = ?').get(remoteId);
  if (!row) return false;
  db.prepare('DELETE FROM friday_photos WHERE id = ?').run(row.id);
  try {
    const file = path.join(PHOTO_DIR, path.basename(row.url || ''));
    if (file.startsWith(PHOTO_DIR)) fs.unlinkSync(file);
  } catch {}
  return true;
}

export function normalizeFridayDate(value) {
  return normalizeFriday(value);
}

export function deleteFridayPhoto(userId, photoId, isAdmin = false) {
  const row = db.prepare('SELECT * FROM friday_photos WHERE id = ?').get(Number(photoId));
  if (!row) throw new Error('照片找不到了');
  if (row.user_id !== userId && !isAdmin) throw new Error('只能删自己传的照片');
  db.prepare('DELETE FROM friday_photos WHERE id = ?').run(row.id);
  try {
    const file = path.join(PHOTO_DIR, path.basename(row.url || ''));
    if (file.startsWith(PHOTO_DIR)) fs.unlinkSync(file);
  } catch {}
  return getFridayData({ date: row.friday, userId });
}

export function getFridayReview(userId, limit = 60) {
  const checkRows = db
    .prepare(
      `SELECT friday,
              COUNT(*) AS count,
              ROUND(SUM(bottles), 2) AS total_bottles,
              COALESCE(SUM(eat_minutes), 0) AS total_minutes,
              MAX(updated_at) AS last_at
       FROM friday_checkins
       GROUP BY friday
       ORDER BY friday DESC`
    )
    .all();
  const photoDates = db
    .prepare('SELECT friday, COUNT(*) AS count FROM friday_photos GROUP BY friday ORDER BY friday DESC')
    .all();
  const dates = [...new Set([...checkRows.map((r) => r.friday), ...photoDates.map((r) => r.friday)])].sort((a, b) => b.localeCompare(a)).slice(0, limit);
  const checkMap = new Map(checkRows.map((r) => [r.friday, r]));
  const recStmt = db.prepare(
    `SELECT c.*, u.nickname, u.avatar, u.color
     FROM friday_checkins c JOIN users u ON u.id = c.user_id
     WHERE c.friday = ?
     ORDER BY c.bottles DESC, c.updated_at DESC, c.id ASC`
  );
  const photoStmt = db.prepare(
    `SELECT p.*, u.nickname, u.avatar, u.color
     FROM friday_photos p JOIN users u ON u.id = p.user_id
     WHERE p.friday = ?
     ORDER BY p.id DESC`
  );
  return dates.map((friday) => {
    const recRows = recStmt.all(friday);
    const records = recRows.map((r) => rowToRecord(r, userId));
    const photoRows = photoStmt.all(friday);
    const photos = photoRows.map((p) => ({
      id: p.id,
      friday: p.friday,
      url: p.url,
      caption: p.caption || '',
      created_at: p.created_at,
      mine: p.user_id === userId,
      user: { id: p.user_id, nickname: p.nickname, avatar: p.avatar, color: p.color }
    }));
    const agg = checkMap.get(friday);
    const foods = [...new Set(records.map((r) => String(r.food || '').trim()).filter(Boolean))].slice(0, 6);
    const top = records[0] || null;
    return {
      friday,
      count: Number(agg?.count) || records.length,
      total_bottles: agg ? round2(agg.total_bottles) : 0,
      total_minutes: Number(agg?.total_minutes) || 0,
      last_at: agg?.last_at || photos[0]?.created_at || null,
      top: top ? { nickname: top.user.nickname, bottles: top.bottles, avatar: top.user.avatar, color: top.user.color } : null,
      foods,
      photos,
      photo_count: photos.length,
      records: records.map((r) => ({
        user: r.user,
        bottles: r.bottles,
        drink_types: r.drink_types,
        food: r.food,
        eat_minutes: r.eat_minutes
      }))
    };
  });
}
