// 首页「小黑盒热榜」数据源：热榜列表 + 站内帖子详情，全部在小黑盒公开 Web 接口上签名请求
// 结果写入 meta 缓存，接口偶发超时也能用上一批缓存兜底。
import crypto from 'node:crypto';
import { getMeta, setMeta } from './db.js';
import { nowISO } from './util.js';

const API_BASE = 'https://api.xiaoheihe.cn';
const CACHE_KEY = 'xhh_hot_v1';
const DETAIL_CACHE_KEY = 'xhh_detail_v1_';
const HOT_TTL = 15 * 60_000;
const DETAIL_TTL = 30 * 60_000;
const MAX_HOT = 20;
const MAX_DETAIL_BLOCKS = 260;

const R_CHARSET = 'AB45STUVWZEFGJ6CH01D237IXYPQRKLMN89';
const RND_KEY = 'Z7mFG4tQp9Ws2LxB8H';
const NONCE_CHARS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

const md5 = (s) => crypto.createHash('md5').update(String(s)).digest('hex');
const hmacSha256 = (key, msg) => crypto.createHmac('sha256', key).update(String(msg)).digest('hex');

function tw(s, charset, n) {
  const sub = charset.slice(0, n);
  return [...String(s)].map((ch) => sub[ch.codePointAt(0) % sub.length]).join('');
}
function rw(s, charset) {
  return [...String(s)].map((ch) => charset[ch.codePointAt(0) % charset.length]).join('');
}
function interleave(values) {
  const maxLen = Math.max(...values.map((v) => v.length));
  let out = '';
  for (let i = 0; i < maxLen; i++) for (const v of values) if (i < v.length) out += v[i];
  return out;
}
function ty(v) {
  return v & 128 ? ((v << 1) ^ 27) & 255 : (v << 1) & 255;
}
function da(v) {
  return ty(v) ^ v;
}
function vs(v) {
  return da(ty(v));
}
function dolC(v) {
  return vs(da(ty(v)));
}
function dl(v) {
  return dolC(v) ^ vs(v) ^ da(v);
}
function mixColumns(values) {
  const [a, b, c, d] = values;
  const next = [
    dl(a) ^ dolC(b) ^ vs(c) ^ da(d),
    da(a) ^ dl(b) ^ dolC(c) ^ vs(d),
    vs(a) ^ da(b) ^ dl(c) ^ dolC(d),
    dolC(a) ^ vs(b) ^ da(c) ^ dl(d)
  ];
  return [...next, ...values.slice(4)];
}
function cleanPath(path) {
  return '/' + String(path).split('/').filter(Boolean).join('/') + '/';
}
function calcHkey(path, timestamp, nonce) {
  const normalized = cleanPath(path);
  const partTime = tw(String(timestamp + 1), R_CHARSET, -2);
  const partPath = rw(normalized, R_CHARSET);
  const partNonce = rw(nonce, R_CHARSET);
  const digest = md5(interleave([partTime, partPath, partNonce]).slice(0, 20));
  const transformed = mixColumns([...digest.slice(-6)].map((ch) => ch.codePointAt(0))).map((x) => x & 255);
  const upper = String(transformed.reduce((a, b) => a + b, 0) % 100).padStart(2, '0');
  const lower = tw(digest.slice(0, 5), R_CHARSET, -4);
  return lower + upper;
}
function calcRnd(nonce, timestamp) {
  const message = `${RND_KEY}${nonce}${timestamp}:${nonce}`;
  return '15:' + hmacSha256(RND_KEY, message);
}
function randomNonce() {
  let s = '';
  for (let i = 0; i < 32; i++) s += NONCE_CHARS[Math.floor(Math.random() * NONCE_CHARS.length)];
  return s;
}
function signedQuery(path, extra = {}) {
  const timestamp = Math.floor(Date.now() / 1000);
  const nonce = randomNonce();
  return {
    os_type: 'web',
    app: 'heybox',
    x_client_type: 'weboutapp',
    x_client_version: '',
    x_os_type: 'Windows',
    x_app: 'heybox',
    heybox_id: '-1',
    _time: String(timestamp),
    nonce,
    hkey: calcHkey(path, timestamp, nonce),
    _rnd: calcRnd(nonce, timestamp),
    version: '999.0.4',
    ...extra
  };
}

async function xhhGet(path, extra = {}, timeout = 10_000) {
  const qs = new URLSearchParams(signedQuery(path, extra));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(`${API_BASE}${path}?${qs}`, {
      headers: {
        Accept: 'application/json, text/plain, */*',
        Referer: 'https://www.xiaoheihe.cn/',
        Origin: 'https://www.xiaoheihe.cn',
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36'
      },
      signal: ctrl.signal
    });
    if (!res.ok) throw new Error(`小黑盒接口 HTTP ${res.status}`);
    const data = await res.json();
    if (data?.status === 'failed' || data?.status === 'login') throw new Error(data.msg || '小黑盒接口拒绝请求');
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      const n = parseInt(h, 16);
      return Number.isFinite(n) ? String.fromCodePoint(n) : '';
    })
    .replace(/&#(\d+);/g, (_, d) => {
      const n = Number(d);
      return Number.isFinite(n) ? String.fromCodePoint(n) : '';
    });
}

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
    .replace(/\[cube_[^\]]+\]/gi, ' [表情] ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// 把小黑盒帖子里带 HTML 的 text 字段转成安全的文本/图片块，前端按块渲染（不直接 innerHTML 原始 HTML）
function htmlToBlocks(html) {
  let s = String(html || '');
  if (!s.trim()) return [];
  s = s
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<img\b[^>]*>/gi, (m) => {
      const mm = /\b(?:src|data-original|data-src)=["'](https:\/\/[^"']+)["']/i.exec(m);
      return mm ? `\n[[XHHIMG:${mm[1]}]]\n` : '';
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote|tr|section)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<[^>]+>/g, '');
  const lines = decodeEntities(s)
    .split(/\n+/)
    .map((x) => x.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);
  const blocks = [];
  for (const line of lines) {
    const im = /^\[\[XHHIMG:(https:\/\/[^\]]+)\]\]$/.exec(line);
    if (im) {
      if (blocks.length >= MAX_DETAIL_BLOCKS) break;
      blocks.push({ type: 'image', url: im[1] });
      continue;
    }
    if (blocks.length >= MAX_DETAIL_BLOCKS) break;
    blocks.push({ type: 'text', text: line.slice(0, 2000) });
  }
  return blocks;
}

function parseLinkText(text) {
  if (Array.isArray(text)) return text.map((x) => (typeof x === 'string' ? x : x?.text || '')).join('\n');
  if (typeof text !== 'string') return '';
  const trimmed = text.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const arr = JSON.parse(trimmed);
      if (Array.isArray(arr)) return arr.map((x) => (typeof x === 'string' ? x : x?.text || '')).join('\n');
      if (arr && typeof arr === 'object' && typeof arr.text === 'string') return arr.text;
    } catch {}
  }
  return text;
}

function timeIso(sec) {
  const n = Number(sec) || 0;
  if (!n) return nowISO();
  const ms = n > 1e12 ? n : n * 1000;
  return new Date(ms).toISOString();
}

function mapHotItem(x, idx) {
  const linkid = String(x?.linkid || x?.link_id || '').trim();
  if (!/^\d{4,}$/.test(linkid)) return null;
  const coverRaw = x?.thumbs?.[0] || x?.imgs?.[0] || x?.title_img || x?.thumb || '';
  const cover = /^https:\/\//.test(String(coverRaw)) ? String(coverRaw) : '';
  const topics = Array.isArray(x?.topics) ? x.topics.map((t) => String(t?.name || '').trim()).filter(Boolean).slice(0, 2) : [];
  return {
    rank: idx + 1,
    id: linkid,
    title: String(x?.title || '').trim().slice(0, 200),
    summary: String(x?.description || '').replace(/\[cube_[^\]]+\]/gi, ' [表情] ').trim().slice(0, 180),
    cover,
    topics,
    click: Number(x?.click) || 0,
    comments: Number(x?.comment_num) || 0,
    up: Number(x?.up) || 0,
    publishedAt: timeIso(x?.modify_at || x?.create_at || x?.create_str),
    url: `https://www.xiaoheihe.cn/app/bbs/link/${linkid}`
  };
}

function readCache(key) {
  try {
    return JSON.parse(getMeta(key, '') || 'null');
  } catch {
    return null;
  }
}

let refreshing = null;

export async function getGameData({ force = false } = {}) {
  const cached = readCache(CACHE_KEY);
  const age = cached?.at ? Date.now() - new Date(cached.at).getTime() : Infinity;
  if (!force && cached?.items?.length && age < HOT_TTL) {
    return { items: cached.items, source: '小黑盒热榜', updated_at: cached.at, stale: false };
  }
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const data = await xhhGet('/bbs/app/hot_news/main_list', { offset: '0', limit: String(MAX_HOT) });
        const rawList = Array.isArray(data?.result?.links) ? data.result.links : [];
        const items = rawList.map(mapHotItem).filter(Boolean).slice(0, MAX_HOT);
        if (!items.length) throw new Error('小黑盒热榜暂时没有数据');
        const payload = { at: nowISO(), items };
        try { setMeta(CACHE_KEY, JSON.stringify(payload)); } catch {}
        return payload;
      } finally {
        refreshing = null;
      }
    })();
  }
  try {
    const fresh = await refreshing;
    return { items: fresh.items, source: '小黑盒热榜', updated_at: fresh.at, stale: false };
  } catch (e) {
    if (cached?.items?.length) {
      return { items: cached.items, source: '小黑盒热榜', updated_at: cached.at, stale: true, error: e.message || '小黑盒热榜暂时连不上' };
    }
    return { items: [], source: '小黑盒热榜', updated_at: null, stale: false, error: e.message || '小黑盒热榜暂时连不上' };
  }
}

function flattenComments(result, link) {
  const src = Array.isArray(result?.comments)
    ? result.comments
    : Array.isArray(result?.comment?.comments)
      ? result.comment.comments
      : Array.isArray(link?.comments)
        ? link.comments
        : [];
  const out = [];
  for (const floor of src) {
    const list = Array.isArray(floor?.comment) ? floor.comment : Array.isArray(floor?.comments) ? floor.comments : [floor];
    for (const c of list) {
      if (!c || !c.text) continue;
      const u = c.user || {};
      out.push({
        id: String(c.commentid || c.comment_id || ''),
        user: {
          nickname: String(u.username || u.nickname || '盒友').trim().slice(0, 30),
          avatar: /^https:\/\//.test(String(u.avatar || u.avartar || '')) ? String(u.avatar || u.avartar) : ''
        },
        text: stripTags(c.text).slice(0, 400),
        up: Number(c.up) || 0,
        replies: Number(c.child_num) || 0,
        ip: String(c.ip_location || '').slice(0, 20),
        createdAt: timeIso(c.create_at || c.create_time)
      });
      if (out.length >= 12) return out;
    }
  }
  return out;
}

export async function getGameDetail(id, { force = false } = {}) {
  const linkId = String(id || '').trim();
  if (!/^\d{4,20}$/.test(linkId)) throw new Error('帖子 ID 不对');
  const cacheKey = DETAIL_CACHE_KEY + linkId;
  const cached = readCache(cacheKey);
  const age = cached?.at ? Date.now() - new Date(cached.at).getTime() : Infinity;
  if (!force && cached?.detail && age < DETAIL_TTL) return cached.detail;

  let data;
  try {
    data = await xhhGet(
      '/bbs/app/link/tree',
      {
        link_id: linkId,
        is_share: '1',
        offset: '0',
        limit: '3',
        use_concept_type: '',
        x_app: 'heybox_website',
        web_version: '2.5'
      },
      11_000
    );
  } catch (e) {
    // 详情接口偶发限流 / 验证码时，退回热榜里已有的摘要，至少点进来有东西看
    const cachedHot = readCache(CACHE_KEY)?.items?.find((x) => x.id === linkId);
    if (cachedHot) {
      return {
        id: linkId,
        title: cachedHot.title,
        summary: cachedHot.summary,
        author: { username: '小黑盒热榜', avatar: '' },
        createAt: cachedHot.publishedAt,
        click: cachedHot.click || 0,
        comments: cachedHot.comments || 0,
        up: cachedHot.up || 0,
        topics: cachedHot.topics || [],
        blocks: cachedHot.summary ? [{ type: 'text', text: cachedHot.summary }] : [],
        commentList: [],
        url: cachedHot.url,
        warning: '小黑盒详情暂时限流，先显示热榜摘要，稍后再点一次试试'
      };
    }
    throw e;
  }
  const result = data?.result || {};
  const link = result.link || {};
  if (!link || !link.title) throw new Error(data?.msg || '这篇热榜帖子没找到内容');
  const html = parseLinkText(link.text ?? link.content ?? '');
  let blocks = htmlToBlocks(html);
  if (!blocks.length && link.description) blocks = [{ type: 'text', text: stripTags(link.description) }];
  const user = link.user || {};
  const author = {
    username: String(user.username || '盒友').trim().slice(0, 40),
    avatar: /^https:\/\//.test(String(user.avatar || user.avartar || '')) ? String(user.avatar || user.avartar) : ''
  };
  const stats = link.stats || {};
  const detail = {
    id: linkId,
    title: String(link.title || '').trim().slice(0, 240),
    summary: String(link.description || '').replace(/\[cube_[^\]]+\]/gi, ' [表情] ').trim().slice(0, 220),
    author,
    createAt: timeIso(link.create_at || link.createAt || link.modify_at),
    click: Number(link.click ?? stats.click) || 0,
    comments: Number(link.comment_num ?? stats.comment_num ?? 0) || 0,
    up: Number(link.up ?? stats.up ?? 0) || 0,
    topics: Array.isArray(link.topics) ? link.topics.map((t) => String(t?.name || '').trim()).filter(Boolean).slice(0, 4) : [],
    blocks,
    commentList: flattenComments(result, link),
    url: `https://www.xiaoheihe.cn/app/bbs/link/${linkId}`
  };
  try { setMeta(cacheKey, JSON.stringify({ at: nowISO(), detail })); } catch {}
  return detail;
}