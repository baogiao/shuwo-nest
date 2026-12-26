// 首页「小黑盒热榜」数据源：热榜列表 + 站内帖子详情，全部在小黑盒公开 Web 接口上签名请求
// 结果写入 meta 缓存，接口偶发超时也能用上一批缓存兜底。
import crypto from 'node:crypto';
import { getMeta, setMeta } from './db.js';
import { nowISO } from './util.js';

const API_BASE = 'https://api.xiaoheihe.cn';
const CACHE_KEY = 'xhh_hot_v2';
const DETAIL_CACHE_KEY = 'xhh_detail_v2_';
const HOT_TTL = 15 * 60_000;
const DETAIL_TTL = 6 * 3600_000;
const PARTIAL_DETAIL_TTL = 8 * 60_000;
const MAX_HOT = 20;
const MAX_DETAIL_BLOCKS = 260;
const SEARCH_PATH = '/bbs/app/api/general/search/v1';
const MAX_STITCH_SEARCHES = 7;
const SEARCH_COOLDOWN_MS = 10 * 60_000;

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
    if (data?.status === 'show_captcha') {
      const err = new Error('小黑盒接口触发验证码');
      err.captcha = true;
      throw err;
    }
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

function cleanEmojiCodes(text) {
  return String(text || '').replace(/\[(?:cube|heygirl|heybox|hh|emoji)[^\]\n]*\]/gi, ' [表情] ');
}

function stripTags(html) {
  return cleanEmojiCodes(decodeEntities(String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function imageUrlOf(x) {
  if (typeof x === 'string') return /^https:\/\//.test(x) ? x : '';
  const raw = x?.url || x?.src || x?.img || x?.image || '';
  return /^https:\/\//.test(String(raw)) ? String(raw) : '';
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
  const rawImgs = Array.isArray(x?.imgs) && x.imgs.length ? x.imgs : (Array.isArray(x?.thumbs) ? x.thumbs : []);
  const imgs = rawImgs.map(imageUrlOf).filter(Boolean);
  const uniqueImgs = [...new Set(imgs)];
  const cover = uniqueImgs[0] || imageUrlOf(x?.title_img) || imageUrlOf(x?.thumb);
  const topics = Array.isArray(x?.topics) ? x.topics.map((t) => String(t?.name || t || '').trim()).filter(Boolean).slice(0, 2) : [];
  const description = cleanEmojiCodes(String(x?.description || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim().slice(0, 1200);
  return {
    rank: idx + 1,
    id: linkid,
    title: String(x?.title || '').trim().slice(0, 200),
    summary: description.slice(0, 180),
    description,
    cover,
    imgs: uniqueImgs.slice(0, 6),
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

let searchBlockedUntil = 0;
let searchQueue = Promise.resolve();

function searchBlocked() {
  return Date.now() < searchBlockedUntil;
}

// 小黑盒搜索接口同时最多一条请求，间隔 320ms；触发验证码后全局冷却 10 分钟
function queueSearch(fn) {
  const run = searchQueue.then(fn, fn);
  searchQueue = run.catch(() => {}).then(() => new Promise((r) => setTimeout(r, 320)));
  return run;
}

async function searchLinkInfo(query, linkId, { limit = 12 } = {}) {
  const q = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (q.length < 2 || searchBlocked()) return null;
  return queueSearch(async () => {
    if (searchBlocked()) return null;
    try {
      const data = await xhhGet(
        SEARCH_PATH,
        {
          x_app: 'heybox_pc_v2',
          q,
          search_type: 'link',
          offset: '0',
          limit: String(limit)
        },
        9000
      );
      const items = Array.isArray(data?.result?.items) ? data.result.items : [];
      for (const it of items) {
        const info = it?.info || it;
        if (String(info?.linkid || info?.link_id || '') === String(linkId)) return info;
      }
      return null;
    } catch (e) {
      if (e?.captcha) searchBlockedUntil = Date.now() + SEARCH_COOLDOWN_MS;
      return null;
    }
  });
}

function cleanSearchText(raw) {
  return cleanEmojiCodes(decodeEntities(String(raw || '').replace(/<\/?em[^>]*>/gi, '').replace(/<[^>]+>/g, '')))
    .replace(/\s+/g, ' ')
    .trim();
}

function titleSearchQuery(title) {
  const s = String(title || '')
    .replace(/[【】《》「」『』\[\]（）()!！?？:：,，.。·—\-_|/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.slice(0, 30).trim();
}

// 把搜索摘要窗口拼到已有正文后面：优先首尾重叠，其次在旧正文中定位新摘要开头
function mergeArticle(current, snippet) {
  const cur = String(current || '').replace(/\s+/g, ' ').trim();
  const sn = String(snippet || '').replace(/\s+/g, ' ').trim();
  if (!sn) return cur;
  if (!cur) return sn;
  if (cur.includes(sn)) return cur;
  if (sn.includes(cur)) return sn;
  if (cur.startsWith(sn)) return cur.length >= sn.length ? cur : sn;
  if (sn.startsWith(cur)) return sn;
  const maxOverlap = Math.min(cur.length, sn.length, 120);
  for (let k = maxOverlap; k >= 6; k--) {
    if (cur.slice(-k) === sn.slice(0, k)) return cur + sn.slice(k);
  }
  const head = sn.slice(0, Math.min(14, sn.length));
  const pos = cur.lastIndexOf(head);
  if (pos >= 0 && pos + sn.length > cur.length) return cur + sn.slice(cur.length - pos);
  return cur.length >= sn.length ? cur : sn;
}

function tailQueryCandidates(article, titleCore) {
  const cleaned = String(article || '')
    .replace(/\[[^\]\n]*\]/g, ' ')
    .replace(/[^\u4e00-\u9fa5A-Za-z0-9]+/g, ' ')
    .trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const n = tokens.length;
  const tok = (back) => tokens[n - back] || '';
  const cands = [];
  const last = tok(1).slice(-12);
  const prev = tok(2).slice(-12);
  if (prev && last) cands.push(`${prev} ${last}`);
  // 尾部最近两个词有时太泛（如“如何领取游戏 在游戏的有效的免费”），
  // 往前取一组更具体的短语；搜索片段窗口会从这里往后覆盖到文章结尾。
  const earlierShort = tok(4).slice(-4);
  const earlierMain = tok(3).slice(-14);
  if (earlierMain) {
    if (earlierShort) cands.push(`${earlierShort} ${earlierMain}`);
    cands.push(earlierMain);
  }
  if (last) cands.push(last);
  if (titleCore && last) {
    const short = last.slice(-4);
    if (short && !titleCore.includes(short)) cands.push(`${titleCore} ${short}`);
  }
  return [...new Set(cands.map((x) => x.trim()).filter((x) => x.length >= 2))];
}

function topicsFromInfo(info) {
  return Array.isArray(info?.topics)
    ? info.topics.map((t) => String(t?.name || t || '').trim()).filter(Boolean).slice(0, 4)
    : [];
}

function splitArticleParagraphs(text) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  if (!raw) return [];
  const parts = [];
  let buf = '';
  for (const ch of raw) {
    buf += ch;
    const sentenceEnd = '。！？!?'.includes(ch);
    if ((sentenceEnd && buf.length >= 70) || buf.length >= 190) {
      parts.push(buf.trim());
      buf = '';
    }
  }
  if (buf.trim()) parts.push(buf.trim());
  if (parts.length > 1 && parts[parts.length - 1].length < 18) {
    parts[parts.length - 2] += parts.pop();
  }
  return parts;
}

function articleBlocks(text, images = []) {
  const blocks = splitArticleParagraphs(text).map((t) => ({ type: 'text', text: t }));
  const imgBlocks = [...new Set((images || []).map(imageUrlOf).filter(Boolean))].slice(0, 6).map((url) => ({ type: 'image', url }));
  if (imgBlocks.length) {
    const at = blocks.length > 1 ? 1 : blocks.length;
    blocks.splice(at, 0, ...imgBlocks);
  }
  return blocks.slice(0, MAX_DETAIL_BLOCKS);
}

// 详情接口在匿名请求下基本都会被 show_captcha 拦；能拿到完整正文时优先用（还能带评论）
async function tryTreeDetail(linkId) {
  try {
    const data = await xhhGet(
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
      8000
    );
    const result = data?.result || {};
    const link = result.link || {};
    if (!link || !link.title) return null;
    const html = parseLinkText(link.text ?? link.content ?? '');
    const blocks = htmlToBlocks(html);
    const textLen = blocks.filter((b) => b.type === 'text').reduce((n, b) => n + String(b.text || '').length, 0);
    if (textLen < 80) return null;
    const user = link.user || {};
    const stats = link.stats || {};
    return {
      id: linkId,
      title: String(link.title || '').trim().slice(0, 240),
      summary: cleanEmojiCodes(String(link.description || '')).trim().slice(0, 220),
      author: {
        username: String(user.username || user.nickname || '盒友').trim().slice(0, 40),
        avatar: imageUrlOf(user.avatar || user.avartar)
      },
      createAt: timeIso(link.create_at || link.createAt || link.modify_at),
      click: Number(link.click ?? stats.click) || 0,
      comments: Number(link.comment_num ?? stats.comment_num ?? 0) || 0,
      up: Number(link.up ?? stats.up ?? 0) || 0,
      topics: Array.isArray(link.topics) ? link.topics.map((t) => String(t?.name || '').trim()).filter(Boolean).slice(0, 4) : [],
      blocks: blocks.slice(0, MAX_DETAIL_BLOCKS),
      commentList: flattenComments(result, link),
      url: `https://www.xiaoheihe.cn/app/bbs/link/${linkId}`
    };
  } catch {
    return null;
  }
}

export async function getGameDetail(id, { force = false } = {}) {
  const linkId = String(id || '').trim();
  if (!/^\d{4,20}$/.test(linkId)) throw new Error('帖子 ID 不对');
  const cacheKey = DETAIL_CACHE_KEY + linkId;
  const cached = readCache(cacheKey);
  const cacheTtl = cached?.detail?.partial ? PARTIAL_DETAIL_TTL : DETAIL_TTL;
  const age = cached?.at ? Date.now() - new Date(cached.at).getTime() : Infinity;
  if (!force && cached?.detail && age < cacheTtl) return cached.detail;

  let hot = readCache(CACHE_KEY)?.items?.find((x) => x.id === linkId) || null;
  if (!hot) {
    try {
      const fresh = await getGameData();
      hot = (fresh?.items || []).find((x) => x.id === linkId) || null;
    } catch {}
  }

  const direct = await tryTreeDetail(linkId);
  if (direct) {
    try { setMeta(cacheKey, JSON.stringify({ at: nowISO(), detail: direct })); } catch {}
    return direct;
  }

  let meta = null;
  let sawInfo = false;
  let full = cleanSearchText(hot?.description || hot?.summary || '');
  const seen = new Set();
  let searchCalls = 0;
  const takeInfo = (info) => {
    if (!info) return 0;
    sawInfo = true;
    if (!meta) meta = info;
    else {
      if (!meta.user && info.user) meta.user = info.user;
      if (!meta.title && info.title) meta.title = info.title;
      if ((!meta.topics || !meta.topics.length) && info.topics?.length) meta.topics = info.topics;
      if (!meta.share_url && info.share_url) meta.share_url = info.share_url;
    }
    const before = full.length;
    full = mergeArticle(full, cleanSearchText(info.description));
    return full.length - before;
  };

  const titleCore = titleSearchQuery(hot?.title || '');
  const seedQuery = titleCore || linkId;
  if (searchCalls < MAX_STITCH_SEARCHES && !searchBlocked()) {
    seen.add(seedQuery);
    searchCalls++;
    const info = await searchLinkInfo(seedQuery, linkId);
    if (info) takeInfo(info);
  }
  if (!meta && hot && !seen.has(linkId) && searchCalls < MAX_STITCH_SEARCHES && !searchBlocked()) {
    seen.add(linkId);
    searchCalls++;
    const info = await searchLinkInfo(linkId, linkId);
    if (info) takeInfo(info);
  }

  // 搜索摘要每次只给一段窗口：取当前正文尾部关键词继续搜，把同一帖子的后续片段接上
  for (let round = 0; round < 6; round++) {
    if (searchCalls >= MAX_STITCH_SEARCHES || searchBlocked()) break;
    if (!full || full.length > 3000) break;
    const cands = tailQueryCandidates(full, titleCore).filter((q) => !seen.has(q));
    if (!cands.length) break;
    let progressed = false;
    for (const q of cands.slice(0, 2)) {
      if (searchCalls >= MAX_STITCH_SEARCHES || searchBlocked()) break;
      seen.add(q);
      searchCalls++;
      const info = await searchLinkInfo(q, linkId);
      if (!info) continue;
      const added = takeInfo(info);
      if (added >= 4) {
        progressed = true;
        break;
      }
    }
    if (!progressed) break;
  }

  const metaTitle = String(meta?.title || hot?.title || '').trim();
  if (!metaTitle && !full) throw new Error('这篇热榜帖子没找到内容');
  const user = meta?.user || {};
  const author = {
    username: String(user.username || user.nickname || (hot ? '小黑盒热榜' : '盒友')).trim().slice(0, 40),
    avatar: imageUrlOf(user.avatar || user.avartar || user.avatar_url || user.headimg)
  };
  const metaImages = [
    ...(Array.isArray(meta?.imgs) ? meta.imgs : []),
    ...(Array.isArray(meta?.thumbs) ? meta.thumbs : [])
  ].map(imageUrlOf).filter(Boolean);
  const images = metaImages.length
    ? metaImages
    : (hot?.imgs?.length ? hot.imgs : [hot?.cover]).map(imageUrlOf).filter(Boolean);
  const blocks = articleBlocks(full, images);
  const partial = !sawInfo || (searchBlocked() && full.length < 260);
  const createdAtRaw = meta?.create_at || meta?.createAt || meta?.modify_at;
  const detail = {
    id: linkId,
    title: String(metaTitle || '小黑盒热榜帖子').slice(0, 240),
    summary: String(full || hot?.summary || '').slice(0, 220),
    author,
    createAt: createdAtRaw ? timeIso(createdAtRaw) : (hot?.publishedAt || nowISO()),
    click: Number(meta?.click ?? meta?.stats?.click ?? hot?.click) || 0,
    comments: Number(meta?.comment_num ?? meta?.stats?.comment_num ?? hot?.comments) || 0,
    up: Number(meta?.up ?? meta?.stats?.up ?? hot?.up) || 0,
    topics: topicsFromInfo(meta).length ? topicsFromInfo(meta) : (hot?.topics || []),
    blocks,
    commentList: [],
    url: String(meta?.share_url || hot?.url || `https://www.xiaoheihe.cn/app/bbs/link/${linkId}`),
    partial
  };
  try { setMeta(cacheKey, JSON.stringify({ at: nowISO(), detail })); } catch {}
  return detail;
}
