import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { db, getMeta, setMeta } from './db.js';
import { nowISO } from './util.js';

const UA_APP = process.env.BILI_UA || 'NestApp/1.0 (private friends nest; like curl)';
const UA_MOBILE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const UA_DESKTOP =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const MIXIN_KEY_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14,
  39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56,
  59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52
];

function md5(s) {
  return crypto.createHash('md5').update(s).digest('hex');
}

async function fetchWithTimeout(url, opts = {}, ms = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function normalizePic(url = '') {
  if (!url) return '';
  if (url.startsWith('//')) return 'https:' + url;
  return url.replace(/^http:\/\//, 'https://');
}

function parseDurationStr(d) {
  if (typeof d === 'number') return d;
  const parts = String(d || '0')
    .split(':')
    .map((x) => parseInt(x, 10) || 0);
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

export function extractVideoId(input) {
  const text = String(input || '').trim();
  if (!text) return null;
  const bv = text.match(/BV[0-9A-Za-z]{10}/);
  if (bv) return { bvid: bv[0] };
  const av = text.match(/av(\d{1,12})/i);
  if (av) return { aid: Number(av[1]) };
  const urlMatch = text.match(/https?:\/\/[^\s，。]+/);
  return { url: urlMatch ? urlMatch[0] : null };
}

// 解析分享文本 / 短链，拿到 bvid
export async function resolveBvid(input) {
  let extracted = extractVideoId(input);
  if (!extracted) throw new Error('没认出 B 站链接或 BV 号');

  if (extracted.aid) {
    return await fetchVideoByAid(extracted.aid);
  }

  if (extracted.bvid) {
    return await fetchVideoInfo(extracted.bvid);
  }

  const url = extracted.url;
  if (!url) throw new Error('没认出 B 站链接或 BV 号');
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('链接格式不对');
  }
  const host = parsed.hostname.toLowerCase();
  const allowHosts = ['b23.tv', 'bili2233.cn', 'bilibili.com', 'www.bilibili.com', 'm.bilibili.com'];
  if (!allowHosts.some((h) => host === h || host.endsWith('.' + h))) {
    throw new Error('只支持 B 站链接或 BV 号');
  }

  // 短链先跟一次跳转
  const res = await fetchWithTimeout(url, { redirect: 'manual', headers: { 'User-Agent': UA_MOBILE } });
  const loc = res.headers.get('location');
  if (loc) {
    const next = new URL(loc, url).toString();
    const found = next.match(/BV[0-9A-Za-z]{10}/);
    if (found) return await fetchVideoInfo(found[0]);
    const avFound = next.match(/av(\d{1,12})/i);
    if (avFound) return await fetchVideoByAid(Number(avFound[1]));
  }
  const found = url.match(/BV[0-9A-Za-z]{10}/);
  if (found) return await fetchVideoInfo(found[0]);
  throw new Error('短链里没找到视频，换个链接试试');
}

// 普通接口（view / nav 等）带指纹 Cookie 更稳；取流接口不能带假 buvid，否则容易 412
function biliCookie() {
  return String(getMeta('bili_cookie', '') || '').trim();
}

async function viewCookie() {
  const login = biliCookie();
  if (login) return login;
  const fp = await getBuvid();
  const parts = [];
  if (fp.b_3) parts.push(`buvid3=${fp.b_3}`);
  if (fp.b_4) parts.push(`buvid4=${fp.b_4}`);
  parts.push(`b_nut=${Math.floor(Date.now() / 1000)}`);
  return parts.join('; ') + ';';
}

async function fetchViewJson(query) {
  const cookie = await viewCookie();
  const res = await fetchWithTimeout(`https://api.bilibili.com/x/web-interface/view?${query}`, {
    headers: {
      'User-Agent': UA_DESKTOP,
      Referer: 'https://www.bilibili.com/',
      Origin: 'https://www.bilibili.com',
      Accept: 'application/json, text/plain, */*',
      ...(cookie ? { Cookie: cookie } : {})
    }
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(res.status === 412 ? 'B站接口被风控了，稍后再试' : 'B站接口返回异常，稍后再试');
  }
  if (json.code !== 0) throw new Error(biliError(json));
  return json.data;
}

async function fetchVideoByAid(aid) {
  return normalizeVideo(await fetchViewJson(`aid=${Number(aid)}`));
}

export async function fetchVideoInfo(bvid) {
  return normalizeVideo(await fetchViewJson(`bvid=${encodeURIComponent(bvid)}`));
}

function biliError(json) {
  if (json.code === -404) return '视频不存在或已下架';
  if (json.code === 62002) return '视频还在审核中';
  if (json.code === 62004) return '视频仅自己可见';
  return `B站接口报错：${json.message || json.code}`;
}

export function normalizeVideo(d) {
  const page = (d.pages && d.pages[0]) || {};
  return {
    bvid: d.bvid,
    aid: d.aid,
    cid: d.cid || page.cid || 0,
    title: d.title || '',
    cover: normalizePic(d.pic || ''),
    author: d.owner?.name || '',
    author_mid: d.owner?.mid || 0,
    author_face: normalizePic(d.owner?.face || ''),
    duration: d.duration || 0,
    description: (d.desc || '').slice(0, 600),
    tname: d.tname || d.tname_v2 || '',
    stat: {
      view: d.stat?.view || 0,
      danmaku: d.stat?.danmaku || 0,
      reply: d.stat?.reply || 0,
      like: d.stat?.like || 0,
      coin: d.stat?.coin || 0,
      favorite: d.stat?.favorite || 0,
      share: d.stat?.share || 0
    },
    pubdate: d.pubdate || 0
  };
}

// 把视频写进视频墙（同一视频多次分享累加 share_count）
export function saveVideo(video, userId) {
  const exists = db.prepare('SELECT bvid FROM videos WHERE bvid = ?').get(video.bvid);
  const ts = nowISO();
  if (!exists) {
    db.prepare(
      `INSERT INTO videos (bvid, aid, cid, title, cover, author, author_mid, author_face, duration, description, tname, stat, pubdate, shared_by, shared_at, share_count, last_shared_by, last_shared_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(
      video.bvid, video.aid, video.cid, video.title, video.cover, video.author, video.author_mid, video.author_face,
      video.duration, video.description, video.tname, JSON.stringify(video.stat || {}), video.pubdate, userId, ts, userId, ts
    );
  } else {
    db.prepare(
      `UPDATE videos SET title = ?, cover = ?, author = ?, duration = ?, stat = ?, last_shared_by = ?, last_shared_at = ?, share_count = share_count + 1 WHERE bvid = ?`
    ).run(video.title, video.cover, video.author, video.duration, JSON.stringify(video.stat || {}), userId, ts, video.bvid);
  }
}

export function getVideoRow(bvid) {
  return db.prepare('SELECT * FROM videos WHERE bvid = ?').get(bvid);
}

// ---------- B站搜索（WBI 签名） ----------
let wbiCache = { mixinKey: '', ts: 0 };
let buvidCache = { b_3: '', b_4: '', ts: 0 };

async function getMixinKey() {
  if (wbiCache.mixinKey && Date.now() - wbiCache.ts < 3600_000) return wbiCache.mixinKey;
  const res = await fetchWithTimeout('https://api.bilibili.com/x/web-interface/nav', { headers: { 'User-Agent': UA_DESKTOP } });
  const json = await res.json();
  const img = (json.data?.wbi_img?.img_url || '').split('/').pop().split('.')[0];
  const sub = (json.data?.wbi_img?.sub_url || '').split('/').pop().split('.')[0];
  if (!img || !sub) throw new Error('拿不到 B站签名密钥');
  const raw = img + sub;
  const mixinKey = MIXIN_KEY_TAB.map((i) => raw[i]).join('').slice(0, 32);
  wbiCache = { mixinKey, ts: Date.now() };
  return mixinKey;
}

async function getBuvid() {
  if (buvidCache.b_3 && Date.now() - buvidCache.ts < 86400_000) return buvidCache;
  try {
    const res = await fetchWithTimeout('https://api.bilibili.com/x/frontend/finger/spi', { headers: { 'User-Agent': UA_DESKTOP } });
    const json = await res.json();
    buvidCache = { b_3: json.data?.b_3 || '', b_4: json.data?.b_4 || '', ts: Date.now() };
  } catch {
    buvidCache = { b_3: '', b_4: '', ts: Date.now() };
  }
  return buvidCache;
}

export async function searchBili(keyword, page = 1) {
  const kw = String(keyword || '').trim();
  if (!kw) return [];
  const mixinKey = await getMixinKey();
  const fp = await getBuvid();
  const searchCookie = biliCookie() || `buvid3=${fp.b_3};${fp.b_4 ? ` buvid4=${fp.b_4};` : ''}`;
  const params = {
    search_type: 'video',
    keyword: kw,
    page: String(page),
    page_size: '20',
    order: 'totalrank',
    wts: String(Math.round(Date.now() / 1000))
  };
  const query = Object.keys(params)
    .sort()
    .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(String(params[k]).replace(/[!'()*]/g, '')))
    .join('&');
  const w_rid = md5(query + mixinKey);
  const url = `https://api.bilibili.com/x/web-interface/wbi/search/type?${query}&w_rid=${w_rid}`;

  let lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchWithTimeout(url, {
        headers: {
          'User-Agent': UA_DESKTOP,
          Referer: 'https://search.bilibili.com/',
          Origin: 'https://search.bilibili.com',
          Cookie: searchCookie
        }
      });
      const text = await res.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        lastErr = 'B站搜索接口被风控，稍后再试';
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      if (json.code !== 0) {
        lastErr = json.code === -412 ? 'B站搜索接口限流了，歇一会儿再搜' : `B站搜索失败：${json.message || json.code}`;
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      const list = json.data?.result || [];
      return list
        .filter((x) => x.bvid)
        .map((x) => ({
          bvid: x.bvid,
          title: String(x.title || '').replace(/<[^>]+>/g, ''),
          author: x.author || '',
          cover: normalizePic(x.pic || ''),
          duration: parseDurationStr(x.duration),
          durationStr: x.duration || '',
          play: Number(x.play) || 0,
          danmaku: Number(x.video_review) || 0,
          pubdate: x.pubdate || 0,
          description: String(x.description || '').slice(0, 160)
        }));
    } catch (e) {
      lastErr = 'B站搜索请求超时';
    }
  }
  throw new Error(lastErr || 'B站搜索失败');
}

// ================= B站账号登录 / 取流 / 弹幕 / 代理 =================

const BILI_ORIGIN = 'https://www.bilibili.com';
const QUALITY_NAMES = {
  6: '240P',
  16: '360P',
  32: '480P',
  64: '720P',
  74: '720P 60帧',
  80: '1080P',
  112: '1080P+',
  116: '1080P 60帧',
  120: '4K 超高清',
  125: 'HDR',
  126: '杜比视界',
  127: '8K'
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function desktopHeaders(extra = {}, cookie = '') {
  return {
    'User-Agent': UA_DESKTOP,
    Referer: `${BILI_ORIGIN}/`,
    Origin: BILI_ORIGIN,
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'zh-CN,zh;q=0.9',
    ...(cookie ? { Cookie: cookie } : {}),
    ...extra
  };
}

export function clearBiliLogin() {
  setMeta('bili_cookie', '');
  setMeta('bili_account', '');
  wbiCache = { mixinKey: '', ts: 0 };
}

export async function getBiliAccountInfo(force = false) {
  const cookie = biliCookie();
  if (!cookie) return { loggedIn: false, account: null };
  let cached = null;
  try {
    cached = JSON.parse(getMeta('bili_account', '') || 'null');
  } catch {}
  if (!force && cached?.account && Date.now() - (cached.checkedAt || 0) < 120000) {
    return { loggedIn: true, account: cached.account };
  }
  try {
    const res = await fetchWithTimeout(
      'https://api.bilibili.com/x/web-interface/nav',
      { headers: desktopHeaders({ Referer: `${BILI_ORIGIN}/` }, authOnlyCookie(cookie)) },
      10000
    );
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    if (json) {
      if (json.code === 0 && json.data?.isLogin) {
        const account = {
          mid: Number(json.data.mid) || 0,
          uname: json.data.uname || 'B站用户',
          face: normalizePic(json.data.face || ''),
          vip: json.data.vipStatus === 1 || !!json.data.vip_label?.label_text,
          level: json.data.level_info?.current_level ?? null
        };
        setMeta('bili_account', JSON.stringify({ account, checkedAt: Date.now() }));
        return { loggedIn: true, account };
      }
      if (json.code === -101 || json.data?.isLogin === false) {
        clearBiliLogin();
        return { loggedIn: false, account: null };
      }
    }
    if (cached?.account) return { loggedIn: true, account: cached.account, stale: true };
    return { loggedIn: true, account: { mid: 0, uname: '已登录', face: '', vip: false, level: null } };
  } catch {
    if (cached?.account) return { loggedIn: true, account: cached.account, stale: true };
    return { loggedIn: true, account: { mid: 0, uname: '已登录', face: '', vip: false, level: null } };
  }
}

export async function createBiliQrLogin() {
  const res = await fetchWithTimeout(
    'https://passport.bilibili.com/x/passport-login/web/qrcode/generate',
    { headers: desktopHeaders() },
    10000
  );
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(res.status === 412 ? 'B站登录接口被限流了，稍后再试' : 'B站登录接口返回异常，稍后再试');
  }
  if (json.code !== 0 || !json.data?.qrcode_key || !json.data?.url) {
    throw new Error(`拿不到登录二维码：${json.message || json.code}`);
  }
  return { qrcodeKey: json.data.qrcode_key, url: json.data.url, expiresIn: 180 };
}

function buildLoginCookie(res, urlStr) {
  const jar = new Map();
  const wanted = new Set(['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid', 'buvid3', 'buvid4', 'b_nut']);
  let list = [];
  try {
    if (typeof res.headers.getSetCookie === 'function') list = res.headers.getSetCookie();
  } catch {}
  if (!list.length) {
    const sc = res.headers.get('set-cookie');
    if (sc) list = [sc];
  }
  for (const line of list) {
    const first = String(line).split(';')[0];
    const i = first.indexOf('=');
    if (i <= 0) continue;
    const k = first.slice(0, i).trim();
    const v = first.slice(i + 1).trim();
    if (wanted.has(k) && v) jar.set(k, v);
  }
  // 有些反代 / 运行时拿不到 Set-Cookie，就从回调 URL 的原始查询串里补
  if (urlStr) {
    const q = String(urlStr).split('#')[0].split('?')[1] || '';
    for (const part of q.split('&')) {
      const i = part.indexOf('=');
      if (i <= 0) continue;
      let k = part.slice(0, i);
      try {
        k = decodeURIComponent(k);
      } catch {}
      const rawVal = part.slice(i + 1);
      if (wanted.has(k) && rawVal && !jar.has(k)) jar.set(k, rawVal);
    }
  }
  const order = ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid', 'buvid3', 'buvid4', 'b_nut'];
  const parts = [];
  for (const k of order) if (jar.get(k)) parts.push(`${k}=${jar.get(k)}`);
  return parts.join('; ');
}

export async function pollBiliQrLogin(key) {
  const qkey = String(key || '').trim();
  if (!qkey) throw new Error('缺少二维码 key');
  const res = await fetchWithTimeout(
    `https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=${encodeURIComponent(qkey)}`,
    { headers: desktopHeaders() },
    10000
  );
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(res.status === 412 ? 'B站登录接口被限流了，稍后再试' : 'B站登录接口返回异常，稍后再试');
  }
  const d = json.data || {};
  if (json.code === 0 && Number(d.code) === 0) {
    const cookie = buildLoginCookie(res, d.url || '');
    if (!/SESSDATA=/.test(cookie)) throw new Error('登录成功但没拿到 B站凭证，再扫一次试试');
    setMeta('bili_cookie', cookie);
    setMeta('bili_account', '');
    wbiCache = { mixinKey: '', ts: 0 };
    const info = await getBiliAccountInfo(true);
    return { status: 'ok', ...info };
  }
  if (json.code === 0) {
    const c = Number(d.code);
    if (c === 86101) return { status: 'waiting' };
    if (c === 86090) return { status: 'scanned' };
    if (c === 86038) return { status: 'expired' };
    return { status: 'waiting', code: c, message: d.message || '' };
  }
  if (json.code === -412) throw new Error('B站登录接口被限流了，稍后再试');
  throw new Error(json.message || `B站登录失败（${json.code}）`);
}

// ---------- 播放地址签名代理 ----------
function proxySecret() {
  let s = getMeta('bili_proxy_secret', '');
  if (!s) {
    s = crypto.randomBytes(24).toString('hex');
    setMeta('bili_proxy_secret', s);
  }
  return s;
}

function proxySig(u, e) {
  return crypto.createHmac('sha256', proxySecret()).update(`${u}.${e}`).digest('hex').slice(0, 32);
}

export function makeProxyUrl(upstream, origin = '', ttlMs = 6 * 3600_000) {
  const raw = String(upstream || '');
  if (!raw) return '';
  const u = Buffer.from(raw, 'utf8').toString('base64url');
  const e = String(Date.now() + ttlMs);
  const s = proxySig(u, e);
  const path = `/api/bilibili/proxy?u=${encodeURIComponent(u)}&e=${e}&s=${s}`;
  return origin ? String(origin).replace(/\/+$/, '') + path : path;
}

const STREAM_HOSTS = [
  '.bilivideo.com',
  '.bilivideo.cn',
  '.akamaized.net',
  '.hdslb.com',
  '.bilibili.com',
  '.szbdyd.com',
  '.biliapi.net',
  '.biliapi.com'
];

export function isAllowedStreamHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return STREAM_HOSTS.some((suf) => h === suf.slice(1) || h.endsWith(suf));
}

function cleanUrl(u) {
  let s = String(u || '').trim();
  if (!s) return '';
  if (s.startsWith('//')) s = 'https:' + s;
  return s.replace(/^http:\/\//, 'https://');
}

function authOnlyCookie(cookie) {
  return String(cookie || '')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => /^(SESSDATA|bili_jct|DedeUserID|DedeUserID__ckMd5|sid)=/.test(s))
    .join('; ');
}

async function requestPlayUrl({ bvid, cid, qn = 127, fnval = 4048 }) {
  // 注意：未登录时千万不要带伪造的 buvid cookie，B站 playurl 会直接 412；登录后只带真实登录凭证
  const cookie = authOnlyCookie(biliCookie());
  const params = new URLSearchParams({
    bvid,
    cid: String(cid),
    qn: String(qn || 127),
    fnval: String(fnval),
    fnver: '0',
    fourk: '1'
  });
  const url = `https://api.bilibili.com/x/player/playurl?${params.toString()}`;
  let lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchWithTimeout(
        url,
        { headers: desktopHeaders({ Referer: `${BILI_ORIGIN}/video/${bvid}/` }, cookie) },
        12000
      );
      const text = await res.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        lastErr = res.status === 412 ? 'B站取流被风控（412），等几秒再点一次' : 'B站取流接口返回异常，稍后再试';
        await sleep(500);
        continue;
      }
      if (res.status === 412 || json.code === -412) {
        lastErr = 'B站取流被风控（412），等几秒再点一次';
        await sleep(600);
        continue;
      }
      if (json.code !== 0) {
        if (json.code === -404) throw new Error('视频不见了或已下架');
        if (json.code === -10403) throw new Error('这个视频需要大会员账号，登录大会员后再试');
        if (json.code === 87007 || json.code === 87008) throw new Error('这个视频需要充电或大会员，当前账号看不了');
        throw new Error(`B站取流失败：${json.message || json.code}`);
      }
      return json.data || {};
    } catch (e) {
      if (/大会员|充电|下架|取流失败/.test(e.message || '')) throw e;
      lastErr = 'B站取流请求超时，稍后再试';
    }
  }
  throw new Error(lastErr || 'B站取流失败');
}

function qualityLabelFor(data, q) {
  const id = Number(q) || 0;
  const sf = (data.support_formats || []).find((f) => Number(f.quality) === id);
  return sf?.new_description || sf?.display_desc || QUALITY_NAMES[id] || (id ? `${id}` : '');
}

function qualityShortFor(data, q) {
  const id = Number(q) || 0;
  const sf = (data.support_formats || []).find((f) => Number(f.quality) === id);
  if (sf) {
    const s = `${sf.display_desc || ''}${sf.superscript || ''}`.trim();
    if (s) return s;
  }
  return QUALITY_NAMES[id] || (id ? `${id}` : '');
}

function buildQualities(data, maxQ) {
  const seen = new Set();
  const out = [];
  const sf = Array.isArray(data.support_formats) ? data.support_formats : [];
  for (const f of sf) {
    const id = Number(f.quality);
    if (!id || seen.has(id)) continue;
    if (maxQ && id > maxQ) continue;
    seen.add(id);
    out.push({
      id,
      label: f.new_description || f.display_desc || QUALITY_NAMES[id] || String(id),
      short: `${f.display_desc || ''}${f.superscript || ''}`.trim() || QUALITY_NAMES[id] || String(id)
    });
  }
  if (!out.length) {
    for (const q of data.accept_quality || []) {
      const id = Number(q);
      if (!id || seen.has(id)) continue;
      if (maxQ && id > maxQ) continue;
      seen.add(id);
      out.push({ id, label: QUALITY_NAMES[id] || String(id), short: QUALITY_NAMES[id] || String(id) });
    }
  }
  if (!out.some((x) => x.id === Number(maxQ)) && maxQ) {
    out.push({ id: Number(maxQ), label: QUALITY_NAMES[maxQ] || String(maxQ), short: QUALITY_NAMES[maxQ] || String(maxQ) });
  }
  out.sort((a, b) => b.id - a.id);
  return out;
}

function codecScore(codecs) {
  const c = String(codecs || '').toLowerCase();
  if (c.startsWith('avc1')) return 3;
  if (c.startsWith('hev1') || c.startsWith('hvc1')) return 2;
  if (c.startsWith('av01')) return 1;
  return 0;
}

function pickBestVideo(reps) {
  if (!reps?.length) return null;
  return [...reps].sort((a, b) => {
    const cs = codecScore(b.codecs) - codecScore(a.codecs);
    if (cs) return cs;
    return (Number(b.bandwidth) || 0) - (Number(a.bandwidth) || 0);
  })[0];
}

function pickBestAudio(audios) {
  if (!audios?.length) return null;
  const mp4a = audios.filter((a) => String(a.codecs || '').toLowerCase().startsWith('mp4a'));
  const pool = mp4a.length ? mp4a : audios;
  const aac = pool.filter((a) => String(a.codecs || '').includes('mp4a.40.2'));
  const finalPool = aac.length ? aac : pool;
  return [...finalPool].sort((a, b) => (Number(b.bandwidth) || 0) - (Number(a.bandwidth) || 0))[0];
}

function escXml(s = '') {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}

function normalizeDashItem(x) {
  if (!x) return null;
  const url = cleanUrl(x.baseUrl || x.base_url || x.url || '');
  if (!url) return null;
  return {
    id: Number(x.id) || 0,
    url,
    backups: [...(x.backupUrl || x.backup_url || [])].map(cleanUrl).filter(Boolean),
    bandwidth: Number(x.bandwidth) || 1,
    mimeType: x.mimeType || x.mime_type || 'video/mp4',
    codecs: x.codecs || (Number(x.id) >= 30000 ? 'mp4a.40.2' : 'avc1'),
    width: Number(x.width) || 0,
    height: Number(x.height) || 0,
    frameRate: x.frameRate || x.frame_rate || '',
    sar: x.sar || '',
    segBase: x.SegmentBase || x.segment_base || {}
  };
}

export function buildMpdXml({ video, audio, durationSec }) {
  const dur = Math.max(0.001, Number(durationSec) || 0.001);
  const vSeg = video.segBase || {};
  const vInit = vSeg.Initialization || vSeg.initialization || '';
  const vIdx = vSeg.indexRange || vSeg.index_range || '';
  const vFrame = Number.parseFloat(video.frameRate);
  const vAttrs = [
    `id="v${video.id}"`,
    `bandwidth="${Math.max(1, Math.round(video.bandwidth || 1))}"`,
    `codecs="${escXml(video.codecs || 'avc1.64001F')}"`,
    `width="${video.width || 0}"`,
    `height="${video.height || 0}"`,
    Number.isFinite(vFrame) && vFrame > 0 ? `frameRate="${Math.round(vFrame)}"` : '',
    video.sar ? `sar="${escXml(video.sar)}"` : ''
  ]
    .filter(Boolean)
    .join(' ');
  const vSegXml = vIdx
    ? `<SegmentBase indexRange="${escXml(vIdx)}" timescale="1000">${vInit ? `<Initialization range="${escXml(vInit)}"/>` : ''}</SegmentBase>`
    : '';
  let audioXml = '';
  if (audio) {
    const aSeg = audio.segBase || {};
    const aInit = aSeg.Initialization || aSeg.initialization || '';
    const aIdx = aSeg.indexRange || aSeg.index_range || '';
    const aAttrs = [
      `id="a${audio.id}"`,
      `bandwidth="${Math.max(1, Math.round(audio.bandwidth || 1))}"`,
      `codecs="${escXml(audio.codecs || 'mp4a.40.2')}"`
    ].join(' ');
    const aSegXml = aIdx
      ? `<SegmentBase indexRange="${escXml(aIdx)}" timescale="1000">${aInit ? `<Initialization range="${escXml(aInit)}"/>` : ''}</SegmentBase>`
      : '';
    audioXml = `
    <AdaptationSet id="2" contentType="audio" mimeType="audio/mp4" segmentAlignment="true" startWithSAP="1" lang="zh">
      <Representation ${aAttrs}>
        <BaseURL>${escXml(audio.proxyUrl)}</BaseURL>
        ${aSegXml}
      </Representation>
    </AdaptationSet>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011" type="static" mediaPresentationDuration="PT${dur.toFixed(3)}S" minBufferTime="PT1.5S">
  <Period id="0" start="PT0S">
    <AdaptationSet id="1" contentType="video" mimeType="video/mp4" segmentAlignment="true" startWithSAP="1" maxWidth="${video.width || 0}" maxHeight="${video.height || 0}">
      <Representation ${vAttrs}>
        <BaseURL>${escXml(video.proxyUrl)}</BaseURL>
        ${vSegXml}
      </Representation>
    </AdaptationSet>${audioXml}
  </Period>
</MPD>`;
}

function buildCommonPlayMeta(data, bestData, quality, bvid, cid, loggedIn, durationSec) {
  const maxQ = Number(bestData?.quality) || Number(data?.quality) || quality || 0;
  return {
    bvid,
    cid,
    loggedIn,
    quality: Number(quality) || maxQ,
    qualityLabel: qualityLabelFor(bestData || data, Number(quality) || maxQ),
    qualityShort: qualityShortFor(bestData || data, Number(quality) || maxQ),
    qualities: buildQualities(bestData || data, maxQ),
    duration: Number(durationSec) || 0,
    timelength: Number((bestData || data).timelength) || 0
  };
}

function buildDashPlay(bestData, { bvid, cid, desiredQn, origin, loggedIn }) {
  const dash = bestData.dash;
  if (!dash || !Array.isArray(dash.video) || !dash.video.length) return null;
  const videos = dash.video.map(normalizeDashItem).filter(Boolean);
  if (!videos.length) return null;
  const byId = new Map();
  for (const v of videos) {
    if (!v.id) continue;
    if (!byId.has(v.id)) byId.set(v.id, []);
    byId.get(v.id).push(v);
  }
  const ids = [...byId.keys()].sort((a, b) => b - a);
  if (!ids.length) return null;
  const maxQ = Number(bestData.quality) || ids[0];
  const cap = desiredQn > 0 && desiredQn < maxQ ? desiredQn : maxQ;
  const le = ids.filter((id) => id <= cap);
  const chosenId = le.length ? le[0] : ids[0];
  const videoPick = pickBestVideo(byId.get(chosenId));
  if (!videoPick) return null;
  const audios = (dash.audio || []).map(normalizeDashItem).filter(Boolean);
  const audioPick = pickBestAudio(audios);
  const durationSec = Number(dash.duration) || Number(bestData.duration) || (Number(bestData.timelength) || 0) / 1000 || 0;
  const vProxy = { ...videoPick, proxyUrl: makeProxyUrl(videoPick.url, origin) };
  const aProxy = audioPick ? { ...audioPick, proxyUrl: makeProxyUrl(audioPick.url, origin) } : null;
  const mpd = buildMpdXml({ video: vProxy, audio: aProxy, durationSec });
  const meta = buildCommonPlayMeta(bestData, bestData, chosenId, bvid, cid, loggedIn, durationSec);
  return { mode: 'dash', ...meta, mpd };
}

function buildMp4Play(data, bestData, { bvid, cid, origin, loggedIn }) {
  const items = Array.isArray(data.durl) ? data.durl : [];
  const urls = [];
  for (const it of items) {
    const u = cleanUrl(it.url || it.backup_url?.[0] || it.backupUrl?.[0] || '');
    if (u) urls.push(makeProxyUrl(u, origin));
  }
  if (!urls.length) return null;
  const quality = Number(data.quality) || Number(bestData.quality) || 0;
  const durationSec = Number(data.duration) || (Number(data.timelength) || 0) / 1000 || 0;
  const meta = buildCommonPlayMeta(data, bestData, quality, bvid, cid, loggedIn, durationSec);
  return { mode: 'mp4', ...meta, url: urls[0], urls };
}

export async function getBiliPlayInfo({ bvid, cid, qn = 127, mode = '', origin = '' }) {
  const id = String(bvid || '').trim();
  if (!/^BV[0-9A-Za-z]{10}$/.test(id)) throw new Error('视频编号不对');
  let cidNum = Number(cid) || 0;
  if (!cidNum) {
    const info = await fetchVideoInfo(id);
    cidNum = Number(info.cid) || 0;
  }
  if (!cidNum) throw new Error('拿不到视频分P信息');
  const safeOrigin = /^https?:\/\/[^/\s]+$/i.test(String(origin || '')) ? String(origin).replace(/\/+$/, '') : '';
  const loggedIn = !!biliCookie();
  const wantMp4 = mode === 'mp4' || !loggedIn;
  const desiredQn = Number(qn) || 127;

  // 登录后优先 DASH（1080P / 60帧 / 4K），未登录用 durl mp4（匿名能到 720P，比匿名 DASH 高）
  if (!wantMp4) {
    try {
      const best = await requestPlayUrl({ bvid: id, cid: cidNum, qn: 127, fnval: 4048 });
      const dashOut = buildDashPlay(best, { bvid: id, cid: cidNum, desiredQn, origin: safeOrigin, loggedIn });
      if (dashOut) {
        const maxQ = Number(best.quality) || dashOut.quality;
        if (desiredQn > 0 && desiredQn < maxQ && dashOut.quality !== desiredQn) {
          try {
            const alt = await requestPlayUrl({ bvid: id, cid: cidNum, qn: desiredQn, fnval: 4048 });
            const altOut = buildDashPlay(alt, { bvid: id, cid: cidNum, desiredQn, origin: safeOrigin, loggedIn });
            if (altOut && altOut.quality === desiredQn) {
              altOut.qualities = dashOut.qualities;
              return altOut;
            }
          } catch {}
        }
        return dashOut;
      }
    } catch (e) {
      if (/大会员|充电|下架|取流失败/.test(e.message || '')) throw e;
    }
  }

  let best = await requestPlayUrl({ bvid: id, cid: cidNum, qn: 127, fnval: 1 });
  let chosen = best;
  const bestQ = Number(best.quality) || 0;
  if (desiredQn > 0 && desiredQn < 127 && bestQ && desiredQn < bestQ) {
    try {
      chosen = await requestPlayUrl({ bvid: id, cid: cidNum, qn: desiredQn, fnval: 1 });
    } catch {
      chosen = best;
    }
  }
  const mp4Out = buildMp4Play(chosen, best, { bvid: id, cid: cidNum, origin: safeOrigin, loggedIn });
  if (!mp4Out) throw new Error('B站没有返回可播放的地址，换个视频试试');
  return mp4Out;
}

// ---------- 弹幕 ----------
const dmCache = new Map();

export function parseDanmakuXml(xml) {
  const items = [];
  const re = /<d\s+p="([^"]*)"[^>]*>([\s\S]*?)<\/d>/g;
  let m;
  while ((m = re.exec(String(xml || '')))) {
    const p = m[1].split(',');
    const time = Number.parseFloat(p[0]);
    const mode = Number(p[1]) || 1;
    const color = Number(p[3]) || 16777215;
    let text = m[2]
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
        try {
          return String.fromCodePoint(parseInt(h, 16));
        } catch {
          return '';
        }
      })
      .replace(/&#(\d+);/g, (_, d) => {
        try {
          return String.fromCodePoint(parseInt(d, 10));
        } catch {
          return '';
        }
      })
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text || !Number.isFinite(time) || time < 0) continue;
    // 1/2/3 滚动，4 底部，5 顶部，6 逆向滚动；高级/代码弹幕跳过
    if (![1, 2, 3, 4, 5, 6].includes(mode)) continue;
    items.push([Math.round(time * 1000) / 1000, mode, color, text.slice(0, 80)]);
    if (items.length >= 15000) break;
  }
  items.sort((a, b) => a[0] - b[0]);
  return items;
}

export async function getBiliDanmaku(cid, bvid = '') {
  const key = String(cid || '').trim();
  if (!/^\d+$/.test(key) || key === '0') throw new Error('缺少弹幕视频编号');
  const hit = dmCache.get(key);
  if (hit && Date.now() - hit.ts < 10 * 60_000) return hit.data;
  const res = await fetchWithTimeout(
    `https://comment.bilibili.com/${key}.xml`,
    {
      headers: {
        'User-Agent': UA_DESKTOP,
        Referer: bvid ? `${BILI_ORIGIN}/video/${bvid}/` : `${BILI_ORIGIN}/`,
        Accept: '*/*'
      }
    },
    12000
  );
  if (!res.ok) throw new Error(`弹幕拉取失败（${res.status}）`);
  const buf = Buffer.from(await res.arrayBuffer());
  let xml = '';
  const head = buf.subarray(0, 64).toString('utf8').trim();
  if (head.startsWith('<')) xml = buf.toString('utf8');
  else {
    try {
      xml = zlib.inflateRawSync(buf).toString('utf8');
    } catch {
      try {
        xml = zlib.gunzipSync(buf).toString('utf8');
      } catch {
        xml = buf.toString('utf8');
      }
    }
  }
  const items = parseDanmakuXml(xml);
  const data = { cid: Number(key), count: items.length, items };
  dmCache.set(key, { ts: Date.now(), data });
  if (dmCache.size > 60) {
    const oldest = [...dmCache.entries()].sort((a, b) => a[1].ts - b[1].ts)[0];
    if (oldest) dmCache.delete(oldest[0]);
  }
  return data;
}

// ---------- 视频流中转（带 Referer，支持 Range，去掉跨域限制） ----------
export async function proxyBiliStream(req, res) {
  const u = String(req.query.u || '');
  const eStr = String(req.query.e || '');
  const sig = String(req.query.s || '');
  if (!u || !eStr || !sig) return res.status(400).json({ error: '缺少参数' });
  const exp = Number(eStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return res.status(403).json({ error: '播放地址过期了，重新打开视频' });
  const expect = proxySig(u, eStr);
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(403).json({ error: '播放签名不对' });
  let target;
  try {
    target = new URL(Buffer.from(u, 'base64url').toString('utf8'));
  } catch {
    return res.status(400).json({ error: '播放地址不对' });
  }
  if (!/^https?:$/.test(target.protocol) || !isAllowedStreamHost(target.hostname)) {
    return res.status(403).json({ error: '不允许的视频地址' });
  }
  const isHead = req.method === 'HEAD';
  const incomingRange = req.headers.range || '';
  let curCtrl = null;
  let clientClosed = false;
  const abortCurrent = () => {
    try {
      curCtrl?.abort();
    } catch {}
  };
  res.on('close', () => {
    clientClosed = true;
    abortCurrent();
  });
  async function doFetch(rangeHeader) {
    abortCurrent();
    curCtrl = new AbortController();
    const headers = {
      'User-Agent': UA_DESKTOP,
      Referer: `${BILI_ORIGIN}/`,
      Origin: BILI_ORIGIN,
      Accept: '*/*',
      'Accept-Language': 'zh-CN,zh;q=0.9',
      'Accept-Encoding': 'identity'
    };
    if (rangeHeader) headers.Range = rangeHeader;
    return fetch(target.toString(), { method: 'GET', headers, redirect: 'follow', signal: curCtrl.signal });
  }
  try {
    let range = incomingRange;
    if (isHead && !range) range = 'bytes=0-0';
    let up = await doFetch(range);
    if (up.status === 567 || up.status === 416) {
      try {
        await up.body?.cancel();
      } catch {}
      let retryRange = '';
      const m = /^bytes=(\d+)-$/.exec(range || '');
      if (m) {
        const start = Number(m[1]) || 0;
        retryRange = `bytes=${start}-${start + 8 * 1024 * 1024 - 1}`;
      } else if (range) {
        retryRange = '';
      } else {
        retryRange = 'bytes=0-';
      }
      up = await doFetch(retryRange);
    }
    if (up.status === 567) {
      // 最后再试一次去掉 Range
      try {
        await up.body?.cancel();
      } catch {}
      up = await doFetch('');
    }
    if (up.status >= 400) {
      if (!res.headersSent) return res.status(up.status === 404 ? 404 : 502).json({ error: `视频流错误（${up.status}）` });
      return res.end();
    }
    res.status(up.status);
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag']) {
      const v = up.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    res.setHeader('Cache-Control', 'private, max-age=3600');
    if (isHead || !up.body) {
      try {
        await up.body?.cancel();
      } catch {}
      return res.end();
    }
    const stream = Readable.fromWeb(up.body);
    stream.on('error', () => {
      if (!clientClosed) {
        try {
          res.end();
        } catch {}
      }
    });
    stream.pipe(res);
  } catch (e) {
    if (clientClosed || e?.name === 'AbortError') return;
    if (!res.headersSent) res.status(502).json({ error: '视频流拉取失败，再试一次' });
    else {
      try {
        res.end();
      } catch {}
    }
  }
}