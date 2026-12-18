import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { db, getMeta, setMeta } from './db.js';
import { FIELDS, FIELD_MAP, matchFields } from './fields.js';
import { ROOT, nowISO, truncate, parseJSON } from './util.js';

// 默认 RSS 源：科技媒体 + 同步发在公众号上的媒体
// 公众号没有开放 API，这里用两类源覆盖：
//   1) 同时在公众号更新的科技媒体站点 RSS（量子位 / 爱范儿 / 少数派）
//   2) 用户自定义 RSS（比如自建 RSSHub 的 /wechat/... 路由，可以跟任意公众号）
export const RSS_SOURCES = [
  { id: 'qbitai', name: '量子位', url: 'https://www.qbitai.com/feed', kind: 'wechat', ua: 'desktop', fields: ['ai'], desc: 'AI 科技媒体（公众号同步）' },
  { id: 'ifanr', name: '爱范儿', url: 'https://www.ifanr.com/feed', kind: 'wechat', ua: 'desktop', fields: ['digital', 'ai'], desc: '数码消费（公众号同步）' },
  { id: 'sspai', name: '少数派', url: 'https://sspai.com/feed', kind: 'wechat', ua: 'desktop', fields: ['digital', 'programming'], desc: '效率与数码（公众号同步）' },
  { id: 'ithome', name: 'IT之家', url: 'https://www.ithome.com/rss/', kind: 'tech', ua: 'desktop', fields: ['digital'], desc: '科技数码快讯' },
  { id: 'theverge', name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml', kind: 'tech', ua: 'desktop', fields: ['digital', 'ai'], desc: '海外科技媒体' },
  { id: 'arstechnica', name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index', kind: 'tech', ua: 'desktop', fields: ['digital', 'ai', 'programming'], desc: '海外科技媒体' },
  { id: 'hn', name: 'Hacker News', url: 'https://hnrss.org/frontpage', kind: 'tech', ua: 'desktop', fields: ['programming', 'ai'], desc: '极客社区头条' }
];

const RSS_MAP = Object.fromEntries(RSS_SOURCES.map((s) => [s.id, s]));

export function listSources() {
  const custom = db.prepare('SELECT * FROM custom_sources ORDER BY id DESC').all().map((r) => ({
    id: `custom_${r.id}`,
    name: r.name,
    url: r.url,
    kind: r.kind,
    fields: parseJSON(r.fields, []),
    desc: '自定义 RSS',
    custom: true,
    added_by: r.added_by,
    created_at: r.created_at
  }));
  return [
    ...RSS_SOURCES.map((s) => ({ ...s, custom: false })),
    ...custom
  ];
}

export function findRadarBin() {
  const candidates = [
    process.env.RADAR_BIN,
    path.join(ROOT, 'radar', 'bin', 'nest-radar'),
    path.join(ROOT, 'radar', 'target', 'release', 'nest-radar'),
    path.join(ROOT, 'radar', 'target', 'debug', 'nest-radar')
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  return null;
}

export function buildPlan() {
  const now = new Date();
  const since = new Date(Date.now() - 10 * 86400_000).toISOString().slice(0, 10);
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const plan = { arxiv: [], openalex: [], rss: [] };
  for (const f of FIELDS) {
    if (f.arxiv) plan.arxiv.push({ id: f.id, query: f.arxiv, max: 4 });
    if (f.openalex) plan.openalex.push({ id: f.id, query: f.openalex, from: since, to: today, per_page: 5 });
  }
  for (const s of RSS_SOURCES) plan.rss.push({ id: s.id, url: s.url, ua: s.ua || 'desktop' });
  const custom = db.prepare('SELECT * FROM custom_sources ORDER BY id ASC').all();
  for (const c of custom) plan.rss.push({ id: `custom_${c.id}`, url: c.url, ua: 'desktop' });
  return plan;
}

function runRadar(plan) {
  return new Promise((resolve, reject) => {
    const bin = findRadarBin();
    if (!bin) return reject(new Error('找不到 Rust 雷达可执行文件，先跑 npm run radar:build 或设置 RADAR_BIN'));
    const child = spawn(bin, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    const outChunks = [];
    const errChunks = [];
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        reject(new Error('Rust 雷达超时（240s）'));
      }
    }, 240_000);
    child.stdout.on('data', (d) => outChunks.push(d));
    child.stderr.on('data', (d) => errChunks.push(d));
    child.on('error', (e) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error('启动 Rust 雷达失败：' + e.message));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const stderr = Buffer.concat(errChunks).toString('utf8').trim();
      if (code !== 0) return reject(new Error(`Rust 雷达退出码 ${code}：${stderr.slice(0, 300)}`));
      try {
        resolve(JSON.parse(Buffer.concat(outChunks).toString('utf8')));
      } catch (e) {
        reject(new Error('Rust 雷达输出不是 JSON：' + e.message));
      }
    });
    child.stdin.write(JSON.stringify(plan));
    child.stdin.end();
  });
}

function baseFieldsForSource(sid) {
  if (sid.startsWith('arxiv:')) {
    const fid = sid.slice(6);
    return FIELD_MAP[fid] ? [fid] : [];
  }
  if (sid.startsWith('openalex:')) {
    const fid = sid.slice(8);
    return FIELD_MAP[fid] ? [fid] : [];
  }
  if (sid.startsWith('rss:')) {
    const key = sid.slice(4);
    let src = RSS_MAP[key];
    if (!src && key.startsWith('custom_')) {
      const row = db.prepare('SELECT * FROM custom_sources WHERE id = ?').get(Number(key.split('_')[1]));
      if (row) src = { fields: parseJSON(row.fields, []) };
    }
    return ((src && src.fields) || []).filter((f) => FIELD_MAP[f]);
  }
  return [];
}

// 领域关键词调整后，重算所有已入库条目的领域标签
export function rematchAllFields() {
  const rows = db.prepare('SELECT id, source_id, title, summary, fields FROM feed_items').all();
  const upd = db.prepare('UPDATE feed_items SET fields = ? WHERE id = ?');
  let changed = 0;
  for (const r of rows) {
    const base = baseFieldsForSource(r.source_id);
    const next = JSON.stringify(matchFields(`${r.title} ${r.summary}`, base));
    if (next !== r.fields) {
      upd.run(next, r.id);
      changed++;
    }
  }
  return changed;
}

function normDate(s, fallback) {
  if (!s) return fallback;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return fallback;
  // 未来时间修正（某些源会写错年份）
  if (d.getTime() > Date.now() + 86400_000) return fallback;
  return d.toISOString();
}

function normalizeItem(raw, ts) {
  const sid = String(raw.sourceId || '');
  const title = String(raw.title || '').trim();
  const url = String(raw.url || '').trim();
  if (!title || !url) return null;
  const summary = truncate(String(raw.summary || ''), 700);
  const publishedAt = normDate(raw.publishedAt, ts);

  let kind = 'tech';
  let sourceName = '未知来源';
  let baseFields = [];

  if (sid.startsWith('arxiv:')) {
    kind = 'paper';
    sourceName = 'arXiv';
    const fid = sid.slice(6);
    baseFields = FIELD_MAP[fid] ? [fid] : [];
  } else if (sid.startsWith('openalex:')) {
    kind = 'paper';
    sourceName = 'OpenAlex';
    const fid = sid.slice(8);
    baseFields = FIELD_MAP[fid] ? [fid] : [];
  } else if (sid.startsWith('rss:')) {
    const key = sid.slice(4);
    let src = RSS_MAP[key];
    if (!src && key.startsWith('custom_')) {
      const row = db.prepare('SELECT * FROM custom_sources WHERE id = ?').get(Number(key.split('_')[1]));
      if (row) src = { id: key, name: row.name, kind: row.kind, fields: parseJSON(row.fields, []) };
    }
    if (!src) return null;
    kind = src.kind || 'tech';
    sourceName = src.name;
    baseFields = (src.fields || []).filter((f) => FIELD_MAP[f]);
  } else if (sid.startsWith('custom:')) {
    // 兼容其他自定义写法
    kind = 'wechat';
    sourceName = sid.slice(7);
  } else {
    return null;
  }

  const fields = matchFields(`${title} ${summary}`, baseFields);
  let image = String(raw.image || '').trim();
  if (image.startsWith('//')) image = 'https:' + image;
  image = image.replace(/^http:\/\//, 'https://');

  return {
    external_id: String(raw.externalId || url),
    source_id: sid,
    source_name: sourceName,
    kind,
    title: truncate(title, 300),
    url,
    summary,
    image: image.slice(0, 600),
    authors: String(raw.authors || '').slice(0, 300),
    venue: String(raw.venue || '').slice(0, 160),
    published_at: publishedAt,
    fetched_at: ts,
    fields: JSON.stringify(fields),
    extra: JSON.stringify(raw.extra || {})
  };
}

let rssRefreshing = null;
export async function refreshRssOnly() {
  if (rssRefreshing) return rssRefreshing;
  rssRefreshing = (async () => {
    const started = Date.now();
    const ts = nowISO();
    const quickIds = new Set(['ithome', 'qbitai', 'ifanr', 'sspai']);
    const plan = {
      arxiv: [],
      openalex: [],
      rss: buildPlan().rss.filter((s) => quickIds.has(String(s.id).replace(/^rss:/, '')))
    };
    const result = await runRadar(plan);
    const upsert = db.prepare(`
      INSERT INTO feed_items
        (external_id, source_id, source_name, kind, title, url, summary, image, authors, venue, published_at, fetched_at, fields, extra)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(external_id) DO UPDATE SET
        title = excluded.title,
        summary = CASE WHEN length(excluded.summary) > length(feed_items.summary) THEN excluded.summary ELSE feed_items.summary END,
        image = CASE WHEN excluded.image != '' THEN excluded.image ELSE feed_items.image END,
        fields = excluded.fields,
        source_name = excluded.source_name
    `);
    let normalized = 0;
    db.exec('BEGIN');
    try {
      for (const raw of result.items || []) {
        const it = normalizeItem(raw, ts);
        if (!it) continue;
        upsert.run(
          it.external_id, it.source_id, it.source_name, it.kind, it.title, it.url, it.summary, it.image,
          it.authors, it.venue, it.published_at, it.fetched_at, it.fields, it.extra
        );
        normalized++;
      }
      rematchAllFields();
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    const summary = { at: ts, ms: Date.now() - started, fetched: normalized, errors: (result.errors || []).slice(0, 8) };
    setMeta('last_rss_fetch', JSON.stringify(summary));
    return summary;
  })();
  try {
    return await rssRefreshing;
  } finally {
    rssRefreshing = null;
  }
}

let refreshing = null;
export function isRefreshing() {
  return !!refreshing;
}

export async function refreshFeeds() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const started = Date.now();
    const ts = nowISO();
    const plan = buildPlan();
    const result = await runRadar(plan);
    const before = db.prepare('SELECT COUNT(*) AS n FROM feed_items').get().n;

    const upsert = db.prepare(`
      INSERT INTO feed_items
        (external_id, source_id, source_name, kind, title, url, summary, image, authors, venue, published_at, fetched_at, fields, extra)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(external_id) DO UPDATE SET
        title = excluded.title,
        summary = CASE WHEN length(excluded.summary) > length(feed_items.summary) THEN excluded.summary ELSE feed_items.summary END,
        image = CASE WHEN excluded.image != '' THEN excluded.image ELSE feed_items.image END,
        fields = excluded.fields,
        source_name = excluded.source_name
    `);

    let normalized = 0;
    db.exec('BEGIN');
    try {
      for (const raw of result.items || []) {
        const it = normalizeItem(raw, ts);
        if (!it) continue;
        upsert.run(
          it.external_id, it.source_id, it.source_name, it.kind, it.title, it.url, it.summary, it.image,
          it.authors, it.venue, it.published_at, it.fetched_at, it.fields, it.extra
        );
        normalized++;
      }
      // 清理 30 天前的旧闻，防止库无限长
      const cutoff = new Date(Date.now() - 30 * 86400_000).toISOString();
      db.prepare('DELETE FROM feed_items WHERE fetched_at < ?').run(cutoff);
      rematchAllFields();
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    const after = db.prepare('SELECT COUNT(*) AS n FROM feed_items').get().n;
    const summary = {
      at: ts,
      ms: Date.now() - started,
      sources: result.stats?.sources ?? 0,
      sources_ok: result.stats?.ok ?? 0,
      fetched: normalized,
      inserted: after - before,
      errors: (result.errors || []).slice(0, 12)
    };
    setMeta('last_fetch', JSON.stringify(summary));
    try { db.prepare("DELETE FROM meta WHERE k = 'last_fetch_error'").run(); } catch {}
    return summary;
  })();

  try {
    return await refreshing;
  } catch (e) {
    setMeta('last_fetch_error', JSON.stringify({ at: nowISO(), message: e.message }));
    throw e;
  } finally {
    refreshing = null;
  }
}

export function lastFetchInfo() {
  const ok = parseJSON(getMeta('last_fetch'), null);
  const err = parseJSON(getMeta('last_fetch_error'), null);
  return { last: ok, last_error: err, refreshing: isRefreshing() };
}

export function queryFeed({ field, kind, limit = 60, offset = 0 } = {}) {
  let rows = db.prepare('SELECT * FROM feed_items ORDER BY published_at DESC, id DESC LIMIT 500').all();
  return rows
    .filter((r) => {
      if (kind && r.kind !== kind) return false;
      if (field) {
        const fs = parseJSON(r.fields, []);
        if (!fs.includes(field)) return false;
      }
      return true;
    })
    .slice(offset, offset + limit)
    .map(publicFeedItem);
}

export function publicFeedItem(r) {
  return {
    id: r.id,
    sourceId: r.source_id,
    sourceName: r.source_name,
    kind: r.kind,
    title: r.title,
    titleZh: r.title_zh || '',
    url: r.url,
    summary: r.summary,
    image: r.image,
    authors: r.authors,
    venue: r.venue,
    publishedAt: r.published_at,
    fetchedAt: r.fetched_at,
    fields: parseJSON(r.fields, []),
    extra: parseJSON(r.extra, {})
  };
}