// 片库内置「黑料网」模块：对应 Android 1.7.4 / com.didi.hlw 的网页端内容源。
// 网页端是服务端渲染 + 明文搜索接口，无需登录或安装原 App；列表/详情实时抓取，播放地址带短时效签名，点播时重新解析。
const DEFAULT_HOSTS = [
  'https://lwdft.bgfkosvx.cc',
  'https://2ieqn.tbambzwe.cc'
];
const UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
const FETCH_TIMEOUT_MS = Number(process.env.NEST_MEDIA_HLW_TIMEOUT_MS) || 15000;
const CACHE_MS = 20_000;

export const HLW_SOURCE = {
  name: '黑料网',
  version: '1.7.4',
  versionCode: 174,
  packageName: 'com.didi.hlw',
  line: 'web'
};

export const HLW_CHANNELS = [
  { id: 'hlcg', name: '最新黑料' },
  { id: 'jrrs', name: '今日热瓜' },
  { id: 'jqrm', name: '热门黑料' },
  { id: 'lsdg', name: '经典黑料' },
  { id: 'xycg', name: '校园黑料' },
  { id: 'yqby', name: '有求必应' },
  { id: 'ysdj', name: '影视短剧' },
  { id: 'fczq', name: '反差专区' },
  { id: 'whhl', name: '网红黑料' },
  { id: 'mxcw', name: '明星丑闻' },
  { id: 'mrds', name: '每日大赛' },
  { id: 'ycsq', name: '原创社区' },
  { id: 'djbl', name: '独家爆料' },
  { id: 'ttsq', name: '推特社区' },
  { id: 'shxw', name: '社会新闻' },
  { id: 'thzq', name: '探花专区' },
  { id: 'whhj', name: '网黄合集' },
  { id: 'cpcd', name: '厕拍抄底' },
  { id: 'gchl', name: '官场爆料' },
  { id: 'qqqw', name: '全球奇闻' },
  { id: 'hlkt', name: '黑料课堂' },
  { id: 'hlbg', name: '黑料爆改' },
  { id: 'syzy', name: '深夜综艺' },
  { id: 'mrrb', name: '日榜黑料' },
  { id: 'zbjx', name: '周榜精选' },
  { id: 'ybrg', name: '月榜热瓜' }
];

function normalizeHost(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  return s.replace(/\/+$/, '');
}

function configuredHosts() {
  const env = String(process.env.NEST_MEDIA_HLW_HOST || '')
    .split(',')
    .map(normalizeHost)
    .filter(Boolean);
  const list = env.length ? env : DEFAULT_HOSTS;
  return [...new Set(list)];
}

let preferredHost = '';
async function hlwFetch(pathname, { method = 'GET', headers = {}, body, timeout = FETCH_TIMEOUT_MS } = {}) {
  const hosts = [preferredHost, ...configuredHosts()].map(normalizeHost).filter(Boolean);
  const tried = new Set();
  let lastErr = null;
  for (const host of hosts) {
    if (tried.has(host)) continue;
    tried.add(host);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(host + pathname, {
        method,
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6',
          Referer: `${host}/`,
          'User-Agent': UA,
          ...headers
        },
        body,
        redirect: 'follow',
        signal: ctrl.signal
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      preferredHost = host;
      return res;
    } catch (e) {
      lastErr = e;
      if (preferredHost === host) preferredHost = '';
    } finally {
      clearTimeout(timer);
    }
  }
  if (lastErr?.name === 'AbortError') throw new Error('黑料网源请求超时，稍后再试');
  throw new Error('黑料网源暂时连不上，稍后再试');
}

function decodeHtml(input) {
  return String(input || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      const n = parseInt(h, 16);
      return Number.isFinite(n) ? String.fromCodePoint(n) : '';
    })
    .replace(/&#([0-9]+);/g, (_, d) => {
      const n = parseInt(d, 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#039;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function stripTags(html) {
  return decodeHtml(String(html || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
}

function normalizeUrl(raw, host) {
  let s = decodeHtml(String(raw || '').trim());
  if (!s) return '';
  if (s.startsWith('//')) s = `https:${s}`;
  if (!/^https?:\/\//i.test(s)) {
    if (s.startsWith('/')) s = `${host || preferredHost || configuredHosts()[0]}${s}`;
    else return '';
  }
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.href;
  } catch {
    return '';
  }
}

function splitTags(raw) {
  return String(raw || '')
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);
}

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
function cacheSet(key, val, ttl = CACHE_MS) {
  if (cache.size > 250) {
    for (const [k, v] of cache) if (Date.now() > v.exp) cache.delete(k);
  }
  cache.set(key, { val, exp: Date.now() + ttl });
  return val;
}

export function channels() {
  return HLW_CHANNELS.map((c) => ({
    id: c.id,
    name: c.name,
    desc: '',
    image: '',
    total: 0,
    url: '',
    updated_at: ''
  }));
}

function parseListHtml(html, channelName) {
  const items = [];
  const seen = new Set();
  const re = /<div class="video-item">\s*<a[^>]+href="\/archives\/(\d+)\/"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html))) {
    const id = Number(m[1]);
    if (!Number.isFinite(id) || seen.has(id)) continue;
    const block = m[2];
    // 只收录带 h3.title 的正常视频卡片；频道页顶部若干无 h3 的推广/公告卡片直接跳过。
    const titleMatch = block.match(/<h3 class="title">([\s\S]*?)<\/h3>/i);
    const title = stripTags(titleMatch?.[1] || '');
    if (!title) continue;
    const imgMatch = block.match(/z-image-loader-url="([^"]+)"/i) || block.match(/<img[^>]+src="([^"]+)"/i);
    const thumb = normalizeUrl(imgMatch?.[1] || '');
    const hot = /class="ishot"/i.test(block);
    seen.add(id);
    items.push({
      id,
      title,
      thumb,
      preview: thumb,
      duration: 0,
      play: 0,
      like: 0,
      is_vip: 0,
      updated_at: '',
      cat_id: 0,
      cat_name: channelName || '黑料网',
      tags: hot ? ['热'] : [],
      description: '',
      video_url: '',
      mp4_url: ''
    });
  }
  const totalPageMatch = html.match(/totalPage\s*:\s*(\d+)/) || html.match(/window\.v3HomePage\s*=\s*\{[\s\S]*?totalPage\s*:\s*(\d+)/);
  let lastPage = Number(totalPageMatch?.[1]) || 1;
  if (!totalPageMatch) {
    const pages = [...html.matchAll(/\/page\/(\d+)\//g)].map((x) => Number(x[1])).filter(Number.isFinite);
    if (pages.length) lastPage = Math.max(...pages);
  }
  return { items, lastPage };
}

export async function listVideos({ channel, page = 1 } = {}) {
  const slug = String(channel || '').trim().toLowerCase();
  if (!/^[a-z0-9]+$/.test(slug)) throw new Error('缺少黑料网频道');
  const ch = HLW_CHANNELS.find((c) => c.id === slug);
  if (!ch) throw new Error('没有这个黑料网频道');
  const p = Math.max(1, Math.min(9999, Number(page) || 1));
  const key = `list:${slug}:${p}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  const pathname = p > 1 ? `/${slug}/page/${p}/` : `/${slug}/`;
  const res = await hlwFetch(pathname);
  const html = await res.text();
  const { items, lastPage } = parseListHtml(html, ch.name);
  const out = {
    total: 0,
    per_page: 24,
    current_page: p,
    last_page: Math.max(lastPage, p),
    data: items
  };
  return cacheSet(key, out);
}

function slimSearchItem(x) {
  const thumb = normalizeUrl(x.thumb || '');
  const id = Number(x.id);
  return {
    id,
    title: decodeHtml(String(x.title || '').trim()),
    thumb,
    preview: thumb,
    duration: 0,
    play: Number(x.play_ct || x.view_ct) || 0,
    like: Number(x.favorite_ct) || 0,
    is_vip: 0,
    updated_at: String(x.updated_at || x.created_at || '').slice(0, 10),
    cat_id: 0,
    cat_name: '黑料网',
    tags: splitTags(x.seo_keywords),
    description: String(x.seo_description || '').slice(0, 400),
    video_url: '',
    mp4_url: ''
  };
}

export async function searchVideos({ keyword, page = 1 } = {}) {
  const kw = String(keyword || '').trim().slice(0, 60);
  if (!kw) throw new Error('缺少搜索关键词');
  const p = Math.max(1, Math.min(9999, Number(page) || 1));
  const key = `search:${kw}:${p}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  const form = new URLSearchParams({ word: kw, page: String(p), oauth_type: 'h5' });
  const res = await hlwFetch('/index/search_article', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest'
    },
    body: form.toString()
  });
  let body;
  try {
    body = await res.json();
  } catch {
    throw new Error('黑料网搜索返回异常');
  }
  if (!body || Number(body.code) !== 0 || !body.data) throw new Error(body?.msg || '黑料网搜索失败');
  const data = body.data;
  const seen = new Set();
  const items = (Array.isArray(data.list) ? data.list : [])
    .filter((x) => x && Number(x.is_ad) !== 1 && Number.isFinite(Number(x.id)) && String(x.title || '').trim())
    .map(slimSearchItem)
    .filter((x) => {
      if (seen.has(x.id)) return false;
      seen.add(x.id);
      return true;
    });
  const out = {
    total: Number(data.count) || items.length,
    per_page: Number(data.limit) || 10,
    current_page: Number(data.cur_page) || p,
    last_page: Math.max(1, Number(data.total_page) || 1),
    data: items
  };
  return cacheSet(key, out);
}

function parseDetailHtml(html) {
  const title =
    stripTags(html.match(/<h1[^>]*class="[^"]*detail-title[^"]*"[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '') ||
    stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/-黑料网.*$/i, '').trim();

  const dplayerTag = html.match(/<div[^>]*class="dplayer[^"]*"[^>]*>/i)?.[0] || '';
  let cfg = null;
  const configRe = /config='([^']+)'/g;
  let cm;
  while ((cm = configRe.exec(html))) {
    try {
      const parsed = JSON.parse(cm[1]);
      if (parsed?.video && (parsed.video.url || (Array.isArray(parsed.video.urls) && parsed.video.urls.length))) {
        cfg = parsed;
        break;
      }
    } catch {
      try {
        const parsed = JSON.parse(decodeHtml(cm[1]));
        if (parsed?.video && (parsed.video.url || (Array.isArray(parsed.video.urls) && parsed.video.urls.length))) {
          cfg = parsed;
          break;
        }
      } catch {}
    }
  }
  if (!cfg?.video) return null;
  const v = cfg.video;
  const urls = Array.isArray(v.urls) ? v.urls.map((x) => normalizeUrl(x?.url || '')).filter(Boolean) : [];
  const videoUrl = normalizeUrl(v.url || '') || urls[0] || '';
  if (!videoUrl) return null;
  const pic = normalizeUrl(v.pic || '') || normalizeUrl(html.match(/z-image-loader-url="([^"]+)"/i)?.[1] || '');
  const description = decodeHtml(
    html.match(/<meta[^>]+name="description"[^>]+content="([^"]*)"/i)?.[1] ||
      html.match(/<meta[^>]+property="og:description"[^>]+content="([^"]*)"/i)?.[1] ||
      ''
  ).trim();
  const updatedAt = (html.match(/<time[^>]+datetime="([^"]+)"/i)?.[1] || '').slice(0, 10);
  const tagRaw = dplayerTag.match(/data-video_tag_name="([^"]*)"/i)?.[1] || '';
  const tags = splitTags(tagRaw);
  const typeRaw = dplayerTag.match(/data-video_type_name="([^"]*)"/i)?.[1] || '';
  const catName = decodeHtml(typeRaw.split(',')[0] || '黑料网').trim();
  const duration = Number(dplayerTag.match(/data-video_duration="([^"]*)"/i)?.[1]) || 0;
  return {
    title,
    thumb: pic,
    preview: pic,
    duration,
    updated_at: updatedAt,
    cat_name: catName,
    tags,
    description: description.slice(0, 400),
    video_url: videoUrl,
    mp4_url: '',
    urls
  };
}

export async function resolveVideo({ id } = {}) {
  const vid = Number(id);
  if (!Number.isFinite(vid) || vid <= 0) throw new Error('缺少视频 ID');
  const res = await hlwFetch(`/archives/${vid}/`);
  const html = await res.text();
  const detail = parseDetailHtml(html);
  if (!detail) throw new Error('这条黑料没有可播放的视频');
  const { urls, ...rest } = detail;
  return {
    id: vid,
    title: rest.title,
    thumb: rest.thumb,
    preview: rest.preview,
    duration: rest.duration,
    play: 0,
    like: 0,
    is_vip: 0,
    updated_at: rest.updated_at,
    cat_id: 0,
    cat_name: rest.cat_name,
    tags: rest.tags,
    description: rest.description,
    video_url: rest.video_url,
    mp4_url: rest.mp4_url,
    urls
  };
}

// 供离线单测使用
export const _hlwInternals = { parseListHtml, parseDetailHtml, decodeHtml, splitTags };
