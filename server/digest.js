import { db, addNotification, getUserById } from './db.js';
import { FIELD_MAP } from './fields.js';
import { publicFeedItem, refreshFeeds, lastFetchInfo } from './feeds.js';
import { nowISO, todayStr, parseJSON, truncate } from './util.js';
import { bus } from './bus.js';

const LIMITS = { paper: 12, wechat: 8, tech: 10 };

export function userKeywords(user) {
  return String(user.keywords || '')
    .split(/[,，;；\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 30);
}

function itemMatches(item, fields, keywords) {
  const itemFields = parseJSON(item.fields, []);
  if (fields.some((f) => itemFields.includes(f))) return true;
  if (!keywords.length) return false;
  const hay = `${item.title} ${item.summary}`.toLowerCase();
  return keywords.some((k) => hay.includes(k));
}

export function digestFieldsForUser(user) {
  const legacy = parseJSON(user.fields, []).filter((f) => FIELD_MAP[f]);
  const pick = (raw) => {
    if (raw === undefined || raw === null || raw === '') return legacy;
    return parseJSON(raw, []).filter((f) => FIELD_MAP[f]);
  };
  return { paperFields: pick(user.paper_fields), feedFields: pick(user.feed_fields) };
}

export function selectDigestItems(user, date = todayStr()) {
  const { paperFields, feedFields } = digestFieldsForUser(user);
  const keywords = userKeywords(user);
  if (!paperFields.length && !feedFields.length && !keywords.length) return { paper: [], wechat: [], tech: [] };

  const matches = (r) => itemMatches(r, r.kind === 'paper' ? paperFields : feedFields, keywords);
  let cutoff = new Date(Date.now() - 72 * 3600_000).toISOString();
  let rows = db.prepare('SELECT * FROM feed_items WHERE fetched_at >= ? ORDER BY published_at DESC, id DESC').all(cutoff);

  // 如果 72 小时内太少，放宽到 10 天
  const matched = rows.filter(matches);
  if (matched.length < 6) {
    cutoff = new Date(Date.now() - 10 * 86400_000).toISOString();
    rows = db.prepare('SELECT * FROM feed_items WHERE fetched_at >= ? ORDER BY published_at DESC, id DESC').all(cutoff);
  }

  const bucket = { paper: [], wechat: [], tech: [] };
  for (const r of rows) {
    if (!matches(r)) continue;
    if (!bucket[r.kind]) continue;
    if (bucket[r.kind].length >= LIMITS[r.kind]) continue;
    bucket[r.kind].push(r.id);
  }
  return bucket;
}

export function buildDigest(userId, date = todayStr()) {
  const user = getUserById(userId);
  if (!user) throw new Error('用户不存在');
  const items = selectDigestItems(user, date);
  const ts = nowISO();
  db.prepare(
    `INSERT INTO digests (user_id, date, items, generated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, date) DO UPDATE SET items = excluded.items, generated_at = excluded.generated_at`
  ).run(userId, date, JSON.stringify(items), ts);
  return { date, items, generated_at: ts };
}

export function hydrateDigest(row) {
  if (!row) return null;
  const ids = parseJSON(row.items, { paper: [], wechat: [], tech: [] });
  const all = [...(ids.paper || []), ...(ids.wechat || []), ...(ids.tech || [])];
  const map = new Map();
  if (all.length) {
    const ph = all.map(() => '?').join(',');
    for (const r of db.prepare(`SELECT * FROM feed_items WHERE id IN (${ph})`).all(...all)) {
      map.set(r.id, publicFeedItem(r));
    }
  }
  const pick = (arr) => (arr || []).map((id) => map.get(id)).filter(Boolean);
  return {
    date: row.date,
    generated_at: row.generated_at,
    read_at: row.read_at,
    sections: { paper: pick(ids.paper), wechat: pick(ids.wechat), tech: pick(ids.tech) }
  };
}

export function getDigest(userId, date = todayStr(), autoBuild = true) {
  let row = db.prepare('SELECT * FROM digests WHERE user_id = ? AND date = ?').get(userId, date);
  if (!row && autoBuild) {
    const d = buildDigest(userId, date);
    row = db.prepare('SELECT * FROM digests WHERE user_id = ? AND date = ?').get(userId, date);
  }
  if (!row) return { date, generated_at: null, read_at: null, sections: { paper: [], wechat: [], tech: [] } };
  const d = hydrateDigest(row);
  d.read = !!row.read_at;
  return d;
}

export function markDigestRead(userId, date = todayStr()) {
  db.prepare('UPDATE digests SET read_at = ? WHERE user_id = ? AND date = ? AND read_at IS NULL').run(nowISO(), userId, date);
}

// 生成并推送（WS + 通知表 + 可选 Webhook）
export async function generateAndPush(userId, { force = false } = {}) {
  const user = getUserById(userId);
  if (!user) return null;
  const date = todayStr();
  let row = db.prepare('SELECT * FROM digests WHERE user_id = ? AND date = ?').get(userId, date);
  const isNew = !row;
  if (row && !force) {
    const d = hydrateDigest(row);
    return d;
  }
  const built = buildDigest(userId, date);
  row = db.prepare('SELECT * FROM digests WHERE user_id = ? AND date = ?').get(userId, date);
  const digest = hydrateDigest(row);
  const count = built.items.paper.length + built.items.wechat.length + built.items.tech.length;

  if (isNew) {
    addNotification(userId, 'digest', { date, count });
    bus.emit('notify', userId, { type: 'digest', date, count });
    sendWebhook(user, digest).catch(() => {});
  }
  return digest;
}

export async function sendWebhook(user, digest) {
  const url = (user.webhook || '').trim();
  if (!url || !/^https?:\/\//i.test(url)) return;
  if (digest.read === undefined) digest.read = true;
  const lines = [];
  const add = (title, arr) => {
    if (!arr.length) return;
    lines.push(`【${title}】`);
    arr.slice(0, 5).forEach((it, i) => lines.push(`${i + 1}. ${it.titleZh || it.title} — ${it.sourceName}`));
    lines.push('');
  };
  add('论文', digest.sections.paper);
  add('公众号', digest.sections.wechat);
  add('科技', digest.sections.tech);
  const total = digest.sections.paper.length + digest.sections.wechat.length + digest.sections.tech.length;
  const text = `🐭 鼠窝 · ${digest.date} 今日进展（${total} 条）\n\n${lines.join('\n') || '今天没捞到新东西，去窝里看看。'}`;

  let payload;
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {}
  if (host.includes('feishu') || host.includes('lark')) {
    payload = { msg_type: 'text', content: { text } };
  } else if (host.includes('dingtalk')) {
    payload = { msgtype: 'text', text: { content: text } };
  } else if (host.includes('qyapi.weixin.qq.com')) {
    payload = { msgtype: 'text', text: { content: text } };
  } else if (host.includes('api.day.app')) {
    payload = { title: '鼠窝 · 今日进展', body: text.slice(0, 500), group: 'nest' };
  } else {
    payload = { title: '鼠窝 · 今日进展', text, digest };
  }

  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000)
    });
  } catch (e) {
    console.warn('[webhook] 推送失败:', e.message);
  }
}

let schedulerTimer = null;
let lastSchedulerMinute = '';
let digestRunning = false;

export function startScheduler() {
  if (schedulerTimer) return;
  const fetchIntervalMin = Number(process.env.FETCH_INTERVAL_MIN || 45);

  const tick = async () => {
    if (digestRunning) return;
    digestRunning = true;
    try {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const date = todayStr(now);

      // 1) 定时抓取（必要时）
      const info = lastFetchInfo();
      const lastAt = info.last ? new Date(info.last.at).getTime() : 0;
      const stale = Date.now() - lastAt > fetchIntervalMin * 60_000;
      if (stale && process.env.NEST_NO_AUTO_FETCH !== '1') {
        try {
          await refreshFeeds();
        } catch (e) {
          console.warn('[scheduler] 抓取失败:', e.message);
        }
      }

      // 2) 到点给每个人生成当日速递
      if (lastSchedulerMinute !== hhmm) {
        lastSchedulerMinute = hhmm;
        const users = db.prepare('SELECT * FROM users').all();
        for (const u of users) {
          const at = u.notify_time || '08:00';
          if (hhmm >= at) {
            const row = db.prepare('SELECT 1 AS ok FROM digests WHERE user_id = ? AND date = ?').get(u.id, date);
            if (!row) {
              try {
                await generateAndPush(u.id);
              } catch (e) {
                console.warn('[scheduler] 生成速递失败:', e.message);
              }
            }
          }
        }
        // 3) 今日速递为空的用户，如果刚抓到新数据则补建
        for (const u of users) {
          try {
            const row = db.prepare('SELECT * FROM digests WHERE user_id = ? AND date = ?').get(u.id, date);
            if (!row) continue;
            const ids = parseJSON(row.items, { paper: [], wechat: [], tech: [] });
            const n = (ids.paper?.length || 0) + (ids.wechat?.length || 0) + (ids.tech?.length || 0);
            if (n === 0) {
              const fields = parseJSON(u.fields, []);
              if (fields.length) {
                const fresh = selectDigestItems(u, date);
                const m = fresh.paper.length + fresh.wechat.length + fresh.tech.length;
                if (m > 0) buildDigest(u.id, date);
              }
            }
          } catch {}
        }
      }
    } finally {
      digestRunning = false;
    }
  };

  schedulerTimer = setInterval(tick, 25_000);
  schedulerTimer.unref?.();
  setTimeout(tick, 1500).unref?.();
}

export function stopScheduler() {
  if (schedulerTimer) clearInterval(schedulerTimer);
  schedulerTimer = null;
}