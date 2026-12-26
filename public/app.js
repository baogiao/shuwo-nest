/* 鼠窝 Nest — 前端单页应用（原生 JS，无构建） */
'use strict';

const APP_VERSION = '3.5.6';
const APP_VERSION_CODE = 35;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = {
  token: localStorage.getItem('nest_token') || '',
  me: null,
  fields: [],
  fieldMap: {},
  rooms: [],
  activeRoomId: null,
  activeRoom: null,
  messages: [],
  hasMore: false,
  stickers: [],
  stickersLoaded: false,
  stickerPanelOpen: false,
  stickerUploading: false,
  stickerSending: false,
  stickerSeq: 0,
  members: [],
  online: new Set(),
  ws: null,
  wsRetry: 0,
  wsTimer: null,
  tab: 'chats',
  homeData: null,
  homeLoading: false,
  homeRefreshing: false,
  homeHwCat: 'gpu',
  homeHwQuery: '',
  homeHwResults: null,
  homeHwSearching: false,
  homeHwSearchedQuery: '',
  homeHwSearchError: '',
  gameData: null,
  gameLoading: false,
  gameRefreshing: false,
  gameError: '',
  gameShowAll: false,
  gameDetailCache: {},
  gameDetailToken: 0,
  gameDetailId: null,
  feedbackItems: [],
  feedbackCount: 0,
  feedbackLoaded: false,
  feedbackSending: false,
  mediaReturnTab: 'chats',
  mediaTrainer: null,
  githubOverview: null,
  githubLoading: false,
  githubError: '',
  githubDate: '',
  githubLens: 'daily',
  githubCategory: 'all',
  githubLanguage: 'all',
  githubQuery: '',
  githubRefreshing: false,
  githubFavs: (() => {
    try {
      const arr = JSON.parse(localStorage.getItem('nest_github_favs') || '[]');
      return Array.isArray(arr) ? arr.map(String) : [];
    } catch { return []; }
  })(),
  githubDetailToken: 0,
  typing: {},
  typingSentAt: 0,
  videos: [],
  videosLoaded: false,
  videoMode: 'shared',
  videoQuery: '',
  videoFilter: '',
  searchQuery: '',
  searchResults: [],
  searchLoading: false,
  searchError: '',
  digest: null,
  fetchInfo: null,
  digestLoading: false,
  digestTab: 'all',
  digestField: '',
  digestFieldsOpen: false,
  digestFieldsSaving: false,
  invites: [],
  pushStatus: null,
  pushNative: null,
  pushBusy: false,
  pushError: '',
  pushPollTimer: null,
  webPushStatus: null,
  webPushBusy: false,
  webPushError: '',
  sources: [],
  unreadNotif: 0,
  modalCleanup: null,
  fridayCard: null,
  fridayData: null,
  fridayDate: '',
  fridayOpen: false,
  fridayForm: { bottles: 0, drinkTypes: [], food: '', eatMinutes: 0 },
  fridayFormDirty: false,
  fridaySaving: false,
  fridayLoading: false,
  fridaySeq: 0,
  fridayMode: 'session',
  fridayRenderedMode: '',
  fridayFromReview: false,
  fridayReview: null,
  fridayReviewLoading: false,
  fridayReserveSaving: false,
  fridayPhotoUploading: false,
  fridayPhotoLightbox: null,
  mediaSourceKey: 'hlw',
  mediaChannels: [],
  mediaChannelsLoaded: false,
  mediaChannelsLoading: false,
  mediaChannelsError: '',
  mediaChannelsSeq: 0,
  mediaSource: null,
  mediaChannelId: null,
  mediaItems: [],
  mediaPage: 1,
  mediaLastPage: 1,
  mediaTotal: 0,
  mediaMode: 'list',
  mediaSearchQ: '',
  mediaLoading: false,
  mediaError: '',
  mediaSeq: 0,
  mediaResolvingId: null,
  mediaPlaying: null,
  mediaHls: null,
  matrix: null,
  matrixMode: 'login',
  updateInfo: null,
  updateSig: '',
  updatePollTimer: null,
  updateDl: null,
  updateDlTimer: null,
  updateDlSample: null,
  updateDlSpeed: '',
  nativeApp: null,
  matrixBusy: false,
  biliAccount: null,
  biliAccountLoaded: false,
  biliAccountPromise: null,
  biliDmOn: localStorage.getItem('nest_bili_dm') !== '0',
  biliQn: Number(localStorage.getItem('nest_bili_qn')) || 0,
  biliPlayerAccountRender: null
};

/* ================= 工具 ================= */
const esc = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function hexRgba(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return `rgba(200,245,96,${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function logoSvg(cls = '') {
  return `<svg class="${cls}" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="16" cy="17" r="11" fill="#c8f560"/>
    <circle cx="48" cy="17" r="11" fill="#c8f560"/>
    <path d="M32 12c13.3 0 24 10.5 24 23.5C56 48 45.9 57 32 57S8 48 8 35.5C8 22.5 18.7 12 32 12z" fill="#c8f560"/>
    <circle cx="22" cy="34" r="3.6" fill="#0a0f0d"/><circle cx="42" cy="34" r="3.6" fill="#0a0f0d"/>
    <path d="M32 40l-4.5 4.5h9z" fill="#0a0f0d"/>
    <path d="M6 37H1.5M6 42l-4.5 1.2M58 37h4.5M58 42l4.5 1.2" stroke="#c8f560" stroke-width="2.4" stroke-linecap="round"/>
  </svg>`;
}

function avatarHtml(user, size = '', online = null) {
  const color = user?.color || '#c8f560';
  const av = `<span class="avatar ${size}" style="background:${hexRgba(color, 0.16)};color:${color}">${esc(user?.avatar || '🐭')}</span>`;
  if (online === null) return av;
  return `<span class="avatar-wrap">${av}<i class="online-dot ${online ? '' : 'off'}"></i></span>`;
}

function fmtHM(iso) {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function dayKey(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
}
function dayLabel(d) {
  const x = new Date(d);
  const now = new Date();
  if (dayKey(x) === dayKey(now)) return '今天';
  const y = new Date(now.getTime() - 86400000);
  if (dayKey(x) === dayKey(y)) return '昨天';
  return `${x.getMonth() + 1}月${x.getDate()}日`;
}
function fmtChatTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (dayKey(d) === dayKey(now)) return `今天 ${fmtHM(iso)}`;
  const y = new Date(now.getTime() - 86400000);
  if (dayKey(d) === dayKey(y)) return `昨天 ${fmtHM(iso)}`;
  const sameYear = d.getFullYear() === now.getFullYear();
  return `${sameYear ? '' : d.getFullYear() + '年'}${d.getMonth() + 1}月${d.getDate()}日 ${fmtHM(iso)}`;
}
function fmtRel(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  if (diff < 60e3) return '刚刚';
  if (diff < 3600e3) return `${Math.floor(diff / 60e3)} 分钟前`;
  if (diff < 86400e3 && dayKey(d) === dayKey(new Date())) return `${Math.floor(diff / 3600e3)} 小时前`;
  if (dayKey(d) === dayKey(new Date(Date.now() - 86400e3))) return `昨天 ${fmtHM(iso)}`;
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return sameYear ? `${d.getMonth() + 1}/${d.getDate()}` : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}
function fmtCount(n) {
  n = Number(n) || 0;
  if (n >= 1e8) return `${(n / 1e8).toFixed(1)}亿`;
  if (n >= 1e4) return `${(n / 1e4).toFixed(1)}万`;
  return String(n);
}
function fmtDur(sec) {
  sec = Math.max(0, Number(sec) || 0);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}
function linkify(escaped) {
  return escaped.replace(/(https?:\/\/[^\s<]+)/g, '<a class="inapp-link" href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
}
function fieldOf(id) {
  return state.fieldMap[id] || { id, name: id, icon: '•', color: '#83988c' };
}
function fieldTag(id) {
  const f = fieldOf(id);
  return `<span class="tag" style="color:${f.color}">${f.icon} ${esc(f.name)}</span>`;
}
function kindLabel(kind) {
  return kind === 'paper' ? '论文' : kind === 'wechat' ? '公众号' : '科技';
}
function kindTag(kind) {
  return `<span class="kind-tag ${kind}">${kindLabel(kind)}</span>`;
}
function toWechatArticle(url) {
  // 公众号文章链接正常打开即可；其他链接直接跳
  return url || '#';
}

let toastTimer = null;
function toast(text, isErr = false) {
  const el = $('#toast');
  el.textContent = text;
  el.className = `toast show ${isErr ? 'err' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = 'toast'), 2400);
}

async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  let body;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  let res;
  try {
    res = await fetch(`/api${path}`, { method: opts.method || 'GET', headers, body });
  } catch (e) {
    throw new Error('网络开小差了，检查一下连接');
  }
  let data = {};
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) {
    if (res.status === 401 && state.token && !opts.noLogout) {
      logoutLocal();
    }
    throw new Error(data.error || `请求失败（${res.status}）`);
  }
  return data;
}

/* ================= 登录 / 注册 ================= */
const AVATARS = ['🐭', '🦊', '🐸', '🦅', '🦌', '🐱', '🐶', '🐻', '🐼', '🦉', '🐙', '🦖'];
const COLORS = ['#c8f560', '#7ad7ff', '#ffb454', '#ff8fb1', '#b9a8ff', '#6ee7d8', '#9be15d', '#ff9f7a'];

function renderAuth() {
  const auth = $('#auth');
  auth.classList.remove('hidden');
  $('#app').classList.add('hidden');
  auth.innerHTML = `
    <div class="auth-card">
      <div class="auth-brand">
        ${logoSvg('logo')}
        <div><h1>鼠窝 Nest</h1><p>哥几个的私人基地 · 聊天 / B站 / 进展</p></div>
      </div>
      <div class="auth-only-invite">仅限邀请码进窝</div>
      <form id="auth-form" autocomplete="off">
        <div class="field"><label>邀请码</label><input class="input" id="f-invite" placeholder="输入你的专属邀请码" maxlength="24" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <div class="auth-error" id="auth-error"></div>
        <button class="btn block" type="submit" id="auth-submit">邀请码进窝</button>
      </form>
      <div class="auth-hint">没有开放注册，只有窝主发放的邀请码才能进入</div>
    </div>`;

  $('#auth-form', auth).addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('#auth-error');
    const btn = $('#auth-submit');
    errEl.textContent = '';
    const code = $('#f-invite').value.trim();
    if (!code) {
      errEl.textContent = '先填邀请码';
      return;
    }
    btn.disabled = true;
    btn.textContent = '正在验证邀请码…';
    try {
      const data = await api('/auth/invite', { method: 'POST', body: { code } });
      state.token = data.token;
      localStorage.setItem('nest_token', data.token);
      state.me = data.user;
      await loadFields();
      await enterApp();
    } catch (err) {
      errEl.textContent = err.message;
      btn.disabled = false;
      btn.textContent = '邀请码进窝';
      $('#f-invite')?.focus();
    }
  });
}

function logoutLocal() {
  stopMatrixPoll();
  state.token = '';
  localStorage.removeItem('nest_token');
  if (state.ws) {
    try { state.ws.close(); } catch {}
    state.ws = null;
  }
  state.me = null;
  state.homeData = null;
  state.gameData = null;
  state.gameError = '';
  document.body.classList.remove('chat-open');
  renderAuth();
}

/* ================= 启动 ================= */
async function loadFields() {
  const d = await api('/fields');
  state.fields = d.fields;
  state.fieldMap = Object.fromEntries(d.fields.map((f) => [f.id, f]));
}

async function boot() {
  $('#brand-logo').innerHTML = logoSvg();
  if (!state.token) return renderAuth();
  try {
    const d = await api('/me', { noLogout: true });
    state.me = d.user;
    state.unreadNotif = d.unreadNotifications || 0;
    await loadFields();
    await enterApp();
  } catch (e) {
    renderAuth();
  }
}

async function enterApp() {
  $('#auth').classList.add('hidden');
  $('#app').classList.remove('hidden');
  readNativeAppVersion();
  startUpdateDownloadWatch();
  renderSideUser();
  await loadRooms();
  loadHome().catch(() => {});
  loadGame().catch(() => {});
  loadFeedback().catch(() => {});
  loadPushStatus().then(syncNativePush).catch(() => {});
  loadWebPushStatus().catch(() => {});
  loadFridayCard().catch(() => {});
  connectWS();
  switchTab(state.tab || 'chats');
  // 静默拉一次速递状态（拿未读标记） & 视频墙
  try {
    const d = await api('/digest');
    state.digest = d.digest;
    state.fetchInfo = d.fetch;
    updateDigestDot();
    renderRadarState();
  } catch {}
  loadVideos().catch(() => {});
  loadBiliAccount().catch(() => {});
  startUpdatePoll();
}

function renderSideUser() {
  const me = state.me;
  if (!me) return;
  $('#sidebar-user').innerHTML = `<div class="side-user">${avatarHtml(me, 'sm')}<div><strong>${esc(me.nickname)}</strong><span>@${esc(me.username)}</span></div></div>`;
  renderRadarState();
}

function renderRadarState() {
  const el = $('#radar-state');
  if (!el) return;
  if (state.digestLoading || state.fetchInfo?.refreshing) {
    el.className = 'radar-state on';
    el.textContent = '雷达扫描中…';
  } else if (state.fetchInfo?.last) {
    el.className = 'radar-state on';
    el.textContent = `雷达上次扫描 ${fmtRel(state.fetchInfo.last.at)}`;
  } else {
    el.className = 'radar-state';
    el.textContent = '雷达还没扫描';
  }
}

function updateDigestDot() {
  const show = state.unreadNotif > 0 || (state.digest && state.digest.read === false);
  ['#dot-digest', '#dot-digest-m'].forEach((s) => {
    const el = $(s);
    if (el) el.classList.toggle('show', !!show);
  });
}

function updateBadges() {
  const total = state.rooms.reduce((n, r) => n + (r.unread || 0), 0);
  ['#badge-chats', '#badge-chats-m'].forEach((s) => {
    const el = $(s);
    if (!el) return;
    el.textContent = total > 99 ? '99+' : String(total);
    el.classList.toggle('show', total > 0);
  });
}

/* ================= WebSocket ================= */
function connectWS() {
  if (!state.token) return;
  if (state.ws && (state.ws.readyState === 0 || state.ws.readyState === 1)) return;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(state.token)}`);
  state.ws = ws;
  ws.onopen = () => {
    state.wsRetry = 0;
  };
  ws.onmessage = (e) => {
    let ev;
    try { ev = JSON.parse(e.data); } catch { return; }
    handleWS(ev);
  };
  ws.onclose = () => {
    if (state.ws === ws) state.ws = null;
    if (!state.token) return;
    state.wsRetry = Math.min(state.wsRetry + 1, 5);
    clearTimeout(state.wsTimer);
    state.wsTimer = setTimeout(connectWS, 800 * state.wsRetry);
  };
  ws.onerror = () => {};
}

function handleWS(ev) {
  if (!ev || !ev.type) return;
  if (ev.type === 'hello') {
    state.online = new Set(ev.online || []);
    refreshPresenceUI();
    return;
  }
  if (ev.type === 'presence') {
    if (ev.online) state.online.add(ev.userId);
    else state.online.delete(ev.userId);
    refreshPresenceUI();
    return;
  }
  if (ev.type === 'message') {
    const { roomId, message } = ev;
    if (roomId === state.activeRoomId) {
      upsertMessage(message, message.userId !== state.me.id);
      if (message.userId !== state.me.id) markRead(roomId, message.id);
    }
    const room = state.rooms.find((r) => r.id === roomId);
    if (room) {
      room.lastMessage = message;
      room.updatedAt = message.createdAt;
      if (roomId !== state.activeRoomId && message.userId !== state.me.id) {
        room.unread = (room.unread || 0) + 1;
      }
      sortRooms();
      renderRooms();
    } else {
      loadRooms().catch(() => {});
    }
    updateBadges();
    return;
  }
  if (ev.type === 'typing') {
    if (ev.roomId !== state.activeRoomId) return;
    state.typing[ev.roomId] = state.typing[ev.roomId] || {};
    state.typing[ev.roomId][ev.userId] = Date.now();
    renderTyping();
    setTimeout(renderTyping, 2800);
    return;
  }
  if (ev.type === 'message:revoked') {
    if (ev.roomId === state.activeRoomId) {
      const m = state.messages.find((x) => x.id === ev.messageId);
      if (m) {
        m.revoked = true;
        m.content = {};
      }
      renderMessages(false);
    }
    const room = state.rooms.find((r) => r.id === ev.roomId);
    if (room && room.lastMessage && room.lastMessage.id === ev.messageId) {
      room.lastMessage.revoked = true;
      renderRooms();
    }
    return;
  }
  if (ev.type === 'notify') {
    if (ev.notifyType === 'digest') {
      state.unreadNotif = (state.unreadNotif || 0) + 1;
      updateDigestDot();
      toast(`今日进展已经打包好了（${ev.count ?? ''} 条）🐭`);
      if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
        try {
          new Notification('鼠窝 · 今日进展', { body: `今天给你捞到 ${ev.count ?? '一批'} 条新进展，回窝看看`, icon: '/icons/icon.svg' });
        } catch {}
      }
      if (state.tab === 'digest') loadDigest(true).catch(() => {});
    }
  }
  if (ev.type === 'webpush:update') {
    loadWebPushStatus().then(() => {
      if (state.tab === 'me' && !state.webPushBusy) renderMe();
    }).catch(() => {});
    if (ev.action === 'save') toast('窝主的离线推送配置已同步到本机');
    return;
  }
  if (ev.type === 'feedback:update') {
    updateFeedbackBadge(Number(ev.count));
    if (ev.item && !(state.feedbackItems || []).some((x) => x.clientId === ev.item.clientId)) {
      state.feedbackItems = [ev.item, ...(state.feedbackItems || [])];
      state.feedbackLoaded = true;
      updateFeedbackModalDom();
    }
    return;
  }
  if (ev.type === 'friday:update') {
    loadFridayCard(true).catch(() => {});
    if (state.fridayOpen) {
      if (state.fridayMode === 'session' && state.fridayDate === ev.friday) {
        if (!state.fridaySaving) {
          loadFridaySession(ev.friday, false, { keepDraft: state.fridayFormDirty, silent: true }).catch(() => {});
        }
      } else if (state.fridayMode === 'reserve' && (ev.kind === 'reserve' || ev.kind === 'reserve_cancel')) {
        loadFridayReserve(true).catch(() => {});
      } else if (state.fridayMode === 'review' && ev.kind === 'photo') {
        loadFridayReview(true).catch(() => {});
      }
    }
  }
}

function refreshPresenceUI() {
  if (state.tab === 'chats') {
    renderRooms();
    renderChatHead();
  }
  if (state.tab === 'me') renderMe();
}

/* ================= 消息 / 房间 ================= */
function sortRooms() {
  state.rooms.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'group' ? -1 : 1;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

async function loadRooms() {
  const d = await api('/rooms');
  state.rooms = d.rooms;
  sortRooms();
  const onlineNow = state.rooms.find((r) => r.type === 'group')?.onlineCount;
  renderRooms();
  updateBadges();
  const el = $('#online-summary');
  if (el) el.textContent = onlineNow ? `${onlineNow} 个哥们在线` : '窝里安静得很';
}

function previewOf(room) {
  const m = room.lastMessage;
  if (!m) return room.type === 'group' ? '还没有消息，先吼一嗓子' : '还没聊过，打个招呼吧';
  if (m.revoked) return '消息已撤回';
  const prefix = room.type === 'group' && m.user ? `${m.user.nickname}：` : '';
  if (m.type === 'video') return `${prefix}🎬 ${m.content.title || 'B站视频'}`;
  if (m.type === 'item') return `${prefix}📰 ${m.content.title || '进展'}`;
  if (m.type === 'sticker') return `${prefix}[表情] ${m.content.name || '表情包'}`;
  return `${prefix}${m.content.text || ''}`;
}

function renderRooms() {
  const box = $('#room-list');
  if (!box) return;
  const groups = state.rooms.filter((r) => r.type === 'group');
  let html = `<div class="room-sec-title">群聊</div>`;
  for (const r of groups) html += roomItemHtml(r);
  if (!groups.length) html += `<div class="room-empty">群里还没人，先试试邀请码进窝</div>`;
  box.innerHTML = html;
  $$('.room-item', box).forEach((el) =>
    el.addEventListener('click', () => openRoom(Number(el.dataset.id)))
  );
}

/* ================= 首页：硬件行情 + 数码科技推荐 ================= */
function fmtPrice(n) {
  if (n == null || Number.isNaN(Number(n))) return '--';
  return `¥${Number(n).toLocaleString('zh-CN')}`;
}

function hwChangeHtml(it) {
  if (it.change == null) return `<span class="hw-chg flat">首次记录</span>`;
  const cls = it.change > 0 ? 'up' : it.change < 0 ? 'down' : 'flat';
  const sign = it.change > 0 ? '+' : it.change < 0 ? '-' : '';
  const label = it.vsYesterday ? '较昨日' : (it.prevDate ? `较 ${it.prevDate.slice(5)}` : '较上次');
  const pct = it.changePct == null ? '' : ` ${it.changePct > 0 ? '+' : ''}${Number(it.changePct).toFixed(2)}%`;
  return `<span class="hw-chg ${cls}">${label} ${sign}¥${Math.abs(it.change).toLocaleString('zh-CN')}${pct}</span>`;
}

function homeFeedCardHtml(it) {
  if (it.type === 'video') {
    return `<article class="hf-card hf-video">
      <div class="hf-cover" data-play-video="${esc(it.bvid)}">
        ${it.cover ? `<img src="${esc(it.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="hf-noimg">▶</span>`}
        <span class="hf-dur">${fmtDur(it.duration)}</span>
      </div>
      <div class="hf-main">
        <div class="hf-top"><span class="kind-tag tech">视频</span><span>UP ${esc(it.author || '')}</span>${it.play ? `<span>· ▶ ${fmtCount(it.play)}</span>` : ''}</div>
        <div class="hf-title">${esc(it.title || 'B站视频')}</div>
        ${it.description ? `<div class="hf-sum">${esc(it.description)}</div>` : ''}
        <div class="hf-actions">
          <button class="hf-btn" data-share-video="${esc(it.bvid)}">分享到群</button>
          <button class="hf-btn ghost" data-play-video="${esc(it.bvid)}">播放</button>
        </div>
      </div>
    </article>`;
  }
  return `<article class="hf-card">
    <div class="hf-main">
      <div class="hf-top"><span class="hf-src">${esc(it.sourceName || '资讯')}</span><span>·</span><span>${fmtRel(it.publishedAt)}</span></div>
      <div class="hf-title">${esc(it.title || '')}</div>
      ${it.titleOriginal ? `<div class="hf-orig">${esc(it.titleOriginal)}</div>` : ''}
      ${it.summary ? `<div class="hf-sum">${esc(it.summary)}</div>` : ''}
      <div class="hf-actions">
        <button class="hf-btn" data-share-article="${it.id}">分享到群</button>
        <a class="hf-btn ghost" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">原文 ↗</a>
      </div>
    </div>
    ${it.image ? `<div class="hf-thumb"><img src="${esc(it.image)}" alt="" loading="lazy" referrerpolicy="no-referrer"></div>` : ''}
  </article>`;
}

function renderHomeSections() {
  const market = $('#home-market');
  const feed = $('#home-feed');
  if (!market || !feed) return;
  const d = state.homeData;
  if (!d) {
    market.innerHTML = `<div class="hs-head"><h2>硬件行情</h2></div><div class="home-loading">正在抓今天的显卡、主板、内存报价…</div>`;
    feed.innerHTML = `<div class="hs-head"><h2>数码 · 科技 · AI</h2></div><div class="home-loading">正在翻今天的科技资讯和视频…</div>`;
    return;
  }
  const hw = d.hardware || { categories: [], updated_at: null };
  const cats = hw.categories || [];
  const active = cats.find((c) => c.id === state.homeHwCat) || cats[0] || null;
  if (active) state.homeHwCat = active.id;
  const showSearch = Array.isArray(state.homeHwResults);

  let marketBody = '';
  if (showSearch) {
    const results = state.homeHwResults;
    marketBody = `<div class="hw-search-meta">${state.homeHwSearching
      ? '正在搜型号…'
      : state.homeHwSearchError
        ? `搜索失败：${esc(state.homeHwSearchError)}`
        : `「${esc(state.homeHwSearchedQuery)}」找到 ${results.length} 个型号${results.length ? ' · 可继续搜其他型号' : '，换个短关键词试试'}`}</div>
      ${results.length
        ? `<div class="hw-board">${results.map((it) => `<div class="hw-row">
            <div class="hw-name" title="${esc(it.name)}"><span class="hw-cat-tag">${esc(it.categoryName || '')}</span>${esc(it.name)}</div>
            <div class="hw-side"><span class="hw-price">${fmtPrice(it.price)}</span>${hwChangeHtml(it)}</div>
          </div>`).join('')}</div>`
        : `<div class="home-empty">没搜到这个型号，试试「5070」「B650M」「14600K」这种短关键词</div>`}`;
  } else {
    marketBody = cats.length
      ? `<div class="hw-tabs">${cats.map((c) => `<button class="hw-tab ${active && c.id === active.id ? 'active' : ''}" data-hw-cat="${c.id}">${esc(c.name)}</button>`).join('')}</div>
         <div class="hw-board">${active.items.map((it) => `<div class="hw-row">
           <div class="hw-name" title="${esc(it.name)}">${esc(it.name)}</div>
           <div class="hw-side"><span class="hw-price">${fmtPrice(it.price)}</span>${hwChangeHtml(it)}</div>
         </div>`).join('')}</div>`
      : `<div class="home-empty">行情暂时没抓到，点刷新再试一次</div>`;
  }

  market.innerHTML = `<div class="hs-head">
      <div><h2>硬件行情</h2><div class="hs-sub">${hw.updated_at ? `更新于 ${fmtRel(hw.updated_at)} · 参考价` : '参考价'}</div></div>
      <button class="hs-btn" id="hw-refresh" ${state.homeRefreshing ? 'disabled' : ''}>${state.homeRefreshing ? '刷新中…' : '↻ 刷新'}</button>
    </div>
    <div class="hw-search">
      <input class="hw-search-input" id="hw-search-input" placeholder="搜型号，如 5070 / B650M / 14600K" value="${esc(state.homeHwQuery)}" maxlength="40" autocomplete="off" autocapitalize="off" spellcheck="false">
      ${(state.homeHwQuery || showSearch) ? `<button class="hw-search-clear" id="hw-search-clear" title="清除搜索">✕</button>` : ''}
      <button class="hw-search-btn" id="hw-search-btn" ${state.homeHwSearching ? 'disabled' : ''}>${state.homeHwSearching ? '…' : '搜索'}</button>
    </div>
    ${marketBody}`;

  const items = d.items || [];
  feed.innerHTML = `<div class="hs-head">
      <div><h2>数码 · 科技 · AI</h2><div class="hs-sub">${items.length ? `最新 ${items.length} 条 · 上滑刷新` : '上滑刷新'}</div></div>
      <button class="hs-btn" id="home-refresh" ${state.homeRefreshing ? 'disabled' : ''}>${state.homeRefreshing ? '刷新中…' : '↻ 刷新'}</button>
    </div>
    <div class="home-feed-list">${items.length ? items.map(homeFeedCardHtml).join('') : `<div class="home-empty">${state.homeLoading ? '正在翻今天的资讯…' : '暂时没内容，点刷新抓一批'}</div>`}</div>
    <div class="home-pull-hint" id="home-pull-hint">${state.homeRefreshing ? '正在刷新…' : '上滑刷新'}</div>`;

  $('#hw-refresh', market)?.addEventListener('click', () => refreshHome());
  $('#home-refresh', feed)?.addEventListener('click', () => refreshHome());
  $('#home-pull-hint', feed)?.addEventListener('click', () => refreshHome());
  const runSearch = () => {
    const inp = $('#hw-search-input', market);
    searchHardwareMarket(inp ? inp.value : state.homeHwQuery);
  };
  $('#hw-search-btn', market)?.addEventListener('click', runSearch);
  $('#hw-search-input', market)?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); runSearch(); }
  });
  $('#hw-search-clear', market)?.addEventListener('click', () => {
    state.homeHwQuery = '';
    state.homeHwResults = null;
    state.homeHwSearchedQuery = '';
    state.homeHwSearchError = '';
    renderHomeSections();
  });
  $$('.hw-tab', market).forEach((b) => b.addEventListener('click', () => {
    state.homeHwCat = b.dataset.hwCat;
    state.homeHwQuery = '';
    state.homeHwResults = null;
    state.homeHwSearchedQuery = '';
    state.homeHwSearchError = '';
    renderHomeSections();
  }));
  $$('[data-share-article]', feed).forEach((b) => b.addEventListener('click', () => shareHomeItem('article', b.dataset.shareArticle, b)));
  $$('[data-share-video]', feed).forEach((b) => b.addEventListener('click', () => shareHomeItem('video', b.dataset.shareVideo, b)));
  $$('[data-play-video]', feed).forEach((b) => b.addEventListener('click', () => {
    const it = items.find((x) => x.type === 'video' && x.bvid === b.dataset.playVideo);
    if (!it) return;
    openPlayer({ bvid: it.bvid, title: it.title, cover: it.cover, author: it.author, duration: it.duration, stat: { view: it.play || 0 } });
  }));
}

async function searchHardwareMarket(rawQuery) {
  const q = String(rawQuery || '').trim();
  state.homeHwQuery = q;
  state.homeHwSearchError = '';
  if (!q) {
    state.homeHwResults = null;
    state.homeHwSearchedQuery = '';
    renderHomeSections();
    return;
  }
  if (state.homeHwSearching) return;
  state.homeHwSearching = true;
  state.homeHwResults = Array.isArray(state.homeHwResults) ? state.homeHwResults : [];
  state.homeHwSearchedQuery = q;
  renderHomeSections();
  try {
    const d = await api(`/hardware/search?q=${encodeURIComponent(q)}`);
    if (state.homeHwQuery === q) {
      state.homeHwResults = d.results || [];
      state.homeHwSearchedQuery = d.query || q;
    }
  } catch (e) {
    if (state.homeHwQuery === q) {
      state.homeHwResults = [];
      state.homeHwSearchError = e.message || '稍后再试';
    }
  }
  state.homeHwSearching = false;
  renderHomeSections();
}

async function loadHome() {
  if (!state.token || state.homeLoading || state.homeData) return;
  state.homeLoading = true;
  renderHomeSections();
  try {
    const d = await api('/home');
    state.homeData = d;
  } catch (e) {
    if (!state.homeData) state.homeData = { hardware: { categories: [], updated_at: null }, items: [] };
  }
  state.homeLoading = false;
  renderHomeSections();
}

async function refreshHome() {
  if (state.homeRefreshing) return;
  state.homeRefreshing = true;
  renderHomeSections();
  const gamePromise = refreshGame(true).catch(() => {});
  try {
    const d = await api('/home/refresh', { method: 'POST', body: {} });
    state.homeData = d;
    state.homeHwResults = null;
    state.homeHwQuery = '';
    state.homeHwSearchedQuery = '';
    state.homeHwSearchError = '';
    toast('首页已刷新');
  } catch (e) {
    toast('刷新没成功，稍后再试', true);
  }
  await gamePromise;
  state.homeRefreshing = false;
  renderHomeSections();
}

async function shareHomeItem(type, key, btn) {
  const gid = state.rooms.find((r) => r.type === 'group')?.id || 1;
  const items = state.homeData?.items || [];
  const it = type === 'video'
    ? items.find((x) => x.type === 'video' && x.bvid === key)
    : items.find((x) => x.type === 'article' && String(x.id) === String(key));
  if (!it) return;
  if (btn) btn.disabled = true;
  try {
    if (type === 'article') {
      await api(`/rooms/${gid}/share-item`, { method: 'POST', body: { itemId: it.id } });
    } else {
      await api('/home/share-video', {
        method: 'POST',
        body: {
          roomId: gid, bvid: it.bvid, title: it.title, cover: it.cover, author: it.author,
          duration: it.duration, description: it.description, play: it.play, pubdate: it.publishedAt
        }
      });
    }
    toast(`已分享到「${state.rooms.find((r) => r.id === gid)?.name || '鼠窝大本营'}」`);
    if (btn) { btn.textContent = '已分享 ✓'; btn.disabled = true; }
    loadRooms().catch(() => {});
  } catch (e) {
    toast(e.message || '分享没成功', true);
    if (btn) btn.disabled = false;
  }
}

/* ================= 首页：小黑盒热榜 ================= */
function fmtGameNum(n) {
  const v = Number(n) || 0;
  if (v >= 100000000) return `${(v / 100000000).toFixed(1).replace(/\.0$/, '')}亿`;
  if (v >= 10000) return `${(v / 10000).toFixed(1).replace(/\.0$/, '')}万`;
  return String(v);
}

function gameCardHtml(it, idx) {
  const rank = Number(it.rank) || idx + 1;
  const cover = it.cover
    ? `<div class="gn-cover"><img src="${esc(it.cover)}" loading="lazy" alt="" referrerpolicy="no-referrer"><span class="gn-rank r${rank <= 3 ? rank : 0}">${rank}</span></div>`
    : `<div class="gn-cover noimg"><span class="gn-rank r${rank <= 3 ? rank : 0}">${rank}</span><i>${esc((it.title || '盒').slice(0, 1))}</i></div>`;
  const topics = (it.topics || []).slice(0, 2).map((t) => `<span class="gn-topic">${esc(t)}</span>`).join('');
  return `<article class="gn-card" data-game-open="${esc(it.id)}" role="button" tabindex="0">
    ${cover}
    <div class="gn-main">
      <div class="gn-title">${esc(it.title || '')}</div>
      <div class="gn-meta">
        ${topics}
        <span class="gn-stat">👁 ${fmtGameNum(it.click)}</span>
        <span class="gn-stat">💬 ${fmtGameNum(it.comments)}</span>
        <span class="gn-time">${fmtRel(it.publishedAt)}</span>
      </div>
    </div>
    <button class="gn-share" data-share-game="${esc(it.id)}" title="分享到群" aria-label="分享到群">↗</button>
  </article>`;
}

function renderGameSection() {
  const box = $('#home-game');
  if (!box) return;
  const d = state.gameData;
  const refreshing = state.gameRefreshing || state.gameLoading;
  const all = d?.items || [];
  const items = state.gameShowAll ? all : all.slice(0, 10);
  let sub = '小黑盒热榜 · 点条目直接看 · 上滑刷新';
  if (d?.source && d?.updated_at) sub = `${d.source} · 更新于 ${fmtRel(d.updated_at)}${d.stale ? ' · 缓存' : ''} · 点条目看详情`;

  let newsBody = '';
  if (!d && state.gameLoading) {
    newsBody = `<div class="home-loading">正在连小黑盒抓热榜…</div>`;
  } else if (items.length) {
    newsBody = `<div class="gn-list">${items.map(gameCardHtml).join('')}</div>`
      + (all.length > 10
        ? `<button class="gn-more" id="game-show-more">${state.gameShowAll ? '收起，只看前 10 条' : `展开全部 ${all.length} 条`}</button>`
        : '');
  } else if (state.gameError || d?.error) {
    newsBody = `<div class="home-empty">小黑盒热榜没抓上来：${esc(state.gameError || d?.error || '稍后再试')}<br>点右上角刷新再试</div>`;
  } else if (state.gameLoading) {
    newsBody = `<div class="home-loading">正在连小黑盒抓热榜…</div>`;
  } else {
    newsBody = `<div class="home-empty">热榜暂时是空的，点刷新抓一批</div>`;
  }

  box.innerHTML = `<div class="hs-head">
      <div><h2>小黑盒热榜</h2><div class="hs-sub">${esc(sub)}</div></div>
      <button class="hs-btn" id="game-refresh" ${refreshing ? 'disabled' : ''}>${refreshing ? '刷新中…' : '↻ 刷新'}</button>
    </div>
    ${newsBody}`;

  $('#game-refresh', box)?.addEventListener('click', () => refreshGame());
  $('#game-show-more', box)?.addEventListener('click', () => {
    state.gameShowAll = !state.gameShowAll;
    renderGameSection();
  });
  $$('.gn-cover img', box).forEach((img) => img.addEventListener('error', () => img.remove()));
  $$('[data-game-open]', box).forEach((el) => {
    const go = (e) => {
      if (e.target.closest('[data-share-game]')) return;
      openGameDetail(el.dataset.gameOpen).catch(() => {});
    };
    el.addEventListener('click', go);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e); }
    });
  });
  $$('[data-share-game]', box).forEach((b) =>
    b.addEventListener('click', (e) => { e.stopPropagation(); shareGameItemById(b.dataset.shareGame, b); })
  );
}

async function loadGame(force = false) {
  if (state.gameLoading) return;
  state.gameLoading = true;
  if (!state.gameData) renderGameSection();
  try {
    const d = await api(`/game${force ? '?refresh=1' : ''}`);
    state.gameData = d;
    state.gameError = '';
  } catch (e) {
    state.gameError = e.message || '加载失败';
  }
  state.gameLoading = false;
  renderGameSection();
}

async function refreshGame(silent = false) {
  if (state.gameRefreshing) return;
  state.gameRefreshing = true;
  state.gameError = '';
  renderGameSection();
  try {
    const d = await api('/game?refresh=1');
    state.gameData = d;
    state.gameError = '';
    state.gameDetailCache = {};
    if (!silent) toast(d.stale ? '小黑盒没连上，先用上次缓存' : '小黑盒热榜已刷新');
  } catch (e) {
    state.gameError = e.message || '刷新失败';
    if (!silent) toast('小黑盒热榜刷新没成功，稍后再试', true);
  }
  state.gameRefreshing = false;
  renderGameSection();
}

function gameItemById(id) {
  return (state.gameData?.items || []).find((x) => String(x.id) === String(id)) || null;
}

function gameDetailHtml(item, detail, loading, err) {
  const d = detail || item || {};
  const topics = (d.topics || []).slice(0, 3).map((t) => `<span class="gd-topic">#${esc(t)}</span>`).join('');
  const author = d.author?.username
    ? `<span class="gd-author">${d.author.avatar ? `<img src="${esc(d.author.avatar)}" alt="" referrerpolicy="no-referrer">` : '<i>盒</i>'}${esc(d.author.username)}</span>`
    : '';
  const warn = err || d.warning || '';
  let body;
  if (loading) {
    body = `<div class="gd-skeleton"><span></span><span></span><span></span><span></span></div>`;
  } else if (Array.isArray(d.blocks) && d.blocks.length) {
    body = d.blocks.map((b) => {
      if (b.type === 'image' && b.url) return `<img class="gd-img" src="${esc(b.url)}" loading="lazy" alt="" referrerpolicy="no-referrer">`;
      return `<p class="gd-p">${esc(b.text || '')}</p>`;
    }).join('');
  } else {
    body = `<div class="gd-empty">${esc(warn || '这篇内容暂时没有正文，点下面重新拉取试试')}</div>`;
  }
  const cm = (d.commentList || []).slice(0, 8);
  const cmHtml = cm.length
    ? `<div class="gd-sec-title">热评</div><div class="gd-comments">${cm.map((c) => `<div class="gd-cm">
        <div class="gd-cm-av">${c.user?.avatar ? `<img src="${esc(c.user.avatar)}" alt="" referrerpolicy="no-referrer">` : '<i>盒</i>'}</div>
        <div class="gd-cm-main">
          <div class="gd-cm-top"><strong>${esc(c.user?.nickname || '盒友')}</strong><span>${esc(c.ip || '')}${c.ip ? ' · ' : ''}${fmtRel(c.createdAt)}</span></div>
          <div class="gd-cm-text">${esc(c.text || '')}</div>
          <div class="gd-cm-meta">👍 ${c.up || 0}${c.replies ? ` · ${c.replies} 条回复` : ''}</div>
        </div>
      </div>`).join('')}</div>`
    : '';
  return `${modalHead('小黑盒热榜')}
    <div class="modal-body gd-body">
      <h2 class="gd-title">${esc(d.title || '热榜帖子')}</h2>
      <div class="gd-meta">${author}<span>${fmtRel(d.createAt || d.publishedAt)}</span><span>👁 ${fmtGameNum(d.click)}</span><span>💬 ${fmtGameNum(d.comments)}</span></div>
      ${topics ? `<div class="gd-topics">${topics}</div>` : ''}
      ${warn ? `<div class="gd-warn">${esc(warn)}</div>` : ''}
      <div class="gd-content">${body}</div>
      ${cmHtml}
      <div class="gd-foot">
        <button class="btn ghost sm" id="gd-share" type="button">分享到群</button>
        ${safeUrl(d.url) ? '<button class="btn ghost sm" id="gd-webbrowser" type="button">内置网页</button>' : ''}
        <button class="btn ghost sm" id="gd-refresh" type="button">↻ 重新拉取</button>
      </div>
    </div>`;
}

function showGameDetail(item, detail, loading, err) {
  const merged = detail && item
    ? {
        ...detail,
        click: detail.click || item.click || 0,
        comments: detail.comments || item.comments || 0,
        topics: (detail.topics && detail.topics.length) ? detail.topics : (item.topics || [])
      }
    : (detail || item || {});
  openModal(gameDetailHtml(item, merged, loading, err), { cls: 'gd-modal' });
  const root = $('#modal-root');
  $$('.gd-img', root).forEach((img) => img.addEventListener('error', () => img.remove()));
  $$('.gd-author img, .gd-cm-av img', root).forEach((img) => img.addEventListener('error', () => img.remove()));
  const target = merged;
  $('#gd-share', root)?.addEventListener('click', (e) => shareGameItem(target, e.currentTarget));
  $('#gd-webbrowser', root)?.addEventListener('click', () => openInAppBrowser(merged.url));
  $('#gd-refresh', root)?.addEventListener('click', () => {
    if (!target.id) return;
    openGameDetail(target.id, true).catch(() => {});
  });
}

async function openGameDetail(id, force = false) {
  const gid = String(id || '').trim();
  if (!gid) return;
  const item = gameItemById(gid) || { id: gid, title: '热榜帖子', blocks: [], commentList: [] };
  state.gameDetailId = gid;
  const token = ++state.gameDetailToken;
  const cached = state.gameDetailCache[gid];
  if (!force && cached && Date.now() - cached.at < 10 * 60_000) {
    showGameDetail(item, cached.detail, false, '');
    return;
  }
  showGameDetail(item, null, true, '');
  try {
    const detail = await api(`/game/detail/${encodeURIComponent(gid)}${force ? '?refresh=1' : ''}`);
    if (state.gameDetailToken !== token) return;
    state.gameDetailCache[gid] = { at: Date.now(), detail };
    showGameDetail(item, detail, false, '');
  } catch (e) {
    if (state.gameDetailToken !== token) return;
    const text = item.description || item.summary || '';
    const blocks = [];
    if (text) blocks.push({ type: 'text', text });
    for (const img of (item.imgs || []).slice(0, 4)) {
      if (safeUrl(img)) blocks.push({ type: 'image', url: img });
    }
    const fallback = {
      id: gid,
      title: item.title,
      summary: item.summary,
      author: { username: '小黑盒热榜', avatar: '' },
      createAt: item.publishedAt,
      click: item.click || 0,
      comments: item.comments || 0,
      up: item.up || 0,
      topics: item.topics || [],
      blocks,
      commentList: [],
      url: item.url || `https://www.xiaoheihe.cn/app/bbs/link/${gid}`
    };
    showGameDetail(item, fallback, false, '');
  }
}

async function shareGameItem(it, btn) {
  if (!it) return;
  const gid = state.rooms.find((r) => r.type === 'group')?.id || 1;
  const lines = [`【小黑盒热榜】${it.title || ''}`];
  if (it.summary) lines.push(it.summary);
  const url = it.url || `https://www.xiaoheihe.cn/app/bbs/link/${it.id}`;
  if (url) lines.push(url);
  const text = lines.join('\n').slice(0, 3900);
  if (btn) btn.disabled = true;
  try {
    await api(`/rooms/${gid}/messages`, { method: 'POST', body: { type: 'text', text } });
    toast(`已分享到「${state.rooms.find((r) => r.id === gid)?.name || '鼠窝大本营'}」`);
    if (btn) { btn.textContent = '已分享 ✓'; btn.disabled = true; }
    loadRooms().catch(() => {});
  } catch (e) {
    toast(e.message || '分享没成功', true);
    if (btn) btn.disabled = false;
  }
}

function shareGameItemById(id, btn) {
  const it = gameItemById(id);
  if (it) shareGameItem(it, btn);
}

function bindHomePull() {
  const scroller = $('#home-scroll');
  if (!scroller || scroller.dataset.pullBound) return;
  scroller.dataset.pullBound = '1';
  let startY = 0;
  let tracking = false;
  scroller.addEventListener('touchstart', (e) => {
    if (state.tab !== 'chats' || state.homeRefreshing) return;
    const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 12;
    if (!atBottom) return;
    startY = e.touches[0].clientY;
    tracking = true;
  }, { passive: true });
  scroller.addEventListener('touchmove', (e) => {
    if (!tracking) return;
    const dy = startY - e.touches[0].clientY;
    const hint = $('#home-pull-hint');
    if (hint && dy > 0) hint.textContent = dy > 65 ? '松开刷新' : '继续上滑刷新';
  }, { passive: true });
  const end = (e) => {
    if (!tracking) return;
    tracking = false;
    const dy = startY - (e.changedTouches?.[0]?.clientY ?? startY);
    const hint = $('#home-pull-hint');
    if (hint && !state.homeRefreshing) hint.textContent = '上滑刷新';
    if (dy > 65) refreshHome();
  };
  scroller.addEventListener('touchend', end, { passive: true });
  scroller.addEventListener('touchcancel', end, { passive: true });
}

function roomItemHtml(r) {
  const isGroup = r.type === 'group';
  const online = isGroup ? null : r.peerOnline;
  const time = r.lastMessage ? fmtRel(r.lastMessage.createdAt) : '';
  return `<div class="room-item ${r.id === state.activeRoomId ? 'active' : ''}" data-id="${r.id}">
    ${avatarHtml({ avatar: r.avatar, color: r.color }, '', online)}
    <div class="r-main">
      <div class="r-top"><span class="r-name">${esc(r.name)}</span><span class="r-time">${time}</span></div>
      <div class="r-sub">${esc(previewOf(r))}</div>
    </div>
    ${r.unread ? `<span class="r-badge">${r.unread > 99 ? '99+' : r.unread}</span>` : ''}
  </div>`;
}

async function openRoom(id) {
  state.activeRoomId = id;
  state.forceScroll = true;
  if (state.stickerPanelOpen) setStickerPanel(false);
  document.body.classList.add('chat-open');
  $('#chat-empty').classList.add('hidden');
  $('#chat-main').classList.remove('hidden');
  $('#messages').innerHTML = `<div class="loading-row"><span class="spinner"></span>翻聊天记录…</div>`;
  renderChatHead();
  renderRooms();
  try {
    const [detail, hist] = await Promise.all([api(`/rooms/${id}`), api(`/rooms/${id}/messages?limit=40`)]);
    if (state.activeRoomId !== id) return;
    state.activeRoom = detail.room;
    state.messages = hist.messages;
    state.hasMore = hist.hasMore;
    const room = state.rooms.find((r) => r.id === id);
    if (room) {
      Object.assign(room, { memberCount: detail.room.memberCount, onlineCount: detail.room.onlineCount, peerOnline: detail.room.peerOnline });
      room.unread = 0;
    }
    renderChatHead();
    renderMessages(true);
    updateBadges();
    markRead(id);
    renderRooms();
  } catch (e) {
    $('#messages').innerHTML = `<div class="empty-box"><div class="em">😵</div><p>${esc(e.message)}</p></div>`;
  }
}

async function markRead(roomId, lastId) {
  const room = state.rooms.find((r) => r.id === roomId);
  let target = lastId || 0;
  if (!target && state.activeRoomId === roomId && state.messages.length) {
    target = state.messages[state.messages.length - 1].id;
  }
  if (room) {
    room.unread = 0;
    if (target) room.lastRead = Math.max(room.lastRead || 0, target);
  }
  updateBadges();
  if (!target) return;
  try {
    await api(`/rooms/${roomId}/read`, { method: 'POST', body: { lastId: target } });
  } catch {}
  if (state.ws && state.ws.readyState === 1) {
    state.ws.send(JSON.stringify({ type: 'read', roomId, lastId: target }));
  }
}

function renderChatHead() {
  const head = $('#chat-head');
  const room = state.activeRoom || state.rooms.find((r) => r.id === state.activeRoomId);
  if (!head || !room) return;
  const sub = `${room.memberCount || 0} 位成员 · ${room.onlineCount || 0} 人在线`;
  head.innerHTML = `
    <button class="icon-btn chat-back" id="chat-back" aria-label="返回">
      <svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>
    </button>
    ${avatarHtml({ avatar: room.avatar, color: room.color }, '', null)}
    <div class="c-title">
      <div class="c-name">${esc(room.name)}</div>
      <div class="c-sub">${sub}</div>
    </div>
    <button class="icon-btn" id="chat-members" title="群成员" aria-label="群成员"><svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.9-3.2 3.3-5 6.5-5s5.6 1.8 6.5 5"/><path d="M16 5.2a3.5 3.5 0 0 1 0 5.6M18.5 15.2c1.6.8 2.7 2.4 3 4.8"/></svg></button>
  `;
  $('#chat-back', head)?.addEventListener('click', () => {
    document.body.classList.remove('chat-open');
  });
  $('#chat-members', head)?.addEventListener('click', () => openChatMembersSheet());
  renderTyping();
}

function messageHtml(m) {
  const own = m.userId === state.me.id;
  if (m.revoked) return `<div class="msg-revoked" style="text-align:center">— 消息已撤回 —</div>`;
  const u = m.user || { nickname: '系统', avatar: '🐭', color: '#83988c' };
  const isGroup = state.activeRoom?.type === 'group';
  let inner = '';
  const c = m.content || {};
  if (m.type === 'text') {
    inner = `<div class="bubble">${linkify(esc(c.text || ''))}</div>`;
  } else if (m.type === 'video') {
    const stat = c.stat || {};
    inner = `${c.note ? `<div class="bubble" style="margin-bottom:6px">${esc(c.note)}</div>` : ''}
      <div class="vcard" data-video-bvid="${esc(c.bvid)}">
        <div class="vc-cover">
          ${c.cover ? `<img src="${esc(c.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="noimg">🎬</span>`}
          <span class="vc-play"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>
          <span class="vc-dur">${fmtDur(c.duration)}</span>
        </div>
        <div class="vc-info">
          <div class="vc-title">${esc(c.title || 'B站视频')}</div>
          <div class="vc-meta"><span class="up">UP ${esc(c.author || '')}</span><span>·</span><span>▶ ${fmtCount(stat.view)}</span><span>·</span><span>点开直接播</span></div>
        </div>
      </div>`;
  } else if (m.type === 'item') {
    inner = `<div class="icard" data-item-card="1">
        <div class="ic-top">${kindTag(c.kind)}<span style="font-size:11.5px;color:var(--muted)">${esc(c.sourceName || '')}</span></div>
        <div class="ic-title">${esc(c.title || '')}</div>
        ${c.summary ? `<div class="ic-sum">${esc(c.summary)}</div>` : ''}
        <div class="ic-foot"><span>${esc(c.authors || c.venue || '')}</span><span>原文 ↗</span></div>
      </div>`;
  } else if (m.type === 'sticker') {
    const src = /^\/uploads\/stickers\//.test(String(c.url || '')) || /^https?:\/\//i.test(String(c.url || '')) ? String(c.url) : '';
    inner = src
      ? `<div class="sticker-msg"><img src="${esc(src)}" alt="${esc(c.name || '表情')}" loading="lazy"></div>`
      : `<div class="bubble">[表情]</div>`;
  } else if (m.type === 'friday_cancel') {
    inner = `<div class="friday-cancel-msg">
        <span class="fc-icon">🍻</span>
        <div class="fc-body">
          <div class="fc-title">周五夜预约取消</div>
          <div class="fc-text">${esc(c.text || '有人反悔了')}</div>
        </div>
      </div>`;
  } else {
    inner = `<div class="bubble">${esc(JSON.stringify(c))}</div>`;
  }
  const showName = isGroup || own;
  const meta = `<div class="msg-meta">${showName ? `<span class="msg-name">${esc(u.nickname)}</span>` : ''}<span class="msg-time">${fmtHM(m.createdAt)}</span></div>`;
  return `<div class="msg-row ${own ? 'own' : ''}" data-mid="${m.id}">
    ${avatarHtml(u, 'sm')}
    <div class="msg-body">
      ${meta}
      ${inner}
      ${own ? `<button class="msg-del" data-del="${m.id}" title="撤回">×</button>` : ''}
    </div>
  </div>`;
}

function jumpToBottom(box = $('#messages')) {
  if (!box) return;
  const go = () => {
    box.style.scrollBehavior = 'auto';
    box.scrollTop = box.scrollHeight;
  };
  go();
  requestAnimationFrame(() => {
    go();
    requestAnimationFrame(go);
  });
}

function renderMessages(scroll = true) {
  const box = $('#messages');
  if (!box) return;
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 180;
  let html = '';
  if (state.hasMore) html += `<div class="load-more"><button id="btn-load-more">加载更早的消息</button></div>`;
  let lastDay = '';
  let lastTs = 0;
  for (const m of state.messages) {
    const key = dayKey(m.createdAt);
    const ts = new Date(m.createdAt).getTime() || 0;
    if (key !== lastDay) {
      html += `<div class="date-sep"><span>${dayLabel(m.createdAt)} ${fmtHM(m.createdAt)}</span></div>`;
      lastDay = key;
      lastTs = ts;
    } else if (ts && lastTs && ts - lastTs >= 5 * 60 * 1000) {
      html += `<div class="time-sep"><span>${fmtHM(m.createdAt)}</span></div>`;
    }
    html += messageHtml(m);
    if (ts) lastTs = ts;
  }
  if (!state.messages.length) {
    html += `<div class="chat-empty" style="min-height:40vh"><div class="empty-art">🐭</div><h3>还没人说话</h3><p>先发条消息破个冰，或者甩个 B 站视频进来。</p></div>`;
  }
  box.innerHTML = html;
  bindMessageEvents();
  const shouldScroll = scroll && (nearBottom || state.forceScroll);
  state.forceScroll = false;
  if (shouldScroll) jumpToBottom(box);
}

function bindMessageEvents() {
  $('#btn-load-more')?.addEventListener('click', loadMoreMessages);
  $$('#messages [data-del]').forEach((btn) =>
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = Number(btn.dataset.del);
      try {
        await api(`/messages/${id}`, { method: 'DELETE' });
        const m = state.messages.find((x) => x.id === id);
        if (m) { m.revoked = true; m.content = {}; }
        renderMessages(false);
      } catch (err) {
        toast(err.message, true);
      }
    })
  );
  $$('#messages [data-video-bvid]').forEach((el) =>
    el.addEventListener('click', () => {
      const bvid = el.dataset.videoBvid;
      const m = state.messages.find((x) => x.type === 'video' && x.content?.bvid === bvid);
      if (m) openPlayer({ bvid, ...m.content });
    })
  );
  $$('#messages [data-item-card]').forEach((el) =>
    el.addEventListener('click', () => {
      const row = el.closest('.msg-row');
      const m = state.messages.find((x) => x.id === Number(row.dataset.mid));
      if (m) openItemModal(m.content);
    })
  );
}

async function loadMoreMessages() {
  if (!state.activeRoomId || !state.messages.length) return;
  const btn = $('#btn-load-more');
  if (btn) btn.textContent = '加载中…';
  try {
    const before = state.messages[0].id;
    const hist = await api(`/rooms/${state.activeRoomId}/messages?before=${before}&limit=40`);
    const box = $('#messages');
    const oldHeight = box.scrollHeight;
    state.messages = [...hist.messages, ...state.messages];
    state.hasMore = hist.hasMore;
    renderMessages(false);
    box.scrollTop = box.scrollHeight - oldHeight;
  } catch (e) {
    toast(e.message, true);
  }
}

function upsertMessage(message, scroll = true) {
  if (!message) return;
  if (state.messages.some((m) => m.id === message.id)) return;
  const box = $('#messages');
  const nearBottom = box ? box.scrollHeight - box.scrollTop - box.clientHeight < 180 : true;
  const own = !!(state.me && message.userId === state.me.id);
  state.messages.push(message);
  if (own) state.forceScroll = true;
  renderMessages(scroll || own || nearBottom);
  if (own) jumpToBottom(box);
}

function renderTyping() {
  const bar = $('#typing-bar');
  if (!bar) return;
  const map = state.typing[state.activeRoomId] || {};
  const now = Date.now();
  const active = Object.entries(map).filter(([uid, ts]) => now - ts < 2600 && Number(uid) !== state.me.id);
  if (!active.length) {
    bar.textContent = '';
    return;
  }
  const isGroup = (state.activeRoom || state.rooms.find((r) => r.id === state.activeRoomId))?.type === 'group';
  if (!isGroup) {
    bar.textContent = '对方正在输入…';
    return;
  }
  const names = active.map(([uid]) => state.members.find((m) => m.id === Number(uid))?.nickname || '有人');
  bar.textContent = `${names.join('、')} 正在输入…`;
}

/* ================= 表情包 ================= */
function renderStickerPanel() {
  const grid = $('#sticker-grid');
  if (!grid) return;
  const count = $('#sticker-count');
  if (count) count.textContent = state.stickers.length ? `(${state.stickers.length})` : '';
  if (!state.stickers.length) {
    grid.innerHTML = `<div class="sticker-empty">${state.stickersLoaded ? '还没有表情，点右上角导入 QQ/微信表情包' : '正在翻表情包…'}</div>`;
    return;
  }
  grid.innerHTML = state.stickers.map((s) => `<div class="sticker-cell">
    <button class="sticker-item" type="button" data-sticker="${s.id}" title="${esc(s.name || '表情')}">
      <img src="${esc(s.url)}" alt="${esc(s.name || '表情')}" loading="lazy">
    </button>
    <button class="sticker-del" type="button" data-del-sticker="${s.id}" title="删除">×</button>
  </div>`).join('');
  $$('.sticker-item', grid).forEach((btn) =>
    btn.addEventListener('click', () => sendSticker(Number(btn.dataset.sticker)))
  );
  $$('.sticker-del', grid).forEach((btn) =>
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = Number(btn.dataset.delSticker);
      const s = state.stickers.find((x) => x.id === id);
      if (!s) return;
      if (!window.confirm(`删掉表情「${s.name || '表情'}」？`)) return;
      btn.disabled = true;
      try {
        await api(`/stickers/${id}`, { method: 'DELETE' });
        state.stickers = state.stickers.filter((x) => x.id !== id);
        renderStickerPanel();
        toast('表情删掉了');
      } catch (err) {
        toast(err.message || '删除失败', true);
        btn.disabled = false;
      }
    })
  );
}

async function loadStickers(force = false) {
  if (state.stickersLoaded && !force) return;
  const seq = ++state.stickerSeq;
  try {
    const d = await api('/stickers');
    if (seq !== state.stickerSeq) return;
    state.stickers = d.stickers || [];
    state.stickersLoaded = true;
    renderStickerPanel();
  } catch (e) {
    if (state.stickerPanelOpen) renderStickerPanel();
  }
}

function setStickerPanel(open) {
  state.stickerPanelOpen = !!open;
  $('#sticker-panel')?.classList.toggle('hidden', !state.stickerPanelOpen);
  $('#btn-sticker')?.classList.toggle('active', state.stickerPanelOpen);
  if (state.stickerPanelOpen) {
    renderStickerPanel();
    loadStickers(true);
    requestAnimationFrame(() => jumpToBottom());
  }
}

function readStickerDataUrl(file) {
  return new Promise((resolve, reject) => {
    const type = String(file.type || '').toLowerCase();
    const name = String(file.name || '').toLowerCase();
    const ext = ((name.match(/\.(gif|png|jpe?g|webp)$/) || [])[1] || '').replace(/^jpg$/, 'jpeg');
    const okType = /^image\/(gif|png|jpe?g|webp)$/.test(type)
      || (!!ext && /^image\/(gif|png|jpeg|webp)$/.test(`image/${ext}`));
    if (!okType) return reject(new Error('只支持 GIF / PNG / JPG / WebP 表情'));
    if (file.size > 6 * 1024 * 1024) return reject(new Error('单个表情别超过 6MB'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('这个表情文件读不出来'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

async function importStickerFiles(files) {
  if (state.stickerUploading) return;
  const list = [...files];
  if (!list.length) return;
  state.stickerUploading = true;
  const btn = $('#sticker-import-btn');
  const oldLabel = btn ? btn.textContent : '';
  let ok = 0;
  let dup = 0;
  let fail = 0;
  try {
    for (let i = 0; i < list.length; i++) {
      if (btn) btn.textContent = `导入中 ${i + 1}/${list.length}…`;
      try {
        const image = await readStickerDataUrl(list[i]);
        const d = await api('/stickers', { method: 'POST', body: { image, name: list[i].name || '' } });
        if (d.duplicate) dup++;
        else if (d.sticker) ok++;
        if (d.sticker && !state.stickers.some((x) => x.id === d.sticker.id)) state.stickers.push(d.sticker);
      } catch (err) {
        fail++;
        console.warn('[sticker import]', list[i]?.name, err);
      }
    }
    state.stickersLoaded = true;
    renderStickerPanel();
    const bits = [];
    if (ok) bits.push(`导入了 ${ok} 个`);
    if (dup) bits.push(`${dup} 个已有`);
    if (fail) bits.push(`${fail} 个没导进去`);
    toast(bits.join('，') || '没有可导入的表情', fail > 0 && ok === 0);
  } finally {
    state.stickerUploading = false;
    if (btn) btn.textContent = oldLabel || '＋ 导入 QQ/微信表情';
  }
}

async function sendSticker(stickerId) {
  if (!state.activeRoomId || state.stickerSending) return;
  const s = state.stickers.find((x) => x.id === stickerId);
  if (!s) return;
  state.stickerSending = true;
  try {
    const d = await api(`/rooms/${state.activeRoomId}/messages`, {
      method: 'POST',
      body: { type: 'sticker', stickerId }
    });
    upsertMessage(d.message, true);
    if (d.syncError) toast(`表情已存本地，没同步出去：${d.syncError}`, true);
  } catch (e) {
    toast(e.message || '表情没发出去', true);
  } finally {
    state.stickerSending = false;
  }
}

async function sendText() {
  const input = $('#msg-input');
  const text = input.value.trim();
  if (!text || !state.activeRoomId) return;
  input.value = '';
  autoGrow(input);
  updateSendBtn();
  try {
    const d = await api(`/rooms/${state.activeRoomId}/messages`, { method: 'POST', body: { type: 'text', text } });
    upsertMessage(d.message, true);
    if (d.syncError) toast(`消息已存本地，没同步出去：${d.syncError}`, true);
  } catch (e) {
    input.value = text;
    autoGrow(input);
    updateSendBtn();
    toast(e.message, true);
  }
}

function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 120) + 'px';
}
function updateSendBtn() {
  const input = $('#msg-input');
  const btn = $('#btn-send');
  if (btn) btn.disabled = !input.value.trim();
}

function sendTyping() {
  if (!state.activeRoomId || !state.ws || state.ws.readyState !== 1) return;
  const now = Date.now();
  if (now - state.typingSentAt < 1200) return;
  state.typingSentAt = now;
  state.ws.send(JSON.stringify({ type: 'typing', roomId: state.activeRoomId }));
}

/* ================= 弹窗 / 抽屉 ================= */
function openModal(html, opts = {}) {
  closeModal();
  const root = $('#modal-root');
  root.innerHTML = `<div class="backdrop"><div class="modal ${opts.cls || ''}">${html}</div></div>`;
  const backdrop = $('.backdrop', root);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });
  $$('.modal-close', root).forEach((b) => b.addEventListener('click', closeModal));
  if (opts.onClose) state.modalCleanup = opts.onClose;
}
function closeModal() {
  $('#modal-root').innerHTML = '';
  if (state.modalCleanup) {
    try { state.modalCleanup(); } catch {}
    state.modalCleanup = null;
  }
}
function modalHead(title) {
  return `<div class="modal-head"><h3>${title}</h3><button class="modal-close" aria-label="关闭">×</button></div>`;
}

function xiaoheiheLinkId(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (!/(^|\.)xiaoheihe\.cn$/i.test(u.hostname)) return '';
    const m = u.pathname.match(/\/link\/(\d+)(?:\/|$)/i) || u.pathname.match(/\/bbs\/link\/(\d+)/i);
    if (m) return m[1];
    for (const k of ['link_id', 'linkid', 'linkId']) {
      const v = u.searchParams.get(k);
      if (v && /^\d+$/.test(v)) return v;
    }
  } catch {}
  return '';
}

function openInAppBrowser(rawUrl) {
  const u = safeUrl(rawUrl);
  if (!u) { toast('这个链接打不开', true); return; }
  if (window.NestUpdate && typeof window.NestUpdate.openInApp === 'function') {
    try {
      window.NestUpdate.openInApp(u);
      return;
    } catch {}
  }
  let host = '内置浏览';
  try { host = new URL(u).hostname || host; } catch {}
  openModal(`<div class="modal-head">
      <h3 class="wm-title">${esc(host)}</h3>
      <div class="wm-actions"><span class="wm-note">软件内打开</span><button class="modal-close" aria-label="关闭">×</button></div>
    </div>
    <div class="wm-frame-wrap">
      <iframe class="wm-frame" src="${esc(u)}" title="${esc(host)}" loading="eager" referrerpolicy="no-referrer" allow="autoplay; encrypted-media; fullscreen; picture-in-picture"></iframe>
    </div>`, { cls: 'web-modal' });
}

function openInAppUrl(rawUrl) {
  const u = safeUrl(rawUrl);
  if (!u) return;
  const hid = xiaoheiheLinkId(u);
  if (hid) {
    openGameDetail(hid).catch(() => {});
    return;
  }
  openInAppBrowser(u);
}

function openSheet(title, items) {
  closeSheet();
  const root = $('#sheet-root');
  root.innerHTML = `<div class="sheet-backdrop"><div class="sheet"><div class="sheet-handle"></div>
    ${title ? `<h3>${title}</h3>` : ''}
    ${items
      .map(
        (it, i) => `<button class="sheet-item" data-i="${i}">
          <span class="si-icon">${it.icon}</span>
          <span style="flex:1;min-width:0"><span>${it.title}</span>${it.sub ? `<small>${it.sub}</small>` : ''}</span>
        </button>`
      )
      .join('')}
  </div></div>`;
  $('.sheet-backdrop', root).addEventListener('click', (e) => {
    if (e.target.classList.contains('sheet-backdrop')) closeSheet();
  });
  $$('.sheet-item', root).forEach((el) =>
    el.addEventListener('click', () => {
      closeSheet();
      const it = items[Number(el.dataset.i)];
      it && it.onClick && it.onClick();
    })
  );
}
function closeSheet() {
  $('#sheet-root').innerHTML = '';
}

/* ================= 群成员 ================= */
async function openChatMembersSheet() {
  if (!state.activeRoomId) return;
  try {
    const d = await api(`/rooms/${state.activeRoomId}`);
    state.activeRoom = d.room;
    const onlineSet = new Set(state.online);
    openSheet(
      `群成员（${d.room.members.length}）`,
      d.room.members.map((m) => ({
        icon: m.avatar,
        title: `${esc(m.nickname)} ${onlineSet.has(m.id) ? '<span style="font-size:11px;color:var(--accent)">在线</span>' : ''}`,
        sub: (m.fields || []).map((f) => fieldOf(f).name).join(' · ') || '还没选领域'
      }))
    );
  } catch (e) {
    toast(e.message, true);
  }
}

/* ================= 分享 B 站视频 ================= */
function openShareVideoSheet() {
  if (!state.activeRoomId) return toast('先进一个聊天房间', true);
  openModal(
    `${modalHead('分享 B 站视频')}
     <div class="modal-body">
       <div class="field">
         <label>粘贴 B 站链接 / BV 号 / 分享文本</label>
         <input class="input" id="sv-input" placeholder="例如 https://b23.tv/xxxx 或 BV1xx411c7mD" autocomplete="off">
       </div>
       <div style="display:flex;gap:8px;flex-wrap:wrap">
         <button class="btn" id="sv-resolve">解析链接</button>
         <button class="btn ghost" id="sv-tosearch">去 B 站搜一个</button>
       </div>
       <div id="sv-result"></div>
     </div>`
  );
  const input = $('#sv-input');
  input.focus();
  $('#sv-resolve').addEventListener('click', () => resolveAndPreview(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') resolveAndPreview(input.value);
  });
  $('#sv-tosearch').addEventListener('click', () => renderBiliSearchInModal('share'));
}

function previewCardHtml(v, withNote = true) {
  return `<div class="preview-card">
      <img src="${esc(v.cover)}" alt="" referrerpolicy="no-referrer">
      <div style="min-width:0">
        <div class="pc-title">${esc(v.title)}</div>
        <div class="pc-meta">UP ${esc(v.author)} · ${fmtDur(v.duration)} · ▶ ${fmtCount(v.stat?.view)}</div>
      </div>
    </div>
    ${withNote ? `<div class="field" style="margin-top:12px"><label>说一句（选填）</label><input class="input" id="sv-note" placeholder="先码住周末看" maxlength="100"></div>` : ''}
    <div style="margin-top:12px;display:flex;justify-content:flex-end">
      <button class="btn" id="sv-send">发到这个房间</button>
    </div>`;
}

async function resolveAndPreview(raw) {
  const box = $('#sv-result');
  const val = String(raw || '').trim();
  if (!val) return toast('先贴个链接或 BV 号', true);
  box.innerHTML = `<div class="loading-row"><span class="spinner"></span>解析中…</div>`;
  try {
    const d = await api('/bilibili/resolve', { method: 'POST', body: { url: val } });
    const v = d.video;
    box.innerHTML = previewCardHtml(v);
    $('#sv-send').addEventListener('click', () => sendVideoToRoom(v.bvid, $('#sv-note')?.value || ''));
  } catch (e) {
    box.innerHTML = `<div class="feed-warning" style="margin-top:12px">${esc(e.message)}</div>`;
  }
}

async function sendVideoToRoom(bvid, note = '') {
  if (!state.activeRoomId) return;
  try {
    const d = await api(`/rooms/${state.activeRoomId}/share-video`, { method: 'POST', body: { bvid, note } });
    upsertMessage(d.message, true);
    closeModal();
    toast('已发到聊天里 🎬');
    if (state.videosLoaded) loadVideos().catch(() => {});
  } catch (e) {
    toast(e.message, true);
  }
}

function renderBiliSearchInModal(mode) {
  openModal(
    `${modalHead('去 B 站搜一个')}
     <div class="modal-body">
       <div class="video-toolbar" style="margin-bottom:10px">
         <input class="input" id="bs-q" placeholder="搜视频：极客湾、装机、电化学…" autocomplete="off">
         <button class="btn" id="bs-go">搜索</button>
       </div>
       <div id="bs-res"><div class="chips" style="margin-top:4px">
         ${['极客湾', '影视飓风', 'AI 大模型', '装机教程', '电化学'].map((k) => `<button class="chip" data-kw="${k}">${k}</button>`).join('')}
       </div></div>
     </div>`,
    { cls: 'player-modal' }
  );
  const q = $('#bs-q');
  const go = async (kw) => {
    const query = (kw ?? q.value).trim();
    if (!query) return;
    q.value = query;
    const box = $('#bs-res');
    box.innerHTML = `<div class="loading-row"><span class="spinner"></span>正在翻 B 站…</div>`;
    try {
      const d = await api(`/bilibili/search?q=${encodeURIComponent(query)}`);
      state.searchResults = d.results || [];
      if (!d.results.length) {
        box.innerHTML = `<div class="empty-box"><p>没搜到，换个词试试</p></div>`;
        return;
      }
      box.innerHTML = d.results.slice(0, 12).map((v) => biliResultHtml(v, mode === 'share' ? 'send' : 'play')).join('');
      bindBiliResults(box, mode);
    } catch (e) {
      box.innerHTML = `<div class="feed-warning">${esc(e.message)}</div>`;
    }
  };
  $('#bs-go').addEventListener('click', () => go());
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  $$('#bs-res [data-kw]').forEach((b) => b.addEventListener('click', () => go(b.dataset.kw)));
}

function biliResultHtml(v, mode = 'play') {
  return `<div class="vres" data-bvid="${esc(v.bvid)}">
    <div class="vr-cover" data-play="1"><img src="${esc(v.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer"><span class="vc-dur">${fmtDur(v.duration)}</span></div>
    <div class="vr-main">
      <div class="vr-title" data-play="1">${esc(v.title)}</div>
      <div class="vr-meta">UP ${esc(v.author)} · ▶ ${fmtCount(v.play)} · ${fmtDur(v.duration)}</div>
      <div class="vr-actions">
        <button class="btn sm ghost" data-act="play">▶ 试看</button>
        ${mode === 'share' ? `<button class="btn sm" data-act="send">发到这个房间</button>` : `<button class="btn sm" data-act="share">分享到群</button>`}
      </div>
    </div>
  </div>`;
}

function bindBiliResults(root, mode) {
  $$('.vres', root).forEach((row) => {
    const bvid = row.dataset.bvid;
    const play = () => {
      const v = state.searchResults.find((x) => x.bvid === bvid) || { bvid, title: $('.vr-title', row)?.textContent || '', author: '', cover: $('img', row)?.src || '', duration: 0, stat: {} };
      openPlayer({ ...v, stat: { view: v.play || 0 } });
    };
    row.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'send') {
        const btn = e.target.closest('[data-act]');
        btn.disabled = true;
        btn.textContent = '发送中…';
        try {
          const d = await api(`/rooms/${state.activeRoomId}/share-video`, { method: 'POST', body: { bvid } });
          upsertMessage(d.message, true);
          closeModal();
          toast('已发到聊天里 🎬');
        } catch (err) {
          toast(err.message, true);
          btn.disabled = false;
          btn.textContent = '发到这个房间';
        }
        return;
      }
      if (act === 'share') {
        const btn = e.target.closest('[data-act]');
        btn.disabled = true;
        try {
          await shareVideoToGroup(bvid);
          btn.textContent = '已分享 ✓';
          btn.disabled = false;
        } catch (err) {
          toast(err.message, true);
          btn.disabled = false;
        }
        return;
      }
      if (act === 'play' || e.target.closest('[data-play]') || e.target.closest('.vr-title')) play();
    });
  });
}

async function shareVideoToGroup(bvid, roomId) {
  const gid = roomId || state.rooms.find((r) => r.type === 'group')?.id || 1;
  const d = await api(`/videos/${bvid}/share`, { method: 'POST', body: { roomId: gid } });
  toast('已分享到「鼠窝大本营」🎬');
  if (state.videosLoaded) loadVideos().catch(() => {});
  return d;
}

/* ================= 播放器 ================= */
/* ================= B站账号 & 播放器 ================= */
function biliAccountName() {
  const a = state.biliAccount?.account;
  return a?.uname || (state.biliAccount?.loggedIn ? 'B站已登录' : '');
}

async function loadBiliAccount(force = false) {
  if (!state.token) return state.biliAccount || { loggedIn: false };
  if (state.biliAccountLoaded && !force) return state.biliAccount;
  if (state.biliAccountPromise && !force) return state.biliAccountPromise;
  state.biliAccountPromise = api(`/bilibili/account${force ? '?refresh=1' : ''}`)
    .then((d) => {
      state.biliAccount = d;
      state.biliAccountLoaded = true;
      refreshBiliAccountUI();
      return d;
    })
    .catch(() => {
      state.biliAccountLoaded = true;
      return state.biliAccount || { loggedIn: false };
    })
    .finally(() => {
      state.biliAccountPromise = null;
    });
  return state.biliAccountPromise;
}

function refreshBiliAccountUI() {
  updateBiliAccountBtn();
  updateBiliMeCard();
  if (typeof state.biliPlayerAccountRender === 'function') state.biliPlayerAccountRender();
}

function updateBiliAccountBtn() {
  const btn = $('#bili-account-btn');
  if (!btn) return;
  const info = state.biliAccount;
  if (info?.loggedIn) {
    btn.innerHTML = `<span class="bili-dot on"></span><span class="bili-acc-name">${esc(biliAccountName())}</span>`;
    btn.classList.add('logged');
    btn.title = 'B站账号已登录';
  } else {
    btn.innerHTML = `<span class="bili-dot"></span><span>${state.biliAccountLoaded ? '登录 B站账号' : 'B站账号'}</span>`;
    btn.classList.remove('logged');
    btn.title = '登录 B站账号解锁高清与弹幕';
  }
}

function biliMeCardBodyHtml() {
  const info = state.biliAccount;
  if (!state.biliAccountLoaded || !info) {
    return `<div class="sub">正在检查 B站账号状态…</div>`;
  }
  if (info.loggedIn) {
    const a = info.account || {};
    const face = a.face ? `<img class="bili-ava" src="${esc(a.face)}" alt="" referrerpolicy="no-referrer" loading="lazy">` : `<div class="bili-ava ph">📺</div>`;
    return `<div class="bili-me-row">
      ${face}
      <div class="bili-me-info">
        <strong>${esc(a.uname || 'B站用户')}${a.vip ? ' <span class="vip-tag">大会员</span>' : ''}</strong>
        <span>UID ${esc(String(a.mid || '-'))} · 登录态已保存，窝里共用</span>
      </div>
      <button class="btn ghost sm" id="bili-me-logout" type="button">退出</button>
    </div>`;
  }
  return `<div class="sub">扫码登录 B站账号，窝里所有哥们看 B站视频都会带上登录态：清晰度解锁到 1080P / 4K，弹幕也能正常刷。</div>
    <button class="btn sm" id="bili-me-login" type="button">扫码登录 B站</button>`;
}

function bindBiliMeCard() {
  const loginBtn = $('#bili-me-login');
  if (loginBtn) loginBtn.onclick = () => openBiliLoginModal();
  const logoutBtn = $('#bili-me-logout');
  if (logoutBtn) logoutBtn.onclick = async () => {
    await doBiliLogout();
  };
}

function updateBiliMeCard() {
  const body = $('#bili-me-body');
  if (!body) return;
  body.innerHTML = biliMeCardBodyHtml();
  bindBiliMeCard();
}

async function doBiliLogout() {
  try {
    await api('/bilibili/logout', { method: 'POST', body: {} });
  } catch (e) {
    toast(e.message || '退出失败', true);
    return;
  }
  state.biliAccount = { loggedIn: false, account: null };
  state.biliAccountLoaded = true;
  refreshBiliAccountUI();
  toast('已退出 B站账号');
}

async function openBiliLoginModal(afterLogin) {
  let info = state.biliAccount;
  if (!state.biliAccountLoaded) info = await loadBiliAccount().catch(() => null);
  if (info?.loggedIn) openBiliAccountModal(afterLogin);
  else startBiliQrModal(afterLogin);
}

function openBiliAccountModal(afterLogin) {
  const info = state.biliAccount || {};
  const a = info.account || {};
  const face = a.face ? `<img class="bili-ava lg" src="${esc(a.face)}" alt="" referrerpolicy="no-referrer">` : `<div class="bili-ava lg ph">📺</div>`;
  openModal(
    `${modalHead('B站账号')}
     <div class="modal-body bili-login-body">
       <div class="bili-acc-card">
         ${face}
         <div class="bili-me-info">
           <strong>${esc(a.uname || 'B站用户')}${a.vip ? ' <span class="vip-tag">大会员</span>' : ''}</strong>
           <span>UID ${esc(String(a.mid || '-'))}</span>
           <span class="bili-acc-ok">${info.loggedIn ? '已登录 · 高清与弹幕已解锁' : ''}</span>
         </div>
       </div>
       <div class="bili-login-hint">这个 B站账号保存在窝里，所有哥们看视频共用；退出后恢复未登录状态。</div>
       <div class="bili-login-actions">
         <button class="btn ghost sm" id="bili-acc-logout" type="button" style="color:var(--red);border-color:rgba(255,107,107,.3)">退出 B站账号</button>
         <button class="btn sm" id="bili-acc-done" type="button">好了</button>
       </div>
     </div>`,
    { cls: 'bili-login-modal' }
  );
  $('#bili-acc-logout')?.addEventListener('click', async () => {
    await doBiliLogout();
    closeModal();
  });
  $('#bili-acc-done')?.addEventListener('click', () => {
    closeModal();
    if (typeof afterLogin === 'function') afterLogin();
  });
}

function startBiliQrModal(afterLogin) {
  let alive = true;
  let timer = null;
  let polling = false;
  let currentKey = '';
  const cleanup = () => {
    alive = false;
    if (timer) clearInterval(timer);
    timer = null;
  };
  openModal(
    `${modalHead('登录 B站账号')}
     <div class="modal-body bili-login-body">
       <div class="bili-login-hint">打开 <strong>哔哩哔哩 App</strong> → 右上角「扫一扫」，扫码后在手机上点确认。登录后窝里所有哥们看 B站视频都会带上这个账号。</div>
       <div class="bili-qr-wrap">
         <div class="bili-qr-box" id="bili-qr-box"><div class="bili-qr-loading"><span class="spinner"></span><span>生成二维码…</span></div></div>
         <div class="bili-login-status" id="bili-login-status">正在生成二维码…</div>
         <button class="btn ghost sm" id="bili-qr-refresh" type="button" hidden>刷新二维码</button>
       </div>
       <div class="bili-login-foot">
         <span>二维码 3 分钟内有效 · 登录态保存在窝的服务器上</span>
         <button class="btn ghost sm modal-close" type="button">取消</button>
       </div>
     </div>`,
    { cls: 'bili-login-modal', onClose: cleanup }
  );

  async function refreshQr() {
    if (!alive) return;
    if (timer) clearInterval(timer);
    timer = null;
    polling = false;
    const box = $('#bili-qr-box');
    const st = $('#bili-login-status');
    const rb = $('#bili-qr-refresh');
    if (!box || !st) return;
    rb.hidden = true;
    st.classList.remove('scanned');
    st.textContent = '正在生成二维码…';
    box.innerHTML = `<div class="bili-qr-loading"><span class="spinner"></span><span>生成二维码…</span></div>`;
    try {
      const d = await api('/bilibili/login/qr', { method: 'POST', body: {} });
      if (!alive) return;
      currentKey = d.qrcodeKey;
      if (typeof window.qrcode !== 'function') throw new Error('二维码组件没加载出来');
      const qr = window.qrcode(0, 'M');
      qr.addData(d.url);
      qr.make();
      const svg = qr.createSvgTag({ cellSize: 6, margin: 8, scalable: true });
      box.innerHTML = `<div class="bili-qr-svg">${svg}</div>`;
      const svgEl = $('svg', box);
      if (svgEl) {
        svgEl.removeAttribute('width');
        svgEl.removeAttribute('height');
        svgEl.setAttribute('width', '100%');
        svgEl.setAttribute('height', '100%');
        svgEl.setAttribute('aria-label', 'B站登录二维码');
      }
      st.textContent = '用 B站 App 扫一扫';
      timer = setInterval(async () => {
        if (!alive || polling) return;
        polling = true;
        try {
          const r = await api(`/bilibili/login/poll?key=${encodeURIComponent(currentKey)}`);
          if (!alive) return;
          if (r.status === 'ok') {
            if (timer) clearInterval(timer);
            timer = null;
            state.biliAccount = { loggedIn: true, account: r.account || { uname: 'B站用户', mid: 0, face: '' } };
            state.biliAccountLoaded = true;
            refreshBiliAccountUI();
            st.classList.add('scanned');
            st.textContent = `登录成功${r.account?.uname ? '：' + r.account.uname : ''}`;
            toast(`B站账号已登录${r.account?.uname ? '：' + r.account.uname : ''}`);
            setTimeout(() => {
              if (!alive) return;
              closeModal();
              if (typeof afterLogin === 'function') afterLogin();
            }, 650);
          } else if (r.status === 'scanned') {
            st.classList.add('scanned');
            st.textContent = '已扫码，请在手机上点「确认登录」';
          } else if (r.status === 'expired') {
            if (timer) clearInterval(timer);
            timer = null;
            st.classList.remove('scanned');
            st.textContent = '二维码过期了，点下面刷新';
            rb.hidden = false;
          }
        } catch (e) {
          if (!alive) return;
          if (/失效|过期|没登录/.test(e.message || '')) {
            if (timer) clearInterval(timer);
            timer = null;
            st.textContent = e.message;
            rb.hidden = false;
          }
        } finally {
          polling = false;
        }
      }, 1600);
    } catch (e) {
      if (!alive) return;
      box.innerHTML = `<div class="bili-qr-err">${esc(e.message || '二维码生成失败')}</div>`;
      st.textContent = '刷新一下再试';
      rb.hidden = false;
    }
  }
  $('#bili-qr-refresh')?.addEventListener('click', refreshQr);
  refreshQr();
}

function biliDmColor(n) {
  const c = Number(n) || 16777215;
  if (c <= 0) return '#ffffff';
  const r = (c >> 16) & 255;
  const g = (c >> 8) & 255;
  const b = c & 255;
  if (r + g + b < 190) return '#f2f3f5';
  return '#' + c.toString(16).padStart(6, '0');
}

function createBiliDanmaku(canvas, video, itemsInput, enabled) {
  const ctx = canvas.getContext('2d');
  let items = Array.isArray(itemsInput) ? itemsInput : [];
  let enabledNow = !!enabled;
  let destroyed = false;
  let raf = 0;
  let W = 1;
  let H = 1;
  let dpr = 1;
  let fontSize = 20;
  let lineH = 28;
  let laneCount = 1;
  let active = [];
  let lanes = [];
  let topSlots = [];
  let botSlots = [];
  let idx = 0;
  let lastT = -1;
  let ro = null;

  function lowerBound(t) {
    let lo = 0;
    let hi = items.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (items[mid][0] < t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function reset() {
    active = [];
    lanes = [];
    topSlots = [];
    botSlots = [];
    lastT = -1;
    const t = video.currentTime || 0;
    idx = lowerBound(Math.max(0, t - 0.05));
  }

  function resize() {
    const host = canvas.parentElement;
    if (!host) return;
    const r = host.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(1, Math.round(r.width));
    H = Math.max(1, Math.round(r.height));
    const cw = Math.round(W * dpr);
    const ch = Math.round(H * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fontSize = Math.max(15, Math.min(26, Math.round(W / 44)));
    lineH = fontSize + 9;
    laneCount = Math.max(1, Math.floor((H - 8) / lineH));
    lanes = [];
    topSlots = [];
    botSlots = [];
  }

  function spawn(it, t) {
    const mode = Number(it[1]) || 1;
    const text = String(it[3] || '');
    if (!text) return;
    ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif`;
    const w = ctx.measureText(text).width;
    const color = biliDmColor(it[2]);
    if (mode === 4 || mode === 5) {
      const slots = mode === 5 ? topSlots : botSlots;
      const maxSlots = mode === 5 ? 3 : 2;
      for (let i = 0; i < maxSlots; i++) {
        if (!slots[i] || slots[i].freeAt <= t) {
          slots[i] = { freeAt: t + 4.2 };
          active.push({ text, color, w, start: t, dur: 4.0, kind: 'fixed', slot: i, top: mode === 5 });
          return;
        }
      }
      return;
    }
    const speed = W / 7.2;
    const gap = 26;
    for (let i = 0; i < laneCount; i++) {
      if (!lanes[i] || lanes[i].freeAt <= t) {
        lanes[i] = { freeAt: t + (w + gap) / speed };
        active.push({
          text,
          color,
          w,
          start: t,
          dur: (W + w) / speed,
          kind: 'scroll',
          lane: i,
          reverse: mode === 6
        });
        return;
      }
    }
  }

  function frame() {
    if (destroyed) return;
    raf = requestAnimationFrame(frame);
    if (!enabledNow) {
      ctx.clearRect(0, 0, W, H);
      active = [];
      lastT = -1;
      return;
    }
    const t = video.currentTime || 0;
    if (lastT < 0 || t < lastT - 0.25 || t > lastT + 2.5) {
      reset();
      lastT = t;
    }
    while (idx < items.length && items[idx][0] <= t + 0.02) {
      const it = items[idx++];
      if (it[0] < t - 0.9) continue;
      spawn(it, t);
    }
    ctx.clearRect(0, 0, W, H);
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const keep = [];
    for (const b of active) {
      const dt = t - b.start;
      if (dt < 0) {
        keep.push(b);
        continue;
      }
      if (dt > b.dur) continue;
      const y =
        b.kind === 'fixed'
          ? b.top
            ? 12 + b.slot * lineH + fontSize / 2
            : H - 12 - b.slot * lineH - fontSize / 2
          : 10 + (b.lane % laneCount) * lineH + fontSize / 2;
      let x;
      if (b.kind === 'fixed') x = Math.max(4, (W - b.w) / 2);
      else if (b.reverse) x = -b.w + (W + b.w) * (dt / b.dur);
      else x = W - (W + b.w) * (dt / b.dur);
      ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.globalAlpha = 0.94;
      ctx.lineWidth = Math.max(2, fontSize * 0.16);
      ctx.strokeStyle = 'rgba(0,0,0,0.82)';
      ctx.strokeText(b.text, x, y);
      ctx.fillStyle = b.color;
      ctx.fillText(b.text, x, y);
      keep.push(b);
    }
    active = keep;
    lastT = t;
  }

  resize();
  reset();
  if (window.ResizeObserver && canvas.parentElement) {
    ro = new ResizeObserver(() => resize());
    ro.observe(canvas.parentElement);
  }
  raf = requestAnimationFrame(frame);

  return {
    setItems(arr) {
      items = Array.isArray(arr) ? arr : [];
      reset();
    },
    setEnabled(v) {
      enabledNow = !!v;
      reset();
      if (!enabledNow) ctx.clearRect(0, 0, W, H);
    },
    stop() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
      try {
        ctx.clearRect(0, 0, W, H);
      } catch {}
    }
  };
}

async function openPlayer(v, opts = {}) {
  const bvid = v.bvid;
  if (!/^BV[0-9A-Za-z]{10}$/.test(bvid || '')) return toast('视频编号不对', true);
  const resolvedVideo = { ...v };
  if (!resolvedVideo.aid || !resolvedVideo.cid) {
    try {
      const d = await api('/bilibili/resolve', { method: 'POST', body: { bvid } });
      Object.assign(resolvedVideo, d.video);
    } catch (e) {
      toast(e.message || '解析视频失败', true);
    }
  }
  const initialQn = opts.qn !== undefined ? Number(opts.qn) || 0 : state.biliQn || 0;
  let disposed = false;
  let dashPlayer = null;
  let blobUrl = '';
  let dmEngine = null;
  let dmPromise = null;
  let currentPlay = null;
  let currentQualities = [];
  let currentQn = initialQn;
  let loadSeq = 0;
  let pendingSeek = 0;
  let currentParts = [];
  let partIndex = 0;
  let lastWasMp4Fallback = false;

  const videoEl = () => $('#bili-video');

  function destroyDash() {
    if (dashPlayer) {
      try {
        dashPlayer.reset();
      } catch {}
      dashPlayer = null;
    }
    if (blobUrl) {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {}
      blobUrl = '';
    }
  }

  function cleanupPlayer() {
    disposed = true;
    loadSeq++;
    destroyDash();
    if (dmEngine) {
      dmEngine.stop();
      dmEngine = null;
    }
    const el = videoEl();
    if (el) {
      try {
        el.pause();
        el.removeAttribute('src');
        el.load();
      } catch {}
    }
    if (state.biliPlayerAccountRender === renderAccountRow) state.biliPlayerAccountRender = null;
  }

  openModal(
    `<div class="player-shell bili-shell">
       <div class="bili-stage" id="bili-stage">
         <video id="bili-video" playsinline controls preload="metadata" ${resolvedVideo.cover ? `poster="${esc(resolvedVideo.cover)}"` : ''}></video>
         <canvas id="bili-dm-canvas" class="bili-dm-canvas"></canvas>
         <div class="bili-loading" id="bili-loading"><span class="spinner"></span><span>正在取流…</span></div>
         <div class="bili-error" id="bili-error" hidden></div>
         <div class="bili-topbar">
           <div class="bili-topbar-left">
             <button class="bili-chip" id="bili-quality-btn" type="button" disabled>清晰度</button>
             <button class="bili-chip" id="bili-dm-toggle" type="button">弹幕 ${state.biliDmOn ? '开' : '关'}</button>
           </div>
           <button class="bili-chip" id="bili-fs-btn" type="button">全屏</button>
           <div class="bili-menu" id="bili-quality-menu" hidden></div>
         </div>
       </div>
     </div>
     <div class="player-info">
       <h3>${esc(resolvedVideo.title || 'B站视频')}</h3>
       <div class="player-meta">
         ${resolvedVideo.author ? `<span>UP ${esc(resolvedVideo.author)}</span>` : ''}
         ${resolvedVideo.stat?.view ? `<span>▶ ${fmtCount(resolvedVideo.stat.view)}</span>` : ''}
         ${resolvedVideo.duration ? `<span>⏱ ${fmtDur(resolvedVideo.duration)}</span>` : ''}
         ${resolvedVideo.tname ? `<span>${esc(resolvedVideo.tname)}</span>` : ''}
       </div>
       <div class="bili-account-row" id="bili-player-account"></div>
       <div class="player-actions">
         <button class="btn sm" id="pl-share">分享到群里</button>
         <a class="btn ghost sm" href="https://www.bilibili.com/video/${bvid}" target="_blank" rel="noopener noreferrer">在 B 站打开 ↗</a>
         <button class="btn ghost sm" id="pl-close">关闭</button>
       </div>
     </div>`,
    { cls: 'player-modal bili-player-modal', onClose: cleanupPlayer }
  );

  const video = videoEl();
  const stage = $('#bili-stage');
  const canvas = $('#bili-dm-canvas');
  const loadingEl = $('#bili-loading');
  const errBox = $('#bili-error');
  const qualityBtn = $('#bili-quality-btn');
  const qualityMenu = $('#bili-quality-menu');
  const dmBtn = $('#bili-dm-toggle');

  dmEngine = createBiliDanmaku(canvas, video, [], state.biliDmOn);

  function updateDmBtn() {
    if (dmBtn) dmBtn.textContent = `弹幕 ${state.biliDmOn ? '开' : '关'}`;
  }

  function ensureDanmaku() {
    if (dmPromise) return dmPromise;
    const cid = Number(currentPlay?.cid) || Number(resolvedVideo.cid) || 0;
    if (!cid) return Promise.resolve();
    dmPromise = api(`/bilibili/danmaku?cid=${encodeURIComponent(cid)}&bvid=${encodeURIComponent(bvid)}`)
      .then((d) => {
        if (disposed) return;
        if (dmEngine && Array.isArray(d.items)) dmEngine.setItems(d.items);
      })
      .catch(() => {
        if (dmEngine && state.biliDmOn) dmEngine.setEnabled(true);
      });
    return dmPromise;
  }

  function renderAccountRow() {
    const box = $('#bili-player-account');
    if (!box) return;
    const info = state.biliAccount;
    if (info?.loggedIn) {
      const a = info.account || {};
      box.innerHTML = `<div class="bili-acc-inline">
        <span class="bili-dot on"></span>
        <span><strong>B站：${esc(a.uname || '已登录')}</strong>${a.vip ? ' <span class="vip-tag">大会员</span>' : ''}</span>
        <span class="bili-acc-hint">${currentPlay?.mode === 'dash' ? 'DASH 高清已启用' : '已带登录态'}</span>
        <button class="bili-acc-link" id="bili-player-acc-btn" type="button">账号</button>
      </div>`;
      $('#bili-player-acc-btn')?.addEventListener('click', () => openBiliLoginModal(() => openPlayer(resolvedVideo)));
    } else {
      const qShort = currentPlay?.qualityShort || '';
      box.innerHTML = `<div class="bili-acc-inline">
        <span class="bili-dot"></span>
        <span>未登录 B站${qShort ? ` · 当前 ${esc(qShort)}` : ''}</span>
        <button class="btn ghost sm" id="bili-player-login" type="button">扫码登录 B站解锁 1080P / 4K</button>
      </div>`;
      $('#bili-player-login')?.addEventListener('click', () => openBiliLoginModal(() => openPlayer(resolvedVideo)));
    }
  }
  state.biliPlayerAccountRender = renderAccountRow;

  function showPlayerError(msg) {
    if (!errBox || disposed) return;
    errBox.hidden = false;
    errBox.innerHTML = `<div class="bili-err-box">
      <div class="bili-err-msg">${esc(msg || '视频加载失败')}</div>
      <div class="bili-err-actions">
        <button class="btn sm" id="bili-retry" type="button">重试</button>
        <button class="btn ghost sm" id="bili-err-login" type="button">${state.biliAccount?.loggedIn ? '切换 B站账号' : '登录 B站账号'}</button>
        <a class="btn ghost sm" href="https://www.bilibili.com/video/${bvid}" target="_blank" rel="noopener noreferrer">去 B站看 ↗</a>
      </div>
    </div>`;
    $('#bili-retry')?.addEventListener('click', () => {
      errBox.hidden = true;
      loadBiliPlay(currentQn, {});
    });
    $('#bili-err-login')?.addEventListener('click', () => openBiliLoginModal(() => openPlayer(resolvedVideo)));
  }

  function renderQualityMenu(d) {
    if (!qualityMenu) return;
    if (Array.isArray(d.qualities) && d.qualities.length) currentQualities = d.qualities;
    const list = currentQualities.length
      ? currentQualities
      : [{ id: d.quality, label: d.qualityLabel || '默认清晰度', short: d.qualityShort || '清晰度' }];
    qualityMenu.innerHTML =
      list
        .map(
          (q) =>
            `<button class="bili-menu-item ${Number(q.id) === Number(d.quality) ? 'on' : ''}" data-qn="${q.id}" type="button">${esc(q.label || q.short || String(q.id))}</button>`
        )
        .join('') +
      (state.biliAccount?.loggedIn
        ? ''
        : `<button class="bili-menu-item bili-menu-login" id="bili-menu-login" type="button">登录 B站解锁 1080P / 4K</button>`);
    qualityMenu.querySelectorAll('[data-qn]').forEach((b) =>
      b.addEventListener('click', () => {
        const qn = Number(b.dataset.qn);
        qualityMenu.hidden = true;
        if (!qn || qn === Number(currentPlay?.quality)) return;
        state.biliQn = qn;
        localStorage.setItem('nest_bili_qn', String(qn));
        const at = video.currentTime || 0;
        loadBiliPlay(qn, { keepTime: true, at });
      })
    );
    $('#bili-menu-login')?.addEventListener('click', () => {
      qualityMenu.hidden = true;
      openBiliLoginModal(() => openPlayer(resolvedVideo));
    });
  }

  function finishPlay(d, seq, startAt, opts2) {
    currentPlay = d;
    if (d.cid) resolvedVideo.cid = d.cid;
    if (d.qualities?.length) currentQualities = d.qualities;
    renderQualityMenu(d);
    if (qualityBtn) {
      qualityBtn.textContent = d.qualityShort || d.qualityLabel || '清晰度';
      qualityBtn.disabled = false;
      qualityBtn.title = `当前 ${d.qualityLabel || d.qualityShort || ''}，点击切换`;
    }
    renderAccountRow();
    pendingSeek = startAt > 1 ? startAt : 0;
    const onMeta = () => {
      if (pendingSeek > 0) {
        try {
          const maxT = Number.isFinite(video.duration) && video.duration > 0 ? Math.max(0, video.duration - 0.2) : pendingSeek;
          video.currentTime = Math.min(pendingSeek, maxT);
        } catch {}
      }
      pendingSeek = 0;
    };
    video.addEventListener('loadedmetadata', onMeta, { once: true });

    if (d.mode === 'dash' && d.mpd) {
      if (!window.dashjs) {
        destroyDash();
        loadBiliPlay(currentQn, { ...opts2, mp4: true, keepTime: true, at: startAt });
        return;
      }
      try {
        blobUrl = URL.createObjectURL(new Blob([d.mpd], { type: 'application/dash+xml' }));
        const p = window.dashjs.MediaPlayer().create();
        dashPlayer = p;
        try {
          p.updateSettings({ debug: { logLevel: (window.dashjs.Debug && window.dashjs.Debug.LOG_LEVEL_NONE) || 0 } });
        } catch {}
        let fallbackTried = false;
        p.on('error', () => {
          if (disposed || seq !== loadSeq || fallbackTried) return;
          fallbackTried = true;
          const at = video.currentTime || startAt || 0;
          destroyDash();
          loadBiliPlay(currentQn, { ...opts2, mp4: true, keepTime: true, at });
        });
        p.initialize(video, blobUrl, true);
        video.play().catch(() => {});
      } catch (e) {
        destroyDash();
        loadBiliPlay(currentQn, { ...opts2, mp4: true, keepTime: true, at: startAt });
        return;
      }
    } else if (d.mode === 'mp4' && d.urls?.length) {
      currentParts = d.urls.slice();
      partIndex = 0;
      video.src = currentParts[0];
      try {
        video.load();
      } catch {}
      video.play().catch(() => {});
    } else {
      showPlayerError('B站没有返回可播放的格式');
      return;
    }
    ensureDanmaku();
  }

  async function loadBiliPlay(qn, opts2 = {}) {
    if (disposed) return;
    const seq = ++loadSeq;
    const loading = $('#bili-loading');
    const box = $('#bili-error');
    const qbtn = $('#bili-quality-btn');
    const menu = $('#bili-quality-menu');
    if (loading) loading.hidden = false;
    if (box) {
      box.hidden = true;
      box.innerHTML = '';
    }
    if (qbtn) qbtn.disabled = true;
    if (menu) menu.hidden = true;
    const at = opts2.keepTime ? Number(opts2.at) || video.currentTime || 0 : 0;
    lastWasMp4Fallback = !!opts2.mp4;
    destroyDash();
    currentParts = [];
    partIndex = 0;
    try {
      const body = {
        bvid,
        cid: Number(resolvedVideo.cid) || 0,
        qn: qn || 0,
        origin: location.origin
      };
      if (opts2.mp4) body.mode = 'mp4';
      const d = await api('/bilibili/play', { method: 'POST', body });
      if (disposed || seq !== loadSeq) return;
      if (d.cid) resolvedVideo.cid = d.cid;
      finishPlay(d, seq, at, opts2);
    } catch (e) {
      if (disposed || seq !== loadSeq) return;
      if (loading) loading.hidden = true;
      showPlayerError(e.message || '视频加载失败');
    }
  }

  video.addEventListener('playing', () => {
    if (loadingEl) loadingEl.hidden = true;
    if (errBox) errBox.hidden = true;
  });
  video.addEventListener('canplay', () => {
    if (loadingEl) loadingEl.hidden = true;
  });
  video.addEventListener('loadeddata', () => {
    if (loadingEl) loadingEl.hidden = true;
  });
  video.addEventListener('ended', () => {
    if (partIndex + 1 < currentParts.length) {
      partIndex++;
      video.src = currentParts[partIndex];
      video.play().catch(() => {});
    }
  });
  video.addEventListener('error', () => {
    if (disposed || !currentPlay || currentPlay.mode === 'dash') return;
    if (loadingEl) loadingEl.hidden = true;
    showPlayerError('视频流加载失败，点「重试」再试一次');
  });

  qualityBtn?.addEventListener('click', () => {
    if (!qualityMenu || qualityBtn.disabled) return;
    qualityMenu.hidden = !qualityMenu.hidden;
  });
  stage?.addEventListener('click', (e) => {
    if (!qualityMenu || qualityMenu.hidden) return;
    if (e.target.closest('#bili-quality-menu') || e.target.closest('#bili-quality-btn')) return;
    qualityMenu.hidden = true;
  });
  dmBtn?.addEventListener('click', () => {
    state.biliDmOn = !state.biliDmOn;
    localStorage.setItem('nest_bili_dm', state.biliDmOn ? '1' : '0');
    updateDmBtn();
    if (dmEngine) dmEngine.setEnabled(state.biliDmOn);
    if (state.biliDmOn) ensureDanmaku();
  });
  $('#bili-fs-btn')?.addEventListener('click', () => {
    const el = stage;
    if (!el) return;
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen || (() => {})).call(document);
    } else {
      const fn = el.requestFullscreen || el.webkitRequestFullscreen;
      if (fn) fn.call(el).catch?.(() => {});
      else toast('这个环境不支持全屏', true);
    }
  });
  $('#pl-close')?.addEventListener('click', closeModal);
  $('#pl-share')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await shareVideoToGroup(bvid);
      btn.textContent = '已分享 ✓';
    } catch (err) {
      toast(err.message, true);
      btn.textContent = '分享到群里';
      btn.disabled = false;
    }
  });

  updateDmBtn();
  renderAccountRow();
  if (!state.biliAccountLoaded) loadBiliAccount().catch(() => {});
  loadBiliPlay(initialQn, {});
}

/* ================= 视频 Tab ================= */
async function loadVideos() {
  try {
    const d = await api('/videos');
    state.videos = d.videos;
    state.videosLoaded = true;
    if (state.tab === 'video') renderVideoBody();
  } catch (e) {
    if (state.tab === 'video') {
      $('#video-body') && ($('#video-body').innerHTML = `<div class="feed-warning">${esc(e.message)}</div>`);
    }
  }
}

function renderVideoView() {
  const view = $('#view-video');
  if (!view.dataset.ready) {
    view.innerHTML = `
      <div class="page">
        <header class="page-head">
          <div><h1>🎬 鼠窝影院</h1><p>B 站视频直接在线播，不用再跳出去</p></div>
          <div class="video-head-right">
            <button class="bili-account-btn" id="bili-account-btn" type="button">B站账号</button>
            <div class="seg" id="video-seg">
              <button data-mode="shared" class="${state.videoMode === 'shared' ? 'active' : ''}">窝里分享</button>
              <button data-mode="search" class="${state.videoMode === 'search' ? 'active' : ''}">B站搜索</button>
            </div>
          </div>
        </header>
        <div id="video-body"><div class="loading-row"><span class="spinner"></span>搬视频中…</div></div>
      </div>`;
    view.dataset.ready = '1';
    $$('#video-seg button').forEach((b) =>
      b.addEventListener('click', () => {
        state.videoMode = b.dataset.mode;
        $$('#video-seg button').forEach((x) => x.classList.toggle('active', x === b));
        renderVideoBody();
      })
    );
    $('#bili-account-btn')?.addEventListener('click', () => openBiliLoginModal());
  }
  updateBiliAccountBtn();
  if (!state.biliAccountLoaded) loadBiliAccount().catch(() => {});
  if (!state.videosLoaded) loadVideos();
  else renderVideoBody();
}

function renderVideoBody() {
  const box = $('#video-body');
  if (!box) return;
  if (state.videoMode === 'shared') {
    const q = state.videoFilter.trim().toLowerCase();
    const list = state.videos.filter((v) => !q || `${v.title} ${v.author}`.toLowerCase().includes(q));
    box.innerHTML = `
      <div class="video-toolbar">
        <input class="input" id="vf-input" placeholder="在窝里分享过的视频里搜…" value="${esc(state.videoFilter)}">
        <span style="align-self:center;color:var(--faint);font-size:12px">共 ${state.videos.length} 个视频</span>
      </div>
      ${list.length ? `<div class="vgrid">${list.map(videoCardHtml).join('')}</div>` : `<div class="empty-box"><div class="em">📺</div><h3>${state.videos.length ? '没搜到' : '窝里还没有视频'}</h3><p>${state.videos.length ? '换个关键词试试' : '去「B站搜索」找一个，或者直接在群里贴 B 站链接'}</p></div>`}`;
    const inp = $('#vf-input');
    inp.addEventListener('input', () => {
      state.videoFilter = inp.value;
      const pos = inp.selectionStart;
      renderVideoBody();
      const next = $('#vf-input');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });
    $$('.vitem', box).forEach((el) => {
      const bvid = el.dataset.bvid;
      const v = state.videos.find((x) => x.bvid === bvid);
      const open = () => v && openPlayer({ ...v, stat: v.stat });
      $('.vi-cover', el)?.addEventListener('click', open);
      $('.vi-title', el)?.addEventListener('click', open);
      $('[data-act="share"]', el)?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        try { await shareVideoToGroup(bvid); btn.textContent = '已分享 ✓'; }
        catch (err) { toast(err.message, true); btn.disabled = false; }
      });
    });
    return;
  }

  // B站搜索
  box.innerHTML = `
    <div class="video-toolbar">
      <input class="input" id="vs-q" placeholder="搜 B 站视频：极客湾、装机、电化学、AI…" value="${esc(state.searchQuery)}" autocomplete="off">
      <button class="btn" id="vs-go">${state.searchLoading ? '搜索中…' : '搜索'}</button>
    </div>
    <div id="vs-res"></div>`;
  const qInput = $('#vs-q');
  const resBox = $('#vs-res');
  $('#vs-go').addEventListener('click', () => doBiliSearch(qInput.value));
  qInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doBiliSearch(qInput.value); });

  if (state.searchLoading) {
    resBox.innerHTML = `<div class="loading-row"><span class="spinner"></span>正在翻 B 站…</div>`;
  } else if (state.searchError) {
    resBox.innerHTML = `<div class="feed-warning">${esc(state.searchError)}</div>`;
  } else if (state.searchResults.length) {
    resBox.innerHTML = state.searchResults.slice(0, 18).map((v) => biliResultHtml(v, 'play')).join('');
    bindBiliResults(resBox, 'play');
  } else if (state.searchQuery) {
    resBox.innerHTML = `<div class="empty-box"><div class="em">🔍</div><h3>没搜到</h3><p>换一个关键词试试</p></div>`;
  } else {
    resBox.innerHTML = `<div class="empty-box"><div class="em">📡</div><h3>想看点啥？</h3><p>搜到直接试看，顺手分享到群里</p>
      <div class="chips" style="justify-content:center">${['极客湾', '影视飓风', 'AI 大模型', '装机教程', '电化学'].map((k) => `<button class="chip" data-kw="${k}">${k}</button>`).join('')}</div></div>`;
    $$('[data-kw]', resBox).forEach((b) => b.addEventListener('click', () => doBiliSearch(b.dataset.kw)));
  }
}

function videoCardHtml(v) {
  const who = v.sharedBy || {};
  return `<div class="vitem" data-bvid="${esc(v.bvid)}">
    <div class="vi-cover">
      ${v.cover ? `<img src="${esc(v.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
      <span class="vc-play"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>
      <span class="vc-dur">${fmtDur(v.duration)}</span>
    </div>
    <div class="vi-info">
      <div class="vi-title">${esc(v.title)}</div>
      <div class="vi-meta"><span style="color:var(--accent-2)">UP ${esc(v.author || '')}</span><span>·</span><span>▶ ${fmtCount(v.stat?.view)}</span></div>
      <div class="vi-foot">
        <div class="vi-who">${avatarHtml(who, 'sm')}<span>${esc(who.nickname || '窝友')} · ${fmtRel(v.sharedAt)} · ${v.shareCount} 次分享</span></div>
        <button class="btn sm ghost" data-act="share">再分享</button>
      </div>
    </div>
  </div>`;
}

async function doBiliSearch(kw) {
  const q = String(kw || '').trim();
  if (!q) return toast('输入点关键词', true);
  state.searchQuery = q;
  state.searchLoading = true;
  state.searchError = '';
  renderVideoBody();
  try {
    const d = await api(`/bilibili/search?q=${encodeURIComponent(q)}`);
    state.searchResults = d.results || [];
  } catch (e) {
    state.searchError = e.message;
    state.searchResults = [];
  }
  state.searchLoading = false;
  state.searchResults.forEach((r) => { r.title = r.title || ''; });
  // 供 bindBiliResults 按 bvid 查详情
  if (state.tab === 'video') renderVideoBody();
}

/* ================= 进展 / 速递 ================= */
function digestAllItems() {
  if (!state.digest) return [];
  const s = state.digest.sections || {};
  return [
    ...(s.paper || []).map((x) => ({ ...x, _kind: 'paper' })),
    ...(s.wechat || []).map((x) => ({ ...x, _kind: 'wechat' })),
    ...(s.tech || []).map((x) => ({ ...x, _kind: 'tech' }))
  ];
}

async function loadDigest(silent = false) {
  try {
    const d = await api('/digest');
    state.digest = d.digest;
    state.fetchInfo = d.fetch;
    renderRadarState();
    updateDigestDot();
    if (state.tab === 'digest') renderDigest();
    if (!silent && state.digest && state.digest.read === false) {
      api('/digest/read', { method: 'POST', body: { date: state.digest.date } }).catch(() => {});
      state.unreadNotif = 0;
      state.digest.read = true;
      updateDigestDot();
    }
  } catch (e) {
    if (state.tab === 'digest' && !silent) {
      const page = $('#digest-page');
      if (page) page.innerHTML = `<div class="feed-warning">进展暂时没加载出来，点下面的按钮重试一下。</div>`;
    }
  }
}

function renderDigestShell() {
  const view = $('#view-digest');
  if (!view.dataset.ready) {
    view.innerHTML = `<div class="page" id="digest-page"></div>`;
    view.dataset.ready = '1';
  }
}

function digSplitFields() {
  const me = state.me || {};
  const base = Array.isArray(me.fields) ? me.fields : [];
  return {
    paper: Array.isArray(me.paperFields) ? me.paperFields : base,
    feed: Array.isArray(me.feedFields) ? me.feedFields : base
  };
}

async function toggleDigestField(kind, fid, fromMe = false) {
  if (state.digestFieldsSaving) return;
  const sp = digSplitFields();
  const cur = kind === 'paper' ? sp.paper : sp.feed;
  const next = cur.includes(fid) ? cur.filter((x) => x !== fid) : [...cur, fid];
  const prevMe = state.me
    ? { ...state.me, paperFields: [...sp.paper], feedFields: [...sp.feed], fields: [...(state.me.fields || [])] }
    : null;
  const paper = kind === 'paper' ? next : sp.paper;
  const feed = kind === 'feed' ? next : sp.feed;
  state.me = { ...state.me, [kind === 'paper' ? 'paperFields' : 'feedFields']: next, fields: [...new Set([...paper, ...feed])] };
  state.digestFieldsSaving = true;
  if (fromMe || state.tab === 'me') renderMe();
  else renderDigest();
  try {
    const d = await api('/me', { method: 'PATCH', body: kind === 'paper' ? { paperFields: next } : { feedFields: next } });
    state.me = d.user;
    const r = await api('/digest/rebuild', { method: 'POST', body: {} });
    state.digest = r.digest;
    state.fetchInfo = r.fetch;
    updateDigestDot();
    toast(kind === 'paper' ? '论文领域已更新' : '推文领域已更新');
  } catch (e) {
    state.me = prevMe;
    toast(e.message || '保存没成功', true);
  }
  state.digestFieldsSaving = false;
  if (state.tab === 'me') renderMe();
  else if (state.tab === 'digest') renderDigest();
}

function renderDigest() {
  renderDigestShell();
  const page = $('#digest-page');
  if (!page) return;
  const hour = new Date().getHours();
  const hi = hour < 6 ? '夜深了' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
  const digest = state.digest;
  const items = digestAllItems();
  const split = digSplitFields();
  const paperFields = split.paper;
  const feedFields = split.feed;
  const allFields = [...new Set([...paperFields, ...feedFields])];
  const last = state.fetchInfo?.last;

  const activeFields = state.digestTab === 'paper'
    ? paperFields
    : (state.digestTab === 'wechat' || state.digestTab === 'tech')
      ? feedFields
      : allFields;
  if (state.digestField && !activeFields.includes(state.digestField)) state.digestField = '';

  // 领域筛选 + 分类
  const byField = state.digestField ? items.filter((it) => (it.fields || []).includes(state.digestField)) : items;
  const counts = {
    all: byField.length,
    paper: byField.filter((x) => x._kind === 'paper').length,
    wechat: byField.filter((x) => x._kind === 'wechat').length,
    tech: byField.filter((x) => x._kind === 'tech').length
  };
  let list = state.digestTab === 'all' ? byField : byField.filter((x) => x._kind === state.digestTab);
  // 去重（同一篇文章可能同时在多个源）
  const seen = new Set();
  list = list.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)));

  const warn = state.fetchInfo?.last_error && (!last || Date.now() - new Date(last.at).getTime() > 3600e3)
    ? '上次扫描没跑完，点「刷新速递」重新扫一轮就行'
    : '';
  const nameList = (ids) => ids.length ? ids.map((id) => fieldOf(id).name).join('、') : '还没选';
  const fieldChips = (kind, selected) => state.fields.map((f) => {
    const on = selected.includes(f.id);
    return `<button class="dg-fchip ${on ? 'on' : ''}" data-dg-kind="${kind}" data-dg-field="${f.id}" ${state.digestFieldsSaving ? 'disabled' : ''}>
      <span>${f.icon}</span><span class="dg-fchip-name">${esc(f.name)}</span><span class="dg-fchip-check">${on ? '✓' : ''}</span>
    </button>`;
  }).join('');

  page.innerHTML = `
    <header class="page-head">
      <div>
        <h1>📡 今日进展</h1>
        <p>${digest?.date || ''} · ${hi}${state.me ? '，' + esc(state.me.nickname) : ''}。窝里的雷达替你把新东西捞回来了。</p>
        <div class="digest-meta">${last ? `上次扫描 ${fmtRel(last.at)} · 解析 ${last.fetched} 条 · 新增 ${last.inserted} 条` : '雷达还没扫描过'}</div>
      </div>
      <div class="digest-head-actions">
        <button class="btn ghost sm" id="dg-gofields">${state.digestFieldsOpen ? '收起领域' : '选领域'}</button>
        <button class="btn sm" id="dg-refresh" ${state.digestLoading ? 'disabled' : ''}>${state.digestLoading ? '<span class="spinner" style="width:14px;height:14px"></span> 雷达扫描中…' : '↻ 刷新速递'}</button>
      </div>
    </header>
    ${warn ? `<div class="feed-warning">${esc(warn)}</div>` : ''}
    <div class="dg-fieldbar">
      <button class="dg-field-summary" id="dg-field-summary">
        <div class="dg-fs-rows">
          <div class="dg-fs-row"><span class="dg-fs-label">📄 论文</span><span class="dg-fs-val ${paperFields.length ? '' : 'empty'}">${esc(nameList(paperFields))}</span></div>
          <div class="dg-fs-row"><span class="dg-fs-label">💬 推文</span><span class="dg-fs-val ${feedFields.length ? '' : 'empty'}">${esc(nameList(feedFields))}</span></div>
        </div>
        <span class="dg-fs-toggle">${state.digestFieldsOpen ? '收起' : '修改 ›'}</span>
      </button>
      ${state.digestFieldsOpen ? `<div class="dg-field-panel" id="dg-field-panel">
        <div class="dg-fg">
          <div class="dg-fg-title"><span>📄 论文领域</span><small>只筛选「论文」分区</small></div>
          <div class="dg-field-grid">${fieldChips('paper', paperFields)}</div>
        </div>
        <div class="dg-fg">
          <div class="dg-fg-title"><span>💬 公众号 / 科技推文领域</span><small>只筛选推文分区</small></div>
          <div class="dg-field-grid">${fieldChips('feed', feedFields)}</div>
        </div>
        <div class="dg-fg-note">论文和推文各选各的，点一下立即生效并重新筛选今日进展。</div>
      </div>` : ''}
    </div>
    <div class="chips scroll" id="dg-fields">
      <button class="chip ${state.digestField === '' ? 'active' : ''}" data-field="">全部</button>
      ${activeFields.map((fid) => { const f = fieldOf(fid); return `<button class="chip ${state.digestField === fid ? 'active' : ''}" data-field="${fid}">${f.icon} ${esc(f.name)}</button>`; }).join('')}
    </div>
    <div class="digest-tabs" id="dg-tabs">
      ${[['all', '全部'], ['paper', '📄 论文'], ['wechat', '💬 公众号'], ['tech', '⚡ 科技']]
        .map(([k, label]) => `<button class="${state.digestTab === k ? 'active' : ''}" data-kind="${k}">${label}<span>${counts[k]}</span></button>`).join('')}
    </div>
    <div class="dlist" id="dg-list">
      ${list.length
        ? list.map(digestCardHtml).join('')
        : `<div class="empty-box"><div class="em">🕳️</div><h3>${state.digestLoading ? '雷达正在扫描…' : '这里暂时空着'}</h3>
            <p>${state.digestLoading ? '第一次扫描大约要 30-60 秒，稍等一下' : (activeFields.length ? '可能今天的新内容还没抓到，点「刷新速递」再扫一轮' : (state.digestTab === 'paper' ? '先给论文选几个你关心的领域' : '先给推文选几个你关心的领域'))}</p>
            <div style="display:flex;gap:9px;justify-content:center;flex-wrap:wrap">
              ${!state.digestLoading ? `<button class="btn sm" id="dg-refresh-2">↻ 立即扫描</button>` : ''}
              ${activeFields.length === 0 ? `<button class="btn sm ghost" id="dg-gofields-2">去选领域</button>` : ''}
            </div>
          </div>`}
    </div>`;

  const togglePanel = () => { state.digestFieldsOpen = !state.digestFieldsOpen; renderDigest(); };
  $('#dg-gofields', page)?.addEventListener('click', togglePanel);
  $('#dg-field-summary', page)?.addEventListener('click', togglePanel);
  $('#dg-gofields-2', page)?.addEventListener('click', () => {
    state.digestFieldsOpen = true;
    renderDigest();
    requestAnimationFrame(() => $('#dg-field-panel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  });
  $$('.dg-fchip', page).forEach((b) => b.addEventListener('click', () => toggleDigestField(b.dataset.dgKind, b.dataset.dgField)));
  const onRefresh = () => refreshDigest();
  $('#dg-refresh', page)?.addEventListener('click', onRefresh);
  $('#dg-refresh-2', page)?.addEventListener('click', onRefresh);
  $$('#dg-fields .chip', page).forEach((b) =>
    b.addEventListener('click', () => { state.digestField = b.dataset.field; renderDigest(); })
  );
  $$('#dg-tabs button', page).forEach((b) =>
    b.addEventListener('click', () => { state.digestTab = b.dataset.kind; renderDigest(); })
  );
  $$('.dcard', page).forEach((card) => {
    const id = Number(card.dataset.id);
    const item = list.find((x) => x.id === id);
    if (!item) return;
    $('.d-title', card)?.addEventListener('click', () => openItemModal(item));
    $('[data-act="share"]', card)?.addEventListener('click', (e) => shareItemToGroup(item.id, e.currentTarget));
  });
}

function digestCardHtml(it) {
  const flds = (it.fields || []).slice(0, 3).map(fieldTag).join('');
  const meta = it.kind === 'paper'
    ? [it.authors, it.venue].filter(Boolean).join(' · ')
    : it.authors || '';
  return `<div class="dcard" data-id="${it.id}">
    <div class="d-body">
      <div class="d-top">${kindTag(it._kind)} <span>${esc(it.sourceName)}</span><span>·</span><span>${fmtRel(it.publishedAt)}</span>${it.venue && it.kind === 'paper' ? `<span>·</span><span>${esc(it.venue)}</span>` : ''}</div>
      <div class="d-title">${esc(it.titleZh || it.title)}</div>
      ${it.titleZh && it.titleZh !== it.title ? `<div class="d-title-orig">${esc(it.title)}</div>` : ''}
      ${it.summary ? `<div class="d-sum">${esc(it.summary)}</div>` : ''}
      ${meta ? `<div class="d-authors">${esc(meta)}</div>` : ''}
      <div class="d-foot">
        <div class="d-fields">${flds}</div>
        <div class="d-actions">
          <button class="btn sm ghost" data-act="share">分享到群</button>
          <a class="btn sm ghost" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">原文 ↗</a>
        </div>
      </div>
    </div>
    ${it.image ? `<div class="d-thumb"><img src="${esc(it.image)}" alt="" loading="lazy" referrerpolicy="no-referrer"></div>` : ''}
  </div>`;
}

async function refreshDigest() {
  if (state.digestLoading) return;
  state.digestLoading = true;
  renderDigest();
  renderRadarState();
  try {
    const d = await api('/digest/refresh', { method: 'POST', body: {} });
    state.digest = d.digest;
    state.fetchInfo = d.fetch;
    state.unreadNotif = 0;
    const n = digestAllItems().length;
    toast(d.warning ? '速递已更新，部分来源暂时没连上，晚点再扫一轮' : `雷达扫描完成，今日共 ${n} 条`, !!d.warning);
  } catch (e) {
    toast('刷新没成功，稍后再点一次', true);
  }
  state.digestLoading = false;
  renderDigest();
  renderRadarState();
  updateDigestDot();
}

async function shareItemToGroup(itemId, btn) {
  const gid = state.rooms.find((r) => r.type === 'group')?.id || 1;
  if (btn) btn.disabled = true;
  try {
    const d = await api(`/rooms/${gid}/share-item`, { method: 'POST', body: { itemId } });
    toast(d.syncError ? `已存本地，没同步出去：${d.syncError}` : '已分享到「鼠窝大本营」📰', !!d.syncError);
    if (btn) btn.textContent = d.syncError ? '已分享（未同步）' : '已分享 ✓';
  } catch (e) {
    toast(e.message, true);
    if (btn) btn.disabled = false;
  }
}

function openItemModal(it) {
  openModal(
    `${modalHead('进展详情')}
     <div class="modal-body item-full">
       <div class="d-top" style="display:flex;gap:7px;align-items:center">${kindTag(it.kind)}<span style="color:var(--muted);font-size:12px">${esc(it.sourceName || '')} · ${fmtRel(it.publishedAt)}</span></div>
       <div class="if-title">${esc(it.titleZh || it.title || '')}</div>
       ${it.titleZh && it.titleZh !== it.title ? `<div class="if-title-orig">${esc(it.title || '')}</div>` : ''}
       <div class="if-meta">
         ${it.authors ? `<span>👤 ${esc(it.authors)}</span>` : ''}
         ${it.venue ? `<span>🏛 ${esc(it.venue)}</span>` : ''}
         ${it.url ? `<span style="word-break:break-all">🔗 ${esc(it.url)}</span>` : ''}
       </div>
       ${it.summary ? `<div class="if-sum">${esc(it.summary)}</div>` : ''}
       <div class="d-fields" style="margin-top:12px">${(it.fields || []).map(fieldTag).join('')}</div>
       <div class="if-actions">
         <a class="btn sm" href="${esc(it.url || '#')}" target="_blank" rel="noopener noreferrer">阅读原文 ↗</a>
         <button class="btn sm ghost" id="im-share">分享到群</button>
       </div>
     </div>`
  );
  $('#im-share')?.addEventListener('click', async (e) => {
    const id = it.id || it.itemId;
    if (!id) return toast('这条内容没有入库', true);
    e.currentTarget.disabled = true;
    try {
      const gid = state.rooms.find((r) => r.type === 'group')?.id || 1;
      await api(`/rooms/${gid}/share-item`, { method: 'POST', body: { itemId: id } });
      toast('已分享到「鼠窝大本营」📰');
      e.currentTarget.textContent = '已分享 ✓';
    } catch (err) {
      toast(err.message, true);
      e.currentTarget.disabled = false;
    }
  });
}

/* ================= 云端更新 ================= */
function readNativeAppVersion() {
  try {
    const bridge = window.NestUpdate;
    if (bridge && typeof bridge.getAppVersion === 'function') {
      const raw = bridge.getAppVersion();
      if (raw) {
        const d = JSON.parse(raw);
        if (d && Number(d.versionCode) > 0) {
          state.nativeApp = { versionName: String(d.versionName || ''), versionCode: Number(d.versionCode) };
        }
      }
    }
  } catch {}
  return state.nativeApp;
}

function currentVersionInfo() {
  const n = state.nativeApp;
  if (n && Number(n.versionCode) > 0) {
    return { version: n.versionName || APP_VERSION, code: Number(n.versionCode) };
  }
  return { version: APP_VERSION, code: APP_VERSION_CODE };
}

function currentVersionCode() {
  return currentVersionInfo().code;
}

function fmtByteSize(n) {
  const b = Math.max(0, Number(n) || 0);
  if (b >= 1024 * 1024 * 1024) return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
  if (b >= 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${Math.round(b)} B`;
}

function fmtBytes(n) {
  const b = Number(n) || 0;
  return b ? fmtByteSize(b) : '';
}

function updateDlActive(st) {
  return !!st && (st.phase === 'downloading' || st.phase === 'verifying' || st.phase === 'installing');
}

function updateDlPercent(st) {
  const total = Number(st.total) || Number(state.updateInfo?.latest?.size) || 0;
  const downloaded = Number(st.downloaded) || 0;
  if (st.phase === 'verifying' || st.phase === 'installing') return 100;
  if (st.percent !== null && st.percent !== undefined && Number.isFinite(Number(st.percent))) {
    return Math.max(0, Math.min(100, Math.round(Number(st.percent))));
  }
  if (total > 0) return Math.max(0, Math.min(100, Math.floor(downloaded * 100 / total)));
  return 0;
}

function updateProgressHtml(st) {
  if (!st || !st.phase || st.phase === 'idle' || st.hasState === false) return '';
  const total = Number(st.total) || Number(state.updateInfo?.latest?.size) || 0;
  const downloaded = Number(st.downloaded) || 0;
  const pct = updateDlPercent(st);
  const versionName = st.versionName || state.updateInfo?.latest?.versionName || '';
  const vLabel = versionName ? `v${esc(versionName)}` : '';
  const totalText = total > 0 ? `${fmtByteSize(downloaded)} / ${fmtByteSize(total)}` : (downloaded > 0 ? fmtByteSize(downloaded) : '');
  let label = '';
  let note = '';
  let noteHtml = '';
  let actions = '';
  let cls = '';
  let showPct = false;
  if (st.phase === 'downloading') {
    label = `正在下载 ${vLabel}`;
    showPct = true;
    cls = ' is-running';
    note = state.updateDlSpeed || (downloaded > 0 ? '下载中…' : '正在连接下载源…');
    actions = `<button class="btn sm ghost" type="button" data-upd-cancel>取消下载</button>`;
  } else if (st.phase === 'verifying') {
    label = `正在校验 ${vLabel} 安装包`;
    showPct = true;
    cls = ' is-verifying';
    note = 'SHA-256 校验中，通过后自动拉起安装';
    actions = `<button class="btn sm ghost" type="button" data-upd-cancel>取消</button>`;
  } else if (st.phase === 'installing') {
    if (st.pendingPermission) {
      label = '需要允许「安装未知应用」';
      cls = ' is-warn';
      note = '去设置里打开权限，回来后自动继续安装';
      actions = `<button class="btn sm" type="button" data-upd-permission>去开启权限</button><button class="btn sm ghost" type="button" data-upd-cancel>取消</button>`;
    } else {
      label = `安装包已就绪 ${vLabel}`;
      cls = ' is-done';
      note = '已调起系统安装器，按提示完成安装';
      actions = '';
    }
  } else if (st.phase === 'failed') {
    label = `更新 ${vLabel} 失败`;
    cls = ' is-failed';
    noteHtml = `<span>${esc(st.error || '下载失败，请重试')}</span>`;
    actions = `<button class="btn sm" type="button" data-upd-retry>重新下载</button><button class="btn sm ghost" type="button" data-upd-dismiss>忽略</button>`;
  } else {
    return '';
  }
  const fillPct = st.phase === 'failed' ? 100 : pct;
  const bytesHtml = totalText ? `<span>${esc(totalText)}</span>` : '';
  if (!noteHtml && note) noteHtml = `<span>${esc(note)}</span>`;
  return `<div class="upd-progress${cls}">
    <div class="upd-progress-head">
      <span class="upd-progress-label">${label}</span>
      ${showPct ? `<strong class="upd-progress-pct">${pct}%</strong>` : ''}
    </div>
    <div class="upd-progress-track"><div class="upd-progress-fill" style="width:${fillPct}%"></div></div>
    <div class="upd-progress-meta">${bytesHtml}${noteHtml}</div>
    ${actions ? `<div class="upd-progress-actions">${actions}</div>` : ''}
  </div>`;
}

function updateInstallBtnLabel(latest, st) {
  if (updateDlActive(st)) {
    if (st.phase === 'downloading') return `下载中 ${updateDlPercent(st)}%`;
    if (st.phase === 'verifying') return '校验安装包…';
    return st.pendingPermission ? '等待安装权限…' : '已调起安装…';
  }
  return `${st?.phase === 'failed' ? '重新更新' : '立即更新'} v${latest.versionName}`;
}

function updateCardHtml(me) {
  const info = state.updateInfo || {};
  const latest = info.latest || null;
  const cur = currentVersionInfo();
  const connected = !!(state.matrix?.enabled && state.matrix?.roomId);
  const isAdmin = me?.role === 'admin';
  const hasNew = latest && Number(latest.versionCode) > cur.code;
  const active = updateDlActive(state.updateDl);
  return `<div class="me-card full upd-card" id="upd-card">
    <h2>☁️ 云端推送</h2>
    <div class="sub">新版本发到 Matrix 同步房间，窝里的鼠窝自动提示下载安装，不用再手动传 APK。</div>
    <div class="upd-row">
      <div class="upd-info">
        <div class="upd-line"><span class="upd-k">当前版本</span><strong>v${esc(cur.version)}</strong> <span class="upd-code">(${cur.code})</span></div>
        <div class="upd-line" id="upd-latest-line"><span class="upd-k">云端最新</span>${latest ? `<strong>v${esc(latest.versionName)}</strong> <span class="upd-code">(${esc(latest.versionCode)})</span>${hasNew ? ' <span class="upd-badge">有新版本</span>' : ' <span class="upd-ok">已是最新</span>'}` : '<span class="upd-none">还没发布过云端版本</span>'}</div>
        <div class="upd-line"><span class="upd-k">同步房间</span>${connected ? `<span>${esc(state.matrix.roomName || '已连接')}</span>` : '<span class="upd-none">先登录 Matrix 并选好房间</span>'}</div>
      </div>
      <div class="upd-actions">
        ${hasNew ? `<button class="btn sm" id="upd-install" type="button"${active ? ' disabled' : ''}>${esc(updateInstallBtnLabel(latest, state.updateDl))}</button>` : ''}
        <button class="btn sm ghost" id="upd-check" type="button">检查更新</button>
        ${isAdmin && connected ? `<button class="btn sm ghost" id="upd-invite" type="button">拉更新助手进当前房间</button>` : ''}
      </div>
    </div>
    <div id="upd-progress-card" class="upd-progress-host">${updateProgressHtml(state.updateDl)}</div>
    ${isAdmin
      ? `<div class="upd-hint">首次启用：点一次「拉更新助手进当前房间」，之后发新版本会自动推送。${info.botUserId ? `助手账号：${esc(info.botUserId)}` : ''}</div>`
      : `<div class="upd-hint">窝主拉一次更新助手进房后，有新版这里会自动弹提示。</div>`}
  </div>`;
}

function showUpdateModal(latest) {
  if (!latest) return;
  const cur = currentVersionInfo();
  const size = fmtBytes(latest.size);
  openModal(`${modalHead(`发现新版本 v${esc(latest.versionName)}`)}
    <div class="modal-body upd-modal">
      <div class="upd-modal-top">当前 v${esc(cur.version)} (${cur.code}) → 新版本 <strong>v${esc(latest.versionName)}</strong>${size ? ` · ${size}` : ''}</div>
      ${latest.changelog ? `<div class="upd-changelog">${esc(latest.changelog)}</div>` : ''}
      <div class="upd-modal-note">点「立即更新」开始下载，下面会显示实时进度；下载校验完成后按系统提示安装，第一次需要允许「安装未知应用」。系统安装器取消或返回后不会重复弹窗。</div>
      <div id="upd-progress-modal" class="upd-progress-host">${updateProgressHtml(state.updateDl)}</div>
      <div class="upd-actions" style="margin-top:14px;justify-content:flex-end">
        <button class="btn ghost modal-close" type="button">稍后</button>
        <button class="btn" id="upd-go" type="button">立即更新</button>
      </div>
    </div>`);
  syncUpdateButtons(state.updateDl);
  $('#upd-go')?.addEventListener('click', (e) => {
    if (updateDlActive(state.updateDl)) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '准备下载…';
    const started = startUpdateInstall(latest);
    if (!started) {
      btn.disabled = false;
      btn.textContent = '立即更新';
    }
    setTimeout(() => refreshUpdateDownloadStatus(), 160);
  });
}

function startUpdateInstall(latest) {
  if (!latest || !latest.apkUrl) {
    toast('这条更新缺少下载地址', true);
    return false;
  }
  try {
    if (window.NestUpdate && typeof window.NestUpdate.downloadAndInstall === 'function') {
      state.updateDlSample = null;
      state.updateDlSpeed = '';
      window.NestUpdate.downloadAndInstall(
        String(latest.apkUrl),
        String(latest.sha256 || ''),
        String(latest.versionName || ''),
        Number(latest.versionCode) || 0
      );
      return true;
    }
  } catch (e) {
    toast('启动下载失败：' + (e?.message || e), true);
    return false;
  }
  if (/^https?:\/\//i.test(latest.apkUrl)) {
    window.open(latest.apkUrl, '_blank');
    toast('已打开下载链接');
  }
  return false;
}

function normalizeUpdateDl(raw) {
  if (!raw || typeof raw !== 'object') return { hasState: false, phase: 'idle' };
  if (raw.hasState === false || !raw.phase || raw.phase === 'idle') return { hasState: false, phase: 'idle' };
  const p = raw.percent === null || raw.percent === undefined ? null : Number(raw.percent);
  return {
    hasState: true,
    phase: String(raw.phase),
    versionName: raw.versionName ? String(raw.versionName) : '',
    versionCode: Number(raw.versionCode) || 0,
    downloadId: Number(raw.downloadId) || 0,
    status: Number(raw.status) || 0,
    downloaded: Math.max(0, Number(raw.downloaded) || 0),
    total: Math.max(0, Number(raw.total) || 0),
    percent: p !== null && Number.isFinite(p) && p >= 0 ? Math.max(0, Math.min(100, p)) : null,
    error: raw.error ? String(raw.error) : '',
    pendingPermission: !!raw.pendingPermission
  };
}

function updateDownloadSpeed(st) {
  if (st.phase !== 'downloading') {
    state.updateDlSample = null;
    state.updateDlSpeed = '';
    return '';
  }
  const now = Date.now();
  const bytes = Number(st.downloaded) || 0;
  const key = `${st.versionCode || 0}:${st.downloadId || 0}`;
  const prev = state.updateDlSample;
  if (!prev || prev.key !== key || bytes < prev.bytes || now - prev.at > 8000) {
    state.updateDlSample = { key, bytes, at: now, speed: 0 };
    state.updateDlSpeed = '';
    return '';
  }
  const dt = (now - prev.at) / 1000;
  if (dt >= 0.35 && bytes > prev.bytes) {
    const inst = (bytes - prev.bytes) / dt;
    prev.speed = prev.speed > 0 ? prev.speed * 0.6 + inst * 0.4 : inst;
    prev.bytes = bytes;
    prev.at = now;
  }
  state.updateDlSpeed = prev.speed > 0 ? `${fmtByteSize(prev.speed)}/s` : '';
  return state.updateDlSpeed;
}

function syncUpdateButtons(st) {
  const latest = state.updateInfo?.latest;
  const active = updateDlActive(st);
  const cardBtn = $('#upd-install');
  if (cardBtn && latest) {
    cardBtn.disabled = active;
    cardBtn.textContent = updateInstallBtnLabel(latest, st);
  }
  const goBtn = $('#upd-go');
  if (goBtn) {
    if (active) {
      goBtn.disabled = true;
      if (st.phase === 'downloading') goBtn.textContent = `下载中 ${updateDlPercent(st)}%`;
      else if (st.phase === 'verifying') goBtn.textContent = '校验安装包…';
      else goBtn.textContent = st.pendingPermission ? '等待安装权限…' : '已调起安装';
    } else {
      goBtn.disabled = false;
      goBtn.textContent = st?.phase === 'failed' ? '重新下载' : '立即更新';
    }
  }
  const closeBtn = $('#modal-root .upd-actions .modal-close');
  if (closeBtn) closeBtn.textContent = active ? '后台下载' : '稍后';
}

function paintUpdateProgress(st) {
  const html = updateProgressHtml(st);
  ['#upd-progress-card', '#upd-progress-modal'].forEach((sel) => {
    const host = $(sel);
    if (!host) return;
    if (host.dataset.sig !== html) {
      host.innerHTML = html;
      host.dataset.sig = html;
    }
  });
  syncUpdateButtons(st);
}

function refreshUpdateDownloadStatus(force = false) {
  const bridge = window.NestUpdate;
  if (!bridge || typeof bridge.getDownloadStatus !== 'function') return null;
  let raw;
  try {
    raw = JSON.parse(bridge.getDownloadStatus() || '{}');
  } catch {
    return null;
  }
  const st = normalizeUpdateDl(raw);
  const prevPhase = state.updateDl?.phase || 'idle';
  if (prevPhase !== st.phase) {
    state.updateDlSample = null;
    state.updateDlSpeed = '';
  }
  updateDownloadSpeed(st);
  state.updateDl = st;
  paintUpdateProgress(st);
  if (!force && prevPhase !== st.phase && st.phase === 'installing' && st.pendingPermission) {
    toast('请允许「安装未知应用」，回到鼠窝后自动继续安装');
  }
  return st;
}

function startUpdateDownloadWatch() {
  if (state.updateDlTimer) clearInterval(state.updateDlTimer);
  if (!window.NestUpdate || typeof window.NestUpdate.getDownloadStatus !== 'function') return;
  refreshUpdateDownloadStatus(true);
  state.updateDlTimer = setInterval(() => {
    if (!state.token || document.hidden) return;
    refreshUpdateDownloadStatus();
  }, 600);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshUpdateDownloadStatus(true);
  });
}

function cancelUpdateDownload() {
  try { window.NestUpdate?.cancelDownload?.(); } catch {}
  state.updateDl = { hasState: false, phase: 'idle' };
  state.updateDlSample = null;
  state.updateDlSpeed = '';
  paintUpdateProgress(state.updateDl);
  setTimeout(() => refreshUpdateDownloadStatus(true), 160);
}

function dismissFailedUpdate() {
  try { window.NestUpdate?.dismissUpdate?.(); } catch {}
  state.updateDl = { hasState: false, phase: 'idle' };
  state.updateDlSample = null;
  state.updateDlSpeed = '';
  paintUpdateProgress(state.updateDl);
}

function openUpdateInstallPermission() {
  try { window.NestUpdate?.openInstallSettings?.(); } catch {}
}

async function refreshUpdateStatus({ manual = false } = {}) {
  try {
    const d = await api('/update/status');
    state.updateInfo = d;
    const latest = d.latest;
    const cur = currentVersionInfo();
    const sig = JSON.stringify(latest || null);
    const changed = sig !== state.updateSig;
    state.updateSig = sig;
    if (latest && Number(latest.versionCode) > cur.code) {
      const key = `nest_update_prompted_${latest.versionCode}`;
      if (manual || !sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1');
        if (!$('#upd-go')) showUpdateModal(latest);
      }
    } else if (manual) {
      toast(latest ? `已是最新版 v${cur.version}` : '还没发布过云端版本');
    }
    if (changed && state.tab === 'me') {
      const ae = document.activeElement;
      const typing = ae && $('#view-me')?.contains(ae) && /INPUT|TEXTAREA|SELECT/.test(ae.tagName);
      if (!typing && !state.matrixBusy) renderMe();
    }
    return d;
  } catch (e) {
    if (manual) toast(e?.message || '检查更新失败', true);
    return null;
  }
}

function startUpdatePoll() {
  if (state.updatePollTimer) clearInterval(state.updatePollTimer);
  refreshUpdateStatus({ manual: false }).catch(() => {});
  state.updatePollTimer = setInterval(() => {
    if (!state.token || document.hidden) return;
    refreshUpdateStatus({ manual: false }).catch(() => {});
  }, 20000);
}

function bindUpdateCard(view) {
  $('#upd-check', view)?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '检查中…';
    await refreshUpdateStatus({ manual: true });
    if (state.tab === 'me') renderMe();
  });
  $('#upd-install', view)?.addEventListener('click', () => {
    if (updateDlActive(state.updateDl)) return;
    startUpdateInstall(state.updateInfo?.latest);
    setTimeout(() => refreshUpdateDownloadStatus(), 160);
  });
  $('#upd-invite', view)?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = '正在拉…';
    try {
      const d = await api('/update/invite-bot', { method: 'POST', body: {} });
      toast(d.already ? '更新助手已经在房间里了' : '已把更新助手拉进房间，云端推送已启用');
      if (state.matrix) state.matrix = { ...state.matrix, ...d };
      renderMe();
    } catch (err) {
      toast(err.message || '拉更新助手失败', true);
      btn.disabled = false;
      btn.textContent = '拉更新助手进当前房间';
    }
  });
  paintUpdateProgress(state.updateDl);
}

/* ================= 我的 ================= */
async function loadMeData() {
  try {
    const [members, sources, invites, matrix, upd, push, webpush] = await Promise.all([
      api('/members'),
      api('/sources'),
      api('/invites'),
      api('/matrix/status').catch(() => null),
      api('/update/status').catch(() => null),
      api('/push/status').catch(() => null),
      api('/webpush/status').catch(() => null)
    ]);
    state.members = members.members;
    state.sources = sources.sources;
    state.invites = invites.invites;
    if (upd) state.updateInfo = upd;
    if (push) state.pushStatus = push;
    if (webpush) state.webPushStatus = webpush;
    syncNativePush();
    if (matrix) {
      state.matrix = matrix;
      matrixLastSig = JSON.stringify([
        matrix.sync?.state, matrix.sync?.error, matrix.roomId, matrix.roomMissing, matrix.roomName,
        matrix.registration?.pending, matrix.userId, matrix.enabled
      ]);
    }
    renderMe();
  } catch (e) {
    toast(e.message, true);
  }
}

let matrixPollTimer = null;
let matrixLastSig = '';

function matrixSyncLabel(m) {
  const sync = m?.sync || {};
  if (!m?.enabled) return '';
  if (sync.state === 'connected') return m.roomMissing ? '已连接 · 等待进房' : '已连接 · 实时同步中';
  if (sync.state === 'connecting') return '正在连接…';
  return sync.error ? `同步异常：${sync.error}` : '正在重试…';
}

function matrixSyncClass(m) {
  const st = m?.sync?.state;
  if (st === 'connected' && !m?.roomMissing) return 'ok';
  if (st === 'error') return 'err';
  return 'wait';
}

function matrixCardHtml(me) {
  const m = state.matrix;
  if (!m) {
    return `<div class="me-card full mx-card" id="mx-card">
      <h2>☁️ 多人同步</h2>
      <div class="sub">正在读取同步状态…</div>
    </div>`;
  }
  if (m.enabled) {
    const serverName = m.serverName || 'exarius.org';
    const quick = ['gby', 'pxj', 'mxc'].filter((x) => x !== me.username);
    const syncText = matrixSyncLabel(m);
    const syncCls = matrixSyncClass(m);
    const reg = m.registration || {};
    return `<div class="me-card full mx-card" id="mx-card">
      <div class="mx-head">
        <div>
          <h2>☁️ 多人同步</h2>
          <div class="sub">只同步群聊和周五夜（打卡 / 预约 / 反悔通报 / 照片）；其他功能照旧在本机离线跑，不用装 VPN。</div>
        </div>
        <span class="mx-pill ${syncCls}">${esc(syncText)}</span>
      </div>
      <div class="mx-info-grid">
        <div class="mx-info-row"><span>Matrix 账号</span><b>${esc(m.userId || '')}</b></div>
        <div class="mx-info-row"><span>同步房间</span><b>${m.roomId ? `${esc(m.roomName || '鼠窝')} <small>${esc(m.roomId)}</small>` : '还没选中房间'}</b></div>
        <div class="mx-info-row"><span>同步状态</span><b id="mx-sync-text" class="mx-sync-val ${syncCls}">${esc(syncText)}</b></div>
      </div>
      <div class="mx-room-box">
        <div class="mx-room-head">
          <div>
            <div class="mx-invite-title">选择同步房间</div>
            <div class="mx-hint">这是你 Matrix 账号里已有的房间，点一下就能切换同步到这个房间，不要求名字叫「鼠窝」。</div>
          </div>
          <button class="btn ghost sm" id="mx-rooms-refresh" type="button">刷新房间</button>
        </div>
        <div class="mx-room-list" id="mx-room-list"><div class="mx-room-loading">正在读取已有房间…</div></div>
        <div class="mx-room-join">
          <input class="input" id="mx-room-manual" placeholder="或贴房间 ID / 别名（如 !abc:${esc(serverName)}）" autocomplete="off" autocapitalize="off" spellcheck="false">
          <button class="btn ghost sm" id="mx-room-join-btn" type="button">加入并切换</button>
        </div>
      </div>
      ${!m.roomId && m.roomMissing ? (
        me.role === 'admin'
          ? `<div class="mx-empty-box">
              <div>还没有选中同步房间：可以从上面选一个已有房间，或者新建一个「鼠窝」房间再拉人。</div>
              <button class="btn sm" id="mx-create-room" type="button">创建「鼠窝」房间</button>
            </div>`
          : `<div class="mx-empty-box">
              <div>还没选中同步房间。可以从上面选已有房间，或等窝主拉你进房：你的 Matrix 账号是 <b>@${esc(me.username)}:${esc(serverName)}</b>。</div>
              <button class="btn ghost sm" id="mx-refresh-status" type="button">刷新状态</button>
            </div>`
      ) : ''}
      ${m.roomId ? (
        `<div class="mx-invite-box">
          <div class="mx-invite-title">拉人进「${esc(m.roomName || '当前房间')}」</div>
          <div class="mx-invite-row">
            <input class="input" id="mx-invite-id" placeholder="Matrix 用户名或 @用户名:${esc(serverName)}" autocomplete="off" autocapitalize="off" spellcheck="false">
            <button class="btn sm" id="mx-invite-btn" type="button">发送邀请</button>
          </div>
          <div class="mx-invite-tools">
            <button class="btn ghost sm" id="mx-user-search-btn" type="button">查找已注册用户</button>
            <span class="mx-hint">对方必须先在 ${esc(serverName)} 注册并完成邮箱验证，才能被拉进房。</span>
          </div>
          <div class="mx-user-results" id="mx-user-results"></div>
          <div class="mx-quick-row">
            <span>快速邀请：</span>
            ${quick.map((x) => `<button class="mx-quick-btn" type="button" data-invite-quick="${esc(x)}">${esc(x)}</button>`).join('')}
          </div>
          <div class="mx-hint">让哥们注册 Matrix 时用户名直接用邀请码（gby / pxj / mxc），邀请后他们打开鼠窝就会自动进房。</div>
        </div>`) : ''}
      <div class="mx-error ${''}" id="mx-error"></div>
      <div class="mx-actions">
        <button class="btn ghost sm" id="mx-logout" type="button">断开同步账号</button>
      </div>
    </div>`;
  }

  const reg = m.registration || {};
  const hsDefault = m.homeserver || 'https://exarius.org';
  const pendingHtml = reg.pending ? `
    <div class="mx-pending-box">
      <div class="mx-pending-title">验证邮件已发出</div>
      <div>我们已把验证链接发到 <b>${esc(reg.email || '')}</b>。<br>打开邮箱点确认链接（邮件标题是「Validate your email」），看到验证成功页面后，回来点下面按钮。</div>
      <div class="mx-actions">
        <button class="btn sm" id="mx-complete" type="button">我验证好了，完成注册</button>
        <button class="btn ghost sm" id="mx-reset-reg" type="button">重新填写</button>
      </div>
    </div>` : '';
  if (pendingHtml) {
    return `<div class="me-card full mx-card" id="mx-card">
      <div class="mx-head">
        <div>
          <h2>☁️ 多人同步</h2>
          <div class="sub">群聊和周五夜跨手机实时同步；其他功能照旧在本机离线跑，不用装 VPN。</div>
        </div>
      </div>
      ${pendingHtml}
      <div class="mx-error" id="mx-error"></div>
    </div>`;
  }
  return `<div class="me-card full mx-card" id="mx-card">
    <div class="mx-head">
      <div>
        <h2>☁️ 多人同步</h2>
        <div class="sub">把群聊和周五夜跨手机同步给哥们；其余功能照旧在本机离线跑，不用装 VPN、不用买服务器。</div>
      </div>
    </div>
    <div class="mx-mode-tabs">
      <button type="button" class="mx-mode-btn ${state.matrixMode === 'login' ? 'on' : ''}" data-mx-mode="login">登录已有 Matrix 账号</button>
      <button type="button" class="mx-mode-btn ${state.matrixMode === 'register' ? 'on' : ''}" data-mx-mode="register">注册新账号</button>
    </div>
    <div class="mx-form">
      <div class="mx-field">
        <label>Matrix 服务器</label>
        <input class="input" id="mx-hs" value="${esc(hsDefault)}" placeholder="exarius.org" autocomplete="off" autocapitalize="off" spellcheck="false">
      </div>
      ${state.matrixMode === 'register' ? `
      <div class="mx-field">
        <label>用户名</label>
        <input class="input" id="mx-reg-user" value="${esc(me.username)}" placeholder="建议和邀请码一致" autocomplete="off" autocapitalize="off" spellcheck="false">
        <div class="mx-hint">建议直接用你的邀请码（${esc(me.username)}），朋友邀请你时更好认。</div>
      </div>
      <div class="mx-field">
        <label>邮箱</label>
        <input class="input" id="mx-reg-mail" type="email" placeholder="用来收一封验证邮件" autocomplete="off" spellcheck="false">
      </div>
      <div class="mx-field">
        <label>密码</label>
        <input class="input" id="mx-reg-pass" type="password" placeholder="至少 15 位，含大小写字母、数字和符号" autocomplete="off">
        <div class="mx-hint">exarius.org 要求密码至少 15 位，且同时包含大写字母、小写字母、数字和符号，例如 ShuwoNest@2026! 。</div>
      </div>
      ` : `
      <div class="mx-field">
        <label>用户名</label>
        <input class="input" id="mx-login-user" value="${esc(me.username)}" placeholder="Matrix 用户名" autocomplete="off" autocapitalize="off" spellcheck="false">
      </div>
      <div class="mx-field">
        <label>密码</label>
        <input class="input" id="mx-login-pass" type="password" placeholder="Matrix 密码" autocomplete="off">
      </div>
      `}
      <div class="mx-error" id="mx-error"></div>
      <div class="mx-actions">
        <button class="btn" id="${state.matrixMode === 'register' ? 'mx-register-start' : 'mx-login'}" type="button">
          ${state.matrixMode === 'register' ? '发送邮箱验证' : '登录并开启同步'}
        </button>
      </div>
    </div>
  </div>`;
}

function startMatrixPoll() {
  if (matrixPollTimer) {
    clearTimeout(matrixPollTimer);
    matrixPollTimer = null;
  }
  const tick = async () => {
    if (state.tab !== 'me') {
      matrixPollTimer = null;
      return;
    }
    try {
      const d = await api('/matrix/status');
      const sig = JSON.stringify([
        d.sync?.state, d.sync?.error, d.roomId, d.roomMissing, d.roomName,
        d.registration?.pending, d.userId, d.enabled
      ]);
      const changed = sig !== matrixLastSig;
      matrixLastSig = sig;
      state.matrix = d;
      if (changed) {
        const ae = document.activeElement;
        const typing = ae && $('#view-me')?.contains(ae) && /INPUT|TEXTAREA|SELECT/.test(ae.tagName);
        if (!typing && !state.matrixBusy) renderMe();
        else {
          const el = $('#mx-sync-text');
          if (el) {
            el.textContent = matrixSyncLabel(d);
            el.className = `mx-sync-val ${matrixSyncClass(d)}`;
          }
        }
      }
    } catch {}
    if (state.tab === 'me') matrixPollTimer = setTimeout(tick, 4000);
    else matrixPollTimer = null;
  };
  matrixPollTimer = setTimeout(tick, 4000);
}

function stopMatrixPoll() {
  if (matrixPollTimer) {
    clearTimeout(matrixPollTimer);
    matrixPollTimer = null;
  }
}

function bindMatrixCard(view) {
  const card = $('#mx-card', view);
  if (!card) return;
  const errEl = $('#mx-error', card);
  const showErr = (msg) => {
    if (!errEl) return;
    errEl.textContent = msg || '';
    errEl.classList.toggle('show', !!msg);
  };
  const withBusy = async (btn, busyText, fn) => {
    if (state.matrixBusy) return;
    state.matrixBusy = true;
    const oldText = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = busyText; }
    showErr('');
    try {
      await fn();
    } catch (e) {
      showErr(e.message || '操作失败');
      if (btn) { btn.disabled = false; btn.textContent = oldText; }
    } finally {
      state.matrixBusy = false;
    }
  };

  $$('.mx-mode-btn', card).forEach((b) => b.addEventListener('click', () => {
    state.matrixMode = b.dataset.mxMode;
    renderMe();
  }));

  const switchRoom = async (roomId) => {
    if (state.matrixBusy) return;
    const id = String(roomId || '').trim();
    if (!id) return showErr('先选一个房间，或填房间 ID');
    state.matrixBusy = true;
    showErr('');
    try {
      const d = await api('/matrix/room/select', { method: 'POST', body: { roomId: id } });
      state.matrix = d;
      matrixLastSig = '';
      toast(`已切换到「${d.roomName || '新房间'}」`);
      renderMe();
    } catch (e) {
      showErr(e.message || '切换房间失败');
    } finally {
      state.matrixBusy = false;
    }
  };

  const loadRooms = async () => {
    const list = $('#mx-room-list', card);
    if (!list) return;
    try {
      const d = await api('/matrix/rooms');
      const rooms = d.rooms || [];
      if (!rooms.length) {
        list.innerHTML = `<div class="mx-room-empty">这个 Matrix 账号里还没发现已有房间，可以新建「鼠窝」房间，或贴房间 ID 加入。</div>`;
        return;
      }
      list.innerHTML = rooms.map((r) => `<button type="button" class="mx-room-item ${r.selected ? 'on' : ''}" data-room-id="${esc(r.roomId)}">
        <span class="mx-room-ico">${r.invited ? '✉️' : '💬'}</span>
        <span class="mx-room-main">
          <strong>${esc(r.name || '未命名房间')}</strong>
          <small>${esc(r.roomId)}${r.memberCount ? ` · ${r.memberCount} 人` : ''}${r.invited ? ' · 待接受邀请' : ''}</small>
        </span>
        <span class="mx-room-tag">${r.selected ? '当前' : (r.invited ? '加入' : '切换')}</span>
      </button>`).join('');
      $$('.mx-room-item', list).forEach((b) => b.addEventListener('click', () => switchRoom(b.dataset.roomId)));
    } catch (e) {
      list.innerHTML = `<div class="mx-room-empty">读取房间失败：${esc(e.message || '网络不通')}</div>`;
    }
  };
  if ($('#mx-room-list', card)) {
    loadRooms();
    $('#mx-rooms-refresh', card)?.addEventListener('click', () => withBusy($('#mx-rooms-refresh', card), '刷新中…', async () => {
      await loadRooms();
      toast('房间列表已刷新');
    }));
    $('#mx-room-join-btn', card)?.addEventListener('click', () => {
      const v = $('#mx-room-manual', card)?.value.trim();
      if (!v) return showErr('先填房间 ID 或别名');
      switchRoom(v);
    });
  }

  $('#mx-login', card)?.addEventListener('click', () => withBusy($('#mx-login', card), '正在登录…', async () => {
    const homeserver = $('#mx-hs', card).value.trim() || 'exarius.org';
    const username = $('#mx-login-user', card).value.trim();
    const password = $('#mx-login-pass', card).value;
    if (!username || !password) throw new Error('用户名和密码都要填');
    const d = await api('/matrix/login', { method: 'POST', body: { homeserver, username, password } });
    state.matrix = d;
    matrixLastSig = '';
    toast(d.warning ? `已登录，但还没连上：${d.warning}` : 'Matrix 同步已开启 ☁️');
    renderMe();
    startMatrixPoll();
  }));

  $('#mx-register-start', card)?.addEventListener('click', () => withBusy($('#mx-register-start', card), '正在发送邮件…', async () => {
    const homeserver = $('#mx-hs', card).value.trim() || 'exarius.org';
    const username = $('#mx-reg-user', card).value.trim();
    const email = $('#mx-reg-mail', card).value.trim();
    const password = $('#mx-reg-pass', card).value;
    if (!username || !email || !password) throw new Error('用户名、邮箱和密码都要填');
    const d = await api('/matrix/register/start', { method: 'POST', body: { homeserver, username, email, password } });
    state.matrix = { ...(state.matrix || {}), registration: { pending: true, email: d.email, username: d.username, hs: d.homeserver } };
    matrixLastSig = '';
    toast('验证邮件已发送，去邮箱点确认链接');
    renderMe();
  }));

  $('#mx-complete', card)?.addEventListener('click', () => withBusy($('#mx-complete', card), '正在完成注册…', async () => {
    const d = await api('/matrix/register/complete', { method: 'POST', body: {} });
    state.matrix = d;
    matrixLastSig = '';
    toast(d.warning ? `注册成功，但还没连上：${d.warning}` : '注册成功，Matrix 同步已开启 ☁️');
    renderMe();
    startMatrixPoll();
  }));

  $('#mx-reset-reg', card)?.addEventListener('click', () => {
    if (state.matrix) state.matrix.registration = { pending: false };
    state.matrixMode = 'register';
    renderMe();
  });

  $('#mx-refresh-status', card)?.addEventListener('click', () => withBusy($('#mx-refresh-status', card), '刷新中…', async () => {
    state.matrix = await api('/matrix/status');
    matrixLastSig = '';
    renderMe();
    toast('状态已刷新');
  }));

  $('#mx-create-room', card)?.addEventListener('click', () => withBusy($('#mx-create-room', card), '正在创建…', async () => {
    const d = await api('/matrix/room/create', { method: 'POST', body: { name: '鼠窝' } });
    state.matrix = d;
    matrixLastSig = '';
    toast('「鼠窝」房间已创建，可以邀请哥们了');
    renderMe();
  }));

  $('#mx-invite-btn', card)?.addEventListener('click', () => withBusy($('#mx-invite-btn', card), '发送中…', async () => {
    const inp = $('#mx-invite-id', card);
    const raw = inp.value.trim();
    if (!raw) throw new Error('填对方的 Matrix 用户名或 ID');
    const body = raw.startsWith('@') ? { userId: raw } : { username: raw };
    const d = await api('/matrix/room/invite', { method: 'POST', body });
    if (inp) inp.value = '';
    toast(`已邀请 ${d.invitedUserId || raw}`);
    state.matrix = { ...(state.matrix || {}), ...d };
    matrixLastSig = '';
    renderMe();
  }));

  const inviteByUserId = async (userId, btn) => {
    if (state.matrixBusy) return;
    state.matrixBusy = true;
    showErr('');
    if (btn) btn.disabled = true;
    try {
      const d = await api('/matrix/room/invite', { method: 'POST', body: { userId } });
      toast(`已邀请 ${d.invitedUserId || userId}`);
      state.matrix = { ...(state.matrix || {}), ...d };
      matrixLastSig = '';
      renderMe();
    } catch (e) {
      showErr(e.message || '邀请失败');
      if (btn) btn.disabled = false;
    } finally {
      state.matrixBusy = false;
    }
  };

  $('#mx-user-search-btn', card)?.addEventListener('click', () => withBusy($('#mx-user-search-btn', card), '查找中…', async () => {
    const raw = $('#mx-invite-id', card)?.value.trim();
    const box = $('#mx-user-results', card);
    if (!raw) throw new Error('先输入要查找的用户名');
    const d = await api(`/matrix/users/search?q=${encodeURIComponent(raw)}`);
    if (!box) return;
    if (d.unavailable) {
      box.innerHTML = `<div class="mx-user-empty">${esc(d.error || '服务器没开用户搜索，直接填完整 Matrix ID 邀请')}</div>`;
      return;
    }
    const results = d.results || [];
    if (!results.length) {
      box.innerHTML = `<div class="mx-user-empty">没搜到已注册用户。确认对方已经注册并完成邮箱验证，或者直接填完整 @用户名:${esc(state.matrix?.serverName || 'exarius.org')} 邀请。</div>`;
      return;
    }
    box.innerHTML = results.map((u) => `<button type="button" class="mx-user-item" data-user-id="${esc(u.userId)}">
      <strong>${esc(u.displayName || u.userId.replace(/^@/, '').split(':')[0])}</strong>
      <small>${esc(u.userId)}</small>
    </button>`).join('');
    $$('.mx-user-item', box).forEach((b) => b.addEventListener('click', () => inviteByUserId(b.dataset.userId, b)));
  }));

  $$('[data-invite-quick]', card).forEach((b) => b.addEventListener('click', async () => {
    const name = b.dataset.inviteQuick;
    if (state.matrixBusy) return;
    state.matrixBusy = true;
    b.disabled = true;
    showErr('');
    try {
      const d = await api('/matrix/room/invite', { method: 'POST', body: { username: name } });
      toast(`已邀请 ${d.invitedUserId || name}`);
      state.matrix = { ...(state.matrix || {}), ...d };
      matrixLastSig = '';
      renderMe();
    } catch (e) {
      showErr(e.message || '邀请失败');
      b.disabled = false;
    } finally {
      state.matrixBusy = false;
    }
  }));

  $('#mx-logout', card)?.addEventListener('click', async () => {
    if (!confirm('断开 Matrix 同步？本地聊天和周五夜战况不会删除。')) return;
    state.matrixBusy = true;
    try {
      const d = await api('/matrix/logout', { method: 'POST', body: {} });
      state.matrix = d;
      state.matrixMode = 'login';
      matrixLastSig = '';
      stopMatrixPoll();
      toast('已断开同步账号');
      renderMe();
    } catch (e) {
      toast(e.message, true);
    } finally {
      state.matrixBusy = false;
    }
  });
}

async function loadPushStatus() {
  try {
    state.pushStatus = await api('/push/status');
  } catch {}
  return state.pushStatus;
}

function readNativePush() {
  try {
    if (window.NestPush && typeof window.NestPush.getStatus === 'function') {
      return JSON.parse(window.NestPush.getStatus() || '{}');
    }
  } catch {}
  return null;
}

function syncNativePush() {
  const p = state.pushStatus;
  const me = state.me;
  const bridge = window.NestPush;
  if (!bridge || !me) return;
  try {
    if (p?.configured && p.appId && p.appKey) {
      bridge.configure(p.appId, p.appKey, me.username || '');
    } else if (typeof bridge.setAlias === 'function') {
      bridge.setAlias(me.username || '');
    }
    state.pushNative = readNativePush();
  } catch {}
}

function pollPushNative(tries = 5) {
  if (state.pushPollTimer) {
    clearTimeout(state.pushPollTimer);
    state.pushPollTimer = null;
  }
  state.pushNative = readNativePush();
  if (state.pushNative?.registered || tries <= 0) {
    if (state.tab === 'me' && !state.pushBusy) renderMe();
    return;
  }
  state.pushPollTimer = setTimeout(() => pollPushNative(tries - 1), 2200);
}

function pushCardHtml(me) {
  const p = state.pushStatus || {};
  const n = state.pushNative || readNativePush() || {};
  const hasBridge = !!window.NestPush;
  let statusText = '未配置';
  let statusCls = 'wait';
  if (p.configured) {
    if (!hasBridge) {
      statusText = '配置已保存（网页端不注册系统推送）';
      statusCls = 'wait';
    } else if (n.registered) {
      statusText = `已注册 · 别名 ${n.alias || me.username}`;
      statusCls = 'ok';
    } else if (n.lastError) {
      statusText = `注册失败：${n.lastError}`;
      statusCls = 'err';
    } else {
      statusText = '正在向小米推送注册…';
      statusCls = 'wait';
    }
  } else if (hasBridge && n.aliasSet) {
    statusText = `等待配置（别名 ${n.alias || me.username} 已登记）`;
    statusCls = 'wait';
  }
  const deviceNote = hasBridge
    ? (n.supported ? `检测到小米设备 · ${n.manufacturer || 'Xiaomi'}` : `当前设备：${n.manufacturer || '未知'}，小米推送只在小米手机上生效`)
    : '当前是浏览器页面，小米推送只在安卓 APK 中生效';
  const templateMode = !!(p.channelId && p.templateId);
  return `<div class="me-card full mx-card" id="push-card">
    <div class="mx-head">
      <div>
        <h2>📲 小米推送</h2>
        <div class="sub">走小米系统级推送通道：别人发群消息时，你就算划掉 App 也能在通知栏收到，点开直接进群聊。配置只存本机，不会上传到 GitHub 或 Matrix。</div>
      </div>
      <span class="mx-pill ${statusCls}">${esc(statusText)}</span>
    </div>
    <div class="mx-info-grid">
      <div class="mx-info-row"><span>当前别名</span><b>${esc(me.username)}</b></div>
      <div class="mx-info-row"><span>推送通道</span><b>${templateMode ? '私信 Channel + 模板' : '默认通道（每日限制 1 条，建议补 Channel/模板）'}</b></div>
      <div class="mx-info-row"><span>设备</span><b>${esc(deviceNote)}</b></div>
    </div>
    <div class="push-form">
      <div class="mx-field"><label>AppID</label><input class="input" id="push-app-id" value="${esc(p.appId || '')}" placeholder="小米开放平台 → 推送服务里的 AppID" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
      <div class="mx-field"><label>AppKey</label><input class="input" id="push-app-key" value="${esc(p.appKey || '')}" placeholder="AppKey" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
      <div class="mx-field"><label>AppSecret</label><input class="input" id="push-app-secret" type="password" placeholder="${p.hasSecret ? '已保存，不改就留空' : 'AppSecret（仅保存在本机）'}" autocomplete="off"></div>
      <div class="push-form-row">
        <div class="mx-field"><label>Channel ID（选填）</label><input class="input" id="push-channel-id" value="${esc(p.channelId || '')}" placeholder="私信通道 ID" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <div class="mx-field"><label>模板 ID（选填）</label><input class="input" id="push-template-id" value="${esc(p.templateId || '')}" placeholder="模板 ID，如 1001" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
      </div>
      <div class="mx-field"><label>模板参数 JSON（填了模板才用）</label><input class="input" id="push-template-param" value="${esc(p.templateParam || '')}" placeholder='{"keywords1":"{sender}","keywords2":"{message}"}' autocomplete="off" autocapitalize="off" spellcheck="false"></div>
      <div class="mx-hint">不填 Channel/模板会走默认通道，小米限制每台设备每天 1 条；在小米推送运营平台「消息分类管理」申请私信 Channel 和模板后填上，才能不限量实时收群消息。模板参数里可用占位符 {sender}、{message}。</div>
    </div>
    <div class="mx-error ${state.pushError ? 'show' : ''}" id="push-error">${esc(state.pushError || '')}</div>
    <div class="mx-actions">
      <button class="btn sm" id="push-save" type="button">保存并注册</button>
      <button class="btn ghost sm" id="push-test" type="button">发送测试推送</button>
      <button class="btn ghost sm" id="push-clear" type="button">清除本机配置</button>
    </div>
    <div class="mx-hint">首次配置后去手机「设置 → 应用设置 → 鼠窝 Nest」确认通知权限、允许自启动（MIUI 保活推送更稳），然后点一次「发送测试推送」验证。</div>
  </div>`;
}

function bindPushCard(view) {
  const card = $('#push-card', view);
  if (!card) return;
  const errEl = $('#push-error', card);
  const showErr = (msg) => {
    state.pushError = msg || '';
    if (!errEl) return;
    errEl.textContent = msg || '';
    errEl.classList.toggle('show', !!msg);
  };
  const refresh = async () => {
    const native = readNativePush();
    if (native) state.pushNative = native;
    if (state.tab === 'me' && !state.pushBusy) renderMe();
  };
  $('#push-save', card)?.addEventListener('click', async () => {
    if (state.pushBusy) return;
    state.pushBusy = true;
    showErr('');
    try {
      const d = await api('/push/config', {
        method: 'POST',
        body: {
          appId: $('#push-app-id', card)?.value || '',
          appKey: $('#push-app-key', card)?.value || '',
          appSecret: $('#push-app-secret', card)?.value || '',
          channelId: $('#push-channel-id', card)?.value || '',
          templateId: $('#push-template-id', card)?.value || '',
          templateParam: $('#push-template-param', card)?.value || ''
        }
      });
      state.pushStatus = d;
      state.pushBusy = false;
      syncNativePush();
      renderMe();
      toast('配置已保存，正在注册小米推送');
      pollPushNative(5);
    } catch (e) {
      state.pushBusy = false;
      showErr(e.message || '保存失败');
    }
  });
  $('#push-test', card)?.addEventListener('click', async () => {
    if (state.pushBusy) return;
    state.pushBusy = true;
    showErr('');
    try {
      await api('/push/test', { method: 'POST' });
      state.pushBusy = false;
      toast('测试推送已发出，去桌面或锁屏看看能不能收到');
    } catch (e) {
      state.pushBusy = false;
      showErr(e.message || '测试推送失败');
    }
  });
  $('#push-clear', card)?.addEventListener('click', async () => {
    if (state.pushBusy) return;
    state.pushBusy = true;
    showErr('');
    try {
      const d = await api('/push/config', { method: 'DELETE' });
      state.pushStatus = d;
      try { window.NestPush?.disable?.(); } catch {}
      state.pushNative = readNativePush();
      state.pushBusy = false;
      renderMe();
      toast('已清除本机小米推送配置');
    } catch (e) {
      state.pushBusy = false;
      showErr(e.message || '清除失败');
    }
  });
}

const WEBPUSH_PROVIDER_META = {
  feishu: {
    label: '飞书群机器人',
    fieldLabel: '飞书群机器人 Webhook',
    placeholder: 'https://open.feishu.cn/open-apis/bot/v2/hook/...',
    guide: '在飞书里建一个群（把哥们拉进来）→ 群设置 → 群机器人 → 添加「自定义机器人」→ 复制 Webhook 地址粘到上面。安全设置选「自定义关键词」填 <b>鼠窝</b>。之后群里有人发消息，所有飞书群成员都会收到手机通知。'
  },
  wecom: {
    label: '企业微信群机器人',
    fieldLabel: '企业微信群机器人 Webhook',
    placeholder: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...',
    guide: '在企业微信里建群（把哥们拉进来）→ 群设置 → 群机器人 → 添加机器人 → 复制 Webhook 地址。手机装企业微信并允许通知即可，群里成员都会收到。'
  },
  dingtalk: {
    label: '钉钉群机器人',
    fieldLabel: '钉钉群机器人 Webhook',
    placeholder: 'https://oapi.dingtalk.com/robot/send?access_token=...',
    guide: '在钉钉里建群（把哥们拉进来）→ 群设置 → 机器人 → 添加机器人 → 自定义机器人 → 复制 Webhook 地址。安全设置选「自定义关键词」填 <b>鼠窝</b>。'
  },
  wxpusher: {
    label: 'WxPusher',
    fieldLabel: '',
    placeholder: '',
    guide: '到 wxpusher.zjiecode.com 后台注册并创建一个应用，再建一个主题：复制应用的 <b>appToken</b> 和主题 ID；把主题的订阅二维码发给哥们扫码订阅。消息会走 WxPusher 的通知通道，不用打开鼠窝、不用挂后台（首次配置需要几分钟，订阅者按提示接收）。'
  },
  pushplus: {
    label: 'PushPlus（微信通知）',
    fieldLabel: '',
    placeholder: '',
    guide: '最省事：微信扫码登录 pushplus.plus →「发送消息 → 一对多消息」新建私密群组 → 复制<b>群组编码</b>，再在个人中心复制 <b>token</b>（首次调用接口要按页面提示实名）。把群组二维码发给哥们用微信扫码加入；以后通知直接以「PushPlus 推送加」公众号消息发到微信，不用装新 App、不用挂后台，小米华为手机都一样。'
  },
  custom: {
    label: '通用 Webhook',
    fieldLabel: 'Webhook 地址',
    placeholder: 'https://你的转发服务/notify',
    guide: '任何能接收 JSON POST 的地址都行；会发送 <code>{"title":"鼠窝 Nest · 新群消息","text":"发信人：内容"}</code>。适合自建转发服务或其它自动化工具。'
  }
};

async function loadWebPushStatus() {
  try {
    state.webPushStatus = await api('/webpush/status');
  } catch {}
  return state.webPushStatus;
}

function webPushCardHtml(me) {
  const w = state.webPushStatus || {};
  const isAdmin = me?.role === 'admin';
  const provider = w.provider || 'feishu';
  const meta = WEBPUSH_PROVIDER_META[provider] || WEBPUSH_PROVIDER_META.feishu;
  const configured = !!w.configured;
  const statusText = configured ? `已开启 · ${w.providerName || meta.label}` : '未配置';
  const statusCls = configured ? 'ok' : 'wait';
  const whenText = w.when === 'always' ? '始终同时发送' : '小米推送未配置或失败时兜底';
  const updated = w.updatedAt
    ? `${w.updatedBy ? `@${esc(w.updatedBy)} · ` : ''}${new Date(w.updatedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}`
    : '还没保存过';
  const providerOptions = Object.entries(WEBPUSH_PROVIDER_META)
    .map(([id, m]) => `<option value="${id}" ${id === provider ? 'selected' : ''}>${esc(m.label)}</option>`)
    .join('');

  const adminForm = isAdmin ? `
    <div class="push-form">
      <div class="mx-field">
        <label>推送通道</label>
        <select class="input" id="webpush-provider">${providerOptions}</select>
      </div>
      <div class="mx-field" id="wp-url-field" ${provider === 'wxpusher' || provider === 'pushplus' ? 'style="display:none"' : ''}>
        <label id="wp-url-label">${esc(meta.fieldLabel || 'Webhook 地址')}</label>
        <input class="input" id="webpush-url" value="${esc(provider === 'wxpusher' || provider === 'pushplus' ? '' : (w.url || ''))}" placeholder="${esc(meta.placeholder || '')}" autocomplete="off" autocapitalize="off" spellcheck="false">
      </div>
      <div class="wp-wx-fields" id="wp-wx-fields" ${provider === 'wxpusher' ? '' : 'style="display:none"'}>
        <div class="mx-field">
          <label>WxPusher AppToken</label>
          <input class="input" id="webpush-token" type="password" placeholder="${w.hasToken ? '已保存，不改就留空' : 'AT_ 开头的 appToken'}" autocomplete="off" autocapitalize="off" spellcheck="false">
        </div>
        <div class="mx-field">
          <label>主题 ID（topicIds，多个用逗号分隔）</label>
          <input class="input" id="webpush-topics" value="${esc((w.topicIds || []).join(','))}" placeholder="例如 12345" autocomplete="off" autocapitalize="off" spellcheck="false">
        </div>
      </div>
      <div class="wp-wx-fields" id="wp-pushplus-fields" ${provider === 'pushplus' ? '' : 'style="display:none"'}>
        <div class="mx-field">
          <label>PushPlus token</label>
          <input class="input" id="webpush-pushplus-token" type="password" placeholder="${w.hasPushPlusToken ? '已保存，不改就留空' : 'pushplus.plus 后台复制的 token'}" autocomplete="off" autocapitalize="off" spellcheck="false">
        </div>
        <div class="mx-field">
          <label>群组编码（topic）</label>
          <input class="input" id="webpush-pushplus-topic" value="${esc(w.pushplusTopic || '')}" placeholder="一对多消息里新建群组的群组编码" autocomplete="off" autocapitalize="off" spellcheck="false">
        </div>
      </div>
      <label class="push-check">
        <input type="checkbox" id="webpush-always" ${w.when === 'always' ? 'checked' : ''}>
        <span>同时发送：即使小米推送成功也发一份外部通知（默认只在小米推送没配或失败时兜底，避免重复提醒）</span>
      </label>
      <div class="wp-guide" id="webpush-guide">${meta.guide}</div>
      <div class="mx-hint">保存后会自动通过 Matrix 同步房间发给窝里成员；他们打开鼠窝就会生效，不用自己填。appToken / token / Webhook 属于敏感信息，只会发到你们自己的私密房间。</div>
    </div>` : `
    <div class="wp-guide">${configured
      ? `窝主已经配好 <b>${esc(w.providerName || meta.label)}</b>，这台手机会自动同步配置，不需要你填任何东西。想确认能不能收到通知，点一下「发送测试推送」即可。`
      : '窝主还没设置外部离线推送。设置好以后你这里不用填任何东西，登录着账号、加入鼠窝同步房间，打开软件就会自动生效。'}</div>`;

  return `<div class="me-card full mx-card" id="webpush-card">
    <div class="mx-head">
      <div>
        <h2>🔔 外部离线推送</h2>
        <div class="sub">借用飞书 / 企业微信 / 钉钉 / PushPlus / WxPusher 的官方通知通道：群里有人发消息，手机锁屏也能收到，不用打开鼠窝、不用挂后台。最省事选 PushPlus，微信里直接收，小米华为手机都一样。</div>
      </div>
      <span class="mx-pill ${statusCls}">${esc(statusText)}</span>
    </div>
    <div class="mx-info-grid">
      <div class="mx-info-row"><span>当前通道</span><b>${configured ? esc(w.providerName || meta.label) : '未配置'}</b></div>
      <div class="mx-info-row"><span>触发方式</span><b>${configured ? esc(whenText) : '—'}</b></div>
      <div class="mx-info-row"><span>最近更新</span><b>${configured ? updated : '—'}</b></div>
    </div>
    ${adminForm}
    <div class="mx-error ${state.webPushError ? 'show' : ''}" id="webpush-error">${esc(state.webPushError || '')}</div>
    <div class="mx-actions">
      ${isAdmin ? `<button class="btn sm" id="webpush-save" type="button">保存并同步</button>` : `<button class="btn ghost sm" id="webpush-refresh" type="button">刷新配置</button>`}
      ${configured ? `<button class="btn ghost sm" id="webpush-test" type="button">发送测试推送</button>` : ''}
      ${isAdmin ? `<button class="btn ghost sm" id="webpush-clear" type="button">清除配置</button>` : ''}
    </div>
    <div class="mx-hint">通知会以群机器人 / 服务号消息的形式出现在对应软件里，点开看到的是发信人和消息内容；它不是鼠窝 App 自带的系统级通道。要做到真正"关掉鼠窝也能收、点开直接进鼠窝群聊"，仍然需要小米推送，但那个必须自己到小米开放平台注册应用。</div>
  </div>`;
}

function bindWebPushCard(view) {
  const card = $('#webpush-card', view);
  if (!card) return;
  const errEl = $('#webpush-error', card);
  const showErr = (msg) => {
    state.webPushError = msg || '';
    if (!errEl) return;
    errEl.textContent = msg || '';
    errEl.classList.toggle('show', !!msg);
  };
  const providerSelect = $('#webpush-provider', card);
  const syncProviderFields = () => {
    const p = providerSelect?.value || 'feishu';
    const meta = WEBPUSH_PROVIDER_META[p] || WEBPUSH_PROVIDER_META.feishu;
    const urlField = $('#wp-url-field', card);
    const urlInput = $('#webpush-url', card);
    const urlLabel = $('#wp-url-label', card);
    const wxBox = $('#wp-wx-fields', card);
    const ppBox = $('#wp-pushplus-fields', card);
    const guide = $('#webpush-guide', card);
    const usesUrl = p !== 'wxpusher' && p !== 'pushplus';
    if (urlField) urlField.style.display = usesUrl ? '' : 'none';
    if (urlLabel) urlLabel.textContent = meta.fieldLabel || 'Webhook 地址';
    if (urlInput) urlInput.placeholder = meta.placeholder || '';
    if (wxBox) wxBox.style.display = p === 'wxpusher' ? 'flex' : 'none';
    if (ppBox) ppBox.style.display = p === 'pushplus' ? 'flex' : 'none';
    if (guide) guide.innerHTML = meta.guide;
  };
  providerSelect?.addEventListener('change', syncProviderFields);

  $('#webpush-save', card)?.addEventListener('click', async () => {
    if (state.webPushBusy) return;
    state.webPushBusy = true;
    showErr('');
    const provider = providerSelect?.value || 'feishu';
    try {
      const d = await api('/webpush/config', {
        method: 'POST',
        body: {
          provider,
          url: provider === 'wxpusher' || provider === 'pushplus' ? '' : ($('#webpush-url', card)?.value || ''),
          appToken: provider === 'wxpusher' ? ($('#webpush-token', card)?.value || '') : '',
          topicIds: provider === 'wxpusher' ? ($('#webpush-topics', card)?.value || '') : [],
          pushplusToken: provider === 'pushplus' ? ($('#webpush-pushplus-token', card)?.value || '') : '',
          pushplusTopic: provider === 'pushplus' ? ($('#webpush-pushplus-topic', card)?.value || '') : '',
          when: $('#webpush-always', card)?.checked ? 'always' : 'fallback'
        }
      });
      state.webPushStatus = d;
      state.webPushBusy = false;
      const sync = d.sync || {};
      if (sync.error) {
        state.webPushError = `配置已保存到本机，但同步到小窝房间失败：${sync.error}`;
        renderMe();
        toast('已保存，但同步给小窝成员失败', true);
        return;
      }
      state.webPushError = '';
      renderMe();
      if (sync.skipped) toast('配置已保存；登录 Matrix 并选好同步房间后会自动同步给哥们');
      else toast('配置已保存，并同步给了窝里成员');
    } catch (e) {
      state.webPushBusy = false;
      showErr(e.message || '保存失败');
    }
  });

  $('#webpush-test', card)?.addEventListener('click', async () => {
    if (state.webPushBusy) return;
    state.webPushBusy = true;
    showErr('');
    try {
      const d = await api('/webpush/test', { method: 'POST', body: {} });
      state.webPushBusy = false;
      toast(`测试通知已发给${d.providerName || '推送通道'}，去手机通知栏看看`);
    } catch (e) {
      state.webPushBusy = false;
      showErr(e.message || '测试推送失败');
    }
  });

  $('#webpush-clear', card)?.addEventListener('click', async () => {
    if (state.webPushBusy) return;
    if (!confirm('清除全员离线推送配置？会同步到窝里成员，大家的手机都不再收到外部通知。')) return;
    state.webPushBusy = true;
    showErr('');
    try {
      const d = await api('/webpush/config', { method: 'DELETE' });
      state.webPushStatus = d;
      state.webPushBusy = false;
      state.webPushError = d.sync?.error ? `已清除本机配置，但同步到房间失败：${d.sync.error}` : '';
      renderMe();
      toast(d.sync?.error ? '已清除本机配置，但同步失败' : '已清除离线推送配置');
    } catch (e) {
      state.webPushBusy = false;
      showErr(e.message || '清除失败');
    }
  });

  $('#webpush-refresh', card)?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    await loadWebPushStatus();
    if (state.tab === 'me') renderMe();
    toast('已刷新离线推送配置');
  });
}

function renderMe() {
  const view = $('#view-me');
  const me = state.me;
  if (!me) return;
  const kws = String(me.keywords || '')
    .split(/[,，;；\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const splitFields = digSplitFields();
  const paperSet = new Set(splitFields.paper);
  const feedSet = new Set(splitFields.feed);
  const onlineSet = state.online;
  const customSources = state.sources.filter((s) => s.custom);
  const defaultSources = state.sources.filter((s) => !s.custom);

  view.innerHTML = `
  <div class="page">
    <header class="page-head">
      <div><h1>👤 我的</h1><p>调一下你的领域、推送和窝里的成员</p></div>
    </header>
    <div class="me-grid">
      <div class="me-card full">
        <div class="profile-row">
          ${avatarHtml(me, 'lg', true)}
          <div style="flex:1;min-width:0">
            <div class="p-name">${esc(me.nickname)} ${me.role === 'admin' ? '<span class="role-badge">窝主</span>' : ''}</div>
            <div class="p-sub">@${esc(me.username)} · 论文 ${paperSet.size} 个 · 推文 ${feedSet.size} 个领域</div>
          </div>
          <button class="btn ghost sm" id="me-edit">编辑资料</button>
        </div>
      </div>

      ${matrixCardHtml(me)}

      ${webPushCardHtml(me)}

      ${pushCardHtml(me)}

      ${updateCardHtml(me)}

      <div class="me-card" id="bili-me-card">
        <h2>📺 B站账号</h2>
        <div id="bili-me-body">${biliMeCardBodyHtml()}</div>
      </div>

      <div class="me-card">
        <h2>🔭 领域订阅</h2>
        <div class="sub">论文和推文分开勾，各按各的领域筛选，点一下就生效。</div>
        <div class="me-fg-title">📄 论文领域 <small>只影响论文分区</small></div>
        <div class="field-grid" id="me-paper-fields">
          ${state.fields.map((f) => `<button class="field-item ${paperSet.has(f.id) ? 'on' : ''}" data-field="${f.id}">
            <span class="fi-icon">${f.icon}</span><span class="fi-name">${esc(f.name)}</span><span class="fi-check">${paperSet.has(f.id) ? '✓' : ''}</span>
          </button>`).join('')}
        </div>
        <div class="me-fg-title" style="margin-top:16px">💬 公众号 / 科技推文领域 <small>只影响推文分区</small></div>
        <div class="field-grid" id="me-feed-fields">
          ${state.fields.map((f) => `<button class="field-item ${feedSet.has(f.id) ? 'on' : ''}" data-field="${f.id}">
            <span class="fi-icon">${f.icon}</span><span class="fi-name">${esc(f.name)}</span><span class="fi-check">${feedSet.has(f.id) ? '✓' : ''}</span>
          </button>`).join('')}
        </div>
      </div>

      <div class="me-card">
        <h2>🏷️ 自定义关键词</h2>
        <div class="sub">除了领域词，命中这些关键词的也会推给你（比如「锌碘电池」「NAS」）。</div>
        <div class="kw-list" id="me-kws">
          ${kws.length ? kws.map((k) => `<span class="kw">${esc(k)}<button data-delkw="${esc(k)}" title="删除">×</button></span>`).join('') : `<span style="color:var(--faint);font-size:12px">还没加关键词</span>`}
        </div>
        <div class="tag-input-row">
          <input class="input" id="me-kw-input" placeholder="输入关键词，逗号分隔多个" maxlength="120">
          <button class="btn sm" id="me-kw-add">添加</button>
        </div>

        <h2 style="margin-top:22px">🔔 每日推送</h2>
        <div class="sub">每天到点自动打包当日进展；Webhook 可推到飞书 / 钉钉 / 企微 / Bark。</div>
        <div class="form-row">
          <label style="font-size:12.5px;color:var(--muted)">推送时间</label>
          <input class="input" type="time" id="me-time" value="${esc(me.notify_time || '08:00')}" style="max-width:130px">
          <button class="btn sm ghost" id="me-browser-notify">开启浏览器通知</button>
        </div>
        <div class="form-row">
          <input class="input" id="me-webhook" placeholder="Webhook 地址（选填）" value="${esc(me.webhook || '')}">
          <button class="btn sm" id="me-push-save">保存</button>
        </div>
      </div>

      <div class="me-card">
        <h2>🎟️ 邀请码</h2>
        <div class="sub">${me.role === 'admin' ? '只开放三个固定邀请码，凭邀请码注册并进窝。' : '本窝只开放固定邀请码，凭邀请码进窝。'}</div>
        <div id="me-invites">
          ${state.invites.length
            ? state.invites.map((inv) => `<div class="invite-item">
                <span class="invite-code" data-code="${esc(inv.code)}" title="点击复制">${esc(inv.code)}</span>
                ${inv.role === 'admin' ? '<span class="role-badge">管理员</span>' : ''}
                <span class="inv-state">${inv.used_by ? `已注册 ${esc(inv.used_by.nickname)}` : '未注册，等哥们来领'}</span>
              </div>`).join('')
            : `<div style="color:var(--faint);font-size:12.5px;margin-bottom:8px">邀请码由窝主统一管理</div>`}
        </div>
      </div>

      <div class="me-card">
        <h2>📡 信息源</h2>
        <div class="sub">默认源已内置；可以加任意 RSS（自建 RSSHub 的 <code>/wechat/xxx</code> 就能跟公众号）。</div>
        <div id="me-custom-sources">
          ${customSources.length
            ? customSources.map((s) => `<div class="src-item"><span class="s-name">${esc(s.name)}</span><span class="tag">${kindLabel(s.kind)}</span><span class="s-url">${esc(s.url)}</span><button class="s-del" data-del-src="${esc(s.id)}" title="删除">✕</button></div>`).join('')
            : `<div style="color:var(--faint);font-size:12px;margin-bottom:6px">还没加自定义源</div>`}
        </div>
        <div class="form-row">
          <input class="input" id="ms-name" placeholder="名字，如「某公众号」" style="max-width:140px">
          <input class="input" id="ms-url" placeholder="RSS 链接 https://…">
        </div>
        <div class="form-row">
          <select class="input" id="ms-kind" style="max-width:110px"><option value="wechat">公众号</option><option value="tech">科技</option><option value="paper">论文</option></select>
          <select class="input" id="ms-field" style="max-width:140px"><option value="">不绑定领域</option>${state.fields.map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}</select>
          <button class="btn sm" id="ms-add">添加源</button>
        </div>
        <div class="section-title" style="margin:16px 0 4px">默认信息源</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">${defaultSources.map((s) => `<span class="tag" title="${esc(s.desc || '')}">${esc(s.name)} · ${kindLabel(s.kind)}</span>`).join('')}</div>
      </div>

      <div class="me-card full">
        <h2>🐭 窝里成员（${state.members.length}）</h2>
        <div class="sub">一起吹水、一起看视频、一起追进展的哥们。</div>
        <div id="me-members">
          ${state.members.map((m) => `<div class="member-item">
            ${avatarHtml(m, '', onlineSet.has(m.id) || m.online)}
            <div class="m-main">
              <div class="m-name">${esc(m.nickname)} ${m.id === me.id ? '<span class="tag">我</span>' : ''} ${m.role === 'admin' ? '<span class="role-badge">窝主</span>' : ''}</div>
              <div class="m-fields">${(m.fields || []).map((f) => fieldOf(f).name).join(' · ') || '还没选领域'}</div>
            </div>
            <span class="m-state ${onlineSet.has(m.id) ? 'on' : ''}">${onlineSet.has(m.id) ? '在线' : '离线'}</span>
          </div>`).join('')}
        </div>
      </div>

      <div class="me-card full" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
        <div class="me-app-sig" id="me-app-sig"><strong>鼠窝 Nest</strong><div class="sub" style="margin:2px 0 0">本地数据 + Matrix 同步 · v${esc(currentVersionInfo().version)}</div></div>
        <button class="btn ghost sm" id="me-logout" style="color:var(--red);border-color:rgba(255,107,107,.3)">退出登录</button>
      </div>
    </div>
  </div>`;

  bindBiliMeCard();
  bindMatrixCard(view);
  bindWebPushCard(view);
  bindPushCard(view);
  bindUpdateCard(view);
  updateBiliAccountBtn();
  if (!state.biliAccountLoaded) loadBiliAccount().catch(() => {});

  // 领域切换（论文、推文分开）
  $$('#me-paper-fields .field-item', view).forEach((btn) =>
    btn.addEventListener('click', () => toggleDigestField('paper', btn.dataset.field, true))
  );
  $$('#me-feed-fields .field-item', view).forEach((btn) =>
    btn.addEventListener('click', () => toggleDigestField('feed', btn.dataset.field, true))
  );

  // 关键词
  const addKw = async () => {
    const inp = $('#me-kw-input');
    const parts = inp.value.split(/[,，;；\s]+/).map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    const merged = [...new Set([...kws, ...parts])].slice(0, 30);
    try {
      const d = await api('/me', { method: 'PATCH', body: { keywords: merged.join(', ') } });
      state.me = d.user;
      renderMe();
      toast('关键词已保存');
    } catch (e) { toast(e.message, true); }
  };
  $('#me-kw-add', view)?.addEventListener('click', addKw);
  $('#me-kw-input', view)?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addKw(); } });
  $$('[data-delkw]', view).forEach((b) =>
    b.addEventListener('click', async () => {
      const next = kws.filter((k) => k !== b.dataset.delkw);
      try {
        const d = await api('/me', { method: 'PATCH', body: { keywords: next.join(', ') } });
        state.me = d.user;
        renderMe();
      } catch (e) { toast(e.message, true); }
    })
  );

  // 推送设置
  $('#me-push-save', view)?.addEventListener('click', async () => {
    try {
      const d = await api('/me', { method: 'PATCH', body: { notify_time: $('#me-time').value || '08:00', webhook: $('#me-webhook').value.trim() } });
      state.me = d.user;
      toast('推送设置已保存');
    } catch (e) { toast(e.message, true); }
  });
  $('#me-browser-notify', view)?.addEventListener('click', async () => {
    if (!('Notification' in window)) return toast('这个浏览器不支持通知', true);
    if (Notification.permission === 'granted') return toast('浏览器通知已经开着了');
    try {
      const p = await Notification.requestPermission();
      toast(p === 'granted' ? '浏览器通知已开启' : '没给通知权限', p !== 'granted');
    } catch { toast('这个环境开不了浏览器通知', true); }
  });

  // 邀请码（固定三个，只能复制不能新增）
  $$('.invite-code', view).forEach((el) =>
    el.addEventListener('click', async () => {
      const code = el.dataset.code;
      try {
        await navigator.clipboard.writeText(code);
        toast(`已复制邀请码 ${code}`);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = code;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); toast(`已复制邀请码 ${code}`); } catch { toast(`邀请码：${code}`); }
        ta.remove();
      }
    })
  );

  // 自定义源
  $('#ms-add', view)?.addEventListener('click', async () => {
    const name = $('#ms-name').value.trim();
    const url = $('#ms-url').value.trim();
    const kind = $('#ms-kind').value;
    const fid = $('#ms-field').value;
    if (!name || !url) return toast('名字和 RSS 链接都要填', true);
    try {
      const d = await api('/sources', { method: 'POST', body: { name, url, kind, fields: fid ? [fid] : [] } });
      state.sources = d.sources;
      renderMe();
      toast('信息源已添加，下一轮扫描生效');
    } catch (e) { toast(e.message, true); }
  });
  $$('[data-del-src]', view).forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        const d = await api(`/sources/${b.dataset.delSrc}`, { method: 'DELETE' });
        state.sources = d.sources;
        renderMe();
        toast('已删除信息源');
      } catch (e) { toast(e.message, true); }
    })
  );

  // 编辑资料
  $('#me-edit', view)?.addEventListener('click', openProfileEdit);
  $('#me-logout', view)?.addEventListener('click', async () => {
    try { await api('/auth/logout', { method: 'POST', body: {} }); } catch {}
    logoutLocal();
  });
}

function openProfileEdit() {
  const me = state.me;
  let pickedAvatar = me.avatar || '🐭';
  let pickedColor = me.color || '#c8f560';
  openModal(
    `${modalHead('编辑资料')}
     <div class="modal-body">
       <div class="field"><label>昵称</label><input class="input" id="pf-nick" value="${esc(me.nickname)}" maxlength="16"></div>
       <div class="field"><label>头像</label><div class="avatar-pick" id="pf-avatars">
         ${AVATARS.map((a) => `<button type="button" data-avatar="${a}" class="${a === pickedAvatar ? 'active' : ''}">${a}</button>`).join('')}
         ${AVATARS.includes(pickedAvatar) ? '' : `<button type="button" data-avatar="${esc(pickedAvatar)}" class="active">${esc(pickedAvatar)}</button>`}
       </div></div>
       <div class="field"><label>主题色</label><div class="color-pick" id="pf-colors">
         ${COLORS.map((c) => `<button type="button" style="background:${c}" data-color="${c}" class="${c === pickedColor ? 'active' : ''}"></button>`).join('')}
       </div></div>
       <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px">
         <button class="btn ghost sm" id="pf-cancel">取消</button>
         <button class="btn sm" id="pf-save">保存</button>
       </div>
     </div>`
  );
  $$('#pf-avatars button').forEach((b) =>
    b.addEventListener('click', () => {
      pickedAvatar = b.dataset.avatar;
      $$('#pf-avatars button').forEach((x) => x.classList.toggle('active', x === b));
    })
  );
  $$('#pf-colors button').forEach((b) =>
    b.addEventListener('click', () => {
      pickedColor = b.dataset.color;
      $$('#pf-colors button').forEach((x) => x.classList.toggle('active', x === b));
    })
  );
  $('#pf-cancel').addEventListener('click', closeModal);
  $('#pf-save').addEventListener('click', async () => {
    const nickname = $('#pf-nick').value.trim();
    if (!nickname) return toast('昵称不能空', true);
    try {
      const d = await api('/me', { method: 'PATCH', body: { nickname, avatar: pickedAvatar, color: pickedColor } });
      state.me = d.user;
      closeModal();
      renderSideUser();
      renderMe();
      renderChatHead();
      toast('资料已更新');
    } catch (e) { toast(e.message, true); }
  });
}

/* ================= 片库（内置影视源） ================= */
function fmtDuration(sec) {
  const n = Number(sec) || 0;
  if (!n) return '';
  const h = Math.floor(n / 3600);
  const m = Math.floor((n % 3600) / 60);
  const ss = String(Math.floor(n % 60)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

function safeUrl(u) {
  return /^https?:\/\//i.test(String(u || '')) ? String(u) : '';
}

function mediaImgUrl(u) {
  const raw = safeUrl(u);
  return raw ? `/api/media/image?url=${encodeURIComponent(raw)}` : '';
}

function mediaCardHtml(v) {
  const thumb = mediaImgUrl(v.thumb || v.preview);
  const tags = (v.tags || []).slice(0, 3).map((t) => `<span>${esc(t)}</span>`).join('');
  return `
    <article class="mcard" data-play="${v.id}">
      <div class="mc-thumb">
        <div class="mc-fallback">🎞</div>
        ${thumb ? `<img loading="lazy" src="${esc(thumb)}" alt="">` : ''}
        ${v.cat_name ? `<span class="mc-cat">${esc(v.cat_name)}</span>` : ''}
        ${v.is_vip ? `<span class="mc-vip">VIP</span>` : ''}
        ${fmtDuration(v.duration) ? `<span class="mc-dur">${fmtDuration(v.duration)}</span>` : ''}
        <span class="mc-hoverplay">▶</span>
        <span class="mc-spin"><span class="spinner"></span></span>
      </div>
      <div class="mc-body">
        <h3 title="${esc(v.title)}">${esc(v.title)}</h3>
        <div class="mc-meta">
          <span>${fmtCount(v.play)} 播放</span>
          <span>·</span>
          <span>${fmtCount(v.like)} 赞</span>
          ${v.updated_at ? `<span>·</span><span>${esc(String(v.updated_at).slice(0, 10))}</span>` : ''}
        </div>
        ${tags ? `<div class="mc-tags">${tags}</div>` : ''}
      </div>
    </article>`;
}

function mediaSkeletonHtml(n = 10) {
  return `<div class="mgrid">${Array.from({ length: n })
    .map(
      () => `<div class="mcard mskel"><div class="mc-thumb"></div><div class="mc-body"><div class="sk-line w80"></div><div class="sk-line w55"></div><div class="sk-line w35"></div></div></div>`
    )
    .join('')}</div>`;
}

function sameMediaChannel(a, b) {
  return String(a ?? '') === String(b ?? '');
}

function mediaSourceMeta(key) {
  return key === 'mdtv'
    ? { key: 'mdtv', name: '暮色', sub: '1.0.6' }
    : { key: 'hlw', name: '黑料网', sub: '网页直连' };
}

function renderMediaSourceTabs() {
  const box = $('#media-source-tabs');
  if (!box) return;
  const keys = ['hlw', 'mdtv'];
  box.innerHTML = keys
    .map((key) => {
      const m = mediaSourceMeta(key);
      const active = state.mediaSourceKey === key;
      return `<button class="msource-tab ${active ? 'active' : ''}" type="button" data-source-key="${m.key}" aria-pressed="${active ? 'true' : 'false'}">
        <span>${esc(m.name)}</span><small>${esc(m.sub)}</small>
      </button>`;
    })
    .join('');
}

function switchMediaSource(next) {
  const key = next === 'mdtv' ? 'mdtv' : 'hlw';
  if (key === state.mediaSourceKey && state.mediaChannelsLoaded) return;
  state.mediaSourceKey = key;
  try { localStorage.setItem('nest_media_source', key); } catch {}
  state.mediaChannelsSeq += 1;
  state.mediaSeq += 1;
  state.mediaChannels = [];
  state.mediaChannelsLoaded = false;
  state.mediaChannelsLoading = false;
  state.mediaChannelsError = '';
  state.mediaSource = null;
  state.mediaChannelId = null;
  state.mediaItems = [];
  state.mediaPage = 1;
  state.mediaLastPage = 1;
  state.mediaTotal = 0;
  state.mediaMode = 'list';
  state.mediaSearchQ = '';
  state.mediaLoading = false;
  state.mediaError = '';
  const inp = $('#media-search-input');
  if (inp) inp.value = '';
  renderMediaSourceTabs();
  renderMediaStats();
  renderMediaChannels();
  renderMediaContent();
  loadMediaChannels();
}

function renderMediaView() {
  const view = $('#view-media');
  if (!view.dataset.ready) {
    try {
      const saved = localStorage.getItem('nest_media_source');
      if (saved === 'hlw' || saved === 'mdtv') state.mediaSourceKey = saved;
    } catch {}
    view.innerHTML = `
      <div class="media-page">
        <header class="media-hero">
          <div class="mh-main">
            <button class="mh-back" id="media-back-home" type="button">← 返回</button>
            <div class="mh-eyebrow"><span class="mh-dot"></span> NIGHT LIBRARY · 私藏放映厅</div>
            <h1>夜色片库</h1>
            <p id="media-stats">正在连接片库…</p>
            <form class="msearch" id="media-search-form">
              <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>
              <input id="media-search-input" placeholder="搜片名、题材、关键词…" autocomplete="off" maxlength="60">
              <button type="submit">搜索</button>
            </form>
          </div>
          <div class="mh-art" aria-hidden="true">
            <div class="mh-reel"><i></i><i></i><i></i><i></i></div>
            <div class="mh-ring r1"></div>
            <div class="mh-ring r2"></div>
          </div>
        </header>
        <div class="msource-tabs" id="media-source-tabs" role="tablist" aria-label="片源切换"></div>
        <div class="mch-head">
          <span class="mch-title">频道</span>
          <button class="mch-all" id="media-all-ch" type="button">全部频道 ›</button>
        </div>
        <div class="mch-rail" id="media-channels">
          ${Array.from({ length: 8 }).map(() => `<div class="mch-skel"></div>`).join('')}
        </div>
        <div id="media-content"><div class="m-loading"><span class="spinner"></span> 片库开灯中…</div></div>
      </div>`;
    view.dataset.ready = '1';
    bindMediaEvents();
  }
  renderMediaSourceTabs();
  renderMediaStats();
  renderMediaChannels();
  if (!state.mediaChannelsLoaded && !state.mediaChannelsLoading) loadMediaChannels();
  else if (state.mediaChannelsLoaded && !state.mediaItems.length && !state.mediaLoading && state.mediaChannelId) loadMediaList(true);
  else renderMediaContent();
}

function renderMediaStats() {
  const el = $('#media-stats');
  if (!el) return;
  if (state.mediaChannelsLoaded) {
    const sum = state.mediaChannels.reduce((a, c) => a + (Number(c.total) || 0), 0);
    const line = state.mediaSource?.line ? ` · ${state.mediaSource.line}` : '';
    const src = state.mediaSource?.version ? ` · 源：${state.mediaSource.name} ${state.mediaSource.version}${line}` : '';
    const countText = sum > 0 ? ` · <b>${sum.toLocaleString('zh-CN')}</b> 部片源` : ' · 网页源实时抓取';
    el.innerHTML = `<b>${state.mediaChannels.length}</b> 个频道${countText} · 点开即播，播放线路自动保鲜${esc(src)}`;
  } else if (state.mediaChannelsError) {
    el.textContent = state.mediaSourceKey === 'hlw' ? '黑料网没连上，点频道栏重试一下' : '片库没连上，点下面重试一下';
  } else {
    el.textContent = '正在连接片库…';
  }
}

async function loadMediaChannels() {
  const seq = ++state.mediaChannelsSeq;
  const sourceKey = state.mediaSourceKey;
  state.mediaChannelsLoading = true;
  state.mediaChannelsError = '';
  renderMediaStats();
  renderMediaChannels();
  try {
    const d = await api(`/media/channels?source=${encodeURIComponent(sourceKey)}`);
    if (seq !== state.mediaChannelsSeq || sourceKey !== state.mediaSourceKey) return;
    state.mediaChannels = d.channels || [];
    state.mediaSource = d.source || null;
    state.mediaChannelsLoaded = true;
    state.mediaChannelsLoading = false;
    if (!state.mediaChannelId && state.mediaChannels.length) state.mediaChannelId = String(state.mediaChannels[0].id);
    renderMediaStats();
    renderMediaChannels();
    if (state.mediaChannelId && !state.mediaItems.length) loadMediaList(true);
  } catch (e) {
    if (seq !== state.mediaChannelsSeq || sourceKey !== state.mediaSourceKey) return;
    state.mediaChannelsLoading = false;
    state.mediaChannelsError = e.message || '加载失败';
    renderMediaStats();
    renderMediaChannels();
    renderMediaContent();
  }
}

function renderMediaChannels() {
  const rail = $('#media-channels');
  if (!rail) return;
  if (state.mediaChannelsLoading && !state.mediaChannels.length) {
    rail.innerHTML = Array.from({ length: 8 }).map(() => `<div class="mch-skel"></div>`).join('');
    return;
  }
  if (state.mediaChannelsError) {
    rail.innerHTML = `<button class="mch mch-retry" id="media-ch-retry" type="button">片库连接失败，点我重试</button>`;
    return;
  }
  rail.innerHTML = state.mediaChannels
    .map((c) => {
      const img = mediaImgUrl(c.image);
      const active = sameMediaChannel(c.id, state.mediaChannelId) && state.mediaMode === 'list';
      const num = Number(c.total) > 0 ? fmtCount(c.total) : '实时';
      return `<button class="mch ${active ? 'active' : ''}" type="button" data-channel="${esc(String(c.id))}">
        <span class="mch-ico">${img ? `<img loading="lazy" src="${esc(img)}" alt="">` : `<i>${esc(String(c.name || '?').slice(0, 1))}</i>`}</span>
        <span class="mch-name">${esc(c.name)}</span>
        <span class="mch-num">${num}</span>
      </button>`;
    })
    .join('');
}

function mediaCurrentChannel() {
  return state.mediaChannels.find((c) => sameMediaChannel(c.id, state.mediaChannelId)) || null;
}

function selectMediaChannel(id) {
  const key = String(id ?? '');
  if (!key) return;
  if (state.mediaMode === 'list' && sameMediaChannel(state.mediaChannelId, key) && state.mediaItems.length) return;
  state.mediaMode = 'list';
  state.mediaChannelId = key;
  state.mediaSearchQ = '';
  const inp = $('#media-search-input');
  if (inp) inp.value = '';
  state.mediaItems = [];
  state.mediaPage = 1;
  state.mediaLastPage = 1;
  state.mediaTotal = 0;
  state.mediaError = '';
  renderMediaChannels();
  const rail = $('#media-channels');
  rail?.querySelector('.mch.active')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  const view = $('#view-media');
  if (view) view.scrollTop = 0;
  loadMediaList(true);
}

async function loadMediaList(reset = false) {
  if (state.mediaMode === 'list' && !state.mediaChannelId) return;
  if (state.mediaMode === 'search' && !state.mediaSearchQ) return;
  if (!reset && (state.mediaLoading || state.mediaPage >= state.mediaLastPage)) return;
  const sourceKey = state.mediaSourceKey;
  const seq = ++state.mediaSeq;
  if (reset) {
    state.mediaItems = [];
    state.mediaPage = 1;
    state.mediaLastPage = 1;
    state.mediaTotal = 0;
    state.mediaError = '';
  }
  state.mediaLoading = true;
  if (reset) renderMediaContent();
  else renderMediaMoreState();
  const pageNo = state.mediaPage;
  const mode = state.mediaMode;
  const q = state.mediaSearchQ;
  const ch = state.mediaChannelId;
  try {
    const url =
      mode === 'search'
        ? `/media/search?source=${encodeURIComponent(sourceKey)}&q=${encodeURIComponent(q)}&page=${pageNo}&size=24`
        : `/media/list?source=${encodeURIComponent(sourceKey)}&channel=${encodeURIComponent(String(ch))}&page=${pageNo}&size=24`;
    const d = await api(url);
    if (seq !== state.mediaSeq || sourceKey !== state.mediaSourceKey) return;
    const rows = (d.data || []).map((v) => ({ ...v, _page: pageNo, _mode: mode, _q: q, _ch: ch, _source: sourceKey }));
    state.mediaItems = reset ? rows : state.mediaItems.concat(rows);
    state.mediaPage = Number(d.current_page) || pageNo;
    state.mediaLastPage = Number(d.last_page) || 1;
    state.mediaTotal = Number(d.total) || 0;
    state.mediaLoading = false;
    renderMediaContent();
  } catch (e) {
    if (seq !== state.mediaSeq || sourceKey !== state.mediaSourceKey) return;
    state.mediaLoading = false;
    state.mediaError = e.message || '加载失败';
    renderMediaContent();
  }
}

function renderMediaMoreState() {
  const more = $('#media-more');
  if (more) {
    more.disabled = true;
    more.innerHTML = `<span class="spinner"></span> 正在搬片…`;
  }
}

function renderMediaContent() {
  const box = $('#media-content');
  if (!box) return;
  if (state.mediaError && !state.mediaItems.length) {
    box.innerHTML = `<div class="empty-box media-empty"><div class="em">🎞️</div><h3>片库这页没搬出来</h3><p>${esc(state.mediaError)}</p><button class="btn sm" id="media-retry">重新加载</button></div>`;
    return;
  }
  if (state.mediaLoading && !state.mediaItems.length) {
    box.innerHTML = mediaSkeletonHtml(10);
    return;
  }
  if (!state.mediaItems.length) {
    box.innerHTML = `<div class="empty-box media-empty"><div class="em">🔍</div><h3>${state.mediaMode === 'search' ? '没搜到这条片子' : '这个频道还没片'}</h3><p>${state.mediaMode === 'search' ? '换个关键词，或者回频道里逛逛' : '换一个频道看看'}</p></div>`;
    return;
  }
  const first = state.mediaItems[0];
  const rest = state.mediaItems.slice(1);
  const bg = mediaImgUrl(first.thumb) || mediaImgUrl(first.preview);
  const featTags = (first.tags || [])
    .slice(0, 5)
    .map((t) => `<span>${esc(t)}</span>`)
    .join('');
  const searchHead =
    state.mediaMode === 'search'
      ? `<div class="m-resbar">
          <div><strong>“${esc(state.mediaSearchQ)}”</strong> 共 <b>${state.mediaTotal.toLocaleString('zh-CN')}</b> 部</div>
          <button class="btn ghost sm" id="media-back" type="button">← 回频道</button>
        </div>`
      : '';
  const more =
    state.mediaPage < state.mediaLastPage
      ? `<div class="media-more"><button class="btn ghost" id="media-more" type="button">加载更多（第 ${state.mediaPage + 1}/${state.mediaLastPage} 页）</button></div>`
      : `<div class="media-end">— 到底了，${state.mediaTotal > 0 ? `共 ${state.mediaTotal.toLocaleString('zh-CN')} 部` : `共 ${state.mediaLastPage.toLocaleString('zh-CN')} 页`} —</div>`;
  box.innerHTML = `
    ${searchHead}
    <section class="mfeat" data-play="${first.id}">
      <div class="mf-media">
        <div class="mf-fallback"></div>
        ${bg ? `<img src="${esc(bg)}" alt="">` : ''}
      </div>
      <div class="mf-shade"></div>
      <div class="mf-body">
        <span class="mf-kicker">${state.mediaMode === 'search' ? '搜索精选' : '今晚精选'}</span>
        <h2>${esc(first.title)}</h2>
        <div class="mf-tags">
          ${first.cat_name ? `<span class="mf-cat">${esc(first.cat_name)}</span>` : ''}
          ${featTags}
        </div>
        <div class="mf-meta">
          <span>${fmtCount(first.play)} 播放</span>
          <span>${fmtCount(first.like)} 赞</span>
          ${fmtDuration(first.duration) ? `<span>${fmtDuration(first.duration)}</span>` : ''}
          ${first.updated_at ? `<span>${esc(String(first.updated_at).slice(0, 10))}</span>` : ''}
        </div>
        <button class="mf-play" type="button" data-play="${first.id}">
          <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg> 立即播放
        </button>
      </div>
    </section>
    ${rest.length ? `<div class="mgrid">${rest.map(mediaCardHtml).join('')}</div>` : ''}
    ${state.mediaLoading ? `<div class="m-loading"><span class="spinner"></span> 正在搬片…</div>` : more}
  `;
}

function bindMediaEvents() {
  const view = $('#view-media');
  view.addEventListener(
    'scroll',
    () => {
      if (state.tab !== 'media') return;
      if (view.scrollTop + view.clientHeight > view.scrollHeight - 420) {
        if (!state.mediaLoading && state.mediaItems.length && state.mediaPage < state.mediaLastPage) loadMediaList(false);
      }
    },
    { passive: true }
  );
  view.addEventListener(
    'error',
    (e) => {
      if (e.target && e.target.tagName === 'IMG') {
        e.target.classList.add('img-fail');
        e.target.remove();
      }
    },
    true
  );
  $('#media-back-home')?.addEventListener('click', () => switchTab(state.mediaReturnTab || 'me'));
  $('#media-source-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-source-key]');
    if (btn) switchMediaSource(btn.dataset.sourceKey);
  });
  $('#media-search-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = ($('#media-search-input')?.value || '').trim();
    if (!q) return;
    state.mediaMode = 'search';
    state.mediaSearchQ = q;
    state.mediaItems = [];
    state.mediaPage = 1;
    state.mediaLastPage = 1;
    state.mediaTotal = 0;
    state.mediaError = '';
    renderMediaChannels();
    if (view) view.scrollTop = 0;
    loadMediaList(true);
  });
  $('#media-channels')?.addEventListener('click', (e) => {
    if (e.target.closest('#media-ch-retry')) {
      state.mediaChannelsLoaded = false;
      loadMediaChannels();
      return;
    }
    const btn = e.target.closest('[data-channel]');
    if (btn) selectMediaChannel(btn.dataset.channel);
  });
  $('#media-all-ch')?.addEventListener('click', openChannelPicker);
  $('#media-content')?.addEventListener('click', (e) => {
    const back = e.target.closest('#media-back');
    if (back) {
      selectMediaChannel(state.mediaChannelId || state.mediaChannels[0]?.id);
      return;
    }
    const retry = e.target.closest('#media-retry');
    if (retry) {
      loadMediaList(true);
      return;
    }
    const more = e.target.closest('#media-more');
    if (more) {
      loadMediaList(false);
      return;
    }
    const playEl = e.target.closest('[data-play]');
    if (playEl) {
      const id = Number(playEl.dataset.play);
      const item = state.mediaItems.find((v) => Number(v.id) === id);
      if (item) playMediaItem(item, playEl.closest('.mcard'));
    }
  });
}

function openChannelPicker() {
  const root = $('#media-player-root');
  if (!root) return;
  const sum = state.mediaChannels.reduce((a, c) => a + (Number(c.total) || 0), 0);
  const subText = sum > 0 ? `${state.mediaChannels.length} 个频道 · 共 ${sum.toLocaleString('zh-CN')} 部` : `${state.mediaChannels.length} 个频道 · 网页源实时抓取`;
  root.innerHTML = `
    <div class="mchp-overlay" id="mchp-overlay">
      <div class="mchp-panel">
        <header class="mchp-head">
          <div><strong>全部频道</strong><span>${subText}</span></div>
          <button class="mp-icon-btn" id="mchp-close" type="button" aria-label="关闭">✕</button>
        </header>
        <input class="input mchp-filter" id="mchp-filter" placeholder="找频道：最新 / 反差 / 网红 / 影视…" autocomplete="off">
        <div class="mchp-list" id="mchp-list"></div>
      </div>
    </div>`;
  const render = () => {
    const q = ($('#mchp-filter')?.value || '').trim().toLowerCase();
    const list = state.mediaChannels.filter((c) => !q || `${c.name} ${c.desc || ''}`.toLowerCase().includes(q));
    $('#mchp-list').innerHTML = list.length
      ? list
          .map((c) => {
            const img = mediaImgUrl(c.image);
            const sub = Number(c.total) > 0 ? `${fmtCount(c.total)} 部` : '实时抓取';
            return `<button class="mchp-item ${sameMediaChannel(c.id, state.mediaChannelId) && state.mediaMode === 'list' ? 'active' : ''}" type="button" data-ch="${esc(String(c.id))}">
              <span class="mchp-ico">${img ? `<img loading="lazy" src="${esc(img)}" alt="">` : `<i>${esc(String(c.name || '?').slice(0, 1))}</i>`}</span>
              <span class="mchp-info"><strong>${esc(c.name)}</strong><small>${sub}</small></span>
            </button>`;
          })
          .join('')
      : `<div class="mchp-empty">没找到这个频道，换个词试试</div>`;
  };
  render();
  $('#mchp-filter').addEventListener('input', render);
  $('#mchp-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ch]');
    if (!b) return;
    root.innerHTML = '';
    selectMediaChannel(b.dataset.ch);
  });
  $('#mchp-close').addEventListener('click', () => (root.innerHTML = ''));
  $('#mchp-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'mchp-overlay') root.innerHTML = '';
  });
  setTimeout(() => $('#mchp-filter')?.focus(), 60);
}

async function playMediaItem(item, cardEl) {
  if (state.mediaResolvingId) return;
  state.mediaResolvingId = item.id;
  if (cardEl) cardEl.classList.add('resolving');
  try {
    const sourceKey = item._source || state.mediaSourceKey;
    const params = new URLSearchParams({ source: sourceKey, id: String(item.id), page: String(item._page || 1), size: '24' });
    if (item._mode === 'search') params.set('keyword', item._q || state.mediaSearchQ);
    else params.set('channel', String(item._ch || state.mediaChannelId));
    const d = await api(`/media/resolve?${params.toString()}`);
    state.mediaResolvingId = null;
    if (cardEl) cardEl.classList.remove('resolving');
    if (!d.video || (!d.video.video_url && !d.video.mp4_url)) throw new Error('这条片子暂时没有播放地址');
    openMediaPlayer({ ...item, ...d.video }, item);
  } catch (e) {
    state.mediaResolvingId = null;
    if (cardEl) cardEl.classList.remove('resolving');
    toast(e.message || '播放失败', true);
  }
}

function destroyMediaHls() {
  if (state.mediaHls) {
    try {
      state.mediaHls.destroy();
    } catch {}
    state.mediaHls = null;
  }
}

function closeMediaPlayer() {
  closeMediaTrainer();
  const v = $('#mp-video');
  if (v) {
    try {
      v.pause();
      v.removeAttribute('src');
      v.load();
    } catch {}
  }
  destroyMediaHls();
  mtCloseVideoAudio();
  const root = $('#media-player-root');
  if (root && $('#mp-overlay')) {
    root.innerHTML = '';
    state.mediaPlaying = null;
  }
}

function closeMediaOverlay() {
  const root = $('#media-player-root');
  if (!root) return false;
  if ($('#mchp-overlay', root)) {
    root.innerHTML = '';
    return true;
  }
  if ($('#mp-overlay', root)) {
    closeMediaPlayer();
    return true;
  }
  return false;
}

function setMpBuffer(on) {
  const el = $('#mp-buffer');
  if (el) el.classList.toggle('hidden', !on);
}

/* ================= 片库插件：脱敏节奏器 ================= */
const MT_MODES = [
  {
    id: 'edge',
    name: '边缘停走',
    desc: '快慢交替，到边缘就停一停，最适合练延迟',
    pattern: [
      { key: 'slow', label: '慢', sec: 20, bpm: 42, phase: 'slow' },
      { key: 'mid', label: '匀', sec: 25, bpm: 60, phase: 'mid' },
      { key: 'fast', label: '快', sec: 15, bpm: 84, phase: 'fast' },
      { key: 'rest', label: '停一停', sec: 14, bpm: 0, phase: 'rest' }
    ]
  },
  {
    id: 'warm',
    name: '慢热适应',
    desc: '全程放慢节奏，先适应刺激、降低敏感度',
    pattern: [{ key: 'slow', label: '慢', sec: 60, bpm: 36, phase: 'slow' }]
  },
  {
    id: 'steady',
    name: '耐力匀速',
    desc: '中速为主，偶尔放慢和停顿',
    pattern: [
      { key: 'mid', label: '匀', sec: 40, bpm: 60, phase: 'mid' },
      { key: 'slow', label: '慢', sec: 20, bpm: 40, phase: 'slow' },
      { key: 'rest', label: '停一停', sec: 10, bpm: 0, phase: 'rest' }
    ]
  },
  {
    id: 'sound',
    name: '跟随视频声音',
    desc: '读取视频音轨里的人声峰值，跟着娇喘和喘声节奏亮环震动',
    pattern: []
  }
];
const MT_DURS = [
  { sec: 300, label: '5 分钟' },
  { sec: 600, label: '10 分钟' },
  { sec: 900, label: '15 分钟' }
];

function mtModeById(id) {
  return MT_MODES.find((m) => m.id === id) || MT_MODES[0];
}
function mtClock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function mtModeDesc(mode) {
  if (mode.id === 'sound') {
    return `${mode.desc}。点视频播放后开始，节奏完全跟着视频声音走；纯对白或音乐也会起拍，灵敏度可调低。`;
  }
  return `${mode.desc}。节奏：${mode.pattern.map((p) => `${p.label} ${p.sec} 秒`).join(' → ')}，循环。`;
}
function mtCloseVideoAudio() {
  const a = state.mtAudio;
  state.mtAudio = null;
  if (a) {
    for (const n of [a.src, a.hp, a.lp, a.analyser, a.mute]) {
      try { n?.disconnect?.(); } catch {}
    }
  }
  const ctx = state.mtAudioCtx;
  state.mtAudioCtx = null;
  if (ctx) {
    try { ctx.close(); } catch {}
  }
}
function mtConnectVideoAudio() {
  const v = $('#mp-video');
  if (!v) return { ok: false, reason: 'no-video' };
  if (state.mtAudio && state.mtAudio.el === v) {
    try { state.mtAudioCtx?.resume?.(); } catch {}
    return { ok: true };
  }
  if (state.mtAudio && state.mtAudio.el !== v) mtCloseVideoAudio();
  const cs = v.currentSrc || v.src || '';
  const isMse = cs.startsWith('blob:') || !!state.mediaHls;
  if (!isMse) return { ok: false, reason: 'cors' };
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return { ok: false, reason: 'no-ac' };
  try {
    let ctx = state.mtAudioCtx;
    if (!ctx || ctx.state === 'closed') {
      ctx = new AC();
      state.mtAudioCtx = ctx;
    }
    const src = ctx.createMediaElementSource(v);
    // 原声直接出声，不经过滤波器
    src.connect(ctx.destination);
    // 分析支路：只收人声频段，再经零增益送到输出，避免二次出声
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 220;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3600;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.45;
    const mute = ctx.createGain();
    mute.gain.value = 0;
    src.connect(hp);
    hp.connect(lp);
    lp.connect(analyser);
    analyser.connect(mute);
    mute.connect(ctx.destination);
    state.mtAudio = { el: v, ctx, src, hp, lp, analyser, mute, wave: new Uint8Array(analyser.fftSize) };
    try { ctx.resume(); } catch {}
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: 'error' };
  }
}
function mtVibrate(ms) {
  try { if (navigator.vibrate) navigator.vibrate(ms); } catch {}
}
function mtEnsureAudio(mt) {
  if (!mt) return null;
  if (!mt.ctx || mt.ctx.state === 'closed') mt.ctx = state.mtAudioCtx || null;
  if (!mt.ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      try {
        mt.ctx = new AC();
        state.mtAudioCtx = mt.ctx;
      } catch {}
    }
  }
  try { mt.ctx?.resume?.(); } catch {}
  return mt.ctx;
}
function mtBeep(mt, stage) {
  if (!mt?.sound || !mt.ctx) return;
  try {
    const ctx = mt.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(stage.phase === 'fast' ? 760 : stage.phase === 'slow' ? 520 : 620, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(stage.phase === 'fast' ? 0.09 : 0.06, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  } catch {}
}
function mtPulse(el, stage) {
  const mt = state.mediaTrainer;
  const ring = $('#mt-ring', el);
  if (ring) {
    ring.classList.remove('beat');
    void ring.offsetWidth;
    ring.classList.add('beat');
  }
  mtBeep(mt, stage);
  if (mt?.vib) mtVibrate(stage.phase === 'fast' ? 35 : 25);
}
function mtSyncModeFields(el, mt) {
  const sound = mt?.mode === 'sound';
  $('#mt-dur-wrap', el)?.classList.toggle('hidden', sound);
  $('#mt-sens-wrap', el)?.classList.toggle('hidden', !sound);
  el.classList.toggle('mt-sound-mode', sound);
}
function mtTickSound(el) {
  const mt = state.mediaTrainer;
  if (!mt || !mt.running) return;
  const v = $('#mp-video');
  const a = state.mtAudio;
  const ring = $('#mt-ring', el);
  const phase = $('#mt-phase', el);
  const count = $('#mt-count', el);
  const bpm = $('#mt-bpm', el);
  const bar = $('#mt-bar', el);
  const status = $('#mt-status', el);
  if (!a || !a.analyser) {
    if (status) status.textContent = '音频读取断开了，点停一下重新开始';
    return;
  }
  if (v && v.paused) {
    if (ring) ring.dataset.phase = 'listening';
    if (phase) phase.textContent = '等待';
    if (bpm) bpm.textContent = '视频暂停中';
    if (status) status.textContent = `点播放视频继续 · 已跟 ${mt.strokes} 下`;
    return;
  }
  const now = Date.now();
  const wave = a.wave || (a.wave = new Uint8Array(a.analyser.fftSize));
  a.analyser.getByteTimeDomainData(wave);
  let sumSq = 0;
  for (let i = 0; i < wave.length; i++) {
    const x = (wave[i] - 128) / 128;
    sumSq += x * x;
  }
  const rms = Math.sqrt(sumSq / wave.length);
  const level = Math.min(1, rms * 2.2);
  mt.audioLevel = mt.audioLevel ? mt.audioLevel * 0.62 + level * 0.38 : level;
  const sensMap = { high: 1.2, normal: 1.45, low: 1.75 };
  const sens = sensMap[mt.sens] || 1.45;
  const base = mt.audioBase || 0.02;
  const threshold = Math.max(0.035, base * sens + 0.018);
  const over = level > threshold;
  if (over && now - mt.lastOnset > 240 && (!mt.audioHot || now - mt.lastOnset > 680)) {
    mt.audioHot = true;
    if (mt.lastOnsetTime && now - mt.lastOnsetTime > 240 && now - mt.lastOnsetTime < 1800) {
      mt.intervals.push(now - mt.lastOnsetTime);
      if (mt.intervals.length > 6) mt.intervals.shift();
      const avg = mt.intervals.reduce((sum, x) => sum + x, 0) / mt.intervals.length;
      mt.soundBpm = Math.max(36, Math.min(140, Math.round(60000 / avg)));
    }
    mt.lastOnsetTime = now;
    mt.lastOnset = now;
    mt.strokes += 1;
    mtPulse(el, { phase: 'sound' });
  } else if (!over) {
    mt.audioHot = false;
  }
  const floorSample = Math.min(level, 0.09);
  mt.audioBase = base + (floorSample - base) * 0.02;
  const recent = now - (mt.lastOnset || 0) < 520;
  if (ring) ring.dataset.phase = recent ? 'sound' : 'listening';
  if (phase) phase.textContent = recent ? '跟声' : '听声音';
  if (count) count.textContent = mt.soundBpm ? String(mt.soundBpm) : '—';
  if (bpm) bpm.textContent = mt.soundBpm ? '次/分 · 跟声中' : '次/分';
  if (bar) bar.style.width = `${Math.min(100, Math.round(mt.audioLevel * 100))}%`;
  if (status) status.textContent = `已跟 ${mt.strokes} 下 · 声音强度 ${Math.round(mt.audioLevel * 100)}%`;
}
function mtRenderReady(el) {
  const mt = state.mediaTrainer;
  if (!mt) return;
  mtSyncModeFields(el, mt);
  const mode = mtModeById(mt.mode);
  const desc = $('#mt-desc', el);
  if (desc) desc.textContent = mtModeDesc(mode);
  const ring = $('#mt-ring', el);
  if (ring) {
    ring.classList.remove('beat');
    ring.dataset.phase = 'ready';
  }
  const phase = $('#mt-phase', el);
  const count = $('#mt-count', el);
  const bpm = $('#mt-bpm', el);
  const bar = $('#mt-bar', el);
  const status = $('#mt-status', el);
  if (phase) phase.textContent = '准备';
  if (count) count.textContent = '—';
  if (bpm) bpm.textContent = '—';
  if (bar) bar.style.width = '0%';
  if (status) status.textContent = '选好方案，点「开始训练」';
}
function mtTick(el) {
  const mt = state.mediaTrainer;
  if (!mt || !mt.running) return;
  if (mt.mode === 'sound') {
    mtTickSound(el);
    return;
  }
  const now = Date.now();
  const total = mt.elapsed + (now - mt.startedAt);
  const durationMs = mt.duration * 1000;
  if (total >= durationMs) {
    mtFinish(el);
    return;
  }
  const mode = mtModeById(mt.mode);
  const cycleSec = mode.pattern.reduce((a, p) => a + p.sec, 0);
  const posSec = (total / 1000) % cycleSec;
  let acc = 0;
  let stage = mode.pattern[0];
  let stageStart = 0;
  for (const p of mode.pattern) {
    if (posSec < acc + p.sec) {
      stage = p;
      stageStart = acc;
      break;
    }
    acc += p.sec;
  }
  const stageElapsed = posSec - stageStart;
  const secLeft = Math.max(1, Math.ceil(stage.sec - stageElapsed));
  const remain = Math.max(0, durationMs - total) / 1000;

  const ring = $('#mt-ring', el);
  const phaseEl = $('#mt-phase', el);
  const countEl = $('#mt-count', el);
  const bpmEl = $('#mt-bpm', el);
  const bar = $('#mt-bar', el);
  const statusEl = $('#mt-status', el);
  if (ring) ring.dataset.phase = stage.phase;
  if (phaseEl) phaseEl.textContent = stage.label;
  if (countEl) countEl.textContent = `${secLeft}s`;
  if (bpmEl) bpmEl.textContent = stage.bpm ? `${stage.bpm} 次/分` : '松手缓口气';
  if (bar) bar.style.width = `${Math.min(100, (total / durationMs) * 100)}%`;
  if (statusEl) statusEl.textContent = `剩余 ${mtClock(remain)} · 已跟 ${mt.strokes} 下`;

  const cycleIdx = Math.floor(total / 1000 / cycleSec);
  const beatIdx = stage.bpm > 0 ? Math.floor((stageElapsed * stage.bpm) / 60) : -1;
  const beatKey = `${cycleIdx}|${stage.key}|${beatIdx}`;
  if (beatKey !== mt.beatKey) {
    mt.beatKey = beatKey;
    if (stage.bpm > 0) {
      mt.strokes += 1;
      mtPulse(el, stage);
    }
  }
}
function mtStart(el) {
  const mt = state.mediaTrainer;
  if (!mt) return;
  if (mt.mode === 'sound') {
    const res = mtConnectVideoAudio();
    if (!res.ok) {
      const status = $('#mt-status', el);
      if (status) {
        status.textContent =
          res.reason === 'cors'
            ? '这条片源读不到音轨，换条 HLS 片源或切自动方案'
            : '当前环境读不了视频音轨，换自动方案试试';
      }
      toast(res.reason === 'cors' ? '这条片源读不到音频，切回自动方案吧' : '读不到视频音轨', true);
      return;
    }
    if (mt.elapsed === 0 && !mt.finished) {
      mt.strokes = 0;
      mt.audioHot = false;
      mt.audioBase = 0.02;
      mt.audioLevel = 0;
      mt.lastOnset = 0;
      mt.lastOnsetTime = 0;
      mt.intervals = [];
      mt.soundBpm = 0;
    }
  } else if (mt.finished || mt.elapsed >= mt.duration * 1000) {
    mt.elapsed = 0;
    mt.strokes = 0;
    mt.beatKey = '';
    mt.finished = false;
  }
  mt.startedAt = Date.now();
  mt.running = true;
  if (mt.sound) mtEnsureAudio(mt);
  el.classList.add('mt-active');
  const run = $('#mt-run', el);
  const stop = $('#mt-stop', el);
  if (run) run.textContent = '暂停';
  if (stop) {
    stop.classList.remove('hidden');
    stop.textContent = '停一下';
  }
  if (mt.timer) clearInterval(mt.timer);
  mt.timer = setInterval(() => mtTick(el), 50);
  mtTick(el);
}
function mtPause(el) {
  const mt = state.mediaTrainer;
  if (!mt || !mt.running) return;
  mt.elapsed += Date.now() - mt.startedAt;
  mt.running = false;
  if (mt.timer) {
    clearInterval(mt.timer);
    mt.timer = null;
  }
  mtVibrate(0);
  const run = $('#mt-run', el);
  if (run) run.textContent = '继续';
  const status = $('#mt-status', el);
  if (status) status.textContent = '已暂停 · 点「继续」接着来';
}
function mtFinish(el) {
  const mt = state.mediaTrainer;
  if (!mt) return;
  mt.elapsed = mt.duration * 1000;
  mt.running = false;
  mt.finished = true;
  if (mt.timer) {
    clearInterval(mt.timer);
    mt.timer = null;
  }
  mtVibrate(0);
  const ring = $('#mt-ring', el);
  if (ring) {
    ring.classList.remove('beat');
    ring.dataset.phase = 'done';
  }
  const phase = $('#mt-phase', el);
  const count = $('#mt-count', el);
  const bpm = $('#mt-bpm', el);
  const bar = $('#mt-bar', el);
  const status = $('#mt-status', el);
  const run = $('#mt-run', el);
  const stop = $('#mt-stop', el);
  if (phase) phase.textContent = '完成';
  if (count) count.textContent = 'OK';
  if (bpm) bpm.textContent = '缓一缓';
  if (bar) bar.style.width = '100%';
  if (status) status.textContent = `这一轮完成 · 共跟了 ${mt.strokes} 下`;
  if (run) run.textContent = '再来一轮';
  if (stop) {
    stop.classList.remove('hidden');
    stop.textContent = '重新设置';
  }
}
function mtStopReset(el) {
  const mt = state.mediaTrainer;
  if (!mt) return;
  if (mt.timer) {
    clearInterval(mt.timer);
    mt.timer = null;
  }
  mt.running = false;
  mt.finished = false;
  mt.elapsed = 0;
  mt.startedAt = 0;
  mt.strokes = 0;
  mt.beatKey = '';
  mt.audioHot = false;
  mt.audioBase = 0.02;
  mt.audioLevel = 0;
  mt.lastOnset = 0;
  mt.lastOnsetTime = 0;
  mt.intervals = [];
  mt.soundBpm = 0;
  mtVibrate(0);
  el.classList.remove('mt-active');
  const run = $('#mt-run', el);
  const stop = $('#mt-stop', el);
  if (run) run.textContent = '开始训练';
  if (stop) {
    stop.classList.add('hidden');
    stop.textContent = '停一下';
  }
  mtRenderReady(el);
}
function closeMediaTrainer() {
  const mt = state.mediaTrainer;
  if (mt) {
    if (mt.timer) clearInterval(mt.timer);
    mt.running = false;
    mtVibrate(0);
  }
  state.mediaTrainer = null;
  const el = $('#mt-overlay');
  if (el) el.remove();
}
function openMediaTrainer() {
  if (!state.mediaPlaying) return;
  if ($('#mt-overlay')) return;
  const root = $('#media-player-root');
  if (!root) return;
  const slot = $('#mp-trainer-slot');
  if (!slot) return;
  const mt = {
    mode: 'edge',
    duration: 600,
    elapsed: 0,
    startedAt: 0,
    running: false,
    finished: false,
    timer: null,
    ctx: null,
    sound: true,
    vib: true,
    beatKey: '',
    strokes: 0,
    sens: 'normal',
    audioHot: false,
    audioBase: 0.02,
    audioLevel: 0,
    lastOnset: 0,
    lastOnsetTime: 0,
    intervals: [],
    soundBpm: 0
  };
  state.mediaTrainer = mt;
  const el = document.createElement('div');
  el.id = 'mt-overlay';
  el.className = 'mt-overlay mt-inline';
  el.innerHTML = `<div class="mt-panel">
    <header class="mt-head">
      <div>
        <span class="mt-kicker">脱敏 · 跟声 · 节奏控制</span>
        <h2>节奏插件</h2>
      </div>
      <span class="mt-badge">已展开</span>
    </header>
    <p class="mt-desc" id="mt-desc"></p>
    <div class="mt-stage">
      <div class="mt-ring" id="mt-ring" data-phase="ready">
        <div class="mt-ring-in">
          <span id="mt-phase">准备</span>
          <strong id="mt-count">—</strong>
          <small id="mt-bpm">—</small>
        </div>
      </div>
      <div class="mt-side-info">
        <div class="mt-progress"><i id="mt-bar"></i></div>
        <div class="mt-status" id="mt-status">选好方案，点「开始训练」</div>
      </div>
    </div>
    <div class="mt-setup" id="mt-setup">
      <div class="mt-row">
        <label class="mt-field"><span>训练方案</span>
          <select id="mt-mode">${MT_MODES.map((m) => `<option value="${m.id}">${m.name}</option>`).join('')}</select>
        </label>
        <label class="mt-field" id="mt-dur-wrap"><span>时长</span>
          <select id="mt-dur">${MT_DURS.map((d) => `<option value="${d.sec}">${d.label}</option>`).join('')}</select>
        </label>
        <label class="mt-field hidden" id="mt-sens-wrap"><span>灵敏度</span>
          <select id="mt-sens">
            <option value="high">高 · 小声音也跟</option>
            <option value="normal" selected>标准</option>
            <option value="low">低 · 只跟明显喘声</option>
          </select>
        </label>
      </div>
      <div class="mt-toggles">
        <button type="button" class="mt-toggle on" id="mt-sound">节拍声 开</button>
        <button type="button" class="mt-toggle on" id="mt-vib">震动 开</button>
      </div>
    </div>
    <div class="mt-actions">
      <button type="button" class="btn mt-run" id="mt-run">开始训练</button>
      <button type="button" class="btn ghost hidden" id="mt-stop">停一下</button>
    </div>
    <div class="mt-foot">跟着圆环节拍来；出现「停一停」就松手缓口气，等下一段再继续。</div>
  </div>`;
  slot.appendChild(el);
  const modeSel = $('#mt-mode', el);
  const durSel = $('#mt-dur', el);
  const sensSel = $('#mt-sens', el);
  if (modeSel) modeSel.value = mt.mode;
  if (durSel) durSel.value = String(mt.duration);
  if (sensSel) sensSel.value = mt.sens;
  modeSel?.addEventListener('change', () => {
    if (mt.running || mt.finished) return;
    mt.mode = modeSel.value;
    mt.elapsed = 0;
    mt.strokes = 0;
    mt.beatKey = '';
    mt.audioHot = false;
    mt.audioBase = 0.02;
    mt.audioLevel = 0;
    mt.lastOnset = 0;
    mt.lastOnsetTime = 0;
    mt.intervals = [];
    mt.soundBpm = 0;
    mtRenderReady(el);
  });
  sensSel?.addEventListener('change', () => {
    if (mt.running || mt.finished) return;
    mt.sens = sensSel.value;
  });
  durSel?.addEventListener('change', () => {
    if (mt.running || mt.finished) return;
    mt.duration = Number(durSel.value) || 600;
    mt.elapsed = 0;
    mt.strokes = 0;
    mt.beatKey = '';
    mtRenderReady(el);
  });
  $('#mt-sound', el)?.addEventListener('click', (ev) => {
    mt.sound = !mt.sound;
    ev.currentTarget.classList.toggle('on', mt.sound);
    ev.currentTarget.textContent = `节拍声 ${mt.sound ? '开' : '关'}`;
    if (mt.sound) mtEnsureAudio(mt);
  });
  $('#mt-vib', el)?.addEventListener('click', (ev) => {
    mt.vib = !mt.vib;
    ev.currentTarget.classList.toggle('on', mt.vib);
    ev.currentTarget.textContent = `震动 ${mt.vib ? '开' : '关'}`;
    if (!mt.vib) mtVibrate(0);
  });
  $('#mt-run', el)?.addEventListener('click', () => {
    if (mt.finished) {
      mt.elapsed = 0;
      mt.strokes = 0;
      mt.beatKey = '';
      mt.finished = false;
      mtStart(el);
      return;
    }
    if (mt.running) mtPause(el);
    else mtStart(el);
  });
  $('#mt-stop', el)?.addEventListener('click', () => mtStopReset(el));
  mtRenderReady(el);
}

function startMediaPlayback(video) {
  destroyMediaHls();
  const v = $('#mp-video');
  if (!v) return;
  const mp4Src = safeUrl(video.mp4_url);
  const hlsSrc = safeUrl(video.video_url);
  const src = mp4Src || hlsSrc;
  if (!src) {
    setMpBuffer(false);
    toast('这条片子暂时没有播放地址', true);
    return;
  }
  const qualityEl = $('#mp-quality');
  const setQuality = (txt) => {
    if (qualityEl && txt) qualityEl.textContent = txt;
  };
  const wrap = v.closest('.mp-player-wrap');
  const syncPlayState = () => wrap?.classList.toggle('playing', !v.paused);
  v.addEventListener('play', syncPlayState);
  v.addEventListener('pause', syncPlayState);
  v.addEventListener('playing', () => {
    setMpBuffer(false);
    syncPlayState();
  });
  v.addEventListener('canplay', () => setMpBuffer(false));
  v.addEventListener('waiting', () => {
    if (!v.paused) setMpBuffer(true);
  });
  v.addEventListener('loadedmetadata', () => {
    if (v.videoHeight && (!qualityEl || qualityEl.textContent.includes('优先') || qualityEl.textContent === '高清优先')) {
      setQuality(v.videoHeight >= 1080 ? `原画 ${v.videoHeight}p` : `${v.videoHeight}p`);
    }
  });
  $('#mp-bigplay')?.addEventListener('click', () => v.play().catch(() => {}));
  v.addEventListener('error', () => {
    if (state.mediaPlaying) toast('线路卡了一下，点刷新试试', true);
  });
  setMpBuffer(true);

  // 源站给了 mp4 原文件就直接播 mp4，避免二次转码变糊
  if (mp4Src) {
    v.src = mp4Src;
    v.play().catch(() => {});
    setQuality('原画 MP4');
    return;
  }

  const HlsCtor = window.Hls;
  if (HlsCtor && HlsCtor.isSupported()) {
    const hls = new HlsCtor({
      enableWorker: true,
      lowLatencyMode: false,
      backBufferLength: 30,
      maxBufferLength: 90,
      maxMaxBufferLength: 180,
      maxBufferSize: 60 * 1024 * 1024,
      startLevel: -1,
      testBandwidth: true,
      capLevelToPlayerSize: false,
      abrEwmaDefaultEstimate: 8_000_000,
      abrBandWidthFactor: 0.95,
      abrBandWidthUpFactor: 0.9
    });
    state.mediaHls = hls;
    let retried = false;
    let forcedTop = false;
    hls.on(HlsCtor.Events.ERROR, (_, data) => {
      if (!data.fatal) return;
      if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR && !retried) {
        retried = true;
        try {
          if (forcedTop) {
            forcedTop = false;
            hls.currentLevel = -1;
            setQuality('自动画质');
          }
          hls.startLoad();
          return;
        } catch {}
      }
      if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR && !retried) {
        retried = true;
        try {
          hls.recoverMediaError();
          return;
        } catch {}
      }
      setMpBuffer(false);
      toast('播放线路走不通，点右上角刷新线路', true);
    });
    hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
      const levels = hls.levels || [];
      if (levels.length > 1) {
        // 多档清晰度：直接锁最高档，避免默认低码率起播看起来发糊
        let topIdx = 0;
        for (let i = 1; i < levels.length; i++) {
          const cur = (levels[i].height || 0) * 1e7 + (levels[i].bitrate || 0);
          const best = (levels[topIdx].height || 0) * 1e7 + (levels[topIdx].bitrate || 0);
          if (cur > best) topIdx = i;
        }
        try {
          hls.startLevel = topIdx;
          hls.currentLevel = topIdx;
          forcedTop = true;
        } catch {}
        const h = levels[topIdx].height;
        setQuality(h ? `原画 ${h}p` : '原画优先');
      } else if (levels.length === 1) {
        const h = levels[0].height;
        setQuality(h ? `最高 ${h}p` : '最高画质');
      }
      v.play().catch(() => {});
    });
    hls.loadSource(src);
    hls.attachMedia(v);
  } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
    v.src = src;
    v.play().catch(() => {});
  } else {
    setMpBuffer(false);
    toast('当前浏览器不支持 HLS 播放，换个浏览器试试', true);
  }
}

function openMediaPlayer(resolved, source) {
  closeMediaTrainer();
  mtCloseVideoAudio();
  const root = $('#media-player-root');
  if (!root) return;
  const video = { ...source, ...resolved };
  state.mediaPlaying = video;
  const tags = (video.tags || []).map((t) => `<span>${esc(t)}</span>`).join('');
  const poster = mediaImgUrl(video.thumb) || mediaImgUrl(video.preview);
  const desc = String(video.description || '').trim();
  root.innerHTML = `
    <div class="mp-overlay" id="mp-overlay">
      <div class="mp-backdrop">${poster ? `<img src="${esc(poster)}" alt="">` : ''}</div>
      <div class="mp-shell">
        <header class="mp-top">
          <button class="mp-icon-btn" id="mp-close" type="button" aria-label="关闭播放器">
            <svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>
          </button>
          <div class="mp-top-title">
            <strong>${esc(video.title)}</strong>
            <span>${esc(video.cat_name || '')}${fmtDuration(video.duration) ? ` · ${fmtDuration(video.duration)}` : ''}</span>
          </div>
          <span class="mp-quality" id="mp-quality">高清优先</span>
          <button class="mp-pill-btn" id="mp-refresh" type="button">刷新线路</button>
        </header>
        <div class="mp-stage">
          <div class="mp-player-wrap">
            <video id="mp-video" playsinline controls preload="metadata" ${poster ? `poster="${esc(poster)}"` : ''}></video>
            <button class="mp-bigplay" id="mp-bigplay" type="button" aria-label="播放">
              <span><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>
            </button>
            <div class="mp-buffer hidden" id="mp-buffer"><span class="spinner"></span> 正在交接播放线路…</div>
          </div>
          <div class="mp-info">
            <div class="mp-info-main">
              <div class="mp-info-head">
                <h2>${esc(video.title)}</h2>
                <div class="mp-meta">
                  ${video.cat_name ? `<span class="mp-cat">${esc(video.cat_name)}</span>` : ''}
                  <span>${fmtCount(video.play)} 播放</span>
                  <span>${fmtCount(video.like)} 赞</span>
                  ${video.updated_at ? `<span>${esc(String(video.updated_at).slice(0, 10))}</span>` : ''}
                </div>
              </div>
              ${tags ? `<div class="mp-tags">${tags}</div>` : ''}
              ${desc && desc !== '-' ? `<p class="mp-desc">${esc(desc)}</p>` : ''}
            </div>
            <div class="mp-side">
              <button class="btn ghost sm" id="mp-copy" type="button">复制片名</button>
              <button class="btn ghost sm" id="mp-close-btn" type="button">返回片库</button>
            </div>
          </div>
          <div class="mp-trainer-slot" id="mp-trainer-slot"></div>
        </div>
      </div>
    </div>`;
  document.body.classList.add('mp-open');
  const onClose = () => {
    document.body.classList.remove('mp-open');
    closeMediaPlayer();
  };
  $('#mp-close').addEventListener('click', onClose);
  $('#mp-close-btn').addEventListener('click', onClose);
  $('#mp-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(video.title || '');
      toast('片名已复制');
    } catch {
      toast('复制失败，手动选中复制一下', true);
    }
  });
  $('#mp-refresh').addEventListener('click', () => refreshMediaPlayback());
  startMediaPlayback(video);
  openMediaTrainer();
}

async function refreshMediaPlayback() {
  const cur = state.mediaPlaying;
  if (!cur || state.mediaResolvingId) return;
  state.mediaResolvingId = cur.id;
  setMpBuffer(true);
  try {
    const params = new URLSearchParams({ source: cur._source || state.mediaSourceKey, id: String(cur.id), page: String(cur._page || 1), size: '24' });
    if (cur._mode === 'search') params.set('keyword', cur._q || state.mediaSearchQ);
    else params.set('channel', String(cur._ch || state.mediaChannelId));
    const d = await api(`/media/resolve?${params.toString()}`);
    state.mediaResolvingId = null;
    if (!d.video || (!d.video.video_url && !d.video.mp4_url)) throw new Error('这条片子暂时没有播放地址');
    const merged = { ...cur, ...d.video };
    openMediaPlayer(merged, merged);
    toast('播放线路已刷新');
  } catch (e) {
    state.mediaResolvingId = null;
    setMpBuffer(false);
    toast(e.message || '刷新失败', true);
  }
}

/* ================= Friday Night 打卡 ================= */
const FRIDAY_DRINKS = [
  { name: '啤酒', icon: '🍺' },
  { name: '白酒', icon: '🥃' },
  { name: '红酒', icon: '🍷' },
  { name: '洋酒', icon: '🍸' },
  { name: '鸡尾酒', icon: '🍹' },
  { name: '果酒', icon: '🍑' },
  { name: '清酒', icon: '🍶' },
  { name: '其他', icon: '🥂' }
];
const FRIDAY_DRINK_ICON = Object.fromEntries(FRIDAY_DRINKS.map((d) => [d.name, d.icon]));
const FRIDAY_FOOD_QUICK = ['烧烤', '火锅', '烤肉', '炸鸡', '小龙虾', '家常菜'];
const FRIDAY_DUR_PRESETS = [30, 60, 90, 120, 180, 240];

function parseYmd(s) {
  const [y, m, d] = String(s || '').split('-').map(Number);
  return new Date(y || 1970, (m || 1) - 1, d || 1);
}
function addDaysYmd(s, days) {
  const [y, m, d] = String(s).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}
function fmtYmdShort(s) {
  const d = parseYmd(s);
  return `${d.getMonth() + 1}.${d.getDate()}`;
}
function fmtYmdFull(s) {
  const d = parseYmd(s);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}
function fmtBottles(n) {
  n = Math.max(0, Number(n) || 0);
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, '').replace(/\.0$/, '');
}
function fmtMinutes(mins) {
  mins = Math.max(0, Math.round(Number(mins) || 0));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h && m) return `${h} 小时 ${m} 分钟`;
  if (h) return `${h} 小时`;
  return `${m} 分钟`;
}
function fmtHoursShort(mins) {
  const h = Math.max(0, Number(mins) || 0) / 60;
  return h ? (Math.round(h * 10) / 10).toString().replace(/\.0$/, '') : '0';
}
function fridayRelText(d) {
  if (!d) return '';
  const diff = Number(d.days_until) || 0;
  if (diff === 0) return '今晚开喝';
  if (diff === 1) return '明晚开喝';
  if (diff > 1) return `还有 ${diff} 天`;
  if (diff === -1) return '昨晚战报';
  if (d.is_current) return '本周战报';
  return `${Math.abs(diff)} 天前`;
}
function fridayDrinkIcon(name) {
  return FRIDAY_DRINK_ICON[name] || '🍷';
}

async function loadFridayCard(silent = false) {
  try {
    const d = await api('/friday');
    state.fridayCard = d;
    renderFridayCard();
  } catch (e) {
    if (!silent) {
      const slot = $('#friday-card');
      if (slot && !slot.innerHTML.trim()) slot.innerHTML = '';
    }
  }
}

function renderFridayCard() {
  const slot = $('#friday-card');
  if (!slot) return;
  const d = state.fridayCard;
  if (!d) return;
  const s = d.summary || {};
  const rel = fridayRelText(d);
  const meText = d.me ? `我已打卡 · ${fmtBottles(d.me.bottles)} 瓶` : '还没打卡';
  const sub = s.count ? `${s.count} 人已打卡 · 干饭 ${fmtMinutes(s.total_minutes)}` : '今晚喝啥？先来占个位';
  const reserved = !!d.reserved;
  const days = Math.max(0, Number(d.reservation_days) || 0);
  const rCount = (d.reservations || []).length || (reserved ? 1 : 0);
  const countdownHtml = days > 0
    ? `<span class="fn-act-count"><small>距离周五</small><b>${days}</b><small>天</small></span>`
    : `<span class="fn-act-count"><small>距离周五</small><b>0</b><small>天 · 就是今天</small></span>`;
  const primaryHtml = reserved
    ? `<button class="fn-act-primary is-go" id="fn-go-btn" type="button" aria-label="开战，去记录战况">
        <span class="fn-act-label">开战！！</span>
        <span class="fn-act-count is-go"><b>${esc(fmtYmdShort(d.reservation_friday || d.friday))}</b><small>${rCount} 人已约</small></span>
      </button>`
    : `<button class="fn-act-primary" id="fn-reserve-btn" type="button" aria-label="预约下次周五夜">
        <span class="fn-act-label">预约下次</span>
        ${countdownHtml}
      </button>`;
  slot.innerHTML = `<div class="fn-card">
    <span class="fn-card-glow"></span>
    <button class="fn-card-main" id="fn-open-card" type="button" aria-label="打开 Friday Night 打卡">
      <span class="fn-card-top"><span class="fn-card-kicker">FRIDAY NIGHT</span><span class="fn-card-date">${esc(fmtYmdShort(d.friday))} 周五</span></span>
      <span class="fn-card-title">周五夜打卡 <em>${esc(rel)}</em></span>
      <span class="fn-card-sub">${esc(sub)}</span>
      <span class="fn-card-stats">
        <span><b>${Number(s.count) || 0}</b><small>人打卡</small></span>
        <span><b>${fmtBottles(s.total_bottles)}</b><small>瓶酒</small></span>
        <span><b>${fmtHoursShort(s.total_minutes)}</b><small>小时干饭</small></span>
      </span>
      <span class="fn-card-foot"><span class="fn-card-me ${d.me ? 'on' : ''}">${esc(meText)}</span><span class="fn-card-go">${d.me ? '看看战况' : '进去打卡'} →</span></span>
    </button>
    <div class="fn-card-actions">
      ${primaryHtml}
      <button class="fn-act-secondary" id="fn-review-btn" type="button" aria-label="战况回顾">
        <span class="fn-act-sec-icon">📸</span><span>战况回顾</span>
      </button>
    </div>
  </div>`;
  $('#fn-open-card')?.addEventListener('click', () => openFridaySession(d.friday));
  $('#fn-reserve-btn')?.addEventListener('click', () => openFridayReserve());
  $('#fn-go-btn')?.addEventListener('click', () => openFridaySession(d.reservation_friday || d.friday));
  $('#fn-review-btn')?.addEventListener('click', () => openFridayReview());
}

function fridayLoadingHtml(text = '翻周五夜账本…') {
  return `<div class="fn-loading"><span class="spinner"></span>${esc(text)}</div>`;
}

function mountFridayOverlay(initialHtml = '') {
  const root = $('#friday-root');
  if (!root) return null;
  let overlay = root.querySelector('.fn-overlay');
  if (!overlay) {
    root.innerHTML = `<div class="fn-overlay"><span class="fn-switch-bar" aria-hidden="true"></span><div class="fn-shell" id="fn-shell">${initialHtml || fridayLoadingHtml()}</div></div>`;
    overlay = root.querySelector('.fn-overlay');
  } else if (initialHtml) {
    const shell = $('#fn-shell');
    if (shell) shell.innerHTML = initialHtml;
  }
  return overlay;
}

function setFridayShell(html) {
  const shell = $('#fn-shell');
  if (shell) shell.innerHTML = html;
  else mountFridayOverlay(html);
}

function setFridaySwitching(on) {
  const overlay = $('#friday-root .fn-overlay');
  if (overlay) overlay.classList.toggle('fn-switching', !!on);
}

function setFridayErrorShell(message, retryFn) {
  state.fridayRenderedMode = 'error';
  setFridayShell(`<div class="fn-error">
    <div class="em">😵</div><h3>账本翻歪了</h3><p>${esc(message || '加载失败')}</p>
    <div class="fn-error-actions"><button class="btn" id="fn-retry" type="button">重试</button><button class="btn ghost" id="fn-close" type="button">回首页</button></div>
  </div>`);
  $('#fn-retry')?.addEventListener('click', () => { if (retryFn) retryFn(); });
  $('#fn-close')?.addEventListener('click', closeFridayOverlay);
}

function openFridaySession(date, opts = {}) {
  const wasOpen = state.fridayOpen;
  state.fridayOpen = true;
  state.fridayMode = 'session';
  state.fridayFromReview = !!opts.fromReview;
  state.fridayDate = date || state.fridayCard?.friday || '';
  document.body.classList.add('fn-open');
  closeFridayLightbox();
  if (!wasOpen) {
    mountFridayOverlay(fridayLoadingHtml());
  } else if (state.fridayRenderedMode !== 'session') {
    setFridayShell(fridayLoadingHtml());
    setFridaySwitching(false);
  }
  loadFridaySession(state.fridayDate, wasOpen).catch(() => {});
}

function openFridayReserve() {
  const wasOpen = state.fridayOpen;
  state.fridayOpen = true;
  state.fridayMode = 'reserve';
  state.fridayFromReview = false;
  document.body.classList.add('fn-open');
  closeFridayLightbox();
  if (!wasOpen) mountFridayOverlay(fridayLoadingHtml('看看下次周五…'));
  else {
    setFridayShell(fridayLoadingHtml('看看下次周五…'));
    setFridaySwitching(false);
  }
  loadFridayReserve().catch(() => {});
}

function openFridayReview() {
  const wasOpen = state.fridayOpen;
  state.fridayOpen = true;
  state.fridayMode = 'review';
  state.fridayFromReview = false;
  document.body.classList.add('fn-open');
  closeFridayLightbox();
  if (!wasOpen) mountFridayOverlay(fridayLoadingHtml('翻战况回顾…'));
  else {
    setFridayShell(fridayLoadingHtml('翻战况回顾…'));
    setFridaySwitching(false);
  }
  loadFridayReview().catch(() => {});
}

function closeFridayOverlay() {
  if (!state.fridayOpen) return false;
  state.fridayOpen = false;
  state.fridaySeq++;
  state.fridayLoading = false;
  state.fridayFormDirty = false;
  state.fridayMode = 'session';
  state.fridayRenderedMode = '';
  state.fridayFromReview = false;
  closeFridayLightbox();
  document.body.classList.remove('fn-open');
  const root = $('#friday-root');
  if (root) root.innerHTML = '';
  return true;
}

function backToFridayReview() {
  if (!state.fridayOpen || state.fridayMode !== 'session' || !state.fridayFromReview) return false;
  state.fridayMode = 'review';
  state.fridayFromReview = false;
  state.fridaySeq++;
  state.fridayLoading = false;
  setFridaySwitching(false);
  if (state.fridayReview) renderFridayReview();
  else loadFridayReview().catch(() => {});
  return true;
}

function handleFridayBack() {
  if (!state.fridayOpen) return false;
  if (closeFridayLightbox()) return true;
  if (backToFridayReview()) return true;
  return closeFridayOverlay();
}

async function loadFridaySession(date, showLoading = false, opts = {}) {
  const seq = ++state.fridaySeq;
  state.fridayLoading = true;
  mountFridayOverlay();
  const soft = !!showLoading && state.fridayRenderedMode === 'session' && !!$('#friday-root .fn-overlay');
  if (showLoading) {
    if (soft) setFridaySwitching(true);
    else setFridayShell(fridayLoadingHtml());
  }
  try {
    const q = date ? `?date=${encodeURIComponent(date)}` : '';
    const d = await api(`/friday${q}`);
    if (seq !== state.fridaySeq || !state.fridayOpen || state.fridayMode !== 'session') return;
    state.fridayData = d;
    state.fridayDate = d.friday;
    if (!opts.keepDraft) initFridayFormFromData(d);
    setFridaySwitching(false);
    renderFridayOverlay();
  } catch (e) {
    if (seq !== state.fridaySeq || !state.fridayOpen || state.fridayMode !== 'session') return;
    setFridaySwitching(false);
    if (soft && state.fridayData) {
      state.fridayDate = state.fridayData.friday || state.fridayDate;
      toast(e.message || '翻周失败，稍后再试', true);
      return;
    }
    if (opts.silent) return;
    setFridayErrorShell(e.message || '加载失败', () => loadFridaySession(date, true).catch(() => {}));
  } finally {
    if (seq === state.fridaySeq) state.fridayLoading = false;
  }
}

async function loadFridayReserve(soft = false) {
  const seq = ++state.fridaySeq;
  state.fridayLoading = true;
  if (soft) setFridaySwitching(true);
  else setFridayShell(fridayLoadingHtml('看看下次周五…'));
  try {
    const d = await api('/friday');
    if (seq !== state.fridaySeq || !state.fridayOpen || state.fridayMode !== 'reserve') return;
    state.fridayData = d;
    state.fridayCard = d;
    renderFridayCard();
    setFridaySwitching(false);
    renderFridayReserve();
  } catch (e) {
    if (seq !== state.fridaySeq || !state.fridayOpen || state.fridayMode !== 'reserve') return;
    setFridaySwitching(false);
    if (soft && state.fridayData) {
      toast(e.message || '刷新失败', true);
      return;
    }
    setFridayErrorShell(e.message || '加载失败', () => loadFridayReserve().catch(() => {}));
  } finally {
    if (seq === state.fridaySeq) state.fridayLoading = false;
  }
}

async function loadFridayReview(soft = false) {
  const seq = ++state.fridaySeq;
  state.fridayLoading = true;
  if (soft) setFridaySwitching(true);
  else setFridayShell(fridayLoadingHtml('翻战况回顾…'));
  try {
    const d = await api('/friday/review');
    if (seq !== state.fridaySeq || !state.fridayOpen || state.fridayMode !== 'review') return;
    state.fridayReview = d.items || [];
    setFridaySwitching(false);
    renderFridayReview();
  } catch (e) {
    if (seq !== state.fridaySeq || !state.fridayOpen || state.fridayMode !== 'review') return;
    setFridaySwitching(false);
    if (soft && state.fridayReview) {
      toast(e.message || '刷新失败', true);
      return;
    }
    setFridayErrorShell(e.message || '加载失败', () => loadFridayReview().catch(() => {}));
  } finally {
    if (seq === state.fridaySeq) state.fridayLoading = false;
  }
}

function initFridayFormFromData(d) {
  const me = d?.me;
  state.fridayForm = me
    ? {
        bottles: Number(me.bottles) || 0,
        drinkTypes: Array.isArray(me.drink_types) ? [...me.drink_types] : [],
        food: me.food || '',
        eatMinutes: Number(me.eat_minutes) || 0
      }
    : { bottles: 0, drinkTypes: [], food: '', eatMinutes: 0 };
  state.fridayFormDirty = false;
}

function fridayRecordHtml(r, idx) {
  const drinks = Array.isArray(r.drink_types) ? r.drink_types : [];
  const drinkHtml = drinks.length
    ? drinks.map((t) => `<span class="fn-drink-tag">${fridayDrinkIcon(t)} ${esc(t)}</span>`).join('')
    : `<span class="fn-none">${r.bottles > 0 ? '酒种没记' : '没喝酒'}</span>`;
  const leader = idx === 0 && r.bottles > 0;
  return `<article class="fn-rec ${r.mine ? 'mine' : ''} ${leader ? 'leader' : ''}">
    ${avatarHtml(r.user)}
    <div class="fn-rec-main">
      <div class="fn-rec-top">
        <strong class="fn-rec-name">${leader ? '<span class="fn-crown">👑</span>' : ''}${esc(r.user.nickname)}</strong>
        ${r.mine ? '<span class="fn-you">我</span>' : ''}
        <span class="fn-rec-bottles">${fmtBottles(r.bottles)}<small>瓶</small></span>
      </div>
      <div class="fn-rec-tags">${drinkHtml}</div>
      <div class="fn-rec-meta">
        <span><i>🍢</i>${esc(r.food || '没记吃的')}</span>
        <span><i>⏱</i>${fmtMinutes(r.eat_minutes)}</span>
      </div>
      ${r.mine ? `<div class="fn-rec-foot"><span>${r.updated_at ? `更新于 ${fmtRel(r.updated_at)}` : ''}</span><button type="button" class="fn-edit-btn" id="fn-edit-me">改一下</button></div>` : ''}
    </div>
  </article>`;
}

function fridayPhotoGridHtml(photos) {
  const list = Array.isArray(photos) ? photos : [];
  if (!list.length) {
    return `<div class="fn-photo-empty"><span>📷</span><p>今晚还没照片，拍一张传上来，留个精彩回顾。</p></div>`;
  }
  const isAdmin = state.me?.role === 'admin';
  return `<div class="fn-photo-grid">${list
    .map((p, i) => {
      const canDel = p.mine || isAdmin;
      return `<div class="fn-photo-item">
        <button type="button" class="fn-photo-open" data-photo-view="${i}" aria-label="查看大图">
          <img src="${esc(p.url)}" alt="${esc(p.caption || '周五夜照片')}" loading="lazy">
        </button>
        ${p.caption ? `<span class="fn-photo-cap">${esc(p.caption)}</span>` : ''}
        <span class="fn-photo-owner">${esc(p.user?.nickname || '')}</span>
        ${canDel ? `<button type="button" class="fn-photo-del" data-photo-del="${p.id}" aria-label="删除照片">删</button>` : ''}
      </div>`;
    })
    .join('')}</div>`;
}

function renderFridayPhotosPanel(d) {
  const photos = Array.isArray(d.photos) ? d.photos : [];
  const busy = state.fridayPhotoUploading;
  return `<section class="fn-panel fn-photos" id="fn-photos-panel">
    <div class="fn-panel-head">
      <div><span class="fn-eyebrow">MEMORIES</span><h3>精彩回顾</h3></div>
      <span class="fn-photo-count">${photos.length} 张</span>
    </div>
    <p class="fn-photo-tip">合照、酒桌、下酒菜都丢上来，给这周留个档。</p>
    <div class="fn-photo-tools">
      <input type="file" id="fn-photo-input" class="fn-photo-input" accept="image/*" multiple hidden>
      <button type="button" class="fn-photo-pick" id="fn-photo-pick" ${busy ? 'disabled' : ''}>${busy ? '上传中…' : '📷 上传照片'}</button>
      <input type="text" id="fn-photo-caption" class="fn-input fn-photo-caption-input" maxlength="60" placeholder="配句话（可选），比如：这局干了 12 瓶">
    </div>
    ${fridayPhotoGridHtml(photos)}
  </section>`;
}

function renderFridayOverlay() {
  const d = state.fridayData;
  if (!d || !state.fridayOpen) return;
  mountFridayOverlay();
  const f = state.fridayForm;
  const s = d.summary || {};
  const meUser = d.me?.user || state.me || { nickname: '我', avatar: '🐭', color: '#c8f560' };
  const futureLimit = d.reservation_friday && d.reservation_friday > d.this_friday ? d.reservation_friday : d.this_friday;
  const canNext = d.friday < futureLimit;
  const rel = fridayRelText(d);
  let dateSub = `${rel} · 往期`;
  if (d.is_current) dateSub = `${rel} · 本周五`;
  else if (d.friday > d.this_friday) dateSub = `${rel} · 下一场周五`;
  const pending = (d.members || []).filter((m) => !(d.records || []).some((r) => r.user.id === m.id));
  const boardHtml = d.records?.length
    ? d.records.map((r, i) => fridayRecordHtml(r, i)).join('')
    : `<div class="fn-empty"><div class="em">🍻</div><h3>这周还没人打卡</h3><p>${esc(rel)}，第一杯先记上。</p></div>`;
  const pendingHtml = pending.length
    ? `<div class="fn-pending"><span class="fn-pending-label">还没打卡</span>${pending
        .map((m) => `<span class="fn-pending-item">${avatarHtml(m, 'sm')}${esc(m.nickname)}</span>`)
        .join('')}</div>`
    : '';
  const historyHtml = (d.history || []).length
    ? `<div class="fn-history" id="fn-history"><span class="fn-history-label">往期</span>${d.history
        .map(
          (h) =>
            `<button type="button" class="fn-hist-chip ${h.friday === d.friday ? 'active' : ''}" data-date="${esc(h.friday)}">${esc(fmtYmdShort(h.friday))} · ${h.count}人/${fmtBottles(h.total_bottles)}瓶</button>`
        )
        .join('')}</div>`
    : '';
  const drinkChips = FRIDAY_DRINKS.map(
    (t) =>
      `<button type="button" class="fn-chip ${f.drinkTypes.includes(t.name) ? 'active' : ''}" data-drink="${esc(t.name)}"><span>${t.icon}</span>${esc(t.name)}</button>`
  ).join('');
  const durChips = FRIDAY_DUR_PRESETS.map((mins) => {
    const label = mins < 60 ? `${mins}分` : `${fmtHoursShort(mins)}小时`;
    return `<button type="button" class="${f.eatMinutes === mins ? 'active' : ''}" data-mins="${mins}">${label}</button>`;
  }).join('');
  const foodQuick = FRIDAY_FOOD_QUICK.map(
    (x) => `<button type="button" class="${f.food === x ? 'active' : ''}" data-food="${esc(x)}">${esc(x)}</button>`
  ).join('');
  const hoursVal = f.eatMinutes ? fmtBottles(Math.round((f.eatMinutes / 60) * 100) / 100) : '';

  const shellHtml = `<header class="fn-topbar">
      <div class="fn-heading">
        <span class="fn-mark">FRIDAY NIGHT · 周五夜</span>
        <h2>今晚喝了多少？</h2>
        <p>酒瓶数、酒种、吃了啥、吃了多久，一人记一笔。</p>
      </div>
      <div class="fn-top-actions">
        ${state.fridayFromReview ? '<button class="fn-back-review" id="fn-back-review" type="button">← 战况回顾</button>' : ''}
        ${d.reserved && d.friday === d.reservation_friday ? '<button class="fn-back-review" id="fn-manage-reserve" type="button">管理预约</button>' : ''}
        <button class="fn-close" id="fn-close" type="button" aria-label="关闭">×</button>
      </div>
    </header>

    <div class="fn-datebar">
      <button class="fn-date-btn" id="fn-prev" type="button" aria-label="上一周">‹</button>
      <div class="fn-date-current">
        <strong>${esc(fmtYmdFull(d.friday))} · 周五</strong>
        <span>${esc(dateSub)}</span>
      </div>
      <button class="fn-date-btn" id="fn-next" type="button" aria-label="下一周" ${canNext ? '' : 'disabled'}>›</button>
      ${d.is_current ? '' : '<button class="fn-this-week" id="fn-this-week" type="button">回到本周</button>'}
    </div>
    ${historyHtml}

    <section class="fn-summary">
      <div class="fn-stat"><span>打卡人数</span><b>${Number(s.count) || 0}<small> 人</small></b><em>全窝 ${d.members?.length || 0} 位哥们</em></div>
      <div class="fn-stat hot"><span>总瓶数</span><b>${fmtBottles(s.total_bottles)}<small> 瓶</small></b><em>人均 ${fmtBottles(s.avg_bottles)} 瓶</em></div>
      <div class="fn-stat"><span>平均干饭</span><b>${esc(s.count ? fmtMinutes(s.avg_minutes) : '—')}</b><em>${s.count ? '按打卡人数算' : '等第一笔记录'}</em></div>
      <div class="fn-stat"><span>最长干饭</span><b>${esc(s.max_minutes ? fmtMinutes(s.max_minutes) : '—')}</b><em>${s.leader ? `酒王 ${esc(s.leader.nickname)} ${fmtBottles(s.leader.bottles)} 瓶` : '等你来坐庄'}</em></div>
    </section>

    <div class="fn-grid">
      <section class="fn-panel fn-form-card" id="fn-form-card">
        <div class="fn-panel-head">
          <div><span class="fn-eyebrow">MY CHECK-IN</span><h3>${d.me ? '更新我的打卡' : '我的打卡'}</h3></div>
          <span class="fn-form-user">${avatarHtml(meUser, 'sm')}${esc(meUser.nickname)}</span>
        </div>
        ${d.me && d.me.updated_at ? `<div class="fn-my-updated">上次保存 ${fmtRel(d.me.updated_at)}</div>` : ''}
        <div class="fn-field">
          <label>喝了多少 <span>瓶数，可填 0.5</span></label>
          <div class="fn-stepper">
            <button type="button" class="fn-step" id="fn-bottle-minus" aria-label="少半瓶">−</button>
            <input id="fn-bottles" class="fn-input fn-bottle-input" type="number" inputmode="decimal" min="0" max="999" step="0.5" value="${esc(fmtBottles(f.bottles))}">
            <span class="fn-unit">瓶</span>
            <button type="button" class="fn-step" id="fn-bottle-plus" aria-label="多半瓶">+</button>
          </div>
        </div>
        <div class="fn-field">
          <label>酒的种类 <span>可多选</span></label>
          <div class="fn-chips" id="fn-drink-chips">${drinkChips}</div>
        </div>
        <div class="fn-field">
          <label>吃的什么</label>
          <input id="fn-food" class="fn-input" type="text" maxlength="120" placeholder="烧烤 / 火锅 / 炸鸡 / 泡面…" value="${esc(f.food)}">
          <div class="fn-quick" id="fn-food-quick">${foodQuick}</div>
        </div>
        <div class="fn-field">
          <label>吃了多久 <span id="fn-dur-preview">${f.eatMinutes ? esc(fmtMinutes(f.eatMinutes)) : '还没填'}</span></label>
          <div class="fn-quick fn-dur-quick" id="fn-dur-quick">${durChips}</div>
          <div class="fn-dur-row">
            <input id="fn-hours" class="fn-input fn-hours-input" type="number" inputmode="decimal" min="0" max="24" step="0.5" value="${esc(hoursVal)}" placeholder="0">
            <span class="fn-unit">小时</span>
            <span class="fn-dur-tip">吃吃喝喝一共坐了多久</span>
          </div>
        </div>
        <div class="fn-form-actions">
          <button type="button" class="fn-save-btn" id="fn-save">${d.me ? '保存修改' : '确认打卡'}</button>
          ${d.me ? '<button type="button" class="fn-del-btn" id="fn-del">清掉我的打卡</button>' : ''}
        </div>
        <p class="fn-form-hint">只记自己这一份，保存后实时同步给窝里其他人。</p>
      </section>

      <section class="fn-panel fn-board">
        <div class="fn-panel-head">
          <div><span class="fn-eyebrow">TONIGHT BOARD</span><h3>今晚战况</h3></div>
          <span class="fn-board-count">${Number(s.count) || 0} 人已打卡</span>
        </div>
        <div class="fn-rec-list">${boardHtml}</div>
        ${pendingHtml}
      </section>
    </div>

    ${renderFridayPhotosPanel(d)}`;
  state.fridayRenderedMode = 'session';
  setFridayShell(shellHtml);
  bindFridayOverlayEvents();
}

function bindFridayOverlayEvents() {
  $('#fn-close')?.addEventListener('click', closeFridayOverlay);
  $('#fn-back-review')?.addEventListener('click', backToFridayReview);
  $('#fn-manage-reserve')?.addEventListener('click', () => openFridayReserve());
  $('#fn-prev')?.addEventListener('click', () => {
    if (state.fridayLoading) return;
    loadFridaySession(addDaysYmd(state.fridayDate, -7), true).catch(() => {});
  });
  $('#fn-next')?.addEventListener('click', () => {
    const limit = state.fridayData?.reservation_friday && state.fridayData.reservation_friday > state.fridayData?.this_friday
      ? state.fridayData.reservation_friday
      : state.fridayData?.this_friday;
    if (state.fridayLoading || !(state.fridayDate < limit)) return;
    loadFridaySession(addDaysYmd(state.fridayDate, 7), true).catch(() => {});
  });
  $('#fn-this-week')?.addEventListener('click', () => {
    if (state.fridayLoading || !state.fridayData?.this_friday) return;
    loadFridaySession(state.fridayData.this_friday, true).catch(() => {});
  });
  $$('#fn-history .fn-hist-chip').forEach((btn) =>
    btn.addEventListener('click', () => {
      if (state.fridayLoading || btn.dataset.date === state.fridayDate) return;
      loadFridaySession(btn.dataset.date, true).catch(() => {});
    })
  );

  const bottlesInput = $('#fn-bottles');
  if (bottlesInput) {
    bottlesInput.addEventListener('input', () => {
      let v = Number(bottlesInput.value);
      if (!Number.isFinite(v)) v = 0;
      v = Math.max(0, Math.min(999, v));
      state.fridayForm.bottles = Math.round(v * 100) / 100;
      state.fridayFormDirty = true;
    });
    bottlesInput.addEventListener('blur', () => {
      const v = Math.max(0, Math.min(999, Number(bottlesInput.value) || 0));
      state.fridayForm.bottles = Math.round(v * 100) / 100;
      bottlesInput.value = fmtBottles(state.fridayForm.bottles);
    });
  }
  const stepBottle = (delta) => {
    let v = Number(state.fridayForm.bottles) || 0;
    v = Math.max(0, Math.min(999, Math.round((v + delta) * 10) / 10));
    state.fridayForm.bottles = v;
    state.fridayFormDirty = true;
    if (bottlesInput) bottlesInput.value = fmtBottles(v);
  };
  $('#fn-bottle-minus')?.addEventListener('click', () => stepBottle(-0.5));
  $('#fn-bottle-plus')?.addEventListener('click', () => stepBottle(0.5));

  $('#fn-drink-chips')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-drink]');
    if (!btn) return;
    const name = btn.dataset.drink;
    const list = state.fridayForm.drinkTypes;
    const i = list.indexOf(name);
    if (i >= 0) {
      list.splice(i, 1);
      btn.classList.remove('active');
    } else {
      if (list.length >= 10) return toast('最多选 10 种酒', true);
      list.push(name);
      btn.classList.add('active');
    }
    state.fridayFormDirty = true;
  });

  const foodInput = $('#fn-food');
  foodInput?.addEventListener('input', () => {
    state.fridayForm.food = foodInput.value;
    state.fridayFormDirty = true;
  });
  $$('#fn-food-quick button').forEach((btn) =>
    btn.addEventListener('click', () => {
      const val = btn.dataset.food || '';
      const next = state.fridayForm.food === val ? '' : val;
      state.fridayForm.food = next;
      state.fridayFormDirty = true;
      if (foodInput) foodInput.value = next;
      $$('#fn-food-quick button').forEach((b) => b.classList.toggle('active', b.dataset.food === next));
    })
  );

  const hoursInput = $('#fn-hours');
  const durPreview = $('#fn-dur-preview');
  const syncDurUI = () => {
    if (durPreview) durPreview.textContent = state.fridayForm.eatMinutes ? fmtMinutes(state.fridayForm.eatMinutes) : '还没填';
    $$('#fn-dur-quick button').forEach((b) => b.classList.toggle('active', Number(b.dataset.mins) === state.fridayForm.eatMinutes));
  };
  $('#fn-dur-quick')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mins]');
    if (!btn) return;
    const mins = Math.max(0, Math.min(1440, Number(btn.dataset.mins) || 0));
    state.fridayForm.eatMinutes = mins;
    state.fridayFormDirty = true;
    if (hoursInput) hoursInput.value = mins ? fmtBottles(Math.round((mins / 60) * 100) / 100) : '';
    syncDurUI();
  });
  hoursInput?.addEventListener('input', () => {
    const h = Number(hoursInput.value);
    const mins = Number.isFinite(h) ? Math.round(Math.max(0, Math.min(24, h)) * 60) : 0;
    state.fridayForm.eatMinutes = Math.min(1440, Math.max(0, mins));
    state.fridayFormDirty = true;
    syncDurUI();
  });

  $('#fn-save')?.addEventListener('click', saveFridayCheckin);
  bindFridayDeleteButton();
  $('#fn-edit-me')?.addEventListener('click', () => {
    document.getElementById('fn-form-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => $('#fn-food')?.focus(), 160);
  });

  // 精彩回顾照片
  const photoInput = $('#fn-photo-input');
  $('#fn-photo-pick')?.addEventListener('click', () => photoInput?.click());
  photoInput?.addEventListener('change', () => {
    const files = photoInput.files;
    if (files && files.length) uploadFridayPhotos(files).catch(() => {});
  });
  $$('.fn-photo-open').forEach((btn) =>
    btn.addEventListener('click', () => {
      const photos = state.fridayData?.photos || [];
      openFridayLightbox(photos, Number(btn.dataset.photoView) || 0);
    })
  );
  $$('.fn-photo-del').forEach((btn) => bindFridayPhotoDeleteButton(btn));
}

function compressFridayImage(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//i.test(file.type || '')) return reject(new Error('只能传图片文件'));
    if (file.size > 30 * 1024 * 1024) return reject(new Error('单张图别超过 30MB'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('这张图读不出来（HEIC 等格式先转成 JPG）'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxSide = 1440;
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (!w || !h) throw new Error('图片尺寸读不出来');
          const scale = Math.min(1, maxSide / Math.max(w, h));
          w = Math.max(1, Math.round(w * scale));
          h = Math.max(1, Math.round(h * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#0b0f0d';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        } catch (err) {
          reject(new Error(err.message || '图片处理失败'));
        }
      };
      img.onerror = () => reject(new Error('这张图读不出来（HEIC 等格式先转成 JPG）'));
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

async function uploadFridayPhotos(fileList) {
  if (state.fridayPhotoUploading) return;
  const files = Array.from(fileList || []).filter(Boolean);
  if (!files.length) return;
  if (files.length > 9) toast('一次最多传 9 张', true);
  const picked = files.slice(0, 9);
  state.fridayPhotoUploading = true;
  const captionInput = $('#fn-photo-caption');
  const caption = String(captionInput?.value || '').trim().slice(0, 60);
  const pickBtn = $('#fn-photo-pick');
  if (pickBtn) {
    pickBtn.disabled = true;
    pickBtn.textContent = '处理中…';
  }
  let ok = 0;
  let lastData = null;
  try {
    for (let i = 0; i < picked.length; i++) {
      if (pickBtn) pickBtn.textContent = `上传中 ${i + 1}/${picked.length}…`;
      let dataUrl;
      try {
        dataUrl = await compressFridayImage(picked[i]);
      } catch (err) {
        toast(err.message || '这张图不行', true);
        continue;
      }
      const d = await api('/friday/photos', {
        method: 'POST',
        body: { friday: state.fridayDate, image: dataUrl, caption: i === 0 ? caption : '' }
      });
      lastData = d;
      ok++;
      state.fridayDate = d.friday || state.fridayDate;
    }
    if (lastData) {
      const draft = { ...state.fridayForm, drinkTypes: [...(state.fridayForm.drinkTypes || [])] };
      const dirty = state.fridayFormDirty;
      state.fridayData = lastData;
      state.fridayDate = lastData.friday;
      if (dirty) {
        state.fridayForm = draft;
        state.fridayFormDirty = true;
      } else {
        initFridayFormFromData(lastData);
      }
    }
    if (ok) {
      state.fridayPhotoUploading = false;
      renderFridayOverlay();
      loadFridayCard(true).catch(() => {});
      toast(`传上去了 ${ok} 张照片`);
    }
  } catch (e) {
    toast(e.message || '上传失败', true);
    if (lastData) {
      state.fridayData = lastData;
      state.fridayDate = lastData.friday;
      renderFridayOverlay();
    }
  } finally {
    state.fridayPhotoUploading = false;
    const input = $('#fn-photo-input');
    if (input) input.value = '';
    const btn = $('#fn-photo-pick');
    if (btn) {
      btn.disabled = false;
      btn.textContent = '📷 上传照片';
    }
    const cap = $('#fn-photo-caption');
    if (cap && ok) cap.value = '';
  }
}

function bindFridayPhotoDeleteButton(btn) {
  let armed = false;
  let timer = null;
  btn.addEventListener('click', async () => {
    if (!armed) {
      armed = true;
      btn.classList.add('armed');
      btn.textContent = '确认删';
      clearTimeout(timer);
      timer = setTimeout(() => {
        armed = false;
        btn.classList.remove('armed');
        btn.textContent = '删';
      }, 3200);
      return;
    }
    clearTimeout(timer);
    btn.disabled = true;
    btn.textContent = '删…';
    try {
      const draft = { ...state.fridayForm, drinkTypes: [...(state.fridayForm.drinkTypes || [])] };
      const dirty = state.fridayFormDirty;
      const d = await api(`/friday/photos/${encodeURIComponent(btn.dataset.photoDel)}`, { method: 'DELETE' });
      state.fridayData = d;
      state.fridayDate = d.friday;
      if (dirty) {
        state.fridayForm = draft;
        state.fridayFormDirty = true;
      } else {
        initFridayFormFromData(d);
      }
      renderFridayOverlay();
      loadFridayCard(true).catch(() => {});
      toast('照片删掉了');
    } catch (e) {
      toast(e.message || '删不掉，再试一次', true);
      btn.disabled = false;
      btn.classList.remove('armed');
      btn.textContent = '删';
    }
  });
}

function openFridayLightbox(photos, index = 0) {
  const list = Array.isArray(photos) ? photos.filter((p) => p && p.url) : [];
  if (!list.length) return;
  state.fridayPhotoLightbox = { photos: list, index: Math.max(0, Math.min(list.length - 1, Number(index) || 0)) };
  renderFridayLightbox();
}

function closeFridayLightbox() {
  if (!state.fridayPhotoLightbox) return false;
  state.fridayPhotoLightbox = null;
  const el = $('#fn-lightbox');
  if (el) el.remove();
  return true;
}

function renderFridayLightbox() {
  const lb = state.fridayPhotoLightbox;
  const root = $('#friday-root');
  if (!lb || !root) return;
  const old = $('#fn-lightbox');
  if (old) old.remove();
  const p = lb.photos[lb.index];
  const el = document.createElement('div');
  el.id = 'fn-lightbox';
  el.className = 'fn-lightbox';
  el.innerHTML = `<button type="button" class="fn-lb-close" aria-label="关闭">×</button>
    <div class="fn-lb-stage">
      ${lb.photos.length > 1 ? '<button type="button" class="fn-lb-nav prev" aria-label="上一张">‹</button>' : ''}
      <img src="${esc(p.url)}" alt="${esc(p.caption || '周五夜照片')}">
      ${lb.photos.length > 1 ? '<button type="button" class="fn-lb-nav next" aria-label="下一张">›</button>' : ''}
    </div>
    <div class="fn-lb-meta"><span>${esc(p.user?.nickname || '')}${p.caption ? ` · ${esc(p.caption)}` : ''}</span><small>${lb.index + 1} / ${lb.photos.length}</small></div>`;
  root.appendChild(el);
  $('.fn-lb-close', el)?.addEventListener('click', closeFridayLightbox);
  el.addEventListener('click', (e) => {
    if (e.target === el || e.target.classList.contains('fn-lb-stage')) closeFridayLightbox();
  });
  $('.fn-lb-nav.prev', el)?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.fridayPhotoLightbox.index = (lb.index - 1 + lb.photos.length) % lb.photos.length;
    renderFridayLightbox();
  });
  $('.fn-lb-nav.next', el)?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.fridayPhotoLightbox.index = (lb.index + 1) % lb.photos.length;
    renderFridayLightbox();
  });
}

function renderFridayReserve() {
  const d = state.fridayData || state.fridayCard;
  if (!d || !state.fridayOpen) return;
  mountFridayOverlay();
  const target = d.reservation_friday || d.friday;
  const days = Math.max(0, Number(d.reservation_days) || 0);
  const reserved = !!d.reserved;
  const list = Array.isArray(d.reservations) ? d.reservations : [];
  const mine = list.find((r) => r.mine);
  const peopleHtml = list.length
    ? list
        .map(
          (r) => `<div class="fn-rsv-person ${r.mine ? 'mine' : ''}">
            ${avatarHtml(r.user, 'sm')}
            <div><strong>${esc(r.user.nickname)}${r.mine ? ' <span class="fn-you">我</span>' : ''}</strong><small>预约于 ${esc(fmtRel(r.created_at))}</small></div>
          </div>`
        )
        .join('')
    : `<div class="fn-rsv-empty">还没人预约，先占个坑。</div>`;
  const actionsHtml = reserved
    ? `<div class="fn-rsv-actions">
        <button type="button" class="fn-save-btn fn-go-now" id="fn-rsv-go">开战！！去记战况</button>
        <button type="button" class="fn-cancel-btn" id="fn-rsv-cancel">反悔，取消预约</button>
      </div>
      <p class="fn-rsv-warn">反悔后会在群里向全体成员通报，还会同步出现在群聊里。</p>`
    : `<div class="fn-rsv-actions">
        <button type="button" class="fn-save-btn" id="fn-rsv-confirm">${days <= 0 ? '今晚开战，预约！' : '预约下次 · 占坑'}</button>
      </div>
      <p class="fn-rsv-warn">约了就来，反悔会在群里向全体成员通报。</p>`;
  const shellHtml = `<header class="fn-topbar">
      <div class="fn-heading">
        <span class="fn-mark">FRIDAY NIGHT · 预约下次</span>
        <h2>下次周五，约不约？</h2>
        <p>先占个坑，到点按钮变「开战！！」，直接进去记战况。</p>
      </div>
      <button class="fn-close" id="fn-close" type="button" aria-label="关闭">×</button>
    </header>
    <section class="fn-rsv-hero ${reserved ? 'is-reserved' : ''}">
      <span class="fn-rsv-mark">NEXT FRIDAY</span>
      <h3>${esc(fmtYmdFull(target))} · 周五</h3>
      <div class="fn-rsv-count">${days > 0 ? `距离周五还剩 <b>${days}</b> 天` : `<b>今天</b>就是周五`}</div>
      ${reserved ? '<div class="fn-rsv-badge">✅ 你已预约，准时开战</div>' : '<div class="fn-rsv-badge off">还没预约</div>'}
    </section>
    <div class="fn-rsv-grid">
      <section class="fn-panel">
        <div class="fn-panel-head">
          <div><span class="fn-eyebrow">MY RESERVATION</span><h3>${reserved ? '我的预约' : '要来一发？'}</h3></div>
        </div>
        <p class="fn-rsv-copy">${
          reserved
            ? `${esc(state.me?.nickname || '你')} 已占坑${mine ? `，预约于 ${esc(fmtRel(mine.created_at))}` : ''}。到点回首页点「开战！！」记战况。`
            : '先占坑，周五晚上开喝。预约成功后首页按钮会变成「开战！！」。'
        }</p>
        ${actionsHtml}
      </section>
      <section class="fn-panel">
        <div class="fn-panel-head">
          <div><span class="fn-eyebrow">WHO'S IN</span><h3>已预约 ${list.length} 人</h3></div>
        </div>
        <div class="fn-rsv-list">${peopleHtml}</div>
      </section>
    </div>`;
  state.fridayRenderedMode = 'reserve';
  setFridayShell(shellHtml);
  $('#fn-close')?.addEventListener('click', closeFridayOverlay);
  $('#fn-rsv-confirm')?.addEventListener('click', reserveFridayNow);
  $('#fn-rsv-go')?.addEventListener('click', () => openFridaySession(target));
  bindFridayReserveCancelButton();
}

async function reserveFridayNow() {
  if (state.fridayReserveSaving) return;
  state.fridayReserveSaving = true;
  const btn = $('#fn-rsv-confirm');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '占坑中…';
  }
  try {
    const target = state.fridayData?.reservation_friday || '';
    const r = await api('/friday/reserve', { method: 'POST', body: target ? { friday: target } : {} });
    state.fridayData = r.data;
    renderFridayReserve();
    loadFridayCard(true).catch(() => {});
    toast('预约成功，周五开战！');
  } catch (e) {
    toast(e.message || '预约失败', true);
    if (btn) {
      btn.disabled = false;
      btn.textContent = '预约下次 · 占坑';
    }
  } finally {
    state.fridayReserveSaving = false;
  }
}

function bindFridayReserveCancelButton() {
  const btn = $('#fn-rsv-cancel');
  if (!btn) return;
  let armed = false;
  let timer = null;
  btn.addEventListener('click', async () => {
    if (state.fridayReserveSaving) return;
    if (!armed) {
      armed = true;
      btn.classList.add('armed');
      btn.textContent = '再点一次确认反悔（群里通报）';
      clearTimeout(timer);
      timer = setTimeout(() => {
        armed = false;
        btn.classList.remove('armed');
        btn.textContent = '反悔，取消预约';
      }, 3600);
      return;
    }
    clearTimeout(timer);
    state.fridayReserveSaving = true;
    btn.disabled = true;
    btn.textContent = '取消中…';
    try {
      const target = state.fridayData?.reservation_friday || '';
      const r = await api(`/friday/reserve?friday=${encodeURIComponent(target)}`, { method: 'DELETE' });
      state.fridayData = r.data;
      renderFridayReserve();
      loadFridayCard(true).catch(() => {});
      toast(r.cancelled ? '已反悔，群里已通报' : '你本来就没预约');
    } catch (e) {
      toast(e.message || '取消失败', true);
      btn.disabled = false;
      btn.classList.remove('armed');
      btn.textContent = '反悔，取消预约';
    } finally {
      state.fridayReserveSaving = false;
    }
  });
}

function fridayReviewRel(friday) {
  const base = state.fridayCard?.this_friday || state.fridayCard?.friday;
  if (!base) return '往期';
  const toUtc = (s) => {
    const [y, m, d] = String(s).split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const weeks = Math.round((toUtc(base) - toUtc(friday)) / (7 * 86400_000));
  if (weeks === 0) return '本周五';
  if (weeks === 1) return '上周五';
  if (weeks > 1) return `${weeks} 周前`;
  if (weeks === -1) return '下周五';
  return `${-weeks} 周后`;
}

function renderFridayReview() {
  if (!state.fridayOpen) return;
  mountFridayOverlay();
  const items = Array.isArray(state.fridayReview) ? state.fridayReview : [];
  const cardsHtml = items.length
    ? items
        .map((it) => {
          const photos = Array.isArray(it.photos) ? it.photos : [];
          const people = (it.records || [])
            .map(
              (r) =>
                `<span class="fn-rv-person"><b>${esc(r.user.nickname)}</b> ${fmtBottles(r.bottles)} 瓶${
                  r.food ? ` · ${esc(r.food)}` : ''
                }</span>`
            )
            .join('');
          const shown = photos.slice(0, 8);
          const photoHtml =
            photos.length > 0
              ? `<div class="fn-rv-photos">${shown
                  .map(
                    (p, idx) =>
                      `<button type="button" class="fn-rv-photo" data-rv-photo="${esc(it.friday)}:${p.id}"><img src="${esc(p.url)}" alt="${esc(p.caption || '周五夜照片')}" loading="lazy"></button>`
                  )
                  .join('')}${
                  photos.length > 8
                    ? `<button type="button" class="fn-rv-more" data-rv-more="${esc(it.friday)}">+${photos.length - 8}</button>`
                    : ''
                }</div>`
              : '';
          return `<article class="fn-rv-card">
            <div class="fn-rv-head">
              <div>
                <span class="fn-rv-kicker">${esc(fridayReviewRel(it.friday))}</span>
                <h3>${esc(fmtYmdFull(it.friday))} · 周五</h3>
              </div>
              <button type="button" class="fn-rv-open" data-rv-date="${esc(it.friday)}">看当晚战况 →</button>
            </div>
            <div class="fn-rv-stats">
              <span><b>${Number(it.count) || 0}</b><small>人打卡</small></span>
              <span><b>${fmtBottles(it.total_bottles)}</b><small>瓶酒</small></span>
              <span><b>${fmtHoursShort(it.total_minutes)}</b><small>小时干饭</small></span>
              ${it.top ? `<span class="fn-rv-top"><b>👑 ${esc(it.top.nickname)}</b><small>酒王 ${fmtBottles(it.top.bottles)} 瓶</small></span>` : ''}
            </div>
            ${it.foods?.length ? `<div class="fn-rv-foods">🍢 ${it.foods.map((f) => esc(f)).join(' · ')}</div>` : ''}
            ${people ? `<div class="fn-rv-people">${people}</div>` : ''}
            ${photoHtml}
          </article>`;
        })
        .join('')
    : `<div class="fn-empty"><div class="em">📸</div><h3>还没有战况</h3><p>第一场周五夜，等你开个头。</p></div>`;
  const shellHtml = `<header class="fn-topbar">
      <div class="fn-heading">
        <span class="fn-mark">FRIDAY NIGHT · 战况回顾</span>
        <h2>每个周五，都有据可查</h2>
        <p>按日期翻每次聚餐的战况和精彩照片。</p>
      </div>
      <button class="fn-close" id="fn-close" type="button" aria-label="关闭">×</button>
    </header>
    <div class="fn-rv-toolbar"><span>共 ${items.length} 场周五夜</span><button type="button" class="fn-this-week" id="fn-rv-back-home">回首页</button></div>
    <div class="fn-rv-list">${cardsHtml}</div>`;
  state.fridayRenderedMode = 'review';
  setFridayShell(shellHtml);
  bindFridayReviewEvents();
}

function bindFridayReviewEvents() {
  $('#fn-close')?.addEventListener('click', closeFridayOverlay);
  $('#fn-rv-back-home')?.addEventListener('click', closeFridayOverlay);
  $$('.fn-rv-open[data-rv-date]').forEach((btn) =>
    btn.addEventListener('click', () => openFridaySession(btn.dataset.rvDate, { fromReview: true }))
  );
  $$('.fn-rv-photo[data-rv-photo]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const raw = btn.dataset.rvPhoto || '';
      const cut = raw.lastIndexOf(':');
      const date = raw.slice(0, cut);
      const id = raw.slice(cut + 1);
      const item = (state.fridayReview || []).find((x) => x.friday === date);
      if (!item) return;
      const photos = item.photos || [];
      const idx = Math.max(0, photos.findIndex((p) => String(p.id) === String(id)));
      openFridayLightbox(photos, idx);
    })
  );
  $$('.fn-rv-more[data-rv-more]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const item = (state.fridayReview || []).find((x) => x.friday === btn.dataset.rvMore);
      if (item?.photos?.length) openFridayLightbox(item.photos, 8);
    })
  );
}

function bindFridayDeleteButton() {
  const del = $('#fn-del');
  if (!del) return;
  let armed = false;
  let timer = null;
  del.addEventListener('click', async () => {
    if (state.fridaySaving) return;
    if (!armed) {
      armed = true;
      del.classList.add('armed');
      del.textContent = '再点一次确认清除';
      clearTimeout(timer);
      timer = setTimeout(() => {
        armed = false;
        del.classList.remove('armed');
        del.textContent = '清掉我的打卡';
      }, 3200);
      return;
    }
    clearTimeout(timer);
    state.fridaySaving = true;
    del.disabled = true;
    del.textContent = '清除中…';
    try {
      const d = await api(`/friday/checkin?friday=${encodeURIComponent(state.fridayDate)}`, { method: 'DELETE' });
      state.fridayData = d;
      state.fridayDate = d.friday;
      state.fridayFormDirty = false;
      initFridayFormFromData(d);
      renderFridayOverlay();
      loadFridayCard(true).catch(() => {});
      toast('我的打卡已清掉');
    } catch (e) {
      toast(e.message || '清除失败', true);
      del.disabled = false;
      del.textContent = '清掉我的打卡';
    } finally {
      state.fridaySaving = false;
    }
  });
}

async function saveFridayCheckin() {
  if (state.fridaySaving) return;
  const f = state.fridayForm;
  const bottles = Math.max(0, Math.min(999, Number(f.bottles) || 0));
  const food = String(f.food || '').trim().slice(0, 120);
  const eatMinutes = Math.max(0, Math.min(1440, Math.round(Number(f.eatMinutes) || 0)));
  const drinkTypes = Array.isArray(f.drinkTypes) ? f.drinkTypes.slice(0, 10) : [];
  if (bottles <= 0 && !drinkTypes.length && !food && eatMinutes <= 0) {
    toast('至少填一项再打卡', true);
    return;
  }
  state.fridaySaving = true;
  const btn = $('#fn-save');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '保存中…';
  }
  try {
    const d = await api('/friday/checkin', {
      method: 'PUT',
      body: {
        friday: state.fridayDate,
        bottles,
        drink_types: drinkTypes,
        food,
        eat_minutes: eatMinutes
      }
    });
    state.fridayData = d;
    state.fridayDate = d.friday;
    state.fridayFormDirty = false;
    initFridayFormFromData(d);
    renderFridayOverlay();
    loadFridayCard(true).catch(() => {});
    toast('打卡已保存');
  } catch (e) {
    toast(e.message || '保存失败', true);
    if (btn) {
      btn.disabled = false;
      btn.textContent = state.fridayData?.me ? '保存修改' : '确认打卡';
    }
  } finally {
    state.fridaySaving = false;
  }
}

/* ================= 实用应用：片库 + 科研小工具 ================= */
const ATOMIC_WEIGHTS = {
  H: 1.008, He: 4.0026, Li: 6.94, Be: 9.0122, B: 10.81, C: 12.011, N: 14.007, O: 15.999, F: 18.998, Ne: 20.18,
  Na: 22.99, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974, S: 32.06, Cl: 35.45, Ar: 39.948, K: 39.098, Ca: 40.078,
  Sc: 44.956, Ti: 47.867, V: 50.942, Cr: 51.996, Mn: 54.938, Fe: 55.845, Co: 58.933, Ni: 58.693, Cu: 63.546, Zn: 65.38,
  Ga: 69.723, Ge: 72.63, As: 74.922, Se: 78.971, Br: 79.904, Kr: 83.798, Rb: 85.468, Sr: 87.62, Y: 88.906, Zr: 91.224,
  Nb: 92.906, Mo: 95.95, Tc: 98, Ru: 101.07, Rh: 102.906, Pd: 106.42, Ag: 107.868, Cd: 112.414, In: 114.818, Sn: 118.71,
  Sb: 121.76, Te: 127.6, I: 126.904, Xe: 131.293, Cs: 132.905, Ba: 137.327, La: 138.905, Ce: 140.116, Pr: 140.908,
  Nd: 144.242, Pm: 145, Sm: 150.36, Eu: 151.964, Gd: 157.25, Tb: 158.925, Dy: 162.5, Ho: 164.93, Er: 167.259,
  Tm: 168.934, Yb: 173.045, Lu: 174.967, Hf: 178.49, Ta: 180.948, W: 183.84, Re: 186.207, Os: 190.23, Ir: 192.217,
  Pt: 195.084, Au: 196.967, Hg: 200.592, Tl: 204.38, Pb: 207.2, Bi: 208.98, Th: 232.038, U: 238.029
};
const FARADAY = 96485.33212;
const R_GAS = 8.314462618;

function parseFormula(raw) {
  const src = String(raw || '').replace(/\s+/g, '').replace(/[·•*]/g, '.').replace(/＋/g, '+');
  if (!src) throw new Error('请输入分子式');
  const segments = src.split('.');
  const total = {};
  for (const segRaw of segments) {
    if (!segRaw) continue;
    let seg = segRaw;
    let segMul = 1;
    const lm = /^(\d+(?:\.\d+)?)(?=[A-Z(\[])/.exec(seg);
    if (lm) { segMul = Number(lm[1]); seg = seg.slice(lm[1].length); }
    let i = 0;
    function parseNumber() {
      const st = i;
      while (i < seg.length && /[0-9]/.test(seg[i])) i++;
      return i > st ? Number(seg.slice(st, i)) : 1;
    }
    function parseGroup(closeCh) {
      const counts = {};
      while (i < seg.length && seg[i] !== closeCh) {
        const ch = seg[i];
        if (ch === '(' || ch === '[') {
          i++;
          const sub = parseGroup(ch === '(' ? ')' : ']');
          if (i >= seg.length) throw new Error('括号没有配对');
          i++;
          const mult = parseNumber();
          for (const [k, v] of Object.entries(sub)) counts[k] = (counts[k] || 0) + v * mult;
        } else if (/[A-Z]/.test(ch)) {
          let el = ch;
          i++;
          while (i < seg.length && /[a-z]/.test(seg[i])) { el += seg[i]; i++; }
          if (!ATOMIC_WEIGHTS[el]) throw new Error(`不认识元素 ${el}`);
          const n = parseNumber();
          counts[el] = (counts[el] || 0) + n;
        } else {
          throw new Error(`分子式写法不对：${seg}`);
        }
      }
      return counts;
    }
    const counts = parseGroup(null);
    if (!Object.keys(counts).length) throw new Error('分子式是空的');
    for (const [k, v] of Object.entries(counts)) total[k] = (total[k] || 0) + v * segMul;
  }
  let mw = 0;
  for (const [el, n] of Object.entries(total)) mw += ATOMIC_WEIGHTS[el] * n;
  return { mw, counts: total };
}

function fmtNum(v, digits = 4) {
  if (!Number.isFinite(v)) return '—';
  if (v === 0) return '0';
  const abs = Math.abs(v);
  if (abs >= 100) return v.toFixed(Math.min(2, digits));
  if (abs >= 1) return v.toFixed(Math.min(3, digits));
  return Number(v.toPrecision(digits)).toString();
}

const REAGENT_PRESETS = [
  ['NaOH', 'NaOH'], ['KOH', 'KOH'], ['NaCl', 'NaCl'], ['KCl', 'KCl'],
  ['ZnSO₄·7H₂O', 'ZnSO4.7H2O'], ['Zn(CF₃SO₃)₂', 'Zn(CF3SO3)2'], ['Zn(TFSI)₂', 'Zn(C2F6NO4S2)2'],
  ['LiPF₆', 'LiPF6'], ['LiTFSI', 'LiC2F6NO4S2'], ['KI', 'KI'], ['I₂', 'I2'], ['K₂SO₄', 'K2SO4'],
  ['K₂CO₃', 'K2CO3'], ['KHCO₃', 'KHCO3'], ['Na₂SO₄', 'Na2SO4'], ['Na₂CO₃', 'Na2CO3'], ['NaHCO₃', 'NaHCO3'],
  ['HCl', 'HCl'], ['H₂SO₄', 'H2SO4'], ['HNO₃', 'HNO3'], ['乙醇', 'C2H5OH'], ['乙腈', 'C2H3N'],
  ['DMF', 'HCON(CH3)2'], ['DMSO', '(CH3)2SO'], ['乙二醇', 'C2H6O2'], ['甘油', 'C3H8O3'],
  ['葡萄糖', 'C6H12O6'], ['蔗糖', 'C12H22O11'], ['尿素', 'CO(NH2)2'], ['水', 'H2O']
];

const REF_ELECTRODES = [
  { key: 'she', name: 'SHE 标准氢电极', v: 0 },
  { key: 'sce', name: '饱和甘汞 SCE (饱和 KCl)', v: 0.2412 },
  { key: 'agcl3', name: 'Ag/AgCl (3M KCl)', v: 0.209 },
  { key: 'agclsat', name: 'Ag/AgCl (饱和 KCl)', v: 0.1976 },
  { key: 'agcl1', name: 'Ag/AgCl (1M KCl)', v: 0.235 },
  { key: 'hgo', name: 'Hg/HgO (1M KOH)', v: 0.098 },
  { key: 'hgso4', name: 'Hg/Hg₂SO₄ (饱和 K₂SO₄)', v: 0.64 },
  { key: 'cal1', name: '甘汞 (1M KCl)', v: 0.28 }
];

const TOOL_DEFS = [
  { key: 'ref', icon: '⚗️', title: '参比电极换算', desc: 'vs SHE / RHE / 甘汞 / Ag/AgCl 互算' },
  { key: 'solution', icon: '🧪', title: '溶液配制称量', desc: '输入浓度和体积，自动算摩尔质量与称多少克' },
  { key: 'conc', icon: '💧', title: '浓度换算与稀释', desc: 'M / mM / μM / g·L⁻¹ 互转 + C₁V₁=C₂V₂' },
  { key: 'capacity', icon: '🔋', title: '理论比容量', desc: '分子式 + 转移电子数 → mAh/g' },
  { key: 'areal', icon: '📈', title: '面容量与倍率', desc: '载量、电流密度 → 面容量、C-rate、时长' }
];

function renderToolsView() {
  const box = $('#view-tools');
  if (!box) return;
  box.innerHTML = `<div class="tools-page">
    <div class="tools-hero">
      <div class="tools-eyebrow">SHUWO TOOLBOX</div>
      <h1>实用应用</h1>
      <p>片库、科研小工具和 GitHub 开源雷达都搬进来了，手机上随时能用。</p>
    </div>
    <div class="tools-sec-title"><span>开源探索</span><small>每天自动收集</small></div>
    <button class="tool-card github" id="tool-open-github" type="button">
      <span class="tool-ico">🐙</span>
      <span class="tool-main"><strong>GitHub 开源雷达</strong><small>每天收集近期 star 飙升的开源项目，分领域、语言、周期随便翻</small></span>
      <span class="tool-arrow">›</span>
    </button>
    <div class="tools-sec-title"><span>影音</span></div>
    <button class="tool-card media" id="tool-open-media" type="button">
      <span class="tool-ico">🎞️</span>
      <span class="tool-main"><strong>片库</strong><small>看片、搜片、频道播放都在这</small></span>
      <span class="tool-arrow">›</span>
    </button>
    <div class="tools-sec-title"><span>科研工具</span><small>点开就能算</small></div>
    <div class="tools-grid">${TOOL_DEFS.map((t) => `<button class="tool-card" data-tool="${t.key}" type="button">
      <span class="tool-ico">${t.icon}</span>
      <span class="tool-main"><strong>${t.title}</strong><small>${t.desc}</small></span>
      <span class="tool-arrow">›</span>
    </button>`).join('')}</div>
  </div>`;
  $('#tool-open-media', box)?.addEventListener('click', () => {
    state.mediaReturnTab = 'tools';
    switchTab('media');
  });
  $('#tool-open-github', box)?.addEventListener('click', () => switchTab('github'));
  $$('[data-tool]', box).forEach((b) => b.addEventListener('click', () => openToolModal(b.dataset.tool)));
}

function openToolModal(key) {
  if (key === 'ref') openRefTool();
  else if (key === 'solution') openSolutionTool();
  else if (key === 'conc') openConcTool();
  else if (key === 'capacity') openCapacityTool();
  else if (key === 'areal') openArealTool();
}

function openRefTool() {
  openModal(`${modalHead('⚗️ 参比电极换算')}<div class="modal-body tool-body">
    <div class="tool-grid2">
      <div class="field"><label>你的电位读数 E (V)</label><input class="input" id="ref-e" type="number" step="any" inputmode="decimal" value="0"></div>
      <div class="field"><label>相对哪个参比电极</label><select class="input" id="ref-from">
        <option value="rhe">vs RHE（可逆氢电极）</option>${REF_ELECTRODES.map((r) => `<option value="${r.key}">vs ${r.name}</option>`).join('')}
      </select></div>
      <div class="field"><label>电解液 pH</label><input class="input" id="ref-ph" type="number" step="any" inputmode="decimal" value="0"></div>
      <div class="field"><label>温度 (°C)</label><input class="input" id="ref-temp" type="number" step="any" inputmode="decimal" value="25"></div>
    </div>
    <div class="tool-result" id="ref-out"></div>
    <div class="tool-note">E<sub>SHE</sub> = E<sub>测量</sub> + E<sub>参比</sub>；E<sub>RHE</sub> = E<sub>SHE</sub> + 2.303RT/F × pH。参比电位取 25°C 常见值，换温度时只修正 RHE 斜率。</div>
  </div>`, { cls: 'tool-modal' });
  const calc = () => {
    const e = Number($('#ref-e')?.value);
    const ph = Number($('#ref-ph')?.value) || 0;
    const tc = Number($('#ref-temp')?.value);
    const tK = (Number.isFinite(tc) ? tc : 25) + 273.15;
    const slope = 2.302585092994046 * R_GAS * tK / FARADAY;
    const eSHE = e + refOffset($('#ref-from')?.value, ph, slope);
    const eRHE = eSHE + slope * ph;
    const out = $('#ref-out');
    if (!out) return;
    if (!Number.isFinite(e)) { out.innerHTML = '<div class="tool-hint">先填一个电位读数</div>'; return; }
    const rows = REF_ELECTRODES.filter((r) => r.key !== 'she').map((r) => `<div class="tr-row"><span>vs ${esc(r.name)}</span><strong>${fmtNum(eSHE - r.v, 4)} V</strong></div>`).join('');
    out.innerHTML = `<div class="tool-result-main"><span>E vs RHE</span><strong>${fmtNum(eRHE, 4)} V</strong></div>
      <div class="tool-result-sub"><span>E vs SHE</span><strong>${fmtNum(eSHE, 4)} V</strong><span class="tool-chip">斜率 ${fmtNum(slope, 4)} V/pH · ${fmtNum(tK, 1)} K</span></div>
      <div class="tr-list">${rows}</div>`;
  };
  ['#ref-e', '#ref-from', '#ref-ph', '#ref-temp'].forEach((sel) => {
    const el = $(sel, $('#modal-root'));
    el?.addEventListener('input', calc);
    el?.addEventListener('change', calc);
  });
  calc();
}

function refOffset(key, ph, slope) {
  if (key === 'rhe') return -slope * ph;
  const r = REF_ELECTRODES.find((x) => x.key === key);
  return r ? r.v : 0;
}

function openSolutionTool() {
  openModal(`${modalHead('🧪 溶液配制称量')}<div class="modal-body tool-body">
    <div class="field"><label>常用试剂（点选自动填分子式）</label><select class="input" id="sol-preset">
      <option value="">— 选一个常用试剂 —</option>${REAGENT_PRESETS.map((r, i) => `<option value="${i}">${esc(r[0])} · ${esc(r[1])}</option>`).join('')}
    </select></div>
    <div class="field"><label>分子式（支持括号、结晶水，如 ZnSO4·7H2O 写成 ZnSO4.7H2O）</label>
      <input class="input" id="sol-formula" type="text" value="NaOH" autocapitalize="off" autocomplete="off" spellcheck="false">
      <div class="tool-inline" id="sol-mw-info"></div>
    </div>
    <div class="tool-grid2">
      <div class="field"><label>目标浓度</label><div class="tool-input-row"><input class="input" id="sol-c" type="number" step="any" inputmode="decimal" value="1"><select class="input" id="sol-cunit"><option value="M">M (mol/L)</option><option value="mM">mM</option><option value="uM">μM</option></select></div></div>
      <div class="field"><label>定容体积 (mL)</label><input class="input" id="sol-v" type="number" step="any" inputmode="decimal" value="100"></div>
      <div class="field"><label>纯度 (%)</label><input class="input" id="sol-purity" type="number" step="any" inputmode="decimal" value="100"></div>
    </div>
    <div class="tool-result" id="sol-out"></div>
    <div class="tool-note">称量质量 = C(mol/L) × V(L) × 摩尔质量 ÷ 纯度。默认水溶液，定容到刻度线。</div>
  </div>`, { cls: 'tool-modal' });
  const recalc = () => {
    const f = $('#sol-formula')?.value || '';
    const info = $('#sol-mw-info');
    let mw = NaN;
    try {
      const p = parseFormula(f);
      mw = p.mw;
      info.innerHTML = `摩尔质量 <strong>${mw.toFixed(3)} g/mol</strong>`;
    } catch (e) {
      info.innerHTML = `<span class="tool-err">${esc(e.message)}</span>`;
    }
    const c = Number($('#sol-c')?.value);
    const unit = $('#sol-cunit')?.value || 'M';
    const v = Number($('#sol-v')?.value);
    const purity = Number($('#sol-purity')?.value);
    const factor = unit === 'M' ? 1 : unit === 'mM' ? 1e-3 : 1e-6;
    const out = $('#sol-out');
    if (!out) return;
    if (!Number.isFinite(mw)) { out.innerHTML = '<div class="tool-hint">先填对分子式，自动算摩尔质量</div>'; return; }
    if (!Number.isFinite(c) || !Number.isFinite(v) || c <= 0 || v <= 0) { out.innerHTML = '<div class="tool-hint">浓度和体积都要大于 0</div>'; return; }
    if (!Number.isFinite(purity) || purity <= 0 || purity > 100) { out.innerHTML = '<div class="tool-hint">纯度填 0–100 之间</div>'; return; }
    const pure = c * factor * (v / 1000) * mw;
    const weigh = pure / (purity / 100);
    out.innerHTML = `<div class="tool-result-main"><span>需要称取</span><strong>${fmtNum(weigh, 5)} g</strong></div>
      <div class="tool-result-sub"><span>≈ ${fmtNum(weigh * 1000, 5)} mg</span><span class="tool-chip">${esc(f)} · MW ${mw.toFixed(2)}</span>${purity < 100 ? `<span class="tool-chip">已按 ${purity}% 纯度折算</span>` : ''}</div>
      <div class="tool-tip">称取 <strong>${fmtNum(weigh, 5)} g</strong>，加少量溶剂溶解，再定容到 <strong>${fmtNum(v, 4)} mL</strong>，得到 ${fmtNum(c, 4)} ${unit} 溶液。</div>`;
  };
  $('#sol-preset')?.addEventListener('change', (e) => {
    const idx = e.target.value;
    if (idx === '') return;
    const r = REAGENT_PRESETS[Number(idx)];
    if (r) { $('#sol-formula').value = r[1]; recalc(); }
  });
  ['#sol-formula', '#sol-c', '#sol-cunit', '#sol-v', '#sol-purity'].forEach((sel) => {
    const el = $(sel, $('#modal-root'));
    el?.addEventListener('input', recalc);
    el?.addEventListener('change', recalc);
  });
  recalc();
}

function openConcTool() {
  openModal(`${modalHead('💧 浓度换算与稀释')}<div class="modal-body tool-body">
    <div class="field"><label>按分子式自动取摩尔质量（也可以直接填 MW）</label>
      <input class="input" id="conc-formula" type="text" value="NaCl" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="分子式，如 KCl / H2SO4">
      <div class="tool-inline" id="conc-mw-info"></div>
    </div>
    <div class="tool-sub-title">浓度单位互转</div>
    <div class="tool-grid3">
      <div class="field"><label>浓度值</label><input class="input" id="conc-val" type="number" step="any" inputmode="decimal" value="1"></div>
      <div class="field"><label>单位</label><select class="input" id="conc-unit"><option value="M">M (mol/L)</option><option value="mM">mM</option><option value="uM">μM</option><option value="gL">g/L</option><option value="mgmL">mg/mL</option><option value="wt">wt%（质量分数）</option></select></div>
      <div class="field"><label>密度 (g/mL，wt% 用)</label><input class="input" id="conc-density" type="number" step="any" inputmode="decimal" value="1"></div>
    </div>
    <div class="tool-result" id="conc-out"></div>
    <div class="tool-sub-title">稀释计算 C₁V₁ = C₂V₂</div>
    <div class="tool-grid3">
      <div class="field"><label>母液浓度 C₁</label><input class="input" id="dil-c1" type="number" step="any" inputmode="decimal" value="1"></div>
      <div class="field"><label>目标浓度 C₂</label><input class="input" id="dil-c2" type="number" step="any" inputmode="decimal" value="0.1"></div>
      <div class="field"><label>目标体积 V₂ (mL)</label><input class="input" id="dil-v2" type="number" step="any" inputmode="decimal" value="100"></div>
    </div>
    <div class="tool-result" id="dil-out"></div>
    <div class="tool-note">wt% 换算：M = 1000 × 密度 × (wt%/100) ÷ MW。稀释默认 C₁、C₂ 同单位。</div>
  </div>`, { cls: 'tool-modal' });
  let currentMw = NaN;
  const calc = () => {
    const f = $('#conc-formula')?.value || '';
    const info = $('#conc-mw-info');
    try {
      currentMw = parseFormula(f).mw;
      info.innerHTML = `摩尔质量 <strong>${currentMw.toFixed(3)} g/mol</strong>`;
    } catch (e) {
      currentMw = NaN;
      info.innerHTML = `<span class="tool-err">${esc(e.message)}</span>`;
    }
    const val = Number($('#conc-val')?.value);
    const unit = $('#conc-unit')?.value || 'M';
    const density = Number($('#conc-density')?.value);
    const out = $('#conc-out');
    if (out) {
      if (!Number.isFinite(val) || val < 0) out.innerHTML = '<div class="tool-hint">填一个浓度值</div>';
      else {
        let M = NaN;
        if (unit === 'M') M = val;
        else if (unit === 'mM') M = val * 1e-3;
        else if (unit === 'uM') M = val * 1e-6;
        else if (unit === 'gL') M = Number.isFinite(currentMw) ? val / currentMw : NaN;
        else if (unit === 'mgmL') M = Number.isFinite(currentMw) ? val / currentMw : NaN;
        else if (unit === 'wt') M = Number.isFinite(currentMw) && Number.isFinite(density) ? 1000 * density * (val / 100) / currentMw : NaN;
        if (!Number.isFinite(M)) out.innerHTML = '<div class="tool-hint">这个单位需要正确的分子式和密度</div>';
        else {
          const gL = M * currentMw;
          out.innerHTML = `<div class="tr-list">
            <div class="tr-row"><span>M (mol/L)</span><strong>${fmtNum(M, 5)}</strong></div>
            <div class="tr-row"><span>mM</span><strong>${fmtNum(M * 1000, 5)}</strong></div>
            <div class="tr-row"><span>μM</span><strong>${fmtNum(M * 1e6, 5)}</strong></div>
            <div class="tr-row"><span>g/L</span><strong>${fmtNum(gL, 5)}</strong></div>
            <div class="tr-row"><span>mg/mL</span><strong>${fmtNum(gL, 5)}</strong></div>
          </div>`;
        }
      }
    }
    const c1 = Number($('#dil-c1')?.value), c2 = Number($('#dil-c2')?.value), v2 = Number($('#dil-v2')?.value);
    const dil = $('#dil-out');
    if (dil) {
      if (![c1, c2, v2].every(Number.isFinite) || c1 <= 0 || c2 < 0 || v2 <= 0) dil.innerHTML = '<div class="tool-hint">C₁、V₂ 要大于 0，C₂ 不能小于 0</div>';
      else if (c2 > c1) dil.innerHTML = '<div class="tool-hint">目标浓度比母液还浓，不能靠稀释得到</div>';
      else {
        const v1 = c2 * v2 / c1;
        dil.innerHTML = `<div class="tool-result-main"><span>取母液体积 V₁</span><strong>${fmtNum(v1, 5)} mL</strong></div>
          <div class="tool-tip">取 <strong>${fmtNum(v1, 5)} mL</strong> 母液（${fmtNum(c1, 4)}），加溶剂稀释并定容到 <strong>${fmtNum(v2, 4)} mL</strong>，得到 ${fmtNum(c2, 4)} 溶液。</div>`;
      }
    }
  };
  ['#conc-formula', '#conc-val', '#conc-unit', '#conc-density', '#dil-c1', '#dil-c2', '#dil-v2'].forEach((sel) => {
    const el = $(sel, $('#modal-root'));
    el?.addEventListener('input', calc);
    el?.addEventListener('change', calc);
  });
  calc();
}

function openCapacityTool() {
  openModal(`${modalHead('🔋 理论比容量')}<div class="modal-body tool-body">
    <div class="field"><label>活性材料分子式</label>
      <input class="input" id="cap-formula" type="text" value="LiFePO4" autocapitalize="off" autocomplete="off" spellcheck="false">
      <div class="tool-inline" id="cap-info"></div>
    </div>
    <div class="field"><label>每摩尔转移电子数 n</label><input class="input" id="cap-n" type="number" step="any" inputmode="decimal" value="1"></div>
    <div class="tool-result" id="cap-out"></div>
    <div class="tool-note">Q (mAh/g) = n × F ÷ (3.6 × MW)，F = 96485.33212 C/mol，只算理论值，不含导电剂和粘结剂。</div>
  </div>`, { cls: 'tool-modal' });
  const calc = () => {
    const f = $('#cap-formula')?.value || '', info = $('#cap-info'), out = $('#cap-out');
    let mw;
    try {
      const p = parseFormula(f); mw = p.mw;
      info.innerHTML = `摩尔质量 <strong>${mw.toFixed(3)} g/mol</strong> · 每 mol 含 ${Object.entries(p.counts).map(([k, v]) => `${k}${v}`).join(' ')}`;
    } catch (e) {
      info.innerHTML = `<span class="tool-err">${esc(e.message)}</span>`;
      out.innerHTML = '<div class="tool-hint">先填对分子式</div>';
      return;
    }
    const n = Number($('#cap-n')?.value);
    if (!Number.isFinite(n) || n <= 0) { out.innerHTML = '<div class="tool-hint">转移电子数 n 要大于 0</div>'; return; }
    const q = n * FARADAY / (3.6 * mw);
    out.innerHTML = `<div class="tool-result-main"><span>理论比容量</span><strong>${fmtNum(q, 4)} mAh/g</strong></div>
      <div class="tool-result-sub"><span>分子式 ${esc(f)}</span><span class="tool-chip">n = ${fmtNum(n, 3)}</span><span class="tool-chip">MW = ${mw.toFixed(2)}</span></div>`;
  };
  ['#cap-formula', '#cap-n'].forEach((sel) => {
    const el = $(sel, $('#modal-root'));
    el?.addEventListener('input', calc);
    el?.addEventListener('change', calc);
  });
  calc();
}

function openArealTool() {
  openModal(`${modalHead('📈 面容量与倍率')}<div class="modal-body tool-body">
    <div class="tool-grid2">
      <div class="field"><label>活性物质载量 (mg/cm²)</label><input class="input" id="ar-load" type="number" step="any" inputmode="decimal" value="2"></div>
      <div class="field"><label>比容量 (mAh/g)</label><input class="input" id="ar-spec" type="number" step="any" inputmode="decimal" value="300"></div>
      <div class="field"><label>电流密度 (mA/cm²)</label><input class="input" id="ar-cur" type="number" step="any" inputmode="decimal" value="0.5"></div>
      <div class="field"><label>若按理论比容量自动带入</label><button class="btn ghost sm block" id="ar-from-cap" type="button">打开理论比容量算一个</button></div>
    </div>
    <div class="tool-result" id="ar-out"></div>
    <div class="tool-note">面容量 = 载量(mg/cm²) ÷ 1000 × 比容量(mAh/g)；C-rate = 电流密度 ÷ 面容量；理论满充放时长 = 1 ÷ C-rate。</div>
  </div>`, { cls: 'tool-modal' });
  const calc = () => {
    const load = Number($('#ar-load')?.value), spec = Number($('#ar-spec')?.value), cur = Number($('#ar-cur')?.value);
    const out = $('#ar-out');
    if (![load, spec].every(Number.isFinite) || load <= 0 || spec <= 0) { out.innerHTML = '<div class="tool-hint">载量和比容量都要大于 0</div>'; return; }
    const areal = load / 1000 * spec;
    if (!Number.isFinite(cur) || cur <= 0) {
      out.innerHTML = `<div class="tool-result-main"><span>面容量</span><strong>${fmtNum(areal, 4)} mAh/cm²</strong></div><div class="tool-hint">填电流密度后才会算 C-rate 和时长</div>`;
      return;
    }
    const cRate = cur / areal;
    const hours = areal / cur;
    out.innerHTML = `<div class="tool-result-main"><span>面容量</span><strong>${fmtNum(areal, 4)} mAh/cm²</strong></div>
      <div class="tool-result-sub"><span>C-rate ≈ ${fmtNum(cRate, 3)} C</span><span class="tool-chip">满充放约 ${fmtNum(hours, 3)} h</span><span class="tool-chip">≈ ${fmtNum(hours * 60, 1)} min</span></div>`;
  };
  ['#ar-load', '#ar-spec', '#ar-cur'].forEach((sel) => {
    const el = $(sel, $('#modal-root'));
    el?.addEventListener('input', calc);
    el?.addEventListener('change', calc);
  });
  $('#ar-from-cap')?.addEventListener('click', () => openCapacityTool());
  calc();
}

/* ================= 功能意见 ================= */
function updateFeedbackBadge(count) {
  if (typeof count === 'number' && Number.isFinite(count)) state.feedbackCount = Math.max(0, count);
  const el = $('#feedback-count');
  if (!el) return;
  const n = state.feedbackCount;
  el.textContent = n > 99 ? '99+' : String(n);
  el.classList.toggle('has', n > 0);
}

function feedbackItemsHtml() {
  const items = state.feedbackItems || [];
  if (!items.length) return '<div class="fb-empty">还没有人提建议，来抢第一条。</div>';
  return items.map((it) => `<div class="fb-item">
    ${avatarHtml(it.user || {}, 'sm')}
    <div class="fb-main">
      <div class="fb-top"><strong>${esc(it.user?.nickname || '盒友')}</strong><span>${fmtRel(it.createdAt)}</span></div>
      <div class="fb-text">${esc(it.text || '')}</div>
    </div>
  </div>`).join('');
}

function updateFeedbackModalDom() {
  const root = $('#modal-root');
  if (!root || !root.querySelector('.fb-modal')) return;
  const list = $('#feedback-list', root);
  if (list) list.innerHTML = feedbackItemsHtml();
  const total = $('#fb-total', root);
  if (total) total.textContent = `${state.feedbackCount} 条建议`;
}

async function loadFeedback() {
  try {
    const d = await api('/feedback');
    state.feedbackItems = Array.isArray(d.items) ? d.items : [];
    state.feedbackLoaded = true;
    updateFeedbackBadge(Number(d.count) || state.feedbackItems.length);
    updateFeedbackModalDom();
  } catch {}
  return state.feedbackItems;
}

async function refreshFeedbackModal() {
  const list = $('#feedback-list');
  if (list && !state.feedbackLoaded) list.innerHTML = '<div class="fb-empty">正在加载建议…</div>';
  await loadFeedback();
}

function openFeedbackModal() {
  state.feedbackLoaded = false;
  openModal(`${modalHead('💡 功能意见')}<div class="modal-body fb-body">
    <div class="fb-intro">想让鼠窝加什么、改什么，写下来。所有人提交的建议大家都看得见，同步到群里。</div>
    <div class="fb-compose">
      <textarea class="input" id="fb-input" rows="3" maxlength="500" placeholder="比如：加个电池循环数据处理，或者改一下某个界面的操作…"></textarea>
      <div class="fb-compose-foot">
        <span class="fb-len" id="fb-len">0/500</span>
        <button class="btn sm" id="fb-submit" type="button">提交建议</button>
      </div>
    </div>
    <div class="fb-list-head"><strong>大家提的建议</strong><span id="fb-total">${state.feedbackCount} 条建议</span></div>
    <div class="fb-list" id="feedback-list"><div class="fb-empty">正在加载建议…</div></div>
  </div>`, { cls: 'fb-modal' });
  const root = $('#modal-root');
  const ta = $('#fb-input', root);
  ta?.addEventListener('input', () => {
    const len = $('#fb-len', root);
    if (len) len.textContent = `${(ta.value || '').length}/500`;
  });
  const submit = async () => {
    if (state.feedbackSending) return;
    const text = (ta?.value || '').trim();
    if (!text) { toast('先写点建议再发', true); ta?.focus(); return; }
    if (text.length > 500) { toast('建议最多 500 字', true); return; }
    state.feedbackSending = true;
    const btn = $('#fb-submit', root);
    if (btn) { btn.disabled = true; btn.textContent = '提交中…'; }
    try {
      const d = await api('/feedback', { method: 'POST', body: { text } });
      if (ta) ta.value = '';
      const len = $('#fb-len', root);
      if (len) len.textContent = '0/500';
      if (d.item) {
        state.feedbackItems = [d.item, ...(state.feedbackItems || []).filter((x) => x.clientId !== d.item.clientId)];
      }
      state.feedbackLoaded = true;
      updateFeedbackBadge(Number(d.count) || state.feedbackItems.length);
      updateFeedbackModalDom();
      toast(d.syncError ? `已保存本机，同步没成功：${d.syncError}` : '建议已提交，大家都看得见');
    } catch (e) {
      toast(e.message || '提交失败，稍后再试', true);
    }
    state.feedbackSending = false;
    if (btn) { btn.disabled = false; btn.textContent = '提交建议'; }
  };
  $('#fb-submit', root)?.addEventListener('click', submit);
  refreshFeedbackModal();
}

/* ================= v3.5.0 GitHub 开源雷达 ================= */
const GITHUB_LENSES = [
  { key: 'daily', label: '今日飙升' },
  { key: 'weekly', label: '本周黑马' },
  { key: 'monthly', label: '本月爆款' },
  { key: 'new', label: '新项目' },
  { key: 'all', label: '全部宝藏' },
  { key: 'saved', label: '我的收藏' }
];

function githubCatOf(key) {
  const cats = state.githubOverview?.categories || [];
  return cats.find((c) => c.key === key) || { key: key || 'other', name: '其他宝藏', emoji: '✨', count: 0 };
}

function fmtGain(n) {
  n = Number(n) || 0;
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`;
  return n.toLocaleString('en-US');
}

function githubLensCount(ov, lens) {
  const items = ov?.items || [];
  if (lens === 'daily') return items.filter((it) => (Number(it.starsToday) || 0) > 0).length;
  if (lens === 'weekly') return items.filter((it) => (Number(it.starsWeek) || 0) > 0).length;
  if (lens === 'monthly') return items.filter((it) => (Number(it.starsMonth) || 0) > 0).length;
  if (lens === 'new') return items.filter((it) => it.isNewProject || (it.boards || []).includes('new')).length;
  if (lens === 'all') return items.length;
  if (lens === 'saved') {
    const s = new Set((state.githubFavs || []).map((x) => String(x).toLowerCase()));
    return items.filter((it) => s.has(String(it.fullName).toLowerCase())).length;
  }
  return 0;
}

function githubShellHtml() {
  return `<div class="github-page">
    <header class="gh-hero">
      <div class="gh-hero-top">
        <button class="gh-back" id="gh-back-tools" type="button">← 实用应用</button>
        <div class="gh-hero-actions">
          <button class="gh-mini-btn" id="gh-random" type="button">🎲 随机开一个</button>
          <button class="gh-mini-btn primary" id="gh-refresh" type="button">↻ 立即采集</button>
        </div>
      </div>
      <div class="gh-eyebrow"><span class="gh-live-dot"></span> GITHUB OPEN SOURCE RADAR · 每日开源雷达</div>
      <h1>开源雷达</h1>
      <p class="gh-sub">每天自动收集 GitHub 上 star 飙升的好项目，日榜 / 周榜 / 月榜 / 新项目分开看，按领域和语言随便翻。</p>
      <div class="gh-stats" id="gh-stats"></div>
      <div class="gh-hero-foot">
        <label class="gh-date-wrap"><span>归档</span><select class="gh-date" id="gh-date"></select></label>
        <span class="gh-updated" id="gh-updated"></span>
      </div>
    </header>
    <div class="gh-toolbar">
      <div class="gh-lenses" id="gh-lenses"></div>
      <div class="gh-search-wrap">
        <input id="gh-search" placeholder="搜项目 / 领域 / 语言…" autocomplete="off" maxlength="60">
        <button class="gh-search-clear" id="gh-search-clear" type="button" aria-label="清空搜索">×</button>
      </div>
    </div>
    <div class="gh-filter-scroll">
      <div class="gh-cats" id="gh-cats"></div>
    </div>
    <div class="gh-subbar">
      <div class="gh-langs" id="gh-langs"></div>
      <span class="gh-count" id="gh-count"></span>
    </div>
    <div class="gh-list" id="gh-list"></div>
    <footer class="gh-footer" id="gh-footer">数据来自 GitHub Trending（日榜 / 周榜 / 月榜 / 语言榜）与 GitHub Search API；每天北京时间 07:00 自动采集并归档，手动采集 10 分钟内只跑一次。星标增长反映近期热度，不代表项目质量背书。</footer>
  </div>`;
}

function renderGithubHead() {
  const ov = state.githubOverview;
  const refreshBtn = $('#gh-refresh');
  if (refreshBtn) {
    refreshBtn.disabled = state.githubRefreshing;
    refreshBtn.textContent = state.githubRefreshing ? '采集中…' : '↻ 立即采集';
  }
  const stats = $('#gh-stats');
  if (stats) {
    const st = ov?.stats || {};
    const langs = st.languages?.length || 0;
    const catCount = (ov?.categories || []).filter((c) => c.count > 0).length;
    const topName = st.topGainer?.fullName ? st.topGainer.fullName.split('/').pop() : '';
    stats.innerHTML = `
      <div class="gh-stat"><span>本期收录</span><strong>${ov?.date ? fmtCount(st.total || 0) : '—'}</strong><small>${ov?.date ? esc(ov.date) : '每日自动更新'}</small></div>
      <div class="gh-stat"><span>今日新增 star</span><strong>${ov?.date ? `+${fmtCount(st.todayGain || 0)}` : '—'}</strong><small>${topName ? `今日榜首 ${esc(topName)}` : '日榜合计'}</small></div>
      <div class="gh-stat"><span>本周新增 star</span><strong>${ov?.date ? `+${fmtCount(st.weekGain || 0)}` : '—'}</strong><small>周榜项目合计</small></div>
      <div class="gh-stat"><span>语言 / 领域</span><strong>${ov?.date ? `${langs} / ${catCount}` : '—'}</strong><small>每天 07:00 自动采集</small></div>`;
  }
  const dateSel = $('#gh-date');
  if (dateSel) {
    const dates = ov?.dates || [];
    dateSel.innerHTML = dates.length
      ? dates.map((d) => `<option value="${esc(d.date)}">${esc(d.date)} · ${Number(d.count) || 0} 个${d.date === ov.latestDate ? '（最新）' : ''}</option>`).join('')
      : '<option value="">还没有归档</option>';
    dateSel.value = ov?.date || '';
    dateSel.disabled = !dates.length;
  }
  const updated = $('#gh-updated');
  if (updated) {
    if (ov?.fetchedAt) {
      updated.textContent = `${ov.isLatest ? '最新一期' : '往期归档'} · ${fmtRel(ov.fetchedAt)}采集${ov.run?.message ? ' · 部分榜单失败' : ''}`;
    } else {
      updated.textContent = state.githubLoading ? '正在读取…' : '还没采集';
    }
  }
}

function getGithubFilteredItems() {
  const ov = state.githubOverview;
  if (!ov) return [];
  let list = [...(ov.items || [])];
  const lens = state.githubLens;
  if (lens === 'saved') {
    const favs = new Set((state.githubFavs || []).map((x) => String(x).toLowerCase()));
    list = list.filter((it) => favs.has(String(it.fullName).toLowerCase()));
  } else if (lens === 'daily') {
    list = list.filter((it) => (Number(it.starsToday) || 0) > 0);
  } else if (lens === 'weekly') {
    list = list.filter((it) => (Number(it.starsWeek) || 0) > 0);
  } else if (lens === 'monthly') {
    list = list.filter((it) => (Number(it.starsMonth) || 0) > 0);
  } else if (lens === 'new') {
    list = list.filter((it) => it.isNewProject || (it.boards || []).includes('new'));
  }
  if (state.githubCategory !== 'all') list = list.filter((it) => it.category === state.githubCategory);
  if (state.githubLanguage !== 'all') list = list.filter((it) => it.language === state.githubLanguage);
  const q = String(state.githubQuery || '').trim().toLowerCase();
  if (q) {
    list = list.filter((it) =>
      `${it.fullName || ''} ${it.description || ''} ${it.language || ''} ${(it.topics || []).join(' ')} ${githubCatOf(it.category).name}`
        .toLowerCase()
        .includes(q)
    );
  }
  if (lens === 'daily') list.sort((a, b) => (Number(b.starsToday) || 0) - (Number(a.starsToday) || 0) || (Number(b.stars) || 0) - (Number(a.stars) || 0));
  else if (lens === 'weekly') list.sort((a, b) => (Number(b.starsWeek) || 0) - (Number(a.starsWeek) || 0) || (Number(b.stars) || 0) - (Number(a.stars) || 0));
  else if (lens === 'monthly') list.sort((a, b) => (Number(b.starsMonth) || 0) - (Number(a.starsMonth) || 0) || (Number(b.stars) || 0) - (Number(a.stars) || 0));
  else if (lens === 'new') list.sort((a, b) => (Number(b.stars) || 0) - (Number(a.stars) || 0));
  else if (lens === 'saved') list.sort((a, b) => (Number(b.stars) || 0) - (Number(a.stars) || 0));
  else list.sort((a, b) => ((Number(b.starsToday) || 0) * 3 + (Number(b.starsWeek) || 0)) - ((Number(a.starsToday) || 0) * 3 + (Number(a.starsWeek) || 0)) || (Number(b.stars) || 0) - (Number(a.stars) || 0));
  return list;
}

function githubCardHtml(it, idx) {
  const fav = (state.githubFavs || []).some((x) => String(x).toLowerCase() === String(it.fullName).toLowerCase());
  const lens = state.githubLens;
  const cat = githubCatOf(it.category);
  const desc = it.description ? esc(it.description) : '这个仓库还没写简介，点开看看 README';
  const avatar = safeUrl(it.avatar);
  const initial = String(it.owner || '?').slice(0, 1).toUpperCase();
  const avatarHtml = avatar
    ? `<img class="gh-avatar" src="${esc(avatar)}" alt="" loading="lazy" data-gh-initial="${esc(initial)}">`
    : `<span class="gh-avatar gh-av-fallback">${esc(initial)}</span>`;
  const tags = [
    `<span class="gh-cat">${cat.emoji} ${esc(cat.name)}</span>`,
    it.language ? `<span class="gh-lang"><i style="background:${esc(it.languageColor || '#83988c')}"></i>${esc(it.language)}</span>` : '',
    it.isNewToday ? '<span class="gh-tag new">今日新上榜</span>' : Number(it.daysOnList) > 1 ? `<span class="gh-tag">在榜 ${Number(it.daysOnList)} 天</span>` : '',
    it.isNewProject || (it.boards || []).includes('new') ? '<span class="gh-tag hot">新项目</span>' : ''
  ].filter(Boolean).join('');
  let gain = '';
  if (lens === 'daily') gain = `<span class="gh-gain">+${fmtGain(it.starsToday)} <small>今日</small></span>`;
  else if (lens === 'weekly') gain = `<span class="gh-gain">+${fmtGain(it.starsWeek)} <small>本周</small></span>`;
  else if (lens === 'monthly') gain = `<span class="gh-gain">+${fmtGain(it.starsMonth)} <small>本月</small></span>`;
  else if (lens === 'new') gain = '<span class="gh-gain">🚀 <small>近 30 天新库</small></span>';
  else {
    const parts = [];
    if ((Number(it.starsToday) || 0) > 0) parts.push(`今日 +${fmtGain(it.starsToday)}`);
    if ((Number(it.starsWeek) || 0) > 0) parts.push(`本周 +${fmtGain(it.starsWeek)}`);
    if (!parts.length && (Number(it.starsMonth) || 0) > 0) parts.push(`本月 +${fmtGain(it.starsMonth)}`);
    gain = parts.slice(0, 2).map((x) => `<span class="gh-gain">${x}</span>`).join('');
  }
  const totalStars = Number(it.stars) || 0;
  const forks = Number(it.forks) || 0;
  return `<article class="gh-card" data-gh-repo="${esc(it.fullName)}" role="button" tabindex="0">
    <div class="gh-rank">${String(idx + 1).padStart(2, '0')}</div>
    ${avatarHtml}
    <div class="gh-card-main">
      <div class="gh-card-head">
        <div class="gh-repo"><span>${esc(it.owner || '')} /</span> <strong>${esc(it.name || it.fullName)}</strong></div>
        <button class="gh-fav-btn ${fav ? 'on' : ''}" data-gh-fav="${esc(it.fullName)}" type="button" title="${fav ? '取消收藏' : '收藏'}" aria-label="${fav ? '取消收藏' : '收藏'}">${fav ? '★' : '☆'}</button>
      </div>
      <p class="gh-desc">${desc}</p>
      <div class="gh-tags">${tags}</div>
      <div class="gh-meta">${gain}<span class="gh-total" title="${totalStars} star">⭐ ${fmtCount(totalStars)}</span><span class="gh-fork" title="${forks} fork">⑂ ${fmtCount(forks)}</span></div>
    </div>
  </article>`;
}

function renderGithubFilters() {
  const ov = state.githubOverview;
  const lensesEl = $('#gh-lenses');
  if (lensesEl) {
    lensesEl.innerHTML = GITHUB_LENSES.map((l) => {
      const n = githubLensCount(ov, l.key);
      return `<button class="gh-lens ${state.githubLens === l.key ? 'active' : ''}" data-gh-lens="${l.key}" type="button">${l.label}<small>${n}</small></button>`;
    }).join('');
  }
  const catsEl = $('#gh-cats');
  if (catsEl) {
    const cats = ov?.categories || [];
    const valid = new Set(['all', ...cats.filter((c) => c.count > 0).map((c) => c.key)]);
    if (!valid.has(state.githubCategory)) state.githubCategory = 'all';
    const total = ov?.items?.length || 0;
    catsEl.innerHTML = `<button class="gh-cat-chip ${state.githubCategory === 'all' ? 'active' : ''}" data-gh-cat="all" type="button">全部 ${total}</button>` +
      cats.filter((c) => c.count > 0).map((c) => `<button class="gh-cat-chip ${state.githubCategory === c.key ? 'active' : ''}" data-gh-cat="${esc(c.key)}" type="button">${c.emoji} ${esc(c.name)} ${c.count}</button>`).join('');
  }
  const langsEl = $('#gh-langs');
  if (langsEl) {
    const langs = ov?.stats?.languages || [];
    const valid = new Set(['all', ...langs.map((l) => l.name)]);
    if (!valid.has(state.githubLanguage)) state.githubLanguage = 'all';
    langsEl.innerHTML = `<button class="gh-lang-chip ${state.githubLanguage === 'all' ? 'active' : ''}" data-gh-lang="all" type="button">全部语言</button>` +
      langs.map((l) => `<button class="gh-lang-chip ${state.githubLanguage === l.name ? 'active' : ''}" data-gh-lang="${esc(l.name)}" type="button">${esc(l.name)} ${l.count}</button>`).join('');
  }
  const clr = $('#gh-search-clear');
  if (clr) clr.style.display = state.githubQuery ? '' : 'none';
  renderGithubList();
}

function renderGithubList() {
  const box = $('#gh-list');
  if (!box) return;
  const countEl = $('#gh-count');
  const ov = state.githubOverview;
  if (!ov) {
    if (countEl) countEl.textContent = '';
    if (state.githubLoading) {
      box.innerHTML = Array.from({ length: 4 }).map(() => '<div class="gh-skel"><div class="sk-line w60"></div><div class="sk-line w85"></div><div class="sk-line w40"></div></div>').join('');
      return;
    }
    if (state.githubError) {
      box.innerHTML = `<div class="gh-state"><div class="em">📡</div><h3>开源雷达没连上</h3><p>${esc(state.githubError)}</p><button class="btn sm" id="gh-retry" type="button">重新加载</button></div>`;
      return;
    }
    box.innerHTML = `<div class="gh-state"><div class="em">🐙</div><h3>还没有采集数据</h3><p>点一下立即采集，把 GitHub 上 star 飙升的项目搬进窝里。</p><button class="btn sm" id="gh-empty-refresh" type="button">立即采集</button></div>`;
    return;
  }
  const items = getGithubFilteredItems();
  if (countEl) countEl.textContent = `筛出 ${items.length} / ${(ov.items || []).length} 个`;
  if (!items.length) {
    const savedHint = state.githubLens === 'saved' && !(ov.items || []).length;
    box.innerHTML = `<div class="gh-state"><div class="em">🗂️</div><h3>${state.githubLens === 'saved' ? '还没有收藏' : '没筛到项目'}</h3>
      <p>${state.githubLens === 'saved' ? '看到感兴趣的项目点一下 ☆，收藏只存在这台设备，下次打开也还在。' : savedHint ? '等第一次采集完成就能看到了。' : '换个周期、领域、语言或关键词试试。'}</p>
      <button class="btn sm" id="gh-clear-filter" type="button">${state.githubLens === 'saved' ? '去今日飙升逛逛' : '清空筛选'}</button></div>`;
    return;
  }
  box.innerHTML = items.map((it, idx) => githubCardHtml(it, idx)).join('');
}

function bindGithubEvents(view) {
  const search = $('#gh-search', view);
  const clearBtn = $('#gh-search-clear', view);
  search?.addEventListener('input', () => {
    state.githubQuery = search.value || '';
    if (clearBtn) clearBtn.style.display = state.githubQuery ? '' : 'none';
    renderGithubList();
  });
  clearBtn?.addEventListener('click', () => {
    state.githubQuery = '';
    if (search) {
      search.value = '';
      search.focus();
    }
    clearBtn.style.display = 'none';
    renderGithubList();
  });
  $('#gh-date', view)?.addEventListener('change', (e) => loadGithubOverview(e.target.value));
  $('#gh-back-tools', view)?.addEventListener('click', () => switchTab('tools'));
  $('#gh-refresh', view)?.addEventListener('click', refreshGithubNow);
  $('#gh-random', view)?.addEventListener('click', openRandomGithub);
  view.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const fav = t.closest('[data-gh-fav]');
    if (fav) {
      e.stopPropagation();
      toggleGithubFav(fav.dataset.ghFav);
      return;
    }
    if (t.closest('#gh-empty-refresh') || t.closest('#gh-retry')) {
      if (state.githubOverview) loadGithubOverview(state.githubDate);
      else refreshGithubNow();
      return;
    }
    if (t.closest('#gh-clear-filter')) {
      if (state.githubLens === 'saved') {
        state.githubLens = 'daily';
      } else {
        state.githubCategory = 'all';
        state.githubLanguage = 'all';
        state.githubQuery = '';
        if (search) search.value = '';
        if (clearBtn) clearBtn.style.display = 'none';
      }
      renderGithubFilters();
      return;
    }
    const lens = t.closest('[data-gh-lens]');
    if (lens) {
      state.githubLens = lens.dataset.ghLens;
      renderGithubFilters();
      return;
    }
    const cat = t.closest('[data-gh-cat]');
    if (cat) {
      state.githubCategory = cat.dataset.ghCat;
      renderGithubFilters();
      return;
    }
    const lang = t.closest('[data-gh-lang]');
    if (lang) {
      state.githubLanguage = lang.dataset.ghLang;
      renderGithubFilters();
      return;
    }
    const card = t.closest('[data-gh-repo]');
    if (card) openGithubDetail(card.dataset.ghRepo);
  });
  view.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const card = e.target instanceof Element ? e.target.closest('[data-gh-repo]') : null;
    if (card) {
      e.preventDefault();
      openGithubDetail(card.dataset.ghRepo);
    }
  });
  view.addEventListener('error', (e) => {
    const img = e.target;
    if (img instanceof HTMLImageElement && img.classList.contains('gh-avatar')) githubAvatarFallback(img);
  }, true);
}

function githubAvatarFallback(img) {
  if (!(img instanceof HTMLImageElement) || !img.classList.contains('gh-avatar')) return;
  const span = document.createElement('span');
  span.className = img.classList.contains('lg') ? 'gh-avatar lg gh-av-fallback' : 'gh-avatar gh-av-fallback';
  span.textContent = String(img.dataset.ghInitial || '?').slice(0, 1).toUpperCase();
  img.replaceWith(span);
}

function renderGithubView() {
  const view = $('#view-github');
  if (!view) return;
  if (!view.dataset.ready) {
    view.innerHTML = githubShellHtml();
    view.dataset.ready = '1';
    bindGithubEvents(view);
    const search = $('#gh-search', view);
    if (search) search.value = state.githubQuery || '';
  }
  renderGithubHead();
  renderGithubFilters();
}

async function loadGithubOverview(date) {
  if (state.githubLoading) return;
  if (date !== undefined) state.githubDate = date || '';
  state.githubLoading = true;
  state.githubError = '';
  if (!state.githubOverview) renderGithubView();
  try {
    const qs = state.githubDate ? `?date=${encodeURIComponent(state.githubDate)}` : '';
    const d = await api(`/github/overview${qs}`);
    state.githubOverview = d;
    state.githubDate = d.date || '';
    state.githubLoading = false;
    renderGithubView();
  } catch (e) {
    state.githubLoading = false;
    state.githubError = e.message || 'GitHub 雷达加载失败';
    renderGithubView();
  }
}

async function refreshGithubNow() {
  if (state.githubRefreshing) return;
  state.githubRefreshing = true;
  renderGithubHead();
  try {
    const d = await api('/github/refresh', { method: 'POST' });
    if (d.overview) {
      state.githubOverview = d.overview;
      state.githubDate = d.overview.date || '';
      state.githubError = '';
    }
    if (d.skipped) {
      const mins = Math.max(1, Math.ceil((Number(d.retryAfterSec) || 0) / 60));
      toast(`刚采集过，约 ${mins} 分钟后再刷新`);
    } else {
      const total = d.overview?.stats?.total || 0;
      toast(d.warnings?.length ? `已采集 ${total} 个项目（部分榜单失败）` : `已采集 ${total} 个项目`);
    }
  } catch (e) {
    toast(e.message || '采集失败，稍后再试', true);
  }
  state.githubRefreshing = false;
  renderGithubView();
}

function openRandomGithub() {
  let items = getGithubFilteredItems();
  if (!items.length) items = state.githubOverview?.items || [];
  if (!items.length) {
    toast('还没采集到项目，先点立即采集');
    return;
  }
  const pick = items[Math.floor(Math.random() * items.length)];
  if (pick?.fullName) openGithubDetail(pick.fullName);
}

function saveGithubFavs() {
  try {
    localStorage.setItem('nest_github_favs', JSON.stringify(state.githubFavs || []));
  } catch {}
}

function toggleGithubFav(fullName) {
  const target = String(fullName || '');
  if (!target) return;
  const idx = (state.githubFavs || []).findIndex((x) => String(x).toLowerCase() === target.toLowerCase());
  let added = false;
  if (idx >= 0) state.githubFavs.splice(idx, 1);
  else {
    state.githubFavs.push(target);
    added = true;
  }
  saveGithubFavs();
  renderGithubFilters();
  const detailBtn = $('#ghd-fav');
  if (detailBtn) {
    const on = added;
    detailBtn.textContent = on ? '★ 已收藏' : '☆ 收藏';
    detailBtn.classList.toggle('on', on);
  }
  toast(added ? '已收藏，下次刷新还在' : '已取消收藏');
}

function copyText(text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  return new Promise((resolve, reject) => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      ok ? resolve() : reject(new Error('copy failed'));
    } catch (e) {
      reject(e);
    }
  });
}

function githubDetailHistoryHtml(history) {
  const list = Array.isArray(history) ? history : [];
  if (!list.length) return '';
  if (list.length === 1) {
    const h = list[0];
    return `<div class="ghd-history"><div class="ghd-history-head"><span>星标轨迹</span><small>已记录 1 天 · 明天继续累积</small></div>
      <div class="ghd-history-single">${esc(h.date)} · ⭐ ${fmtCount(h.stars)}${h.starsToday ? ` · 当日 +${fmtGain(h.starsToday)}` : ''}</div></div>`;
  }
  const nums = list.map((h) => Number(h.stars) || 0);
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = Math.max(1, max - min);
  const bars = list.map((h) => {
    const v = Number(h.stars) || 0;
    const pct = 18 + Math.round(((v - min) / span) * 82);
    return `<i class="ghd-bar" style="height:${pct}%" title="${esc(h.date)} · ${v} star"></i>`;
  }).join('');
  return `<div class="ghd-history"><div class="ghd-history-head"><span>星标轨迹</span><small>${list.length} 天 · ⭐ ${fmtCount(max)}</small></div>
    <div class="ghd-bars">${bars}</div>
    <div class="ghd-bar-labels"><span>${esc(String(list[0].date || '').slice(5))}</span><span>${esc(String(list[list.length - 1].date || '').slice(5))}</span></div></div>`;
}

function githubDetailBodyHtml(fullName, local, payload = {}) {
  const data = payload.data || null;
  const repo = { ...(local || {}), ...(data?.repo || {}) };
  const loading = Boolean(payload.loading);
  const error = payload.error || '';
  const cat = githubCatOf(repo.category);
  const fav = (state.githubFavs || []).some((x) => String(x).toLowerCase() === String(fullName).toLowerCase());
  const url = safeUrl(repo.url) || `https://github.com/${fullName}`;
  const avatar = safeUrl(repo.avatar);
  const initial = String(repo.owner || fullName.split('/')[0] || '?').slice(0, 1).toUpperCase();
  const avatarHtml = avatar
    ? `<img class="gh-avatar lg" src="${esc(avatar)}" alt="" loading="lazy" data-gh-initial="${esc(initial)}">`
    : `<span class="gh-avatar lg gh-av-fallback">${esc(initial)}</span>`;
  const tags = [
    `<span class="gh-cat">${cat.emoji} ${esc(cat.name)}</span>`,
    repo.language ? `<span class="gh-lang"><i style="background:${esc(repo.languageColor || '#83988c')}"></i>${esc(repo.language)}</span>` : '',
    repo.isNewProject || (repo.boards || []).includes('new') ? '<span class="gh-tag hot">新项目</span>' : '',
    Number(repo.daysOnList) > 1 ? `<span class="gh-tag">在榜 ${Number(repo.daysOnList)} 天</span>` : ''
  ].filter(Boolean).join('');
  let html = `<div class="ghd-top">
    ${avatarHtml}
    <div class="ghd-title-wrap">
      <div class="ghd-repo"><span>${esc(repo.owner || fullName.split('/')[0])} /</span> <strong>${esc(repo.name || fullName.split('/')[1] || '')}</strong></div>
      <p class="ghd-desc">${repo.description ? esc(repo.description) : '这个仓库还没写简介，看看下面的 README。'}</p>
      <div class="gh-tags" style="margin-top:7px">${tags}</div>
    </div>
  </div>
  <div class="ghd-actions">
    <a class="btn sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">在 GitHub 打开 ↗</a>
    <button class="btn ghost sm ${fav ? 'on' : ''}" id="ghd-fav" type="button">${fav ? '★ 已收藏' : '☆ 收藏'}</button>
    <button class="btn ghost sm" id="ghd-copy" data-url="${esc(url)}" type="button">复制地址</button>
  </div>`;
  if (loading) {
    return html + `<div class="ghd-loading"><span class="spinner"></span> 正在拉取仓库详情和 README…</div>
      <div class="ghd-loading"><span class="sk-line" style="width:70%"></span></div>`;
  }
  if (error && !data) {
    return html + `<div class="ghd-note err">${esc(error)}</div>
      <div class="ghd-actions"><button class="btn sm" id="ghd-retry" type="button">重试</button></div>`;
  }
  if (data) {
    const stars = Number(repo.stars) || 0;
    const forks = Number(repo.forks) || 0;
    const openIssues = Number(repo.openIssues) || 0;
    const week = Number(repo.starsWeek) || 0;
    const month = Number(repo.starsMonth) || 0;
    const periodVal = week && month ? `+${fmtGain(week)} / +${fmtGain(month)}` : week ? `+${fmtGain(week)}` : month ? `+${fmtGain(month)}` : '—';
    const periodLabel = week && month ? '本周 / 本月' : week ? '本周涨星' : month ? '本月涨星' : '本周 / 本月';
    const facts = [
      repo.license ? `<span>📄 ${esc(repo.license)}</span>` : '',
      safeUrl(repo.homepage) ? `<a href="${esc(safeUrl(repo.homepage))}" target="_blank" rel="noopener noreferrer">🔗 项目官网 ↗</a>` : '',
      repo.createdAt ? `<span>创建于 ${esc(String(repo.createdAt).slice(0, 10))}</span>` : '',
      openIssues ? `<span>Issues ${fmtCount(openIssues)}</span>` : '',
      repo.archived ? '<span>已归档</span>' : ''
    ].filter(Boolean).join('');
    const topics = (repo.topics || []).length
      ? `<div class="ghd-topics">${repo.topics.slice(0, 12).map((tp) => `<span class="ghd-topic">#${esc(tp)}</span>`).join('')}</div>`
      : '';
    const historyHtml = githubDetailHistoryHtml(data.history || []);
    let readme = '';
    if (data.readmeHtml) {
      readme = `<div class="ghd-readme-wrap">
        <div class="ghd-readme-head"><strong>README 预览</strong><span>${data.readmeTruncated ? '前 12000 字' : '仓库原文'}</span></div>
        <div class="ghd-readme">${data.readmeHtml}</div>
      </div>`;
    } else if (data.readmeError) {
      readme = `<div class="ghd-note err">README 暂时拉不到：${esc(data.readmeError)}</div>`;
    } else {
      readme = '<div class="ghd-note">这个仓库没有 README，或者 README 是空的。</div>';
    }
    return html + `<div class="ghd-stats">
      <div><span>总 Star</span><strong title="${stars}">${fmtCount(stars)}</strong></div>
      <div><span>Forks</span><strong title="${forks}">${fmtCount(forks)}</strong></div>
      <div><span>今日涨星</span><strong>+${fmtGain(repo.starsToday || 0)}</strong></div>
      <div><span>${periodLabel}</span><strong>${periodVal}</strong></div>
    </div>
    ${facts ? `<div class="ghd-facts">${facts}</div>` : ''}
    ${historyHtml}${topics}${readme}`;
  }
  return html;
}

function openGithubDetail(fullName) {
  const local = (state.githubOverview?.items || []).find((it) => String(it.fullName).toLowerCase() === String(fullName).toLowerCase()) || null;
  const token = ++state.githubDetailToken;
  openModal(`${modalHead('GitHub 项目')}<div class="modal-body gh-detail-body" id="gh-detail-body">${githubDetailBodyHtml(fullName, local, { loading: true })}</div>`, { cls: 'gh-modal' });
  const body = $('#gh-detail-body');
  body?.addEventListener('error', (e) => {
    const img = e.target;
    if (img instanceof HTMLImageElement && img.classList.contains('gh-avatar')) githubAvatarFallback(img);
  }, true);
  body?.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    if (t.closest('#ghd-fav')) {
      toggleGithubFav(fullName);
      return;
    }
    if (t.closest('#ghd-copy')) {
      const btn = t.closest('#ghd-copy');
      copyText(btn?.dataset.url || `https://github.com/${fullName}`)
        .then(() => toast('仓库地址已复制'))
        .catch(() => toast('复制失败，手动选中地址吧', true));
      return;
    }
    if (t.closest('#ghd-retry')) openGithubDetail(fullName);
  });
  api(`/github/detail?repo=${encodeURIComponent(fullName)}`).then((data) => {
    if (token !== state.githubDetailToken) return;
    const bodyNow = $('#gh-detail-body');
    if (!bodyNow) return;
    bodyNow.innerHTML = githubDetailBodyHtml(fullName, local, { data });
    const modal = bodyNow.closest('.modal');
    if (modal) modal.scrollTop = 0;
  }).catch((e) => {
    if (token !== state.githubDetailToken) return;
    const bodyNow = $('#gh-detail-body');
    if (!bodyNow) return;
    bodyNow.innerHTML = githubDetailBodyHtml(fullName, local, { error: e.message || '详情加载失败' });
  });
}

/* ================= Tab 切换 & 事件绑定 ================= */
function switchTab(tab) {
  if (!['chats', 'video', 'tools', 'github', 'media', 'digest', 'me'].includes(tab)) tab = 'chats';
  const prevTab = state.tab;
  if (tab === 'media' && prevTab !== 'media') state.mediaReturnTab = prevTab || 'me';
  state.tab = tab;
  const navTab = tab === 'github' ? 'tools' : tab;
  $$('.nav-btn[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === navTab));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${tab}`));
  if (tab !== 'chats') document.body.classList.remove('chat-open');
  if (tab === 'video') {
    renderVideoView();
    if (!state.biliAccountLoaded) loadBiliAccount().catch(() => {});
  }
  if (tab === 'tools') renderToolsView();
  if (tab === 'github') {
    renderGithubView();
    if (!state.githubOverview && !state.githubLoading) loadGithubOverview(state.githubDate || '');
  }
  if (tab === 'media') renderMediaView();
  if (tab === 'digest') {
    renderDigest();
    loadDigest(false).catch(() => {});
    renderRadarState();
  }
  if (tab === 'me') {
    renderMe();
    loadMeData();
    startMatrixPoll();
  } else {
    stopMatrixPoll();
  }
}

function openGroupChat() {
  const enter = () => {
    const g = state.rooms.find((r) => r.type === 'group');
    if (!g) {
      toast('还没进群，先用邀请码进窝', true);
      return;
    }
    switchTab('chats');
    openRoom(g.id).catch(() => toast('群聊打开失败，稍后再试', true));
  };
  if (state.rooms.some((r) => r.type === 'group')) enter();
  else loadRooms().then(enter).catch(() => toast('群聊加载失败，稍后再试', true));
}

function bindGlobal() {
  document.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    const a = target ? target.closest('a[href]') : null;
    if (!a) return;
    const href = a.getAttribute('href') || '';
    if (!/^https?:\/\//i.test(href)) return;
    e.preventDefault();
    e.stopPropagation();
    openInAppUrl(href);
  }, true);
  $$('.nav-btn[data-tab]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
  $('#btn-home-feedback')?.addEventListener('click', openFeedbackModal);
  $('#btn-plus')?.addEventListener('click', () => {
    openSheet('分享点什么', [
      { icon: '🎬', title: '分享 B 站视频', sub: '贴链接 / BV 号，或者直接搜', onClick: openShareVideoSheet },
      { icon: '📰', title: '分享今日进展', sub: '从今天的论文 / 公众号 / 科技里挑一条', onClick: openShareDigestSheet }
    ]);
  });
  document.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    if (target.closest('[data-upd-cancel]')) {
      e.preventDefault();
      cancelUpdateDownload();
      return;
    }
    if (target.closest('[data-upd-retry]')) {
      e.preventDefault();
      startUpdateInstall(state.updateInfo?.latest);
      setTimeout(() => refreshUpdateDownloadStatus(), 160);
      return;
    }
    if (target.closest('[data-upd-permission]')) {
      e.preventDefault();
      openUpdateInstallPermission();
      return;
    }
    if (target.closest('[data-upd-dismiss]')) {
      e.preventDefault();
      dismissFailedUpdate();
    }
  });
  $('#btn-send')?.addEventListener('click', sendText);
  $('#btn-sticker')?.addEventListener('click', () => setStickerPanel(!state.stickerPanelOpen));
  $('#sticker-close')?.addEventListener('click', () => setStickerPanel(false));
  $('#sticker-import-btn')?.addEventListener('click', () => $('#sticker-file')?.click());
  $('#sticker-file')?.addEventListener('change', async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (files.length) await importStickerFiles(files);
  });
  const input = $('#msg-input');
  input?.addEventListener('input', () => {
    autoGrow(input);
    updateSendBtn();
    sendTyping();
  });
  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendText();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (handleFridayBack()) return;
      if (closeMediaOverlay()) return;
      closeModal();
      closeSheet();
    }
  });
}

async function openShareDigestSheet() {
  let items = digestAllItems();
  if (!items.length) {
    try {
      const d = await api('/digest');
      state.digest = d.digest;
      items = digestAllItems();
    } catch {}
  }
  if (!items.length) {
    openSheet('分享今日进展', [
      { icon: '🕳️', title: '今天的速递还是空的', sub: '去「进展」页点一下刷新速递', onClick: () => { closeSheet(); switchTab('digest'); } }
    ]);
    return;
  }
  openSheet(
    '挑一条分享到当前聊天',
    items.slice(0, 24).map((it) => ({
      icon: it.kind === 'paper' ? '📄' : it.kind === 'wechat' ? '💬' : '⚡',
      title: esc(it.titleZh || it.title),
      sub: `${it.sourceName} · ${fmtRel(it.publishedAt)}`,
      onClick: async () => {
        try {
          const d = await api(`/rooms/${state.activeRoomId}/share-item`, { method: 'POST', body: { itemId: it.id } });
          upsertMessage(d.message, true);
          toast('已发到聊天里 📰');
        } catch (e) { toast(e.message, true); }
      }
    }))
  );
}

/* ================= 系统返回 ================= */
window.__nestHandleBack = function () {
  try {
    if (handleFridayBack()) return true;
    if (closeMediaOverlay()) return true;
    const modalRoot = $('#modal-root');
    if (modalRoot && modalRoot.innerHTML.trim()) { closeModal(); return true; }
    const sheetRoot = $('#sheet-root');
    if (sheetRoot && sheetRoot.innerHTML.trim()) { closeSheet(); return true; }
    if (document.body.classList.contains('chat-open')) {
      document.body.classList.remove('chat-open');
      return true;
    }
    if (state.tab === 'media' && state.mediaMode === 'search') {
      selectMediaChannel(state.mediaChannelId || state.mediaChannels[0]?.id);
      return true;
    }
    if (state.tab === 'media') {
      switchTab(state.mediaReturnTab || 'me');
      return true;
    }
    if (state.tab === 'video' && state.videoMode === 'search') {
      state.videoMode = 'shared';
      renderVideoView();
      return true;
    }
    if (state.tab && state.tab !== 'chats') {
      switchTab('chats');
      return true;
    }
    return false;
  } catch (e) {
    return false;
  }
};

window.__nestOpenNotify = function (kind) {
  try {
    if (kind === 'friday') {
      switchTab('chats');
      loadFridayCard(true).catch(() => {});
      return;
    }
    if (kind === 'update') {
      switchTab('me');
      refreshUpdateStatus({ manual: false }).then(() => {
        const latest = state.updateInfo?.latest;
        if (latest && Number(latest.versionCode) > currentVersionCode()) {
          sessionStorage.setItem(`nest_update_prompted_${latest.versionCode}`, '1');
          showUpdateModal(latest);
        }
      }).catch(() => {});
      return;
    }
    const openGroup = () => {
      const g = state.rooms.find((r) => r.type === 'group');
      if (g) openRoom(g.id).catch(() => {});
    };
    switchTab('chats');
    if (state.rooms.find((r) => r.type === 'group')) openGroup();
    else loadRooms().then(openGroup).catch(() => {});
  } catch (e) {}
};

/* ================= 初始化 ================= */
document.addEventListener('DOMContentLoaded', () => {
  $('#brand-logo').innerHTML = logoSvg();
  bindGlobal();
  bindHomePull();
  boot();
});