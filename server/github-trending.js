// GitHub 开源雷达：每天采集 GitHub Trending（日 / 周 / 月 / 分语言）和 Search API 新项目，
// 本地 SQLite 按天归档，记录星标轨迹，并在打开详情时按需拉取仓库信息和 README 预览。
import { db } from './db.js';
import { nowISO } from './util.js';

const UA = 'ShuwoNest-GitHubRadar/1.0 (private friends nest)';
const REQUEST_TIMEOUT_MS = Number(process.env.NEST_GITHUB_TIMEOUT_MS || 15000);
const MANUAL_COOLDOWN_MS = 10 * 60_000;
const DETAIL_TTL_MS = 6 * 3600_000;
const ARCHIVE_DAYS = 120;
const README_LIMIT = 12000;

const trendingBase = () => (process.env.NEST_GITHUB_TRENDING_BASE || 'https://github.com').replace(/\/+$/, '');
const apiBase = () => (process.env.NEST_GITHUB_API_BASE || 'https://api.github.com').replace(/\/+$/, '');
const githubToken = () => process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';

export const GITHUB_CATEGORIES = [
  {
    key: 'ai',
    name: 'AI / 大模型',
    emoji: '🤖',
    keywords: /\b(ai|llm|llms|agent|agents|agentic|gpt|chatgpt|claude|gemini|deepseek|openai|anthropic|ollama|rag|mcp|langchain|transformer|diffusion|stable diffusion|comfyui|machine learning|deep learning|neural|embedding|inference|prompt|multimodal|vision|speech|tts|asr|vibe coding)\b|人工智能|大模型|智能体|机器学习|深度学习|提示词|微调/i
  },
  {
    key: 'dev',
    name: '开发工具',
    emoji: '🛠️',
    keywords: /\b(developer|developers|cli|terminal|editor|ide|git|code|coding|compiler|framework|sdk|debug|devops|docker|kubernetes|k8s|database|sql|backend|frontend|react|vue|node|npm|library|build|deploy|api|self-hosted|selfhosted|server|vscode|neovim|plugin|extension|boilerplate|toolkit)\b|开发工具|命令行|脚手架|编辑器|程序员/i
  },
  {
    key: 'science',
    name: '科研 / 数据',
    emoji: '🧪',
    keywords: /\b(science|scientific|research|chemistry|chemical|biology|physics|math|mathematics|jupyter|notebook|data analysis|data science|visualization|pandas|numpy|pytorch|tensorflow|electron|simulation|omics|protein|genome|molecule|drug|lab|arxiv|latex|statistics|plotting|dataset)\b|科研|化学|生物|物理|数据分析|可视化|文献/i
  },
  {
    key: 'productivity',
    name: '效率 / 办公',
    emoji: '📝',
    keywords: /\b(productivity|note|notes|knowledge|obsidian|notion|markdown|todo|task|calendar|office|document|pdf|wiki|bookmark|read later|rss|reader|mail|email|workflow|automation|spreadsheet|excel|slide|diary|journal)\b|效率|笔记|办公|待办|知识库|文档/i
  },
  {
    key: 'selfhosted',
    name: '自托管 / NAS',
    emoji: '🏠',
    keywords: /\b(self-hosted|selfhosted|self host|nas|home server|homelab|media server|backup|sync|vault|panel|dashboard|monitor|uptime|proxy|tunnel|vpn|plex|jellyfin|immich|nextcloud)\b|自托管|私有云|家庭服务器|内网穿透/i
  },
  {
    key: 'media',
    name: '影音 / 图像',
    emoji: '🎨',
    keywords: /\b(video|audio|music|image|photo|movie|stream|player|ffmpeg|youtube|bilibili|spotify|podcast|gif|design|draw|illustration|3d|blender|render|comic|anime|screenshot|wallpaper)\b|影音|播放器|图片|音乐|视频|剪辑/i
  },
  {
    key: 'system',
    name: '系统 / 底层',
    emoji: '⚙️',
    keywords: /\b(kernel|linux|windows|macos|android|ios|operating system|driver|filesystem|shell|network|proxy|vpn|tcp|http|browser|webview|assembly|embedded|iot|firmware|emulator|bootloader|runtime)\b|系统|内核|驱动|嵌入式/i
  },
  {
    key: 'security',
    name: '安全 / 隐私',
    emoji: '🛡️',
    keywords: /\b(security|hack|hacking|pentest|malware|encrypt|encryption|privacy|vulnerability|ctf|reverse engineering|frida|password|passkey|firewall|zero trust)\b|安全|加密|隐私|渗透/i
  },
  { key: 'other', name: '其他宝藏', emoji: '✨', keywords: null }
];

const CATEGORY_MAP = Object.fromEntries(GITHUB_CATEGORIES.map((c) => [c.key, c]));

const BOARDS = [
  { key: 'daily', type: 'trending', since: 'daily', language: '' },
  { key: 'weekly', type: 'trending', since: 'weekly', language: '' },
  { key: 'monthly', type: 'trending', since: 'monthly', language: '' },
  { key: 'daily:python', type: 'trending', since: 'daily', language: 'python' },
  { key: 'daily:typescript', type: 'trending', since: 'daily', language: 'typescript' },
  { key: 'daily:rust', type: 'trending', since: 'daily', language: 'rust' },
  { key: 'daily:go', type: 'trending', since: 'daily', language: 'go' },
  { key: 'daily:javascript', type: 'trending', since: 'daily', language: 'javascript' },
  { key: 'daily:jupyter', type: 'trending', since: 'daily', language: 'jupyter-notebook' },
  { key: 'daily:cpp', type: 'trending', since: 'daily', language: 'c++' },
  { key: 'new', type: 'search', since: '30d' }
];

db.exec(`
CREATE TABLE IF NOT EXISTS github_repos (
  full_name TEXT PRIMARY KEY,
  payload TEXT NOT NULL DEFAULT '{}',
  category TEXT NOT NULL DEFAULT 'other',
  stars INTEGER NOT NULL DEFAULT 0,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS github_daily (
  date TEXT NOT NULL,
  full_name TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  boards TEXT NOT NULL DEFAULT '[]',
  stars_today INTEGER NOT NULL DEFAULT 0,
  stars_week INTEGER NOT NULL DEFAULT 0,
  stars_month INTEGER NOT NULL DEFAULT 0,
  stars INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, full_name)
);
CREATE INDEX IF NOT EXISTS idx_github_daily_date ON github_daily(date);
CREATE TABLE IF NOT EXISTS github_runs (
  date TEXT PRIMARY KEY,
  fetched_at TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ok',
  boards TEXT NOT NULL DEFAULT '[]',
  message TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS github_history (
  date TEXT NOT NULL,
  full_name TEXT NOT NULL,
  stars INTEGER NOT NULL DEFAULT 0,
  stars_today INTEGER NOT NULL DEFAULT 0,
  stars_week INTEGER NOT NULL DEFAULT 0,
  stars_month INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, full_name)
);
CREATE INDEX IF NOT EXISTS idx_github_history_repo ON github_history(full_name, date);
CREATE TABLE IF NOT EXISTS github_detail_cache (
  full_name TEXT PRIMARY KEY,
  payload TEXT NOT NULL DEFAULT '{}',
  fetched_at TEXT NOT NULL
);
`);

function parseJson(str, fallback) {
  if (!str) return fallback;
  try {
    const v = JSON.parse(str);
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function chinaDate(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(d);
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function chinaHour(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    hour12: false
  }).formatToParts(d);
  return Number(parts.find((p) => p.type === 'hour')?.value || 0);
}

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function escHtml(s = '') {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function textFromHtml(html) {
  let s = String(html || '')
    .replace(/<(?:script|style|svg)[\s\S]*?<\/(?:script|style|svg)>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  s = s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      try {
        return String.fromCodePoint(parseInt(h, 16));
      } catch {
        return '';
      }
    })
    .replace(/&#(\d+);/g, (_, n) => {
      try {
        return String.fromCodePoint(Number(n));
      } catch {
        return '';
      }
    })
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
  return s.replace(/\s+/g, ' ').trim();
}

function parseCount(raw) {
  const m = String(raw || '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([kKmM])?/);
  if (!m) return 0;
  let n = Number(m[1]);
  if (m[2]) n *= /k/i.test(m[2]) ? 1000 : 1_000_000;
  return Math.round(n);
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countFromLink(block, tail) {
  const re = new RegExp(`<a[^>]+href="[^"]*\\/${escapeRegExp(tail)}"[^>]*>([\\s\\S]*?)<\\/a>`, 'i');
  const m = block.match(re);
  if (!m) return 0;
  const t = textFromHtml(m[1]);
  const n = t.match(/\d[\d,]*(?:\.\d+)?\s*[kKmM]?/);
  return n ? parseCount(n[0]) : 0;
}

function parseTrendingHtml(html, since) {
  const chunks = String(html || '').split(/<article[^>]*class="[^"]*\bBox-row\b[^"]*"[^>]*>/i).slice(1);
  const items = [];
  for (const chunk of chunks) {
    const block = chunk.split(/<\/article>/i)[0];
    const h2 = block.match(/<h2[\s\S]*?<\/h2>/i)?.[0] || block;
    const hm = h2.match(/href="\/([^"\/\s]+)\/([^"\/\s?#]+)"/);
    if (!hm) continue;
    const owner = textFromHtml(hm[1]);
    const name = textFromHtml(hm[2]);
    if (!owner || !name) continue;
    const fullName = `${owner}/${name}`;
    const descHtml = block.match(/<p[^>]*class="[^"]*col-9[^"]*"[^>]*>([\s\S]*?)<\/p>/i)?.[1] || '';
    const langMatch = block.match(/itemprop="programmingLanguage"[^>]*>([\s\S]*?)<\/span>/i);
    const colorMatch = block.match(/repo-language-color[^>]*style="background-color:\s*([^";]+)/i);
    const periodMatch = block.match(/([\d,]+(?:\.\d+)?\s*[kKmM]?)\s+stars\s+(today|this week|this month)/i);
    let starsToday = 0;
    let starsWeek = 0;
    let starsMonth = 0;
    if (periodMatch) {
      const n = parseCount(periodMatch[1]);
      const unit = periodMatch[2].toLowerCase();
      if (unit === 'today') starsToday = n;
      else if (unit === 'this week') starsWeek = n;
      else starsMonth = n;
    } else if (since === 'weekly') {
      starsWeek = 0;
    }
    items.push({
      fullName,
      owner,
      name,
      url: `https://github.com/${fullName}`,
      description: textFromHtml(descHtml).slice(0, 320),
      language: langMatch ? textFromHtml(langMatch[1]) : '',
      languageColor: colorMatch ? colorMatch[1].trim() : '',
      stars: countFromLink(block, 'stargazers'),
      forks: countFromLink(block, 'forks'),
      starsToday,
      starsWeek,
      starsMonth,
      avatar: `https://github.com/${encodeURIComponent(owner)}.png?size=80`,
      topics: [],
      createdAt: '',
      pushedAt: '',
      license: '',
      openIssues: 0,
      homepage: '',
      defaultBranch: '',
      isNewProject: false
    });
  }
  return items;
}

function classifyRepo(item) {
  const text = `${item.fullName || ''} ${item.description || ''} ${(item.topics || []).join(' ')}`;
  let best = { key: 'other', score: 0 };
  for (const cat of GITHUB_CATEGORIES) {
    if (!cat.keywords) continue;
    const matches = text.match(new RegExp(cat.keywords.source, 'gi')) || [];
    const score = Math.min(6, matches.length);
    if (score > best.score) best = { key: cat.key, score };
  }
  if (best.score === 0) {
    const lang = String(item.language || '').toLowerCase();
    if (lang.includes('jupyter') || lang === 'r' || lang === 'julia') return 'science';
    if (['python', 'typescript', 'javascript', 'go', 'rust', 'c++', 'c', 'java', 'shell', 'c#', 'php', 'ruby'].includes(lang)) return 'dev';
  }
  return best.key;
}

function mergeRepo(map, raw, boardKey) {
  const key = String(raw.fullName || '').toLowerCase();
  if (!key) return;
  let it = map.get(key);
  if (!it) {
    it = {
      ...raw,
      topics: [...(raw.topics || [])],
      boards: []
    };
    map.set(key, it);
  } else {
    it.stars = Math.max(Number(it.stars) || 0, Number(raw.stars) || 0);
    it.forks = Math.max(Number(it.forks) || 0, Number(raw.forks) || 0);
    it.starsToday = Math.max(Number(it.starsToday) || 0, Number(raw.starsToday) || 0);
    it.starsWeek = Math.max(Number(it.starsWeek) || 0, Number(raw.starsWeek) || 0);
    it.starsMonth = Math.max(Number(it.starsMonth) || 0, Number(raw.starsMonth) || 0);
    if ((raw.description || '').length > (it.description || '').length) it.description = raw.description;
    if (!it.language && raw.language) {
      it.language = raw.language;
      it.languageColor = raw.languageColor || it.languageColor;
    }
    if (!it.avatar && raw.avatar) it.avatar = raw.avatar;
    if (!it.createdAt && raw.createdAt) it.createdAt = raw.createdAt;
    if (!it.pushedAt && raw.pushedAt) it.pushedAt = raw.pushedAt;
    if (!it.license && raw.license) it.license = raw.license;
    if (!it.homepage && raw.homepage) it.homepage = raw.homepage;
    if (!it.openIssues && raw.openIssues) it.openIssues = raw.openIssues;
    if (!it.defaultBranch && raw.defaultBranch) it.defaultBranch = raw.defaultBranch;
    if (raw.topics?.length) it.topics = [...new Set([...(it.topics || []), ...raw.topics])].slice(0, 16);
  }
  if (raw.isNewProject) it.isNewProject = true;
  if (!it.boards.includes(boardKey)) it.boards.push(boardKey);
}

async function mapLimit(list, limit, fn) {
  const results = new Array(list.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (true) {
      const i = cursor++;
      if (i >= list.length) return;
      try {
        results[i] = { ok: true, value: await fn(list[i]) };
      } catch (e) {
        results[i] = { ok: false, error: e };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

class HttpError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

async function fetchText(url, { headers = {}, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  let res;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': UA, ...headers },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw new HttpError('请求超时', 408);
    throw new HttpError(`网络错误：${e?.message || '连接失败'}`, 0);
  }
  const text = await res.text();
  if (!res.ok) {
    let extra = '';
    try {
      const j = JSON.parse(text);
      extra = j?.message || j?.error || '';
    } catch {}
    if (res.status === 403 || res.status === 429) {
      const limited = /rate limit/i.test(extra) || res.headers.get('x-ratelimit-remaining') === '0';
      throw new HttpError(limited ? 'GitHub API 限流了，稍后再试' : `GitHub 返回 HTTP ${res.status}`, res.status);
    }
    throw new HttpError(extra ? `GitHub 返回 HTTP ${res.status}：${extra}` : `GitHub 返回 HTTP ${res.status}`, res.status);
  }
  return text;
}

async function fetchTrendingBoard(board) {
  const langPath = board.language ? `/${encodeURIComponent(board.language)}` : '';
  const url = `${trendingBase()}/trending${langPath}?since=${encodeURIComponent(board.since)}`;
  const html = await fetchText(url);
  return parseTrendingHtml(html, board.since);
}

function mapSearchItem(item) {
  const fullName = String(item?.full_name || '');
  if (!/^[^/\s]+\/[^/\s]+$/.test(fullName)) return null;
  const [owner, name] = fullName.split('/');
  const stars = Number(item.stargazers_count) || 0;
  return {
    fullName,
    owner,
    name,
    url: item.html_url || `https://github.com/${fullName}`,
    description: String(item.description || '').slice(0, 320),
    language: item.language || '',
    languageColor: '',
    stars,
    forks: Number(item.forks_count) || 0,
    starsToday: 0,
    starsWeek: 0,
    starsMonth: stars,
    avatar: item.owner?.avatar_url || `https://github.com/${encodeURIComponent(owner)}.png?size=80`,
    topics: Array.isArray(item.topics) ? item.topics.slice(0, 16) : [],
    createdAt: item.created_at || '',
    pushedAt: item.pushed_at || '',
    license: item.license?.spdx_id || item.license?.name || '',
    openIssues: Number(item.open_issues_count) || 0,
    homepage: item.homepage || '',
    defaultBranch: item.default_branch || '',
    isNewProject: true
  };
}

async function fetchNewProjectsBoard(today) {
  const since = addDays(today, -30);
  const q = encodeURIComponent(`created:>${since} stars:>50`);
  const headers = { Accept: 'application/vnd.github+json' };
  const token = githubToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const text = await fetchText(`${apiBase()}/search/repositories?q=${q}&sort=stars&order=desc&per_page=15`, { headers });
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError('GitHub 搜索返回的不是合法 JSON', 502);
  }
  return (Array.isArray(data.items) ? data.items : []).map(mapSearchItem).filter(Boolean);
}

async function fetchBoard(board, today) {
  if (board.type === 'search') return fetchNewProjectsBoard(today);
  return fetchTrendingBoard(board);
}

function recordFailedRun(date, message, boards = []) {
  try {
    db.prepare(
      `INSERT INTO github_runs (date, fetched_at, count, status, boards, message)
       VALUES (?, ?, 0, 'error', ?, ?)
       ON CONFLICT(date) DO UPDATE SET
         fetched_at = excluded.fetched_at,
         count = 0,
         status = 'error',
         boards = excluded.boards,
         message = excluded.message`
    ).run(date, nowISO(), JSON.stringify(boards), String(message || '').slice(0, 500));
  } catch {}
}

function saveCollection(date, items, boardsOk, warnings) {
  const now = nowISO();
  const cutoff = addDays(date, -ARCHIVE_DAYS);
  const saveRepo = db.prepare(
    `INSERT INTO github_repos (full_name, payload, category, stars, first_seen, last_seen, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(full_name) DO UPDATE SET
       payload = excluded.payload,
       category = excluded.category,
       stars = excluded.stars,
       last_seen = excluded.last_seen,
       updated_at = excluded.updated_at`
  );
  const saveDaily = db.prepare(
    `INSERT OR REPLACE INTO github_daily (date, full_name, payload, boards, stars_today, stars_week, stars_month, stars)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const saveHistory = db.prepare(
    `INSERT INTO github_history (date, full_name, stars, stars_today, stars_week, stars_month)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(date, full_name) DO UPDATE SET
       stars = MAX(stars, excluded.stars),
       stars_today = MAX(stars_today, excluded.stars_today),
       stars_week = MAX(stars_week, excluded.stars_week),
       stars_month = MAX(stars_month, excluded.stars_month)`
  );
  const saveRun = db.prepare(
    `INSERT INTO github_runs (date, fetched_at, count, status, boards, message)
     VALUES (?, ?, ?, 'ok', ?, ?)
     ON CONFLICT(date) DO UPDATE SET
       fetched_at = excluded.fetched_at,
       count = excluded.count,
       status = 'ok',
       boards = excluded.boards,
       message = excluded.message`
  );

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const item of items) {
      const boards = [...new Set(item.boards || [])];
      const payload = { ...item };
      delete payload.boards;
      const json = JSON.stringify(payload);
      saveRepo.run(item.fullName, json, item.category, Number(item.stars) || 0, date, date, now);
      saveDaily.run(
        date,
        item.fullName,
        json,
        JSON.stringify(boards),
        Number(item.starsToday) || 0,
        Number(item.starsWeek) || 0,
        Number(item.starsMonth) || 0,
        Number(item.stars) || 0
      );
      saveHistory.run(
        date,
        item.fullName,
        Number(item.stars) || 0,
        Number(item.starsToday) || 0,
        Number(item.starsWeek) || 0,
        Number(item.starsMonth) || 0
      );
    }
    saveRun.run(date, now, items.length, JSON.stringify(boardsOk), warnings.join('；').slice(0, 500));
    db.prepare('DELETE FROM github_daily WHERE date < ?').run(cutoff);
    db.prepare('DELETE FROM github_history WHERE date < ?').run(cutoff);
    db.prepare('DELETE FROM github_runs WHERE date < ?').run(cutoff);
    db.prepare('DELETE FROM github_detail_cache WHERE fetched_at < ?').run(addDays(date, -30));
    db.exec('COMMIT');
  } catch (e) {
    try {
      db.exec('ROLLBACK');
    } catch {}
    throw e;
  }
}

async function doCollect(date) {
  const results = await mapLimit(BOARDS, 4, async (board) => {
    const items = await fetchBoard(board, date);
    return { board, items };
  });
  const merged = new Map();
  const boardsOk = [];
  const errors = [];
  for (let i = 0; i < BOARDS.length; i++) {
    const board = BOARDS[i];
    const r = results[i];
    if (!r?.ok) {
      const msg = r?.error?.message || '抓取失败';
      errors.push({ board: board.key, message: msg });
      continue;
    }
    const items = Array.isArray(r.value.items) ? r.value.items : [];
    if (!items.length && board.type === 'trending') {
      errors.push({ board: board.key, message: '页面没有解析到项目' });
      continue;
    }
    boardsOk.push(board.key);
    for (const raw of items) mergeRepo(merged, raw, board.key);
  }
  if (!merged.size) {
    const msg = errors.map((e) => `${e.board}: ${e.message}`).join('；') || '没有抓到项目';
    recordFailedRun(date, msg, boardsOk);
    throw new HttpError(`GitHub 榜单暂时抓不到（${msg.slice(0, 180)}）`, 502);
  }
  const items = [...merged.values()].map((it) => {
    const category = classifyRepo(it);
    return { ...it, category };
  });
  const warnings = errors.map((e) => `${e.board} 抓取失败（${e.message}）`);
  saveCollection(date, items, boardsOk, warnings);
  return { items, boardsOk, warnings, errors };
}

let refreshing = null;

export async function refreshGithubTrending() {
  if (refreshing) return refreshing;
  const date = chinaDate();
  const last = db.prepare('SELECT * FROM github_runs ORDER BY fetched_at DESC LIMIT 1').get();
  if (last?.status === 'ok' && last.date === date) {
    const age = Date.now() - new Date(last.fetched_at).getTime();
    if (Number.isFinite(age) && age >= 0 && age < MANUAL_COOLDOWN_MS) {
      return {
        ok: true,
        skipped: true,
        retryAfterSec: Math.max(1, Math.ceil((MANUAL_COOLDOWN_MS - age) / 1000)),
        warnings: [],
        errors: [],
        overview: getOverview(last.date)
      };
    }
  }
  refreshing = (async () => {
    try {
      const r = await doCollect(date);
      return {
        ok: true,
        skipped: false,
        warnings: r.warnings,
        errors: r.errors,
        overview: getOverview(date)
      };
    } catch (e) {
      const existing = db.prepare('SELECT status FROM github_runs WHERE date = ?').get(date);
      if (existing?.status !== 'error') recordFailedRun(date, e.message || '采集失败');
      throw e;
    }
  })();
  try {
    return await refreshing;
  } finally {
    refreshing = null;
  }
}

export function getOverview(requestedDate = '') {
  const dates = db
    .prepare("SELECT date, fetched_at, count FROM github_runs WHERE status = 'ok' ORDER BY date DESC LIMIT 60")
    .all()
    .map((r) => ({ date: r.date, fetchedAt: r.fetched_at, count: Number(r.count) || 0 }));
  const empty = {
    date: null,
    latestDate: null,
    isLatest: true,
    fetchedAt: null,
    run: null,
    dates,
    items: [],
    categories: GITHUB_CATEGORIES.map((c) => ({ key: c.key, name: c.name, emoji: c.emoji, count: 0 })),
    stats: {
      total: 0,
      todayGain: 0,
      weekGain: 0,
      freshProjects: 0,
      newToday: 0,
      languages: [],
      topGainer: null
    },
    schedule: { timezone: 'Asia/Shanghai', hour: 7, label: '每天 07:00 自动采集' }
  };
  if (!dates.length) return empty;
  const wanted = /^\d{4}-\d{2}-\d{2}$/.test(String(requestedDate || '')) ? String(requestedDate) : '';
  const selected = dates.find((d) => d.date === wanted)?.date || dates[0].date;
  const latestDate = dates[0].date;
  const runRow = db.prepare('SELECT * FROM github_runs WHERE date = ?').get(selected);
  if (!runRow) return empty;
  const rows = db.prepare('SELECT * FROM github_daily WHERE date = ? ORDER BY stars DESC, full_name ASC').all(selected);
  const aggRows = db
    .prepare('SELECT full_name, COUNT(*) AS days, MIN(date) AS first_date FROM github_daily WHERE date <= ? GROUP BY full_name')
    .all(selected);
  const earlier = new Set(db.prepare('SELECT DISTINCT full_name FROM github_daily WHERE date < ?').all(selected).map((r) => r.full_name));
  const aggMap = new Map(aggRows.map((r) => [r.full_name, r]));

  const items = rows.map((row) => {
    const payload = parseJson(row.payload, {});
    const boards = parseJson(row.boards, []);
    const agg = aggMap.get(row.full_name);
    const item = {
      ...payload,
      fullName: payload.fullName || row.full_name,
      boards,
      starsToday: Number(payload.starsToday) || Number(row.stars_today) || 0,
      starsWeek: Number(payload.starsWeek) || Number(row.stars_week) || 0,
      starsMonth: Number(payload.starsMonth) || Number(row.stars_month) || 0,
      stars: Number(payload.stars) || Number(row.stars) || 0,
      category: payload.category || 'other',
      isNewToday: !earlier.has(row.full_name),
      daysOnList: Number(agg?.days) || 1,
      firstSeen: agg?.first_date || selected
    };
    return item;
  });

  const languageCount = new Map();
  for (const it of items) {
    if (!it.language) continue;
    languageCount.set(it.language, (languageCount.get(it.language) || 0) + 1);
  }
  const languages = [...languageCount.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const categories = GITHUB_CATEGORIES.map((c) => ({
    key: c.key,
    name: c.name,
    emoji: c.emoji,
    count: items.filter((it) => it.category === c.key).length
  }));
  const topGainer =
    [...items]
      .sort((a, b) => (Number(b.starsToday) || 0) - (Number(a.starsToday) || 0) || (Number(b.starsWeek) || 0) - (Number(a.starsWeek) || 0))[0] || null;
  const todayGain = items.reduce((sum, it) => sum + (Number(it.starsToday) || 0), 0);
  const weekGain = items.reduce((sum, it) => sum + (Number(it.starsWeek) || 0), 0);
  const freshProjects = items.filter((it) => it.isNewProject || it.boards.includes('new')).length;
  const newToday = items.filter((it) => it.isNewToday).length;

  return {
    ...empty,
    date: selected,
    latestDate,
    isLatest: selected === latestDate,
    fetchedAt: runRow.fetched_at,
    run: {
      status: runRow.status,
      boards: parseJson(runRow.boards, []),
      message: runRow.message || ''
    },
    dates,
    items,
    categories,
    stats: {
      total: items.length,
      todayGain,
      weekGain,
      freshProjects,
      newToday,
      languages,
      topGainer: topGainer
        ? {
            fullName: topGainer.fullName,
            starsToday: Number(topGainer.starsToday) || 0,
            starsWeek: Number(topGainer.starsWeek) || 0
          }
        : null
    }
  };
}

function normalizeRemoteMeta(d, fullName) {
  const owner = d?.owner?.login || fullName.split('/')[0] || '';
  const name = d?.name || fullName.split('/')[1] || '';
  const lic = d?.license?.spdx_id && d.license.spdx_id !== 'NOASSERTION' ? d.license.spdx_id : d?.license?.name || '';
  return {
    fullName: d?.full_name || fullName,
    owner,
    name,
    url: d?.html_url || `https://github.com/${fullName}`,
    description: String(d?.description || ''),
    language: d?.language || '',
    avatar: d?.owner?.avatar_url || `https://github.com/${encodeURIComponent(owner)}.png?size=80`,
    stars: Number(d?.stargazers_count) || 0,
    forks: Number(d?.forks_count) || 0,
    openIssues: Number(d?.open_issues_count) || 0,
    subscribers: Number(d?.subscribers_count) || 0,
    license: lic,
    homepage: d?.homepage || '',
    topics: Array.isArray(d?.topics) ? d.topics.slice(0, 16) : [],
    defaultBranch: d?.default_branch || '',
    createdAt: d?.created_at || '',
    pushedAt: d?.pushed_at || '',
    archived: Boolean(d?.archived)
  };
}

function inlineMarkdown(escaped) {
  const codes = [];
  let s = String(escaped).replace(/`([^`\n]+)`/g, (_, code) => {
    codes.push(code);
    return `\u0000${codes.length - 1}\u0000`;
  });
  s = s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
    .replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[Number(i)] || ''}</code>`);
  return s;
}

function prepareMarkdownLines(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let inFence = false;
  for (const rawLine of lines) {
    const line = rawLine;
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      out.push(escHtml(line));
      continue;
    }
    if (inFence) {
      out.push(escHtml(line));
      continue;
    }
    let s = line
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^>]*)?\/?>/g, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
    out.push(escHtml(s));
  }
  return out;
}

export function renderReadmeMarkdown(raw) {
  const text = String(raw || '');
  const truncated = text.length > README_LIMIT;
  const lines = prepareMarkdownLines(text.slice(0, README_LIMIT));
  const out = [];
  let para = [];
  let list = null;
  const flushPara = () => {
    if (!para.length) return;
    out.push(`<p>${inlineMarkdown(para.join(' '))}</p>`);
    para = [];
  };
  const flushList = () => {
    if (!list) return;
    out.push(`<${list.type}>${list.items.map((x) => `<li>${inlineMarkdown(x)}</li>`).join('')}</${list.type}>`);
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      flushPara();
      flushList();
      const code = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        code.push(lines[i]);
        i++;
      }
      out.push(`<pre><code>${code.join('\n')}</code></pre>`);
      continue;
    }
    if (!trimmed) {
      flushPara();
      flushList();
      continue;
    }
    const h = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (h) {
      flushPara();
      flushList();
      const tag = h[1].length <= 2 ? 'h3' : 'h4';
      out.push(`<${tag}>${inlineMarkdown(h[2])}</${tag}>`);
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushPara();
      flushList();
      out.push('<hr>');
      continue;
    }
    if (/^&gt;/.test(trimmed)) {
      flushPara();
      flushList();
      const quote = [];
      while (i < lines.length && /^&gt;/.test(lines[i].trim())) {
        quote.push(lines[i].trim().replace(/^&gt;\s?/, ''));
        i++;
      }
      i--;
      out.push(`<blockquote>${inlineMarkdown(quote.join(' '))}</blockquote>`);
      continue;
    }
    const li = trimmed.match(/^[-*+]\s+(.+)$/);
    if (li) {
      flushPara();
      if (!list || list.type !== 'ul') {
        flushList();
        list = { type: 'ul', items: [] };
      }
      list.items.push(li[1]);
      continue;
    }
    const oli = trimmed.match(/^\d+\.\s+(.+)$/);
    if (oli) {
      flushPara();
      if (!list || list.type !== 'ol') {
        flushList();
        list = { type: 'ol', items: [] };
      }
      list.items.push(oli[1]);
      continue;
    }
    flushList();
    para.push(trimmed);
  }
  flushPara();
  flushList();
  return { html: out.join('\n'), truncated };
}

function readDetailCache(fullName) {
  const row = db.prepare('SELECT * FROM github_detail_cache WHERE full_name = ?').get(fullName);
  if (!row) return null;
  const payload = parseJson(row.payload, null);
  if (!payload) return null;
  return { payload, fetchedAt: row.fetched_at };
}

function writeDetailCache(fullName, payload) {
  const at = payload.fetchedAt || nowISO();
  db.prepare(
    `INSERT INTO github_detail_cache (full_name, payload, fetched_at) VALUES (?, ?, ?)
     ON CONFLICT(full_name) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at`
  ).run(fullName, JSON.stringify(payload), at);
}

async function fetchReadmeText(fullName, rawHeaders) {
  let apiError = null;
  try {
    const text = await fetchText(`${apiBase()}/repos/${fullName}/readme`, { headers: rawHeaders, timeoutMs: 12000 });
    if (text.trim()) return { text, via: 'api' };
  } catch (e) {
    apiError = e;
  }
  const rawBase = (process.env.NEST_GITHUB_RAW_BASE || 'https://raw.githubusercontent.com').replace(/\/+$/, '');
  for (const file of ['README.md', 'readme.md', 'Readme.md', 'README.rst']) {
    try {
      const text = await fetchText(`${rawBase}/${fullName}/HEAD/${file}`, { timeoutMs: 10000 });
      if (text.trim()) return { text, via: 'raw' };
    } catch {}
  }
  if (apiError) throw apiError;
  return { text: '', via: 'raw' };
}

export async function getRepoDetail(fullNameRaw, { refresh = false } = {}) {
  const fullName = String(fullNameRaw || '').trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(fullName)) {
    const err = new Error('仓库名格式不对，要 owner/repo');
    err.status = 400;
    throw err;
  }
  const storedRow = db.prepare('SELECT * FROM github_repos WHERE full_name = ?').get(fullName);
  const stored = storedRow ? parseJson(storedRow.payload, {}) : null;
  const history = db
    .prepare(
      `SELECT date, stars, stars_today, stars_week, stars_month
       FROM (SELECT date, stars, stars_today, stars_week, stars_month FROM github_history WHERE full_name = ? ORDER BY date DESC LIMIT 30)
       ORDER BY date ASC`
    )
    .all(fullName)
    .map((r) => ({
      date: r.date,
      stars: Number(r.stars) || 0,
      starsToday: Number(r.stars_today) || 0,
      starsWeek: Number(r.stars_week) || 0,
      starsMonth: Number(r.stars_month) || 0
    }));
  const cached = readDetailCache(fullName);
  const cacheFresh =
    cached && !refresh && Number.isFinite(Date.parse(cached.fetchedAt)) && Date.now() - Date.parse(cached.fetchedAt) < DETAIL_TTL_MS;

  let payload = cacheFresh ? cached.payload : null;
  let readmeError = '';
  let metaError = '';
  if (!payload) {
    const headers = { Accept: 'application/vnd.github+json' };
    const rawHeaders = { Accept: 'application/vnd.github.raw+json' };
    const token = githubToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
      rawHeaders.Authorization = `Bearer ${token}`;
    }
    const [metaRes, readmeRes] = await Promise.allSettled([
      fetchText(`${apiBase()}/repos/${fullName}`, { headers }).then((t) => JSON.parse(t)),
      fetchReadmeText(fullName, rawHeaders)
    ]);
    let meta = null;
    if (metaRes.status === 'fulfilled') {
      try {
        meta = normalizeRemoteMeta(metaRes.value, fullName);
      } catch {
        metaError = '仓库详情解析失败';
      }
    } else {
      metaError = metaRes.reason?.message || '仓库详情暂时拉不到';
    }
    let readmeHtml = '';
    let readmeTruncated = false;
    if (readmeRes.status === 'fulfilled' && readmeRes.value?.text) {
      const rendered = renderReadmeMarkdown(readmeRes.value.text);
      readmeHtml = rendered.html;
      readmeTruncated = rendered.truncated;
    } else if (readmeRes.status === 'rejected') {
      const msg = readmeRes.reason?.message || 'README 暂时拉不到';
      readmeError = /404/.test(msg) ? '' : msg;
    }
    if (!meta && !readmeHtml && cached?.payload) {
      payload = { ...cached.payload, readmeError: readmeError || cached.payload.readmeError || '' };
    } else {
      payload = {
        meta,
        readmeHtml,
        readmeTruncated,
        readmeError,
        fetchedAt: nowISO()
      };
      if (meta || readmeHtml) writeDetailCache(fullName, payload);
    }
    if (!meta && metaError && !payload.meta) {
      payload.metaError = metaError;
    }
  }

  const meta = payload?.meta || {};
  if (!stored && !meta.fullName) {
    const err = new Error(metaError || '这个仓库还没收录，稍后再试');
    err.status = metaError ? 502 : 404;
    throw err;
  }
  const boardsRow = db
    .prepare('SELECT boards FROM github_daily WHERE full_name = ? ORDER BY date DESC LIMIT 1')
    .get(fullName);
  const boards = boardsRow ? parseJson(boardsRow.boards, []) : [];
  const base = stored || {};
  const repo = {
    fullName: base.fullName || meta.fullName || fullName,
    owner: base.owner || meta.owner || fullName.split('/')[0],
    name: base.name || meta.name || fullName.split('/')[1],
    url: base.url || meta.url || `https://github.com/${fullName}`,
    description: meta.description || base.description || '',
    language: meta.language || base.language || '',
    languageColor: base.languageColor || '',
    avatar: meta.avatar || base.avatar || `https://github.com/${encodeURIComponent(fullName.split('/')[0])}.png?size=80`,
    stars: Math.max(Number(base.stars) || 0, Number(meta.stars) || 0),
    forks: Math.max(Number(base.forks) || 0, Number(meta.forks) || 0),
    starsToday: Number(base.starsToday) || 0,
    starsWeek: Number(base.starsWeek) || 0,
    starsMonth: Number(base.starsMonth) || 0,
    category: base.category || classifyRepo(base),
    topics: [...new Set([...(base.topics || []), ...(meta.topics || [])])].slice(0, 16),
    license: meta.license || base.license || '',
    homepage: meta.homepage || base.homepage || '',
    openIssues: Number(meta.openIssues ?? base.openIssues) || 0,
    createdAt: base.createdAt || meta.createdAt || '',
    pushedAt: meta.pushedAt || base.pushedAt || '',
    defaultBranch: meta.defaultBranch || base.defaultBranch || '',
    archived: Boolean(meta.archived),
    boards,
    isNewProject: Boolean(base.isNewProject || boards.includes('new'))
  };
  const cat = CATEGORY_MAP[repo.category] || CATEGORY_MAP.other;
  return {
    repo: {
      ...repo,
      categoryName: cat.name,
      categoryEmoji: cat.emoji
    },
    history,
    meta: payload?.meta || null,
    readmeHtml: payload?.readmeHtml || '',
    readmeTruncated: Boolean(payload?.readmeTruncated),
    readmeError: payload?.readmeError || '',
    metaError: payload?.metaError || metaError || '',
    fetchedAt: payload?.fetchedAt || null,
    cached: Boolean(cacheFresh)
  };
}

let schedulerStarted = false;
let schedulerTimer = null;

async function schedulerTick() {
  if (refreshing) return;
  const date = chinaDate();
  const run = db.prepare('SELECT * FROM github_runs WHERE date = ?').get(date);
  if (run?.status === 'ok') return;
  const hasAny = Number(db.prepare("SELECT COUNT(*) AS n FROM github_runs WHERE status = 'ok'").get()?.n) > 0;
  if (hasAny && chinaHour() < 7) return;
  if (run?.status === 'error') {
    const age = Date.now() - new Date(run.fetched_at).getTime();
    if (Number.isFinite(age) && age < 30 * 60_000) return;
  }
  try {
    await refreshGithubTrending();
    console.log(`[github-radar] 已采集 ${date} 的 GitHub 榜单`);
  } catch (e) {
    console.warn('[github-radar] 每日采集失败:', e.message);
  }
}

export function startScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;
  if (process.env.NEST_NO_AUTO_FETCH === '1') return;
  const kick = () => schedulerTick().catch(() => {});
  const first = setTimeout(kick, 1500);
  first.unref?.();
  schedulerTimer = setInterval(kick, 10 * 60_000);
  schedulerTimer.unref?.();
}

export { BOARDS as GITHUB_BOARDS };