// 片库数据源（暮色内置源同款协议逆向实现）
// 通过 AES-256-CBC + MD5 签名访问聚合片库接口，仅在服务端调用，对前端隐藏密钥。
import crypto from 'node:crypto';

const HOST = 'https://alipa.mamnvbyiu5od.com/';
const AES_KEY = Buffer.from('Vq234zBeSdGgYXzVTEfnnjjdmaTkk7A4', 'utf8');
const IV_HEAD = '-p9B[~PnPs';
const SUFFIX = 'JGDZMX';
const SIGN_SALT = '&m}q%ea6:LDcmS?aK)CeF287bPvd99@E,9Up^';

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

async function call(path, data = {}, { timeout = 15000 } = {}) {
  const ts = Date.now();
  const payload = { ...data, timestamp: ts };
  payload.encode_sign = signOf(payload);
  const body = JSON.stringify({ 'post-data': aesEncrypt(JSON.stringify(payload)) });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res;
  try {
    res = await fetch(HOST + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        suffix: SUFFIX,
        'User-Agent': 'okhttp/4.12.0'
      },
      body,
      signal: ctrl.signal
    });
  } catch (e) {
    clearTimeout(timer);
    if (e?.name === 'AbortError') throw new Error('片库接口超时');
    throw new Error('片库接口连接失败');
  }
  clearTimeout(timer);
  if (!res.ok) throw new Error(`片库接口 HTTP ${res.status}`);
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
    cat_name: v.cat_info?.cat_name || '',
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

export async function channels() {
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

export async function listVideos({ channel, page = 1, size = 24 } = {}) {
  const ch = Number(channel);
  if (!Number.isFinite(ch)) throw new Error('缺少频道');
  const p = Math.max(1, Math.min(9999, Number(page) || 1));
  const n = Math.max(1, Math.min(60, Number(size) || 24));
  const key = `list:${ch}:${p}:${n}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  const data = await call('video/list1', { page: p, list_row: n, channel: ch });
  return cacheSet(key, slimPage(data), 20_000);
}

export async function searchVideos({ keyword, page = 1, size = 24 } = {}) {
  const kw = String(keyword || '').trim().slice(0, 60);
  if (!kw) throw new Error('缺少搜索关键词');
  const p = Math.max(1, Math.min(9999, Number(page) || 1));
  const n = Math.max(1, Math.min(60, Number(size) || 24));
  const key = `search:${kw}:${p}:${n}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  const data = await call('video/list', { page: p, list_row: n, keyword: kw });
  return cacheSet(key, slimPage(data), 20_000);
}

// 播放地址带短时效签名：点播前重新拉取所在页，拿到最新 m3u8
export async function resolveVideo({ id, channel, keyword, page = 1, size = 24 } = {}) {
  const vid = Number(id);
  if (!Number.isFinite(vid)) throw new Error('缺少视频 ID');
  const p = Math.max(1, Math.min(9999, Number(page) || 1));
  const n = Math.max(1, Math.min(60, Number(size) || 24));
  let pageData;
  if (keyword) {
    const kw = String(keyword).trim().slice(0, 60);
    pageData = slimPage(await call('video/list', { page: p, list_row: n, keyword: kw }));
  } else {
    const ch = Number(channel);
    if (!Number.isFinite(ch)) throw new Error('缺少频道');
    pageData = slimPage(await call('video/list1', { page: p, list_row: n, channel: ch }));
  }
  let video = pageData.data.find((v) => v.id === vid);
  if (!video) {
    // 兜底：扫前后页找这条
    for (const alt of [p - 1, p + 1]) {
      if (alt < 1 || alt > pageData.last_page) continue;
      try {
        const more = keyword
          ? slimPage(await call('video/list', { page: alt, list_row: n, keyword: String(keyword).trim() }))
          : slimPage(await call('video/list1', { page: alt, list_row: n, channel: Number(channel) }));
        video = more.data.find((v) => v.id === vid);
        if (video) break;
      } catch {}
    }
  }
  if (!video) throw new Error('没找到这条片子的播放地址，刷新片库再试');
  return video;
}
