// 片库数据源：对齐暮色 1.0.6（versionCode 106，com.look.mbox20261204）的 yhub / mdtv 同协议。
// 默认走 mdtv 线路（实测不挂 VPN 可直连），NEST_MEDIA_SOURCE=yhub 可切回 yhub 线路。
// 通过 AES-256-CBC + MD5 签名访问聚合片库接口，仅在服务端调用，对前端隐藏密钥。
// 主机地址跟暮色一样从 box/api/splash 动态读取（6 小时缓存），读取失败回退内置地址。
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import * as hlw from './hlw.js';

const DEFAULT_HOSTS = {
  mdtv: 'https://spi.d5c4a712.com/',
  yhub: 'https://alipa.mamnvbyiu5od.com/'
};
const activeLine = () => (process.env.NEST_MEDIA_SOURCE === 'yhub' ? 'yhub' : 'mdtv');

export const MEDIA_SOURCE = {
  name: '暮色',
  version: '1.0.6',
  versionCode: 106,
  packageName: 'com.look.mbox20261204',
  line: activeLine()
};

export function sourceInfo(source) {
  return source === 'hlw' ? hlw.HLW_SOURCE : MEDIA_SOURCE;
}

const HOST_CACHE_MS = 6 * 3600_000;
const SPLASH_TIMEOUT_MS = 3500;
const SPLASH_HOSTS = [
  'http://38.46.10.6:6868/',
  'http://168.76.70.26:6868/',
  'http://202.95.22.200:6868/',
  'http://198.44.248.101:6868/',
  'http://122.10.20.249:6868/'
];
const BOX_SIGN_KEY = '1f2b2cd0f9503f960c2ad3f0194b4175';
const BOX_RESP_KEY = Buffer.from('8992d27bceae2962', 'utf8');
const BOX_RESP_IV = Buffer.from('62233532ac9029c6', 'utf8');

const AES_KEY = Buffer.from('Vq234zBeSdGgYXzVTEfnnjjdmaTkk7A4', 'utf8');
const IV_HEAD = '-p9B[~PnPs';
const SUFFIX = 'JGDZMX';
const SIGN_SALT = '&m}q%ea6:LDcmS?aK)CeF287bPvd99@E,9Up^';
const UA = 'Dart/3.12 (dart:io)';

function md5(str) {
  return crypto.createHash('md5').update(str, 'utf8').digest('hex');
}

function signOf(map) {
  const body = Object.keys(map)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${String(map[k])}`)
    .join('&');
  return md5(body + SIGN_SALT);
}

function aesEncrypt(plain) {
  const cipher = crypto.createCipheriv('aes-256-cbc', AES_KEY, Buffer.from(IV_HEAD + SUFFIX, 'utf8'));
  return Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]).toString('base64');
}

function aesDecrypt(dataB64, suffix) {
  const decipher = crypto.createDecipheriv('aes-256-cbc', AES_KEY, Buffer.from(IV_HEAD + String(suffix || ''), 'utf8'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
}

function normalizeHost(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  return s.endsWith('/') ? s : `${s}/`;
}

async function fetchSplashHosts(base) {
  const root = normalizeHost(base);
  const ts = Date.now();
  const uuid = md5(`/box/api/splash${ts}${BOX_SIGN_KEY}`);
  const res = await fetch(`${root}box/api/splash`, {
    method: 'GET',
    headers: {
      time: String(ts),
      uuid,
      Accept: 'application/json',
      'User-Agent': UA
    },
    signal: AbortSignal.timeout(SPLASH_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`splash HTTP ${res.status}`);
  let text = (await res.text()).trim();
  if (text.startsWith('"')) {
    try { text = JSON.parse(text); } catch {}
  }
  const encrypted = Buffer.from(String(text).replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
  const decipher = crypto.createDecipheriv('aes-128-cbc', BOX_RESP_KEY, BOX_RESP_IV);
  const plain = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  const json = JSON.parse(zlib.gunzipSync(plain).toString('utf8'));
  if (json?.code !== 200) throw new Error(json?.msg || 'splash 返回异常');
  const out = { mdtv: '', yhub: '' };
  for (const h of json?.data?.host || []) {
    if (h?.name === 'mdtv' || h?.name === 'yhub') out[h.name] = normalizeHost(h.host || '');
  }
  if (!out.mdtv && !out.yhub) throw new Error('splash 里没有片库主机');
  return out;
}

async function fetchHostConfig() {
  const envSplash = normalizeHost(process.env.NEST_MEDIA_SPLASH_HOST || '');
  const hosts = envSplash ? [envSplash] : [...new Set(SPLASH_HOSTS.map(normalizeHost).filter(Boolean))];
  if (!hosts.length) return null;
  try {
    return await Promise.any(hosts.map((h) => fetchSplashHosts(h)));
  } catch {
    return null;
  }
}

const hostCache = { mdtv: '', yhub: '', at: 0 };

async function getHost(line, force = false) {
  if (process.env.NEST_MEDIA_HOST) return normalizeHost(process.env.NEST_MEDIA_HOST);
  const now = Date.now();
  if (!force && hostCache[line] && now - hostCache.at < HOST_CACHE_MS) return hostCache[line];
  const fresh = await fetchHostConfig();
  if (fresh) {
    for (const key of ['mdtv', 'yhub']) {
      if (fresh[key] && fresh[key] !== hostCache[key]) {
        if (hostCache[key]) console.log(`[media] 片库 ${key} 主机已更新: ${fresh[key]}`);
        hostCache[key] = fresh[key];
      }
    }
    hostCache.at = now;
  }
  if (!hostCache[line]) hostCache[line] = DEFAULT_HOSTS[line] || DEFAULT_HOSTS.mdtv;
  hostCache.at = now;
  return hostCache[line];
}

async function requestOnce(host, path, data = {}, timeout = 15000) {
  const ts = Date.now();
  const payload = { ...data, timestamp: ts };
  payload.encode_sign = signOf(payload);
  const body = JSON.stringify({ 'post-data': aesEncrypt(JSON.stringify(payload)) });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res;
  try {
    res = await fetch(host + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        suffix: SUFFIX,
        Accept: 'application/json',
        'User-Agent': UA
      },
      body,
      signal: ctrl.signal
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw new Error('片库接口超时');
    throw new Error('片库接口连接失败');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const msg =
      res.status === 403
        ? '片库接口 HTTP 403（片库源限制了当前网络，换网络或稍后再试）'
        : `片库接口 HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  const outer = await res.json().catch(() => null);
  if (!outer || typeof outer.data !== 'string' || !outer.suffix) throw new Error('片库接口返回异常');
  let json;
  try {
    json = JSON.parse(aesDecrypt(outer.data, outer.suffix));
  } catch {
    throw new Error('片库数据解密失败');
  }
  if (json.code !== 0) throw new Error(json.msg || '片库接口返回错误');
  return json.data;
}

async function call(path, data = {}, { timeout = 15000 } = {}) {
  const line = activeLine();
  const host = await getHost(line);
  try {
    return await requestOnce(host, path, data, timeout);
  } catch (e) {
    // 只有可能是主机漂移时才刷新主机重试一次；403 若主机没变就不重复撞
    if (e?.status === 403 || e?.status === 502 || e?.status === 503) {
      const fresh = await getHost(line, true);
      if (fresh && fresh !== host) return await requestOnce(fresh, path, data, timeout);
    }
    throw e;
  }
}

async function fetchPage({ channel, keyword, page, size }) {
  if (keyword) return call('video/list', { page, list_row: size, keyword });
  const ch = Number(channel);
  if (!Number.isFinite(ch)) throw new Error('缺少频道');
  if (activeLine() === 'mdtv') {
    return call('video/listcache', { page, list_row: size, type: 4, channel: ch });
  }
  return call('video/list1', { page, list_row: size, channel: ch });
}

function slimVideo(v) {
  return {
    id: v.id,
    title: v.title || '',
    thumb: v.thumb || '',
    preview: v.preview || '',
    duration: Number(v.duration) || 0,
    play: Number(v.play) || 0,
    like: Number(v.like) || 0,
    is_vip: Number(v.is_vip) || 0,
    updated_at: v.updated_at || '',
    cat_id: v.cat_id,
    cat_name: v.cat_info?.cat_name || v.cat_name || '',
    tags: Array.isArray(v.tags) ? v.tags.map((t) => t?.name).filter(Boolean).slice(0, 12) : [],
    description: String(v.description || '').slice(0, 400),
    video_url: v.video_url || '',
    mp4_url: v.mp4_url || ''
  };
}

function slimPage(p) {
  return {
    total: Number(p?.total) || 0,
    per_page: Number(p?.per_page) || 0,
    current_page: Number(p?.current_page) || 1,
    last_page: Number(p?.last_page) || 1,
    data: Array.isArray(p?.data) ? p.data.map(slimVideo) : []
  };
}

// ---- 缓存 ----
const cache = new Map();
function cacheGet(key) {
  const it = cache.get(key);
  if (!it) return null;
  if (Date.now() > it.exp) {
    cache.delete(key);
    return null;
  }
  return it.val;
}
function cacheSet(key, val, ttl) {
  if (cache.size > 200) {
    for (const [k, v] of cache) if (Date.now() > v.exp) cache.delete(k);
  }
  cache.set(key, { val, exp: Date.now() + ttl });
  return val;
}

export async function channels(source = 'mdtv') {
  if (source === 'hlw') return hlw.channels();
  const hit = cacheGet('channels');
  if (hit) return hit;
  const data = await call('video/channel');
  const list = (Array.isArray(data) ? data : []).map((c) => ({
    id: c.id,
    name: c.name || '',
    desc: String(c.desc || '').slice(0, 500),
    image: c.image || '',
    total: Number(c.total) || 0,
    url: c.url || '',
    updated_at: c.updated_at || ''
  }));
  return cacheSet('channels', list, 10 * 60_000);
}

export async function listVideos({ source = 'mdtv', channel, page = 1, size = 24 } = {}) {
  if (source === 'hlw') return hlw.listVideos({ channel, page });
  const ch = Number(channel);
  if (!Number.isFinite(ch)) throw new Error('缺少频道');
  const p = Math.max(1, Math.min(9999, Number(page) || 1));
  const n = Math.max(1, Math.min(60, Number(size) || 24));
  const key = `list:${ch}:${p}:${n}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  const data = await fetchPage({ channel: ch, page: p, size: n });
  return cacheSet(key, slimPage(data), 20_000);
}

export async function searchVideos({ source = 'mdtv', keyword, page = 1, size = 24 } = {}) {
  if (source === 'hlw') return hlw.searchVideos({ keyword, page });
  const kw = String(keyword || '').trim().slice(0, 60);
  if (!kw) throw new Error('缺少搜索关键词');
  const p = Math.max(1, Math.min(9999, Number(page) || 1));
  const n = Math.max(1, Math.min(60, Number(size) || 24));
  const key = `search:${kw}:${p}:${n}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  const data = await fetchPage({ keyword: kw, page: p, size: n });
  return cacheSet(key, slimPage(data), 20_000);
}

// 播放地址带短时效签名：点播前重新拉取所在页，拿到最新 m3u8
export async function resolveVideo({ source = 'mdtv', id, channel, keyword, page = 1, size = 24 } = {}) {
  if (source === 'hlw') return hlw.resolveVideo({ id });
  const vid = Number(id);
  if (!Number.isFinite(vid)) throw new Error('缺少视频 ID');
  const p = Math.max(1, Math.min(9999, Number(page) || 1));
  const n = Math.max(1, Math.min(60, Number(size) || 24));
  const kw = String(keyword || '').trim().slice(0, 60);
  const ch = Number(channel);
  let pageData = slimPage(kw ? await fetchPage({ keyword: kw, page: p, size: n }) : await fetchPage({ channel: ch, page: p, size: n }));
  let video = pageData.data.find((v) => v.id === vid);
  if (!video) {
    // 兜底：扫前后页找这条
    for (const alt of [p - 1, p + 1]) {
      if (alt < 1 || alt > pageData.last_page) continue;
      try {
        const more = slimPage(kw ? await fetchPage({ keyword: kw, page: alt, size: n }) : await fetchPage({ channel: ch, page: alt, size: n }));
        video = more.data.find((v) => v.id === vid);
        if (video) break;
      } catch {}
    }
  }
  if (!video) throw new Error('没找到这条片子的播放地址，刷新片库再试');
  return video;
}


// ---- 片库图片代理 ----
// 1）暮色 CDN 对封面/预览返回的是 "data:image/jpg;base64,..." 文本而不是二进制图片。
// 2）黑料网封面 pic.biacea.cn 返回的是 AES-128-CBC 密文（密钥与 1.7.4 原 App 一致），解密后才是真实 JPEG/PNG。
// 服务端统一抓取、解码/解密后按真实图片字节回给前端；只允许白名单图片域名，避免 SSRF。
const IMAGE_HOST_SUFFIX = 'n123dx.xyz';
const HLW_IMAGE_HOST_SUFFIX = 'biacea.cn';
const IMAGE_CACHE = new Map();
const IMAGE_TIMEOUT_MS = 12000;
const IMAGE_MAX_BYTES = 12 * 1024 * 1024;
const HLW_IMAGE_KEY = Buffer.from('f5d965df75336270', 'utf8');
const HLW_IMAGE_IV = Buffer.from('97b60394abc2fbe1', 'utf8');

function isAllowedImageHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return (
    h === IMAGE_HOST_SUFFIX ||
    h.endsWith('.' + IMAGE_HOST_SUFFIX) ||
    h === HLW_IMAGE_HOST_SUFFIX ||
    h.endsWith('.' + HLW_IMAGE_HOST_SUFFIX)
  );
}

function imageMagicType(bytes) {
  if (!bytes || bytes.length < 4) return '';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  const head = bytes.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'image/svg+xml';
  return '';
}

// 解密黑料网封面密文；密钥/IV 来自原 App 1.7.4 的 media_key / media_iv。
function decryptHlwImage(bytes) {
  if (!bytes || bytes.length < 16 || bytes.length % 16 !== 0) return null;
  try {
    const decipher = crypto.createDecipheriv('aes-128-cbc', HLW_IMAGE_KEY, HLW_IMAGE_IV);
    const out = Buffer.concat([decipher.update(bytes), decipher.final()]);
    return imageMagicType(out) ? out : null;
  } catch {
    return null;
  }
}

// 把 CDN 原始响应转成真实图片字节；导出给单测直接验证。
export function decodeImageBytes(rawBuf, contentType = '', hostname = '') {
  let bytes = Buffer.from(rawBuf || []);
  if (!bytes.length || bytes.length > IMAGE_MAX_BYTES) throw new Error('片库图片数据异常');
  const headerType = String(contentType || '').split(';')[0].trim().toLowerCase();
  const headText = bytes.subarray(0, 128).toString('utf8');
  const dataMatch = /^data:image\/([a-z0-9.+-]+);base64,/i.exec(headText.trimStart());
  if (dataMatch) {
    const text = bytes.toString('utf8').trim();
    const comma = text.indexOf(',');
    if (comma < 0) throw new Error('片库图片数据异常');
    bytes = Buffer.from(text.slice(comma + 1).replace(/\s+/g, ''), 'base64');
    if (!bytes.length || bytes.length > IMAGE_MAX_BYTES) throw new Error('片库图片数据异常');
  }
  let type = imageMagicType(bytes);
  if (!type) {
    const host = String(hostname || '').toLowerCase();
    if (host === HLW_IMAGE_HOST_SUFFIX || host.endsWith('.' + HLW_IMAGE_HOST_SUFFIX)) {
      const dec = decryptHlwImage(bytes);
      if (dec) {
        bytes = dec;
        type = imageMagicType(dec);
      }
    }
  }
  if (!type) throw new Error('片库图片格式不支持');
  if (!type.startsWith('image/')) type = headerType.startsWith('image/') ? headerType : type;
  return { type, bytes };
}

export async function fetchMediaImage(rawUrl) {
  let target;
  try {
    target = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('图片地址不对');
  }
  if ((target.protocol !== 'https:' && target.protocol !== 'http:') || !isAllowedImageHost(target.hostname)) {
    throw new Error('不支持这个图片源');
  }
  if (target.protocol === 'http:') throw new Error('不支持这个图片源');
  const hit = IMAGE_CACHE.get(target.href);
  if (hit && Date.now() < hit.exp) return hit.val;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), IMAGE_TIMEOUT_MS);
  try {
    const res = await fetch(target.href, {
      headers: {
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        Referer: 'http://127.0.0.1/',
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36'
      },
      signal: ctrl.signal
    });
    if (!res.ok) throw new Error(`片库图片 HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const val = decodeImageBytes(buf, res.headers.get('content-type') || '', target.hostname);
    if (IMAGE_CACHE.size > 180) IMAGE_CACHE.clear();
    IMAGE_CACHE.set(target.href, { val, exp: Date.now() + 30 * 60_000 });
    return val;
  } catch (e) {
    if (e?.name === 'AbortError') throw new Error('片库图片超时');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
