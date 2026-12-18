import { db, getMeta, setMeta } from './db.js';
import { nowISO, parseJSON } from './util.js';
import * as bili from './bilibili.js';
import * as feeds from './feeds.js';
import * as hardware from './hardware.js';
import { translateMissingTitles } from './translate.js';

const RELEVANT_FIELDS = new Set(['digital', 'ai', 'semiconductor', 'robotics', 'programming']);
const VIDEO_KEYWORDS = ['AI 数码 科技', '人工智能 新品'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function mapSearchVideo(x) {
  return {
    type: 'video',
    bvid: x.bvid,
    title: String(x.title || '').replace(/<[^>]+>/g, ''),
    cover: x.cover || '',
    author: x.author || '',
    duration: Number(x.duration) || 0,
    play: Number(x.play) || 0,
    description: x.description || '',
    publishedAt: x.pubdate ? new Date(Number(x.pubdate) * 1000).toISOString() : nowISO()
  };
}

function videosFromDb(limit = 6) {
  const rows = db.prepare('SELECT * FROM videos ORDER BY COALESCE(last_shared_at, shared_at) DESC LIMIT 30').all();
  const out = [];
  const seen = new Set();
  for (const r of rows) {
    if (seen.has(r.bvid)) continue;
    seen.add(r.bvid);
    out.push({
      type: 'video',
      bvid: r.bvid,
      title: r.title,
      cover: r.cover || '',
      author: r.author || '',
      duration: Number(r.duration) || 0,
      play: Number(parseJSON(r.stat, {})?.view) || 0,
      description: r.description || '',
      publishedAt: r.pubdate ? new Date(Number(r.pubdate) * 1000).toISOString() : (r.last_shared_at || r.shared_at || nowISO())
    });
    if (out.length >= limit) break;
  }
  return out;
}

function cachedVideos() {
  const cached = parseJSON(getMeta('home_videos', ''), null);
  if (cached?.items?.length) return cached.items;
  return videosFromDb();
}

let videoRefreshing = null;

async function refreshHomeVideos(force = false) {
  const cached = parseJSON(getMeta('home_videos', ''), null);
  const age = cached?.at ? Date.now() - new Date(cached.at).getTime() : Infinity;
  if (!force && age < 2 * 3600_000) return cached.items || [];
  if (videoRefreshing) return videoRefreshing;
  videoRefreshing = (async () => {
    const results = await Promise.allSettled(VIDEO_KEYWORDS.map((kw) => bili.searchBili(kw, 1)));
    const seen = new Set();
    const items = [];
    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      for (const raw of r.value || []) {
        if (!raw?.bvid || seen.has(raw.bvid)) continue;
        seen.add(raw.bvid);
        items.push(mapSearchVideo(raw));
      }
    }
    if (items.length) {
      items.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
      const top = items.slice(0, 6);
      setMeta('home_videos', JSON.stringify({ at: nowISO(), items: top }));
      return top;
    }
    if (cached?.items?.length) return cached.items;
    return videosFromDb();
  })();
  try {
    return await videoRefreshing;
  } catch {
    return cachedVideos();
  } finally {
    videoRefreshing = null;
  }
}

function mapArticle(r) {
  const zh = r.title_zh || '';
  return {
    type: 'article',
    id: r.id,
    kind: r.kind,
    sourceName: r.source_name,
    title: zh || r.title,
    titleZh: zh,
    titleOriginal: zh && zh !== r.title ? r.title : '',
    summary: r.summary || '',
    image: r.image || '',
    url: r.url || '',
    publishedAt: r.published_at || r.fetched_at,
    fields: parseJSON(r.fields, [])
  };
}

const HOME_SOURCES = ['IT之家', '量子位', '爱范儿', '少数派'];
const GOOD_WORDS = /AI|人工智能|大模型|模型|智能体|芯片|半导体|显卡|内存|硬盘|处理器|手机|电脑|数码|笔记本|平板|机器人|苹果|华为|小米|英伟达|OpenAI|Anthropic|Gemini|Claude|GPT|算力|系统|发布|新品|硬件|屏幕|相机|耳机|续航|编程|开发|科技|互联网|操作系统|新能源|智能/i;
const BAD_WORDS = /游戏|电影|豆瓣|票房|电视剧|剧集|综艺|汽车|雪铁龙|车型|股价|基金|银行|信贷|整改|通报|体育|足球|篮球|天气|星座|小说|漫画/i;

function scoreArticle(r) {
  const text = `${r.title || ''} ${r.summary || ''}`;
  let score = 0;
  if (GOOD_WORDS.test(text)) score += 3;
  if (BAD_WORDS.test(text)) score -= 2;
  if (r.source_name === '量子位') score += 1;
  return score;
}

function latestArticles(limit = 14) {
  const rows = db
    .prepare("SELECT * FROM feed_items WHERE kind IN ('tech','wechat') ORDER BY published_at DESC, id DESC LIMIT 240")
    .all();
  const seen = new Set();
  const bySource = new Map();
  for (const r of rows) {
    const src = r.source_name;
    if (!HOME_SOURCES.includes(src)) continue;
    const fs = parseJSON(r.fields, []);
    if (!fs.some((f) => RELEVANT_FIELDS.has(f))) continue;
    const key = (r.url || r.title || '').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (!bySource.has(src)) bySource.set(src, []);
    bySource.get(src).push(r);
  }
  const picked = [];
  for (const src of HOME_SOURCES) {
    const list = bySource.get(src) || [];
    list.sort((a, b) => {
      const ds = scoreArticle(b) - scoreArticle(a);
      if (ds !== 0) return ds;
      return new Date(b.published_at || b.fetched_at).getTime() - new Date(a.published_at || a.fetched_at).getTime();
    });
    picked.push(...list.slice(0, 4));
  }
  picked.sort((a, b) => new Date(b.published_at || b.fetched_at).getTime() - new Date(a.published_at || a.fetched_at).getTime());
  const out = picked.slice(0, limit).map(mapArticle);
  if (out.length >= 6) return out;
  for (const r of rows) {
    if (out.length >= limit) break;
    const fs = parseJSON(r.fields, []);
    if (!fs.some((f) => RELEVANT_FIELDS.has(f))) continue;
    const key = (r.url || r.title || '').trim();
    if (!key || out.some((x) => x.url === r.url)) continue;
    out.push(mapArticle(r));
  }
  return out.slice(0, limit);
}

function buildPayload(extra = {}) {
  const articles = latestArticles(14);
  const videos = cachedVideos().slice(0, 6);
  const items = [];
  let ai = 0;
  let vi = 0;
  while (ai < articles.length || vi < videos.length) {
    for (let k = 0; k < 2 && ai < articles.length; k++) items.push(articles[ai++]);
    if (vi < videos.length) items.push({ ...videos[vi++], type: 'video' });
    if (items.length >= 20) break;
  }
  let board;
  try {
    board = hardware.getHardwareBoard();
  } catch {
    board = { date: '', updated_at: null, categories: [] };
  }
  return {
    hardware: board,
    items,
    articlesCount: articles.length,
    videosCount: videos.length,
    updated_at: nowISO(),
    ...extra
  };
}

export async function getHomeData() {
  const hasArticles = db.prepare("SELECT COUNT(*) AS n FROM feed_items WHERE kind IN ('tech','wechat')").get().n > 0;
  const jobs = [
    hardware.ensureHardware().catch(() => {}),
    Promise.race([refreshHomeVideos(false).catch(() => []), sleep(4500).then(() => [])])
  ];
  if (!hasArticles) jobs.push(Promise.race([feeds.refreshRssOnly().catch(() => {}), sleep(6000)]));
  await Promise.allSettled(jobs);
  translateMissingTitles(18).catch(() => 0);
  return buildPayload();
}

export async function refreshHomeData() {
  await Promise.allSettled([
    hardware.refreshHardware(),
    feeds.refreshRssOnly(),
    Promise.race([refreshHomeVideos(true), sleep(6000).then(() => cachedVideos())])
  ]);
  await Promise.race([translateMissingTitles(10).catch(() => 0), sleep(4000)]);
  return buildPayload({ refreshed: true });
}
