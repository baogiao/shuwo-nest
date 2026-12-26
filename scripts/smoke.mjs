#!/usr/bin/env node
// 鼠窝 Nest 冒烟测试：起一个临时数据目录的服务，把核心链路走一遍（不依赖 Matrix / 外网）
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import WebSocket from 'ws';
import { decodeImageBytes } from '../server/media.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.SMOKE_PORT || 8791);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nest-smoke-'));

// 64x64 绿色 PNG，用于验证表情导入
const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAFklEQVR4nO3BAQEAAACCIP+vbkhAAQAAAAB4nGNgYGBkAAAAZgABl6X0HQAAAABJRU5ErkJggg==';

let pass = 0;
function ok(cond, name, extra = '') {
  if (!cond) {
    console.error(`✗ ${name} ${extra}`);
    process.exitCode = 1;
    throw new Error(`FAIL: ${name}`);
  }
  pass++;
  console.log(`✓ ${name}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function req(method, p, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + '/api' + p, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
}

const MOCK_PUSH_PORT = PORT + 1;
const pushes = [];
const pushMock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    pushes.push({
      url: req.url,
      auth: req.headers.authorization || '',
      type: req.headers['content-type'] || '',
      form: Object.fromEntries(new URLSearchParams(body))
    });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ result: 'ok', code: 0, data: { id: 'mock-msg-1' } }));
  });
});
await new Promise((resolve) => pushMock.listen(MOCK_PUSH_PORT, '127.0.0.1', resolve));

const MOCK_WEBPUSH_PORT = PORT + 2;
const webhooks = [];
const webPushMock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    let json = null;
    try { json = JSON.parse(body); } catch {}
    webhooks.push({ url: req.url, type: req.headers['content-type'] || '', json, raw: body });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url.startsWith('/feishu')) res.end(JSON.stringify({ code: 0, msg: 'success' }));
    else if (req.url.startsWith('/wxpusher')) res.end(JSON.stringify({ code: 1000, msg: '处理成功', data: [{ topicId: 123, code: 1000, status: '创建发送任务成功' }] }));
    else if (req.url.startsWith('/pushplus')) {
      if (json?.topic === 'shuwo-fail') res.end(JSON.stringify({ code: 905, msg: '用户未实名认证' }));
      else res.end(JSON.stringify({ code: 200, msg: '请求成功', data: 'mock-flow-1' }));
    }
    else if (req.url.startsWith('/fail')) res.end(JSON.stringify({ errcode: 93000, errmsg: 'invalid webhook' }));
    else res.end(JSON.stringify({ errcode: 0, errmsg: 'ok' }));
  });
});
await new Promise((resolve) => webPushMock.listen(MOCK_WEBPUSH_PORT, '127.0.0.1', resolve));

// GitHub 开源雷达 mock：Trending HTML + Search API + 仓库详情 / README
const MOCK_GITHUB_PORT = PORT + 3;
const ghArticle = ({ full, desc, lang, color, stars, forks, period }) => {
  const [owner, name] = full.split('/');
  return `<article class="Box-row">
    <h2 class="h3 lh-condensed"><a href="/${owner}/${name}" class="Link">${owner} / ${name}</a></h2>
    <p class="col-9 color-fg-muted my-1 tmp-pr-4">${desc}</p>
    <div class="f6 color-fg-muted mt-2">
      <span><span class="repo-language-color" style="background-color: ${color}"></span><span itemprop="programmingLanguage">${lang}</span></span>
      <a href="/${owner}/${name}/stargazers" class="Link"><svg></svg> ${stars}</a>
      <a href="/${owner}/${name}/forks" class="Link"><svg></svg> ${forks}</a>
      <span><svg></svg> ${period}</span>
    </div>
  </article>`;
};
const ghAiDesc = 'AI agent framework &amp; tools';
const ghDailyHtml = [
  ghArticle({ full: 'acme/ai-agent', desc: ghAiDesc, lang: 'Python', color: '#3572A5', stars: '18,293', forks: '2,583', period: '950 stars today' }),
  ghArticle({ full: 'acme/tiny-tool', desc: 'Self-hosted notes and knowledge base', lang: 'TypeScript', color: '#3178c6', stars: '7,400', forks: '320', period: '420 stars today' })
].join('\n');
const ghWeeklyHtml = [
  ghArticle({ full: 'acme/ai-agent', desc: ghAiDesc, lang: 'Python', color: '#3572A5', stars: '18,293', forks: '2,583', period: '3,500 stars this week' }),
  ghArticle({ full: 'acme/weekly-hit', desc: 'Open source developer CLI toolkit', lang: 'Go', color: '#00ADD8', stars: '9,000', forks: '400', period: '2,100 stars this week' })
].join('\n');
const ghMonthlyHtml = ghArticle({ full: 'acme/month-king', desc: 'Fast local search engine', lang: 'Rust', color: '#dea584', stars: '21,000', forks: '800', period: '12,000 stars this month' });
const ghPythonHtml = ghArticle({ full: 'acme/lab-chem', desc: 'Chemistry lab data analysis toolkit', lang: 'Python', color: '#3572A5', stars: '1,500', forks: '100', period: '88 stars today' });
const githubMock = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const send = (status, type, body) => {
    res.writeHead(status, { 'Content-Type': type });
    res.end(body);
  };
  if (u.pathname === '/trending') {
    const since = u.searchParams.get('since') || 'daily';
    return send(200, 'text/html', since === 'weekly' ? ghWeeklyHtml : since === 'monthly' ? ghMonthlyHtml : ghDailyHtml);
  }
  if (u.pathname.startsWith('/trending/')) {
    const lang = decodeURIComponent(u.pathname.slice('/trending/'.length));
    if (lang === 'python') return send(200, 'text/html', ghPythonHtml);
    const safe = lang.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    return send(200, 'text/html', ghArticle({
      full: `mocklang/${safe}-one`,
      desc: 'Open source developer CLI toolkit',
      lang: lang === 'jupyter-notebook' ? 'Jupyter Notebook' : lang === 'cpp' ? 'C++' : lang.replace(/\b\w/g, (c) => c.toUpperCase()),
      color: '#888888',
      stars: '500',
      forks: '30',
      period: '20 stars today'
    }));
  }
  if (u.pathname === '/api/search/repositories') {
    return send(200, 'application/json', JSON.stringify({
      items: [{
        full_name: 'nova/new-agent',
        html_url: 'https://github.com/nova/new-agent',
        description: 'New LLM agent runtime',
        language: 'TypeScript',
        stargazers_count: 1200,
        forks_count: 80,
        open_issues_count: 5,
        topics: ['llm', 'agent'],
        license: { spdx_id: 'MIT' },
        owner: { login: 'nova', avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' },
        created_at: '2026-12-10T00:00:00Z',
        pushed_at: '2026-12-25T00:00:00Z',
        default_branch: 'main'
      }]
    }));
  }
  if (u.pathname === '/api/repos/acme/ai-agent') {
    return send(200, 'application/json', JSON.stringify({
      full_name: 'acme/ai-agent',
      name: 'ai-agent',
      owner: { login: 'acme', avatar_url: 'https://avatars.githubusercontent.com/u/2?v=4' },
      html_url: 'https://github.com/acme/ai-agent',
      description: 'AI agent framework & tools',
      language: 'Python',
      stargazers_count: 18300,
      forks_count: 2590,
      open_issues_count: 42,
      subscribers_count: 120,
      license: { spdx_id: 'MIT' },
      homepage: 'https://example.com',
      topics: ['ai', 'agent', 'llm'],
      default_branch: 'main',
      created_at: '2025-01-01T00:00:00Z',
      pushed_at: '2026-12-25T00:00:00Z',
      archived: false
    }));
  }
  if (u.pathname === '/api/repos/acme/ai-agent/readme') {
    return send(200, 'text/plain; charset=utf-8', '# AI Agent\n\nHello **world** <b>safe</b>\n\n- local\n- fast\n');
  }
  return send(404, 'application/json', JSON.stringify({ message: 'Not Found' }));
});
await new Promise((resolve) => githubMock.listen(MOCK_GITHUB_PORT, '127.0.0.1', resolve));

// 片库 mock：按暮色 1.0.6 yhub 协议校验请求头 / 加解密并返回频道与视频
const MOCK_MEDIA_PORT = PORT + 4;
const MEDIA_KEY = Buffer.from('Vq234zBeSdGgYXzVTEfnnjjdmaTkk7A4', 'utf8');
const MEDIA_IV_HEAD = '-p9B[~PnPs';
const MEDIA_SUFFIX = 'JGDZMX';
const mediaMockVideos = [
  {
    id: 101, title: '测试片 A', thumb: 'https://example.com/1.jpg', preview: '', duration: 120,
    play: 100, like: 2, cat_id: 1, cat_info: { cat_name: '电影' }, tags: [{ name: '测试' }],
    description: '测试简介', video_url: 'https://example.com/a.m3u8', mp4_url: ''
  },
  {
    id: 102, title: '测试片 B', thumb: 'https://example.com/2.jpg', preview: '', duration: 240,
    play: 50, like: 1, cat_id: 1, cat_info: { cat_name: '电影' }, tags: [], description: '',
    video_url: 'https://example.com/b.m3u8', mp4_url: ''
  }
];
function mediaDecryptBody(raw) {
  const outer = JSON.parse(raw);
  const decipher = crypto.createDecipheriv('aes-256-cbc', MEDIA_KEY, Buffer.from(MEDIA_IV_HEAD + MEDIA_SUFFIX, 'utf8'));
  const plain = Buffer.concat([decipher.update(Buffer.from(outer['post-data'], 'base64')), decipher.final()]).toString('utf8');
  return JSON.parse(plain);
}
function mediaEncryptedResponse(data) {
  const cipher = crypto.createCipheriv('aes-256-cbc', MEDIA_KEY, Buffer.from(MEDIA_IV_HEAD + MEDIA_SUFFIX, 'utf8'));
  const b64 = Buffer.concat([cipher.update(JSON.stringify({ code: 0, msg: 'ok', data }), 'utf8'), cipher.final()]).toString('base64');
  return JSON.stringify({ data: b64, suffix: MEDIA_SUFFIX });
}
const mediaHits = { listcache: 0, list1: 0 };
const mediaMock = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(body);
    };
    if (u.pathname === '/box/api/splash') {
      if (!req.headers.time || !req.headers.uuid) return send(400, JSON.stringify({ error: 'bad splash sign' }));
      const body = {
        code: 200,
        msg: '操作成功',
        data: { host: [
          { id: 49, name: 'mdtv', host: `http://127.0.0.1:${MOCK_MEDIA_PORT}/` },
          { id: 51, name: 'yhub', host: `http://127.0.0.1:${MOCK_MEDIA_PORT}/` }
        ] }
      };
      const iv = Buffer.from('62233532ac9029c6', 'utf8');
      const cipher = crypto.createCipheriv('aes-128-cbc', Buffer.from('8992d27bceae2962', 'utf8'), iv);
      const enc = Buffer.concat([cipher.update(zlib.gzipSync(Buffer.from(JSON.stringify(body), 'utf8'))), cipher.final()]).toString('base64');
      return send(200, JSON.stringify(enc));
    }
    if (req.headers.suffix !== MEDIA_SUFFIX) return send(403, JSON.stringify({ error: 'bad suffix' }));
    let payload;
    try {
      payload = mediaDecryptBody(raw);
    } catch {
      return send(400, JSON.stringify({ error: 'bad body' }));
    }
    if (!payload.timestamp || !payload.encode_sign) return send(400, JSON.stringify({ error: 'missing sign' }));
    if (u.pathname === '/video/channel') {
      return send(200, mediaEncryptedResponse([{
        id: 1, name: '测试电影', desc: '片库 mock 频道', image: 'https://example.com/ch.jpg', total: 2, url: '', updated_at: '2026-12-26'
      }]));
    }
    if (u.pathname === '/video/listcache') {
      mediaHits.listcache += 1;
      if (Number(payload.type) !== 4 || Number(payload.channel) !== 1) return send(400, JSON.stringify({ error: 'bad listcache params' }));
      return send(200, mediaEncryptedResponse({
        total: 2, per_page: Number(payload.list_row) || 2, current_page: Number(payload.page) || 1, last_page: 1, data: mediaMockVideos
      }));
    }
    if (u.pathname === '/video/list1') {
      mediaHits.list1 += 1;
      return send(200, mediaEncryptedResponse({
        total: 2, per_page: Number(payload.list_row) || 2, current_page: Number(payload.page) || 1, last_page: 1, data: mediaMockVideos
      }));
    }
    if (u.pathname === '/video/list') {
      const matched = payload.keyword === '测试' ? [mediaMockVideos[0]] : [];
      return send(200, mediaEncryptedResponse({
        total: matched.length, per_page: Number(payload.list_row) || 2, current_page: Number(payload.page) || 1, last_page: 1, data: matched
      }));
    }
    return send(404, JSON.stringify({ error: 'not found' }));
  });
});
await new Promise((resolve) => mediaMock.listen(MOCK_MEDIA_PORT, '127.0.0.1', resolve));

// 黑料网 mock：网页频道 / archives 详情 / 明文搜索接口
const MOCK_HLW_PORT = PORT + 5;
const hlwMock = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const send = (status, type, body) => {
      res.writeHead(status, { 'Content-Type': type });
      res.end(body);
    };
    if (u.pathname === '/fczq/' || u.pathname === '/fczq/page/2/') {
      const page = u.pathname.includes('/page/2/') ? 2 : 1;
      const firstId = page === 1 ? 132384 : 132261;
      const secondId = page === 1 ? 132259 : 132232;
      const html = `<!doctype html><html><body>
        <div class="video-item"><a href="/archives/${firstId}/"><img z-image-loader-url="https://pic.biacea.cn/upload_01/test.png"><h3 class="title">测试黑料 ${firstId}</h3></a></div>
        <div class="video-item"><a href="/archives/${secondId}/"><img z-image-loader-url="https://pic.biacea.cn/upload_01/test2.png"><h3 class="title">测试黑料副条</h3></a></div>
        <script>window.v3HomePage = { currentPage: ${page}, totalPage: 512, slug: "fczq" }</script>
      </body></html>`;
      return send(200, 'text/html; charset=utf-8', html);
    }
    if (u.pathname === '/archives/132384/' || u.pathname === '/archives/132261/') {
      const cfg = {
        video: {
          url: 'https://op.orwebn.cn/demo.m3u8?auth_key=mock',
          pic: 'https://pic.biacea.cn/upload_01/test.jpg',
          urls: [{ url: 'https://op.orwebn.cn/demo.m3u8?auth_key=mock' }]
        }
      };
      const html = `<!doctype html><html><head><meta name="description" content="测试黑料简介"><title>测试黑料标题-黑料网</title></head><body>
        <h1 class="detail-title">测试黑料标题</h1><time datetime="2026-12-26">2026-12-26</time>
        <div class="dplayer" data-video_tag_name="快手,吃瓜" data-video_type_name="反差专区" data-video_duration="88" config='${JSON.stringify(cfg)}'></div>
      </body></html>`;
      return send(200, 'text/html; charset=utf-8', html);
    }
    if (u.pathname === '/archives/132999/') return send(200, 'text/html; charset=utf-8', '<html><body>no video</body></html>');
    if (u.pathname === '/index/search_article' && req.method === 'POST') {
      const form = new URLSearchParams(raw);
      if (form.get('word') !== '测试黑料') {
        return send(200, 'application/json', JSON.stringify({ code: 0, data: { list: [], cur_page: 1, total_page: 1, limit: 10, count: 0 } }));
      }
      return send(200, 'application/json', JSON.stringify({
        code: 0,
        data: {
          list: [
            { id: 132999, title: '无视频条目', thumb: 'https://pic.biacea.cn/upload_01/s.png', is_ad: 0, seo_keywords: '测试,黑料', created_at: '2026-12-26 10:00:00', seo_description: '简介' },
            { id: 132384, title: '测试黑料标题', thumb: 'https://pic.biacea.cn/upload_01/test.jpg', is_ad: 0, seo_keywords: '快手,吃瓜', created_at: '2026-12-26 12:00:00', seo_description: '简介' },
            { id: 0, title: '广告位', is_ad: 1 }
          ],
          cur_page: 1, total_page: 1, limit: 10, count: 2
        }
      }));
    }
    return send(404, 'application/json', JSON.stringify({ error: 'not found' }));
  });
});
await new Promise((resolve) => hlwMock.listen(MOCK_HLW_PORT, '127.0.0.1', resolve));

const server = spawn(process.execPath, ['server/index.js'], {
  cwd: ROOT,
  env: {
    ...process.env,
    PORT: String(PORT),
    NEST_DATA_DIR: DATA_DIR,
    NEST_NO_AUTO_FETCH: '1',
    NEST_MIPUSH_API_URL: `http://127.0.0.1:${MOCK_PUSH_PORT}/v3/message/alias`,
    NEST_WXPUSHER_API_URL: `http://127.0.0.1:${MOCK_WEBPUSH_PORT}/wxpusher`,
    NEST_PUSHPLUS_API_URL: `http://127.0.0.1:${MOCK_WEBPUSH_PORT}/pushplus`,
    NEST_GITHUB_TRENDING_BASE: `http://127.0.0.1:${MOCK_GITHUB_PORT}`,
    NEST_GITHUB_API_BASE: `http://127.0.0.1:${MOCK_GITHUB_PORT}/api`,
    NEST_GITHUB_TIMEOUT_MS: '5000',
    NEST_MEDIA_SOURCE: 'mdtv',
    NEST_MEDIA_SPLASH_HOST: `http://127.0.0.1:${MOCK_MEDIA_PORT}/`,
    NEST_MEDIA_HLW_HOST: `http://127.0.0.1:${MOCK_HLW_PORT}`,
    NEST_MEDIA_HLW_TIMEOUT_MS: '5000'
  },
  stdio: ['ignore', 'pipe', 'pipe']
});
let logs = '';
server.stdout.on('data', (d) => (logs += d));
server.stderr.on('data', (d) => (logs += d));

try {
  let ready = false;
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) { ready = true; break; }
    } catch {}
    await sleep(300);
  }
  ok(ready, '服务启动 + 自动种子');
  const health = await (await fetch(BASE + '/api/health')).json();
  ok(health.ok === true && health.name === 'nest', 'health 接口');

  const noauth = await req('GET', '/rooms');
  ok(noauth.status === 401, '未登录访问 /rooms 被拒');

  const bad = await req('POST', '/auth/invite', { body: { code: 'nope' } });
  ok(bad.status === 400, '错误邀请码被拒');
  const login = await req('POST', '/auth/invite', { body: { code: 'gby' } });
  ok(login.status === 200 && login.data.token && login.data.user.role === 'admin', '管理员邀请码进入');
  const token = login.data.token;

  const login2 = await req('POST', '/auth/invite', { body: { code: 'pxj' } });
  ok(login2.status === 200 && login2.data.user.role === 'member', '普通成员邀请码进入');
  const token2 = login2.data.token;

  const rooms = await req('GET', '/rooms', { token });
  const group = rooms.data.rooms.find((r) => r.type === 'group');
  ok(group && group.id === 1 && group.memberCount === 3, '群聊存在且 3 个成员');
  const hist = await req('GET', `/rooms/${group.id}/messages`, { token });
  ok(hist.data.messages.length >= 7, '种子消息已写入');
  ok(hist.data.messages.some((m) => m.type === 'video' && m.content.bvid), '种子视频卡片存在');

  const sent = await req('POST', `/rooms/${group.id}/messages`, { token, body: { type: 'text', text: '冒烟测试：大家好 🐭' } });
  ok(sent.status === 200 && sent.data.message.type === 'text', '发送文本消息');
  const empty = await req('POST', `/rooms/${group.id}/messages`, { token, body: { type: 'text', text: '   ' } });
  ok(empty.status === 400, '空消息被拒');

  // 表情包导入 / 去重 / 发送 / 删除
  const st1 = await req('POST', '/stickers', { token, body: { image: `data:image/png;base64,${TINY_PNG}`, name: 'smoke.png' } });
  ok(st1.status === 200 && st1.data.sticker?.id, '导入表情包');
  const stDup = await req('POST', '/stickers', { token, body: { image: `data:image/png;base64,${TINY_PNG}`, name: 'again.png' } });
  ok(stDup.status === 200 && stDup.data.duplicate === true, '重复表情自动去重');
  const stickerMsg = await req('POST', `/rooms/${group.id}/messages`, { token, body: { type: 'sticker', stickerId: st1.data.sticker.id } });
  ok(stickerMsg.status === 200 && stickerMsg.data.message.type === 'sticker', '发送表情消息');
  const stickers = await req('GET', '/stickers', { token });
  ok(stickers.data.stickers.length === 1, '表情库列表');
  const delSticker = await req('DELETE', `/stickers/${st1.data.sticker.id}`, { token });
  ok(delSticker.status === 200, '删除表情');

  // WebSocket：另一个哥们发消息，我能实时收到
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${token}`);
  const hello = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('ws hello timeout')), 5000);
    ws.on('message', (raw) => {
      const ev = JSON.parse(String(raw));
      if (ev.type === 'hello') { clearTimeout(t); resolve(ev); }
    });
    ws.on('error', reject);
  });
  ok(!!hello, 'WebSocket 鉴权连接成功');

  const incoming = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('ws message timeout')), 5000);
    const onMsg = (raw) => {
      const ev = JSON.parse(String(raw));
      if (ev.type === 'message' && ev.message.content.text === '来自 pxj 的实时消息') {
        clearTimeout(t); ws.off('message', onMsg); resolve(ev);
      }
    };
    ws.on('message', onMsg);
  });
  await req('POST', `/rooms/${group.id}/messages`, { token: token2, body: { type: 'text', text: '来自 pxj 的实时消息' } });
  const ev = await incoming;
  ok(ev.roomId === group.id && ev.message.user.nickname === 'pxj', 'WebSocket 实时收到新消息');
  ws.close();

  // 私聊已关闭；成员列表与已读接口正常
  const dm = await req('POST', '/dm/2', { token });
  ok(dm.status === 410, '私聊接口已关闭');
  const roomDetail = await req('GET', `/rooms/${group.id}`, { token });
  ok(roomDetail.status === 200 && roomDetail.data.room.members.length === 3, '群成员列表');
  const readRes = await req('POST', `/rooms/${group.id}/read`, { token: token2, body: { lastId: 999999 } });
  ok(readRes.status === 200, '标记已读');

  // 进展 / 速递 / 个人设置
  const fields = await req('GET', '/fields', { token });
  ok(fields.data.fields.length >= 10, '领域列表');
  const digest = await req('GET', '/digest', { token });
  ok(digest.data.digest && digest.data.digest.sections?.paper, '今日速递接口结构');
  const patch = await req('PATCH', '/me', { token, body: { fields: ['ai', 'battery', 'quantum'], keywords: 'NAS, 锌碘', notify_time: '07:30' } });
  ok(patch.data.user.fields.includes('quantum') && patch.data.user.notify_time === '07:30', '修改领域 / 关键词 / 推送时间');
  const badTime = await req('PATCH', '/me', { token, body: { notify_time: '99:99' } });
  ok(badTime.status === 400, '非法推送时间被拒');

  // 自定义信息源
  const src = await req('POST', '/sources', { token, body: { name: '测试公众号', url: 'https://example.com/feed.xml', kind: 'wechat', fields: ['ai'] } });
  ok(src.status === 200 && src.data.sources.some((s) => s.name === '测试公众号' && s.custom), '添加自定义 RSS 源');
  const dup = await req('POST', '/sources', { token, body: { name: '重复', url: 'https://example.com/feed.xml' } });
  ok(dup.status === 409, '重复源被拒');
  const del = await req('DELETE', `/sources/${src.data.sources.find((s) => s.custom).id}`, { token });
  ok(del.status === 200 && !del.data.sources.some((s) => s.name === '测试公众号'), '删除自定义源');

  // 云端更新状态（默认未登录 Matrix）
  const upd = await req('GET', '/update/status', { token });
  ok(upd.status === 200 && upd.data.matrixLoggedIn === false && /^@.+:exarius\.org$/.test(upd.data.botUserId || ''), '云端更新状态接口');
  const updDenied = await req('POST', '/update/invite-bot', { token: token2 });
  ok(updDenied.status === 403, '普通成员不能拉更新助手');

  // 小黑盒热榜详情参数校验（不依赖外网）
  const badGame = await req('GET', '/game/detail/abc', { token });
  ok(badGame.status === 400, '热榜详情非法 ID 被拒');

  // 功能意见：提交、校验、大家互相可见、数量
  const fbEmpty = await req('POST', '/feedback', { token, body: { text: '   ' } });
  ok(fbEmpty.status === 400, '空建议被拒');
  const fbLong = await req('POST', '/feedback', { token, body: { text: 'a'.repeat(501) } });
  ok(fbLong.status === 400, '超长建议被拒');
  const fb1 = await req('POST', '/feedback', { token, body: { text: '加一个电池循环数据处理工具' } });
  ok(fb1.status === 200 && fb1.data.count === 1 && fb1.data.item.user.username === 'gby', '提交第一条功能意见');
  const fb2 = await req('POST', '/feedback', { token: token2, body: { text: '群聊消息支持引用回复' } });
  ok(fb2.status === 200 && fb2.data.count === 2, '提交第二条功能意见');
  const fbList = await req('GET', '/feedback', { token: token2 });
  ok(fbList.status === 200 && fbList.data.count === 2 && fbList.data.items.length === 2 && fbList.data.items[0].text === '群聊消息支持引用回复', '功能意见大家互相可见且按最新排序');

  // 小米推送：配置校验、发送触发、模板参数、测试推送
  const pushInit = await req('GET', '/push/status', { token });
  ok(pushInit.status === 200 && pushInit.data.configured === false, '小米推送默认未配置');
  const pushBad1 = await req('POST', '/push/config', { token, body: { appId: 'test-id', appKey: 'test-key' } });
  ok(pushBad1.status === 400, '小米推送缺 Secret 被拒');
  const pushBad2 = await req('POST', '/push/config', { token, body: { appId: 'test-id', appKey: 'test-key', appSecret: 'test-secret', channelId: 'ch1' } });
  ok(pushBad2.status === 400, '小米推送只填 Channel 不配模板被拒');
  const pushBad3 = await req('POST', '/push/config', { token, body: { appId: 'test-id', appKey: 'test-key', appSecret: 'test-secret', channelId: 'ch1', templateId: 'tpl1', templateParam: 'not-json' } });
  ok(pushBad3.status === 400, '小米推送非法模板参数被拒');
  const pushSaved = await req('POST', '/push/config', { token, body: { appId: 'test-id', appKey: 'test-key', appSecret: 'test-secret' } });
  ok(pushSaved.status === 200 && pushSaved.data.configured === true && !('appSecret' in pushSaved.data), '保存小米推送配置且不回传 Secret');

  pushes.length = 0;
  const pushTest1 = await req('POST', '/push/test', { token });
  ok(pushTest1.status === 200 && pushTest1.data.ok === true, '发送默认通道测试推送');
  ok(pushes.length === 1 && pushes[0].auth === 'key=test-secret' && pushes[0].form.alias === 'gby'
    && pushes[0].form.title === '鼠窝 Nest 推送测试' && pushes[0].form['extra.notify_foreground'] === '1',
    '默认通道测试推送表单正确');

  pushes.length = 0;
  const pushMsg = await req('POST', `/rooms/${group.id}/messages`, { token: token2, body: { type: 'text', text: '小米推送冒烟消息' } });
  await sleep(350);
  ok(pushMsg.status === 200 && pushes.length === 1 && pushes[0].form.alias === 'gby,mxc'
    && pushes[0].form.title.includes('pxj') && pushes[0].form.description === '小米推送冒烟消息',
    '群聊发消息触发小米推送给其他成员');

  const pushTpl = await req('POST', '/push/config', { token, body: {
    appId: 'test-id', appKey: 'test-key', appSecret: 'test-secret',
    channelId: 'ch1', templateId: '1001', templateParam: '{"keywords1":"{sender}","keywords2":"{message}"}'
  } });
  ok(pushTpl.status === 200 && pushTpl.data.templateMode === true, '保存小米私信 Channel 与模板配置');
  pushes.length = 0;
  const pushTest2 = await req('POST', '/push/test', { token });
  await sleep(100);
  const tplForm = pushes[0]?.form || {};
  let tplParam = {};
  try { tplParam = JSON.parse(tplForm['extra.template_param'] || '{}'); } catch {}
  ok(pushTest2.status === 200 && tplForm['extra.channel_id'] === 'ch1' && tplForm['extra.template_id'] === '1001'
    && tplParam.keywords1 === '鼠窝 Nest' && tplParam.keywords2 === '推送测试成功',
    '模板模式携带 channel_id / template_id / 填充后的 template_param');

  const pushCleared = await req('DELETE', '/push/config', { token });
  ok(pushCleared.status === 200 && pushCleared.data.configured === false, '清除小米推送本机配置');

  // 外部离线推送：权限、配置校验、各家格式、群聊触发、与小米推送的兜底关系
  const wpInit = await req('GET', '/webpush/status', { token });
  ok(wpInit.status === 200 && wpInit.data.configured === false, '外部离线推送默认未配置');
  const wpDenied = await req('POST', '/webpush/config', { token: token2, body: { provider: 'feishu', url: `http://127.0.0.1:${MOCK_WEBPUSH_PORT}/feishu` } });
  ok(wpDenied.status === 403, '普通成员不能修改全员离线推送配置');
  const wpBadUrl = await req('POST', '/webpush/config', { token, body: { provider: 'feishu', url: 'ftp://bad' } });
  ok(wpBadUrl.status === 400, '外部推送非法地址被拒');
  const wpBadWx = await req('POST', '/webpush/config', { token, body: { provider: 'wxpusher', appToken: 'bad', topicIds: '123' } });
  ok(wpBadWx.status === 400, 'WxPusher 非法 appToken 被拒');
  const wpBadWxTopic = await req('POST', '/webpush/config', { token, body: { provider: 'wxpusher', appToken: 'AT_test_token', topicIds: 'abc' } });
  ok(wpBadWxTopic.status === 400, 'WxPusher 非法主题 ID 被拒');

  const wpFeishu = await req('POST', '/webpush/config', { token, body: { provider: 'feishu', url: `http://127.0.0.1:${MOCK_WEBPUSH_PORT}/feishu?hook=1`, when: 'fallback' } });
  ok(wpFeishu.status === 200 && wpFeishu.data.configured === true && wpFeishu.data.providerName === '飞书群机器人' && wpFeishu.data.sync?.skipped === true, '保存飞书离线推送配置（未登录 Matrix 时仅存本机）');

  webhooks.length = 0;
  const wpTest1 = await req('POST', '/webpush/test', { token });
  ok(wpTest1.status === 200 && wpTest1.data.ok === true && webhooks.length === 1, '发送飞书测试推送');
  ok(webhooks[0]?.json?.msg_type === 'text' && String(webhooks[0]?.json?.content?.text || '').includes('鼠窝 Nest 推送测试'), '飞书测试消息格式正确');

  webhooks.length = 0;
  const wpMsg = await req('POST', `/rooms/${group.id}/messages`, { token: token2, body: { type: 'text', text: '飞书离线推送测试消息' } });
  await sleep(350);
  ok(wpMsg.status === 200 && webhooks.length === 1 && String(webhooks[0]?.json?.content?.text || '').includes('pxj')
    && String(webhooks[0]?.json?.content?.text || '').includes('飞书离线推送测试消息'),
    '群聊发消息触发飞书离线推送');

  const wpWecom = await req('POST', '/webpush/config', { token, body: { provider: 'wecom', url: `http://127.0.0.1:${MOCK_WEBPUSH_PORT}/wecom` } });
  webhooks.length = 0;
  const wpTest2 = await req('POST', '/webpush/test', { token });
  ok(wpWecom.status === 200 && wpTest2.status === 200 && webhooks.length === 1
    && webhooks[0]?.json?.msgtype === 'text' && String(webhooks[0]?.json?.text?.content || '').includes('鼠窝 Nest'), '企业微信推送格式正确');

  const wpDing = await req('POST', '/webpush/config', { token, body: { provider: 'dingtalk', url: `http://127.0.0.1:${MOCK_WEBPUSH_PORT}/dingtalk` } });
  webhooks.length = 0;
  const wpTest3 = await req('POST', '/webpush/test', { token });
  ok(wpDing.status === 200 && wpTest3.status === 200 && webhooks.length === 1 && webhooks[0]?.json?.msgtype === 'text', '钉钉推送格式正确');

  const wpWx = await req('POST', '/webpush/config', { token, body: { provider: 'wxpusher', appToken: 'AT_test_token', topicIds: '123, 456' } });
  ok(wpWx.status === 200 && wpWx.data.configured === true && wpWx.data.hasToken === true
    && JSON.stringify(wpWx.data.topicIds) === '[123,456]' && !('appToken' in wpWx.data), '保存 WxPusher 配置且不回传 appToken');
  webhooks.length = 0;
  const wpTest4 = await req('POST', '/webpush/test', { token });
  const wxPayload = webhooks[0]?.json || {};
  ok(wpTest4.status === 200 && webhooks.length === 1 && wxPayload.appToken === 'AT_test_token'
    && JSON.stringify(wxPayload.topicIds) === '[123,456]' && wxPayload.contentType === 1,
    'WxPusher 推送载荷正确');
  ok(webhooks[0]?.url === '/wxpusher', 'WxPusher 走单独的消息接口');
  ok(String(wxPayload.summary || '').length <= 100 && String(wxPayload.content || '').includes('鼠窝 Nest'), 'WxPusher 摘要长度与正文正确');

  // PushPlus（微信通知）：配置校验、群组 topic、测试/群聊触发、未实名提示
  const wpBadPp1 = await req('POST', '/webpush/config', { token, body: { provider: 'pushplus', pushplusToken: 'bad', pushplusTopic: 'shuwo-group' } });
  ok(wpBadPp1.status === 400, 'PushPlus 非法 token 被拒');
  const wpBadPp2 = await req('POST', '/webpush/config', { token, body: { provider: 'pushplus', pushplusToken: 'pp_test_token_123', pushplusTopic: '' } });
  ok(wpBadPp2.status === 400, 'PushPlus 缺群组编码被拒');
  const wpPp = await req('POST', '/webpush/config', { token, body: { provider: 'pushplus', pushplusToken: 'pp_test_token_123', pushplusTopic: 'shuwo-group' } });
  ok(wpPp.status === 200 && wpPp.data.configured === true && /PushPlus/.test(wpPp.data.providerName || '')
    && wpPp.data.hasPushPlusToken === true && wpPp.data.pushplusTopic === 'shuwo-group' && !('pushplusToken' in wpPp.data),
    '保存 PushPlus 配置且不回传 token');
  webhooks.length = 0;
  const wpPpTest = await req('POST', '/webpush/test', { token });
  const ppPayload = webhooks[0]?.json || {};
  ok(wpPpTest.status === 200 && webhooks.length === 1 && webhooks[0]?.url === '/pushplus'
    && ppPayload.token === 'pp_test_token_123' && ppPayload.topic === 'shuwo-group'
    && ppPayload.template === 'txt' && ppPayload.title === '鼠窝 Nest 推送测试'
    && String(ppPayload.content || '').includes('gby'), 'PushPlus 测试推送载荷正确');
  webhooks.length = 0;
  const wpPpMsg = await req('POST', `/rooms/${group.id}/messages`, { token: token2, body: { type: 'text', text: 'PushPlus 微信推送测试' } });
  await sleep(350);
  ok(wpPpMsg.status === 200 && webhooks.length === 1 && webhooks[0]?.url === '/pushplus'
    && webhooks[0]?.json?.topic === 'shuwo-group'
    && String(webhooks[0]?.json?.content || '').includes('pxj')
    && String(webhooks[0]?.json?.content || '').includes('PushPlus 微信推送测试'),
    '群聊发消息触发 PushPlus 微信推送');
  await req('POST', '/webpush/config', { token, body: { provider: 'pushplus', pushplusToken: 'pp_test_token_123', pushplusTopic: 'shuwo-fail' } });
  const wpPpFail = await req('POST', '/webpush/test', { token });
  ok(wpPpFail.status === 502 && /PushPlus 推送失败/.test(wpPpFail.data.error || '') && /实名认证/.test(wpPpFail.data.error || ''), 'PushPlus 未实名错误提示明确');

  const wpFailCfg = await req('POST', '/webpush/config', { token, body: { provider: 'wecom', url: `http://127.0.0.1:${MOCK_WEBPUSH_PORT}/fail` } });
  const wpFailTest = await req('POST', '/webpush/test', { token });
  ok(wpFailCfg.status === 200 && wpFailTest.status === 502 && /推送失败/.test(wpFailTest.data.error || ''), '推送服务报错时返回明确错误');

  // 与小米推送的兜底/同时发送关系：fallback 时小米成功就不发 webhook；always 时两边都发
  await req('POST', '/push/config', { token, body: { appId: 'test-id', appKey: 'test-key', appSecret: 'test-secret' } });
  await req('POST', '/webpush/config', { token, body: { provider: 'feishu', url: `http://127.0.0.1:${MOCK_WEBPUSH_PORT}/feishu?hook=2`, when: 'fallback' } });
  pushes.length = 0; webhooks.length = 0;
  await req('POST', `/rooms/${group.id}/messages`, { token: token2, body: { type: 'text', text: '小米成功时不发 webhook' } });
  await sleep(350);
  ok(pushes.length === 1 && webhooks.length === 0, 'fallback 模式：小米推送成功时不重复发外部通知');
  await req('POST', '/webpush/config', { token, body: { provider: 'feishu', url: `http://127.0.0.1:${MOCK_WEBPUSH_PORT}/feishu?hook=2`, when: 'always' } });
  pushes.length = 0; webhooks.length = 0;
  await req('POST', `/rooms/${group.id}/messages`, { token: token2, body: { type: 'text', text: '两边同时发' } });
  await sleep(350);
  ok(pushes.length === 1 && webhooks.length === 1, 'always 模式：小米推送与外部通知同时发送');

  const wpCleared = await req('DELETE', '/webpush/config', { token });
  ok(wpCleared.status === 200 && wpCleared.data.configured === false, '清除外部离线推送配置');
  await req('DELETE', '/push/config', { token });

  // GitHub 开源雷达：采集、合并、分类、归档、详情与 README
  const ghNoauth = await req('GET', '/github/overview');
  ok(ghNoauth.status === 401, '未登录不能看 GitHub 雷达');
  const ghEmpty = await req('GET', '/github/overview', { token });
  ok(ghEmpty.status === 200 && ghEmpty.data.items.length === 0 && ghEmpty.data.schedule?.hour === 7, 'GitHub 雷达初始为空且声明每日采集');
  const ghRefresh = await req('POST', '/github/refresh', { token: token2 });
  ok(ghRefresh.status === 200 && ghRefresh.data.ok === true && ghRefresh.data.skipped === false && (ghRefresh.data.overview?.items?.length || 0) >= 5, '手动采集 GitHub 榜单成功（普通成员也可触发）');
  const ghSkip = await req('POST', '/github/refresh', { token });
  ok(ghSkip.status === 200 && ghSkip.data.skipped === true && ghSkip.data.retryAfterSec > 0, '10 分钟内重复刷新自动跳过');
  const ghOv = await req('GET', '/github/overview', { token });
  const ghItems = ghOv.data.items || [];
  const ghAi = ghItems.find((x) => x.fullName === 'acme/ai-agent');
  const ghLab = ghItems.find((x) => x.fullName === 'acme/lab-chem');
  const ghNew = ghItems.find((x) => x.fullName === 'nova/new-agent');
  ok(ghAi && ghAi.stars === 18293 && ghAi.starsToday === 950 && ghAi.starsWeek === 3500 && ghAi.forks === 2583 && ghAi.category === 'ai', 'GitHub 日/周榜合并星标与增长值正确');
  ok(ghLab && ghLab.category === 'science' && ghLab.starsToday === 88, 'GitHub 分语言榜被采集且科研项目自动分类');
  ok(ghNew && ghNew.isNewProject === true && ghNew.boards.includes('new') && ghNew.stars === 1200, 'GitHub 搜索新项目被采集');
  ok(ghOv.data.stats.total === ghItems.length && ghOv.data.stats.todayGain > 0 && ghOv.data.dates.length === 1 && ghOv.data.categories.some((c) => c.key === 'ai' && c.count >= 1), 'GitHub 雷达统计与归档日期正确');
  const ghBadDetail = await req('GET', '/github/detail?repo=bad', { token });
  ok(ghBadDetail.status === 400, 'GitHub 详情非法仓库名被拒');
  const ghDetail = await req('GET', '/github/detail?repo=acme/ai-agent', { token });
  ok(ghDetail.status === 200 && ghDetail.data.repo?.stars >= 18300 && ghDetail.data.history?.length === 1
    && /<strong>world<\/strong>/.test(ghDetail.data.readmeHtml || '') && !/<b>/.test(ghDetail.data.readmeHtml || ''),
    'GitHub 详情返回元数据、历史轨迹与安全 README 渲染');

  // 片库：对齐暮色 1.0.6 的 mdtv / yhub 同协议（频道 / 列表 / 搜索 / 解析）
  const mediaNoAuth = await req('GET', '/media/channels');
  ok(mediaNoAuth.status === 401, '未登录不能看片库');
  const mediaCh = await req('GET', '/media/channels', { token });
  ok(mediaCh.status === 200 && mediaCh.data.source?.version === '1.0.6' && mediaCh.data.source?.versionCode === 106 && mediaCh.data.source?.line === 'mdtv'
    && mediaCh.data.channels?.[0]?.name === '测试电影' && mediaCh.data.channels?.[0]?.total === 2,
    '片库返回暮色 1.0.6 源信息与频道（mdtv 线路）');
  const mediaList = await req('GET', '/media/list?channel=1&page=1&size=2', { token });
  ok(mediaList.status === 200 && mediaList.data.total === 2 && mediaList.data.data?.length === 2
    && mediaList.data.data[0].cat_name === '电影' && mediaList.data.data[0].video_url === 'https://example.com/a.m3u8',
    '片库频道列表协议正常');
  const mediaSearch = await req('GET', `/media/search?q=${encodeURIComponent('测试')}&page=1&size=2`, { token });
  ok(mediaSearch.status === 200 && mediaSearch.data.total === 1 && mediaSearch.data.data?.[0]?.id === 101, '片库搜索协议正常');
  const mediaResolve = await req('GET', '/media/resolve?id=101&channel=1&page=1&size=2', { token });
  ok(mediaResolve.status === 200 && mediaResolve.data.video?.video_url === 'https://example.com/a.m3u8', '片库解析播放地址正常');
  ok(mediaHits.listcache >= 2 && mediaHits.list1 === 0, '片库默认走 mdtv 的 video/listcache 接口');

  // 片库内置黑料网（网页源）
  const hlwCh = await req('GET', '/media/channels?source=hlw', { token });
  ok(hlwCh.status === 200 && hlwCh.data.source?.key === 'hlw' && hlwCh.data.source?.name === '黑料网'
    && hlwCh.data.source?.version === '1.7.4' && hlwCh.data.source?.versionCode === 174
    && hlwCh.data.channels?.length === 26 && hlwCh.data.channels.some((c) => c.id === 'fczq'),
    '片库内置黑料网 1.7.4 源信息与 26 个频道');
  const hlwList = await req('GET', '/media/list?source=hlw&channel=fczq&page=1&size=24', { token });
  ok(hlwList.status === 200 && hlwList.data.last_page === 512 && hlwList.data.total === 0 && hlwList.data.current_page === 1
    && hlwList.data.data?.length === 2 && hlwList.data.data[0].id === 132384 && hlwList.data.data[0].title === '测试黑料 132384'
    && hlwList.data.data[0].thumb === 'https://pic.biacea.cn/upload_01/test.png',
    '黑料网频道列表抓取与解析正常');
  const hlwList2 = await req('GET', '/media/list?source=hlw&channel=fczq&page=2&size=24', { token });
  ok(hlwList2.status === 200 && hlwList2.data.current_page === 2 && hlwList2.data.data?.[0]?.id === 132261, '黑料网频道分页正常');
  const hlwSearch = await req('GET', `/media/search?source=hlw&q=${encodeURIComponent('测试黑料')}`, { token });
  ok(hlwSearch.status === 200 && hlwSearch.data.total === 2 && hlwSearch.data.data?.length === 2
    && hlwSearch.data.data[0].tags?.includes('测试') && !hlwSearch.data.data.some((v) => v.id === 0),
    '黑料网明文搜索接口与广告过滤正常');
  const hlwResolve = await req('GET', '/media/resolve?source=hlw&id=132384', { token });
  ok(hlwResolve.status === 200 && hlwResolve.data.video?.video_url === 'https://op.orwebn.cn/demo.m3u8?auth_key=mock'
    && hlwResolve.data.video?.title === '测试黑料标题' && hlwResolve.data.video?.duration === 88
    && hlwResolve.data.video?.tags?.includes('快手') && hlwResolve.data.video?.updated_at === '2026-12-26',
    '黑料网详情页 DPlayer 配置解析播放地址正常');
  const hlwNoVideo = await req('GET', '/media/resolve?source=hlw&id=132999', { token });
  ok(hlwNoVideo.status === 502 && /没有可播放/.test(hlwNoVideo.data?.error || ''), '黑料网无视频条目返回明确错误');
  const hlwPng = Buffer.from(TINY_PNG, 'base64');
  const hlwCipher = crypto.createCipheriv('aes-128-cbc', Buffer.from('f5d965df75336270', 'utf8'), Buffer.from('97b60394abc2fbe1', 'utf8'));
  const hlwEnc = Buffer.concat([hlwCipher.update(hlwPng), hlwCipher.final()]);
  const hlwDec = decodeImageBytes(hlwEnc, 'image/png', 'pic.biacea.cn');
  ok(hlwDec.type === 'image/png' && hlwDec.bytes.equals(hlwPng), '黑料网加密封面图片可正确解密');
  const dataUriDec = decodeImageBytes(Buffer.from('data:image/png;base64,' + TINY_PNG, 'utf8'), 'image/png', 'n123dx.xyz');
  ok(dataUriDec.type === 'image/png' && dataUriDec.bytes.equals(hlwPng), '暮色 data-URI 封面解析保持正常');

  // 撤回权限
  const delMsg = await req('DELETE', `/messages/${sent.data.message.id}`, { token });
  ok(delMsg.status === 200 && delMsg.data.ok === true, '撤回自己的消息');
  const delOther = await req('DELETE', `/messages/${sent.data.message.id}`, { token: token2 });
  ok(delOther.status === 403 || delOther.status === 404, '不能撤回别人的消息');

  ok(pass >= 45, `全部通过（${pass} 项）`);
  console.log(`\n🐭 冒烟测试通过：${pass} 项`);
} catch (e) {
  console.error('\n[smoke] 失败:', e.message);
  console.error('--- server log ---\n' + logs.split('\n').slice(-30).join('\n'));
  process.exitCode = 1;
} finally {
  try { server.kill('SIGKILL'); } catch {}
  try { pushMock.close(); } catch {}
  try { webPushMock.close(); } catch {}
  try { githubMock.close(); } catch {}
  try { mediaMock.close(); } catch {}
  try { hlwMock.close(); } catch {}
  try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch {}
  setTimeout(() => process.exit(process.exitCode || 0), 300);
}