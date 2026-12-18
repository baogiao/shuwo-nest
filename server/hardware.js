import { db, getMeta, setMeta } from './db.js';
import { nowISO, todayStr } from './util.js';

const CATEGORIES = [
  { id: 'gpu', name: '显卡', url: 'https://detail.zol.com.cn/vga/', aliases: ['GPU', '显卡', 'N卡', 'A卡'] },
  { id: 'cpu', name: 'CPU', url: 'https://detail.zol.com.cn/cpu/', aliases: ['CPU', '处理器'] },
  { id: 'memory', name: '内存', url: 'https://detail.zol.com.cn/memory/', aliases: ['内存', 'RAM', 'DDR4', 'DDR5'] },
  { id: 'ssd', name: '固态硬盘', url: 'https://detail.zol.com.cn/solid_state_drive/', aliases: ['固态', '固态硬盘', 'SSD'] },
  { id: 'motherboard', name: '主板', url: 'https://detail.zol.com.cn/motherboard/', aliases: ['主板', 'motherboard', 'MB'] }
];

const PUBLIC_PER_CATEGORY = 5;
const STORE_PER_CATEGORY = 64;
const PAGES_PER_CATEGORY = 2;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

export function hardwareCategoryList() {
  return CATEGORIES.map(({ id, name }) => ({ id, name }));
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&yen;/g, '¥');
}

function normalizeName(s) {
  return decodeEntities(String(s || '')).replace(/\s+/g, ' ').trim().replace(/[，,]\s*$/, '');
}

function parseZolList(html, cat, maxItems = STORE_PER_CATEGORY) {
  const items = [];
  const liRe = /<li[^>]*data-follow-id="p(\d+)"[^>]*>([\s\S]*?)<\/li>/g;
  let m;
  while ((m = liRe.exec(html)) && items.length < maxItems) {
    const pid = m[1];
    const block = m[2];
    const alt = block.match(/<img[^>]*\balt="([^"]+)"/);
    if (!alt) continue;
    const name = normalizeName(alt[1]);
    if (!name) continue;
    const pm = block.match(/class="price-type">([\d,.]+)</) || block.match(/(?:&yen;|¥|￥)\s*([\d,]+)/);
    const price = pm ? Number(pm[1].replace(/,/g, '')) : 0;
    if (!price || price < 30) continue;
    const href = block.match(/href="(\/[^"]+?index\d+\.shtml)"/);
    const img = block.match(/\.?src="(https?:\/\/[^"]+)"/);
    items.push({
      key: `${cat.id}:${pid}`,
      name: name.slice(0, 80),
      price,
      url: href ? `https://detail.zol.com.cn${href[1]}` : cat.url,
      image: img ? img[1].replace(/^http:\/\//, 'https://') : ''
    });
  }
  const seen = new Set();
  return items.filter((x) => (seen.has(x.key) ? false : (seen.add(x.key), true)));
}

function categoryPageUrl(cat, page) {
  if (page <= 1) return cat.url;
  const base = cat.url.endsWith('/') ? cat.url : cat.url + '/';
  return `${base}${page}.html`;
}

async function fetchCategoryPage(cat, page) {
  const res = await fetch(categoryPageUrl(cat, page), {
    headers: {
      'User-Agent': UA,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'zh-CN,zh;q=0.9'
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) throw new Error(`zol ${cat.id} p${page} http ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  let html;
  try {
    html = new TextDecoder('gbk').decode(buf);
  } catch {
    html = buf.toString('utf8');
  }
  return parseZolList(html, cat, STORE_PER_CATEGORY);
}

async function fetchCategory(cat) {
  const pages = Array.from({ length: PAGES_PER_CATEGORY }, (_, i) => i + 1);
  const results = await Promise.allSettled(pages.map((p) => fetchCategoryPage(cat, p)));
  const seen = new Set();
  const items = [];
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const it of r.value || []) {
      if (seen.has(it.key)) continue;
      seen.add(it.key);
      items.push(it);
      if (items.length >= STORE_PER_CATEGORY) break;
    }
    if (items.length >= STORE_PER_CATEGORY) break;
  }
  if (!items.length) {
    const err = results.find((r) => r.status === 'rejected');
    throw err?.reason || new Error(`zol ${cat.id} empty`);
  }
  return items;
}

function dayBefore(dateStr, days = 1) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() - days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

function decorateRows(rows, latest) {
  const prevStmt = db.prepare(
    'SELECT date, price FROM hardware_price_daily WHERE product_key = ? AND date < ? ORDER BY date DESC LIMIT 1'
  );
  const weekAgo = dayBefore(latest, 7);
  const weekStmt = db.prepare(
    'SELECT date, price FROM hardware_price_daily WHERE product_key = ? AND date <= ? ORDER BY date DESC LIMIT 1'
  );
  const prevDay = dayBefore(latest, 1);
  return rows.map((r) => {
    const cat = CATEGORY_MAP[r.category];
    const prev = prevStmt.get(r.product_key, latest);
    const week = weekStmt.get(r.product_key, weekAgo);
    const change = prev ? Number((r.price - prev.price).toFixed(2)) : null;
    const changePct = prev && prev.price > 0 ? Number(((change / prev.price) * 100).toFixed(2)) : null;
    const weekChange = week && week.date !== prev?.date ? Number((r.price - week.price).toFixed(2)) : null;
    const weekPct = week && week.price > 0 ? Number(((r.price - week.price) / week.price * 100).toFixed(2)) : null;
    return {
      key: r.product_key,
      name: r.name,
      category: r.category,
      categoryName: cat?.name || r.category,
      rank: r.rank,
      price: r.price,
      url: r.url,
      image: r.image,
      prevPrice: prev?.price ?? null,
      prevDate: prev?.date || '',
      vsYesterday: prev?.date === prevDay,
      change,
      changePct,
      weekPrice: week?.price ?? null,
      weekDate: week?.date || '',
      weekChange,
      weekChangePct: weekPct
    };
  });
}

let hwPromise = null;

export async function refreshHardware() {
  if (hwPromise) return hwPromise;
  hwPromise = (async () => {
    const date = todayStr();
    const ts = nowISO();
    const results = await Promise.allSettled(CATEGORIES.map((c) => fetchCategory(c)));
    const del = db.prepare('DELETE FROM hardware_price_daily WHERE date = ? AND category = ?');
    const ins = db.prepare(
      `INSERT INTO hardware_price_daily (date, product_key, category, rank, name, price, url, image, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(date, product_key) DO UPDATE SET
         category = excluded.category, rank = excluded.rank, name = excluded.name,
         price = excluded.price, url = excluded.url, image = excluded.image, updated_at = excluded.updated_at`
    );
    let ok = 0;
    db.exec('BEGIN');
    try {
      const validIds = new Set(CATEGORIES.map((c) => c.id));
      const stale = db.prepare('SELECT DISTINCT category FROM hardware_price_daily WHERE date = ?').all(date);
      for (const row of stale) {
        if (!validIds.has(row.category)) del.run(date, row.category);
      }
      results.forEach((r, i) => {
        if (r.status !== 'fulfilled' || !r.value?.length) return;
        const cat = CATEGORIES[i];
        del.run(date, cat.id);
        r.value.slice(0, STORE_PER_CATEGORY).forEach((it, idx) => {
          ins.run(date, it.key, cat.id, idx, it.name, it.price, it.url, it.image, ts);
        });
        ok++;
      });
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    if (ok > 0) {
      setMeta('hardware_updated_at', ts);
      setMeta('hardware_last_ok', String(ok));
    }
    return getHardwareBoard();
  })();
  try {
    return await hwPromise;
  } finally {
    hwPromise = null;
  }
}

export function getHardwareBoard() {
  const latest = db.prepare('SELECT MAX(date) AS d FROM hardware_price_daily').get()?.d;
  if (!latest) return { date: '', updated_at: null, categories: [] };
  const rows = db
    .prepare('SELECT * FROM hardware_price_daily WHERE date = ? AND rank < ? ORDER BY category, rank ASC')
    .all(latest, PUBLIC_PER_CATEGORY);
  const decorated = decorateRows(rows, latest);
  const byCat = new Map(CATEGORIES.map((c) => [c.id, []]));
  for (const r of decorated) {
    if (!byCat.has(r.category)) continue;
    byCat.get(r.category).push({
      key: r.key,
      name: r.name,
      price: r.price,
      url: r.url,
      image: r.image,
      prevPrice: r.prevPrice,
      prevDate: r.prevDate,
      vsYesterday: r.vsYesterday,
      change: r.change,
      changePct: r.changePct,
      weekPrice: r.weekPrice,
      weekDate: r.weekDate,
      weekChange: r.weekChange,
      weekChangePct: r.weekChangePct
    });
  }
  return {
    date: latest,
    updated_at: getMeta('hardware_updated_at', null),
    categories: CATEGORIES.map((c) => ({ id: c.id, name: c.name, items: byCat.get(c.id) || [] })).filter((c) => c.items.length)
  };
}

export function searchHardware(query, limit = 30) {
  const latest = db.prepare('SELECT MAX(date) AS d FROM hardware_price_daily').get()?.d;
  const q = String(query || '').trim().slice(0, 60);
  if (!latest) return { date: '', updated_at: null, query: q, results: [], total: 0 };
  if (!q) return { date: latest, updated_at: getMeta('hardware_updated_at', null), query: '', results: [], total: 0 };
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = db
    .prepare('SELECT * FROM hardware_price_daily WHERE date = ? ORDER BY category, rank ASC')
    .all(latest)
    .filter((r) => CATEGORY_MAP[r.category]);
  const scored = [];
  for (const r of rows) {
    const cat = CATEGORY_MAP[r.category];
    const hay = `${r.name} ${cat.name} ${(cat.aliases || []).join(' ')}`.toLowerCase();
    if (!tokens.every((t) => hay.includes(t))) continue;
    const nameLower = r.name.toLowerCase();
    let score = 0;
    if (nameLower.startsWith(q.toLowerCase())) score += 6;
    else if (nameLower.includes(q.toLowerCase())) score += 3;
    if ((cat.aliases || []).some((a) => a.toLowerCase() === q.toLowerCase()) || cat.name.toLowerCase() === q.toLowerCase()) score += 4;
    score -= Math.min(Number(r.rank) || 0, 20) * 0.01;
    scored.push({ r, score });
  }
  scored.sort((a, b) => b.score - a.score || a.r.rank - b.r.rank);
  const results = decorateRows(scored.slice(0, limit).map((x) => x.r), latest).map((x) => ({
    key: x.key,
    name: x.name,
    category: x.category,
    categoryName: x.categoryName,
    price: x.price,
    url: x.url,
    image: x.image,
    prevPrice: x.prevPrice,
    prevDate: x.prevDate,
    vsYesterday: x.vsYesterday,
    change: x.change,
    changePct: x.changePct,
    weekPrice: x.weekPrice,
    weekDate: x.weekDate,
    weekChange: x.weekChange,
    weekChangePct: x.weekChangePct
  }));
  return {
    date: latest,
    updated_at: getMeta('hardware_updated_at', null),
    query: q,
    results,
    total: scored.length
  };
}

export async function ensureHardware(maxAgeMs = 6 * 3600_000) {
  const at = getMeta('hardware_updated_at', '');
  const age = at ? Date.now() - new Date(at).getTime() : Infinity;
  if (age < maxAgeMs) return getHardwareBoard();
  try {
    return await refreshHardware();
  } catch (e) {
    const board = getHardwareBoard();
    if (board.categories.length) return board;
    throw e;
  }
}

export function hardwareSnapshotSafe() {
  try {
    return getHardwareBoard();
  } catch {
    return { date: '', updated_at: null, categories: [] };
  }
}