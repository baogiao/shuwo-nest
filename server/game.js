// 首页「游戏资讯 · 下载资源」数据源
// 资讯优先接小黑盒（经公共 RSSHub 实例），失败时退回机核 / 游研社；
// 结果写入 meta 缓存，接口挂了也能用上一批缓存兜底。
import crypto from 'node:crypto';
import { getMeta, setMeta } from './db.js';
import { nowISO } from './util.js';

const CACHE_KEY = 'home_game_v1';
const NEWS_TTL = 20 * 60_000;
const MAX_NEWS = 8;

const RSS_SOURCES = [
  { url: 'https://rsshub.ktachibana.party/xiaoheihe/news', name: '小黑盒', kind: 'xiaoheihe' },
  { url: 'https://rsshub.app/xiaoheihe/news', name: '小黑盒', kind: 'xiaoheihe' },
  { url: 'https://www.gcores.com/rss', name: '机核', kind: 'gcores' },
  { url: 'https://www.yystv.cn/rss/feed', name: '游研社', kind: 'yystv' }
];

const GAME_RESOURCES = [
  { id: 'steam', icon: '🎮', name: 'Steam 商店', desc: '正版游戏 · 冬促史低', url: 'https://store.steampowered.com/' },
  { id: 'epic', icon: '🎁', name: 'Epic 免费游戏', desc: '每周喜加一', url: 'https://store.epicgames.com/zh-CN/free-games' },
  { id: 'gamersky', icon: '📦', name: '游民星空下载', desc: '单机游戏 · 补丁工具', url: 'https://down.gamersky.com/pc/' },
  { id: '3dm', icon: '🧰', name: '3DM 下载', desc: '汉化补丁 · 游戏工具', url: 'https://dl.3dmgame.com/' },
  { id: 'nexus', icon: '🧩', name: 'Nexus Mods', desc: '游戏 Mod 资源', url: 'https://www.nexusmods.com/' },
  { id: 'itch', icon: '🕹️', name: 'itch.io', desc: '独立游戏 · 免费素材', url: 'https://itch.io/' },
  { id: 'gog', icon: '💿', name: 'GOG', desc: '无 DRM 经典游戏', url: 'https://www.gog.com/zh' },
  { id: 'xiaoheihe', icon: '🖤', name: '小黑盒', desc: '战绩 · 社区 · 攻略', url: 'https://www.xiaoheihe.cn/' }
];

function decodeEntities(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      const n = parseInt(h, 16);
      return Number.isFinite(n) ? String.fromCodePoint(n) : '';
    })
    .replace(/&#(\d+);/g, (_, d) => {
      const n = Number(d);
      return Number.isFinite(n) ? String.fromCodePoint(n) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function plainText(html) {
  return decodeEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\[cube_[^\]]*\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickTag(xml, tag) {
  const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(xml);
  return m ? m[1] : '';
}

function itemId(url) {
  return crypto.createHash('md5').update(String(url || '')).digest('hex').slice(0, 12);
}

function parseFeed(xml, source) {
  const items = [];
  const chunks = String(xml || '').match(/<item\b[\s\S]*?<\/item>/gi) || [];
  for (const raw of chunks) {
    const title = plainText(pickTag(raw, 'title'));
    if (!title) continue;
    const rawLink = plainText(pickTag(raw, 'link'));
    const descHtml = pickTag(raw, 'description');
    const summary = plainText(descHtml).slice(0, 160);
    const pubRaw = plainText(pickTag(raw, 'pubDate'));
    const pub = pubRaw ? new Date(pubRaw) : null;
    const publishedAt = pub && !Number.isNaN(pub.getTime()) ? pub.toISOString() : nowISO();
    let url = rawLink;
    let linkId = '';
    if (source.kind === 'xiaoheihe') {
      const m = /[?&]link_id=(\d+)/.exec(rawLink) || /link\/(\d+)/.exec(rawLink);
      if (m) {
        linkId = m[1];
        url = `https://www.xiaoheihe.cn/app/bbs/link/${m[1]}`;
      } else if (!url) {
        url = 'https://www.xiaoheihe.cn/';
      }
    }
    if (!url) continue;
    const item = {
      id: itemId(url || title),
      title,
      summary,
      url,
      source: source.name,
      linkId,
      publishedAt
    };
    if (items.some((x) => x.url === item.url || x.title === item.title)) continue;
    items.push(item);
  }
  items.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
  return items.slice(0, MAX_NEWS);
}

async function fetchText(url, timeout = 7500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 NestGame/1.0' },
      signal: ctrl.signal,
      redirect: 'follow'
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (!text || !text.includes('<item')) throw new Error('RSS 内容为空');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSource(src, timeouts = [6500]) {
  let lastErr;
  for (let i = 0; i < timeouts.length; i++) {
    try {
      const xml = await fetchText(src.url, timeouts[i]);
      const items = parseFeed(xml, src);
      if (items.length) return { items, source: src.name };
      lastErr = new Error('没有解析出条目');
    } catch (e) {
      lastErr = e;
      if (i + 1 < timeouts.length) await new Promise((r) => setTimeout(r, 300));
    }
  }
  throw lastErr || new Error('抓取失败');
}

async function fetchFreshNews() {
  // 小黑盒（偶发超时，带一次重试）和兜底源并行抓，优先采用小黑盒
  const primarySrc = RSS_SOURCES.find((s) => s.kind === 'xiaoheihe');
  const fallbackSrcs = RSS_SOURCES.filter((s) => s.kind !== 'xiaoheihe');
  const settled = await Promise.allSettled([
    fetchSource(primarySrc, [4500, 4000]),
    ...fallbackSrcs.map((s) => fetchSource(s, [6500]))
  ]);
  if (settled[0]?.status === 'fulfilled' && settled[0].value.items.length) return settled[0].value;
  for (let i = 1; i < settled.length; i++) {
    const r = settled[i];
    if (r.status === 'fulfilled' && r.value.items.length) return r.value;
  }
  throw new Error('游戏资讯源暂时连不上');
}

let refreshing = null;

export async function getGameData({ force = false } = {}) {
  const cached = (() => {
    try {
      return JSON.parse(getMeta(CACHE_KEY, '') || 'null');
    } catch {
      return null;
    }
  })();
  const age = cached?.at ? Date.now() - new Date(cached.at).getTime() : Infinity;
  if (!force && cached?.items?.length && age < NEWS_TTL) {
    return {
      news: cached.items,
      source: cached.source || '小黑盒',
      updated_at: cached.at,
      stale: false,
      resources: GAME_RESOURCES
    };
  }
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const fresh = await fetchFreshNews();
        const payload = { at: nowISO(), source: fresh.source, items: fresh.items };
        try { setMeta(CACHE_KEY, JSON.stringify(payload)); } catch {}
        return payload;
      } finally {
        refreshing = null;
      }
    })();
  }
  try {
    const fresh = await refreshing;
    return {
      news: fresh.items,
      source: fresh.source,
      updated_at: fresh.at,
      stale: false,
      resources: GAME_RESOURCES
    };
  } catch (e) {
    if (cached?.items?.length) {
      return {
        news: cached.items,
        source: cached.source || '',
        updated_at: cached.at,
        stale: true,
        error: e.message,
        resources: GAME_RESOURCES
      };
    }
    return {
      news: [],
      source: '',
      updated_at: null,
      stale: false,
      error: e.message || '游戏资讯源暂时连不上',
      resources: GAME_RESOURCES
    };
  }
}

export { GAME_RESOURCES };