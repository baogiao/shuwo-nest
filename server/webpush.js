import { db, getMeta, setMeta } from './db.js';
import { previewChatMessage } from './mipush.js';

export const WEBPUSH_PROVIDERS = ['feishu', 'wecom', 'dingtalk', 'wxpusher', 'pushplus', 'custom'];
export const WEBPUSH_PROVIDER_NAMES = {
  feishu: '飞书群机器人',
  wecom: '企业微信群机器人',
  dingtalk: '钉钉群机器人',
  wxpusher: 'WxPusher',
  pushplus: 'PushPlus（微信通知）',
  custom: '通用 Webhook'
};

const DEFAULT_WXPUSHER_API = 'https://wxpusher.zjiecode.com/api/send/message';
const DEFAULT_PUSHPLUS_API = 'https://www.pushplus.plus/send';
const CONFIG_KEYS = [
  'webpush.enabled',
  'webpush.provider',
  'webpush.url',
  'webpush.app_token',
  'webpush.topic_ids',
  'webpush.pushplus_token',
  'webpush.pushplus_topic',
  'webpush.when'
];
const META_KEYS = [...CONFIG_KEYS, 'webpush.updated_at', 'webpush.updated_by', 'webpush.source'];

function clean(value, max = 200) {
  return String(value ?? '').trim().slice(0, max);
}

function normalizeProvider(value) {
  const p = clean(value, 20).toLowerCase();
  return WEBPUSH_PROVIDERS.includes(p) ? p : 'feishu';
}

export function parseTopicIds(raw) {
  let list = [];
  if (Array.isArray(raw)) list = raw;
  else if (raw !== undefined && raw !== null && String(raw).trim()) {
    list = String(raw).split(/[,，;；\s]+/);
  }
  const ids = [];
  for (const item of list) {
    const n = Math.floor(Number(String(item).trim()));
    if (Number.isFinite(n) && n > 0 && !ids.includes(n)) ids.push(n);
  }
  return ids.slice(0, 20);
}

export function readWebPushConfig() {
  let topicIds = [];
  try {
    topicIds = parseTopicIds(JSON.parse(getMeta('webpush.topic_ids', '[]')));
  } catch {
    topicIds = parseTopicIds(getMeta('webpush.topic_ids', ''));
  }
  return {
    enabled: getMeta('webpush.enabled', '0') === '1',
    provider: normalizeProvider(getMeta('webpush.provider', 'feishu')),
    url: clean(getMeta('webpush.url', ''), 500),
    appToken: clean(getMeta('webpush.app_token', ''), 200),
    topicIds,
    pushplusToken: clean(getMeta('webpush.pushplus_token', ''), 200),
    pushplusTopic: clean(getMeta('webpush.pushplus_topic', ''), 80),
    when: getMeta('webpush.when', 'fallback') === 'always' ? 'always' : 'fallback',
    updatedAt: Math.max(0, Number(getMeta('webpush.updated_at', '0')) || 0),
    updatedBy: clean(getMeta('webpush.updated_by', ''), 40),
    source: clean(getMeta('webpush.source', ''), 20)
  };
}

export function isWebPushConfigured(cfg = readWebPushConfig()) {
  if (!cfg?.enabled) return false;
  if (!WEBPUSH_PROVIDERS.includes(cfg.provider)) return false;
  if (cfg.provider === 'wxpusher') return !!(cfg.appToken && Array.isArray(cfg.topicIds) && cfg.topicIds.length);
  if (cfg.provider === 'pushplus') return !!(cfg.pushplusToken && cfg.pushplusTopic);
  return /^https?:\/\//i.test(String(cfg.url || ''));
}

export function webPushStatus() {
  const cfg = readWebPushConfig();
  const configured = isWebPushConfigured(cfg);
  return {
    configured,
    enabled: cfg.enabled,
    provider: cfg.provider,
    providerName: WEBPUSH_PROVIDER_NAMES[cfg.provider] || cfg.provider,
    url: cfg.provider === 'wxpusher' || cfg.provider === 'pushplus' ? '' : cfg.url,
    hasToken: !!cfg.appToken,
    topicIds: cfg.topicIds,
    hasPushPlusToken: !!cfg.pushplusToken,
    pushplusTopic: cfg.pushplusTopic,
    when: cfg.when,
    updatedAt: cfg.updatedAt,
    updatedBy: cfg.updatedBy,
    source: cfg.source,
    providers: WEBPUSH_PROVIDERS.map((id) => ({ id, name: WEBPUSH_PROVIDER_NAMES[id] }))
  };
}

function validateHttpUrl(raw) {
  const url = clean(raw, 500);
  if (!url) throw new Error('请填写群机器人 Webhook 地址');
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error('Webhook 地址格式不对，需要以 http:// 或 https:// 开头'); }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('Webhook 地址只支持 http / https');
  return url;
}

export function saveWebPushConfig(input = {}, user = null) {
  const prev = readWebPushConfig();
  const provider = normalizeProvider(input.provider || prev.provider);
  const enabled = input.enabled === undefined ? true : !!input.enabled;
  let url = '';
  let appToken = '';
  let topicIds = [];
  let pushplusToken = '';
  let pushplusTopic = '';

  if (provider === 'wxpusher') {
    appToken = clean(input.appToken, 200) || (prev.provider === 'wxpusher' ? prev.appToken : '');
    topicIds = parseTopicIds(input.topicIds);
    if (!topicIds.length && prev.provider === 'wxpusher' && input.topicIds === undefined) topicIds = prev.topicIds;
    if (!appToken) throw new Error('请填写 WxPusher 应用的 appToken（以 AT_ 开头）');
    if (!/^AT_[A-Za-z0-9_-]+$/.test(appToken)) throw new Error('WxPusher appToken 格式不对，应该以 AT_ 开头');
    if (!topicIds.length) throw new Error('请填写至少一个 WxPusher 主题 ID（topicId，纯数字）');
  } else if (provider === 'pushplus') {
    pushplusToken = clean(input.pushplusToken, 200) || (prev.provider === 'pushplus' ? prev.pushplusToken : '');
    pushplusTopic = clean(input.pushplusTopic, 80) || (prev.provider === 'pushplus' ? prev.pushplusTopic : '');
    if (!pushplusToken) throw new Error('请填写 PushPlus 的 token（pushplus.plus 后台复制）');
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(pushplusToken)) throw new Error('PushPlus token 格式不对，检查是否复制完整');
    if (!pushplusTopic) throw new Error('请填写 PushPlus 群组编码（topic，一对多消息里的群组编码）');
  } else {
    const rawUrl = input.url !== undefined && input.url !== null && String(input.url).trim()
      ? input.url
      : (prev.provider === provider ? prev.url : '');
    url = validateHttpUrl(rawUrl);
    const isLocalTest = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/i.test(url);
    if (!isLocalTest && provider === 'feishu' && !/open\.feishu\.cn|open\.larksuite\.com/i.test(url)) {
      throw new Error('这不像飞书群机器人地址，飞书 Webhook 一般以 https://open.feishu.cn/open-apis/bot/v2/hook/ 开头');
    }
    if (!isLocalTest && provider === 'wecom' && !/qyapi\.weixin\.qq\.com/i.test(url)) {
      throw new Error('这不像企业微信群机器人地址，一般以 https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key= 开头');
    }
    if (!isLocalTest && provider === 'dingtalk' && !/oapi\.dingtalk\.com/i.test(url)) {
      throw new Error('这不像钉钉群机器人地址，一般以 https://oapi.dingtalk.com/robot/send?access_token= 开头');
    }
  }

  const when = input.when === 'always' ? 'always' : 'fallback';
  const updatedAt = input.updatedAt
    ? Math.max(Number(input.updatedAt) || 0, 0)
    : Math.max(Date.now(), prev.updatedAt + 1);
  const updatedBy = clean(input.updatedBy || user?.username || '', 40);
  const source = clean(input.source || 'local', 20);

  setMeta('webpush.enabled', enabled ? '1' : '0');
  setMeta('webpush.provider', provider);
  setMeta('webpush.url', url);
  setMeta('webpush.app_token', appToken);
  setMeta('webpush.topic_ids', JSON.stringify(topicIds));
  setMeta('webpush.pushplus_token', pushplusToken);
  setMeta('webpush.pushplus_topic', pushplusTopic);
  setMeta('webpush.when', when);
  setMeta('webpush.updated_at', String(updatedAt));
  setMeta('webpush.updated_by', updatedBy);
  setMeta('webpush.source', source);
  return webPushStatus();
}

export function clearWebPushConfig(meta = null) {
  for (const key of CONFIG_KEYS) {
    try { db.prepare('DELETE FROM meta WHERE k = ?').run(key); } catch {}
  }
  if (meta?.updatedAt) {
    setMeta('webpush.updated_at', String(Math.floor(Number(meta.updatedAt)) || Date.now()));
    setMeta('webpush.updated_by', clean(meta.updatedBy || '', 40));
    setMeta('webpush.source', clean(meta.source || 'local', 20));
  }
  return webPushStatus();
}

export function clearAllWebPushMeta() {
  for (const key of META_KEYS) {
    try { db.prepare('DELETE FROM meta WHERE k = ?').run(key); } catch {}
  }
  return webPushStatus();
}

export function buildWebPushPayload(config, { title = '', text = '', summary = '' } = {}) {
  const t = clean(title, 80) || '鼠窝 Nest';
  const body = String(text || '').trim().slice(0, 1800);
  const fullText = body ? `${t}\n${body}` : t;
  switch (config.provider) {
    case 'feishu':
      return { msg_type: 'text', content: { text: fullText } };
    case 'wecom':
    case 'dingtalk':
      return { msgtype: 'text', text: { content: fullText } };
    case 'wxpusher':
      return {
        appToken: config.appToken,
        content: fullText,
        summary: clean(summary || `${t}：${body}`, 100),
        contentType: 1,
        topicIds: config.topicIds,
        verifyPayType: 0
      };
    case 'pushplus':
      return {
        token: config.pushplusToken,
        title: t,
        content: body || t,
        topic: config.pushplusTopic,
        template: 'txt'
      };
    case 'custom':
    default:
      return { title: t, text: body, content: fullText, provider: 'nest', source: 'nest' };
  }
}

function extractErrorText(data, rawText) {
  if (data && typeof data === 'object') {
    return data.msg || data.errmsg || data.description || data.error || data.message || JSON.stringify(data).slice(0, 180);
  }
  return String(rawText || '').slice(0, 180);
}

function checkResponseOk(provider, status, resOk, data, rawText) {
  if (!resOk) throw new Error(`推送服务返回 HTTP ${status}：${extractErrorText(data, rawText)}`);
  if (provider === 'custom') return;
  if (!data || typeof data !== 'object') throw new Error('推送服务返回的数据不是 JSON，请检查地址是否正确');
  if (provider === 'feishu') {
    const code = data.code ?? data.StatusCode;
    if (code !== undefined && Number(code) !== 0) {
      throw new Error(`飞书推送失败：${extractErrorText(data, rawText)}${code !== undefined ? ` (${code})` : ''}`);
    }
    return;
  }
  if (provider === 'wecom' || provider === 'dingtalk') {
    const code = data.errcode;
    if (code !== undefined && Number(code) !== 0) {
      throw new Error(`${WEBPUSH_PROVIDER_NAMES[provider]}推送失败：${extractErrorText(data, rawText)} (${code})`);
    }
    return;
  }
  if (provider === 'wxpusher') {
    if (Number(data.code) !== 1000) {
      throw new Error(`WxPusher 推送失败：${extractErrorText(data, rawText)}${data.code !== undefined ? ` (${data.code})` : ''}`);
    }
    if (Array.isArray(data.data) && data.data.length) {
      const okItems = data.data.filter((x) => Number(x?.code) === 1000);
      if (!okItems.length) {
        const first = data.data[0] || {};
        throw new Error(`WxPusher 没有受理任何主题：${first.status || first.msg || extractErrorText(first, rawText)}`);
      }
    }
    return;
  }
  if (provider === 'pushplus') {
    if (Number(data.code) !== 200) {
      const msg = extractErrorText(data, rawText);
      const hint = Number(data.code) === 905 ? '（PushPlus 要求先完成实名认证）' : '';
      throw new Error(`PushPlus 推送失败：${msg}${hint}${data.code !== undefined ? ` (${data.code})` : ''}`);
    }
    return;
  }
}

function webPushEndpoint(config) {
  if (config.provider === 'wxpusher') {
    return clean(process.env.NEST_WXPUSHER_API_URL, 500) || DEFAULT_WXPUSHER_API;
  }
  if (config.provider === 'pushplus') {
    return clean(process.env.NEST_PUSHPLUS_API_URL, 500) || DEFAULT_PUSHPLUS_API;
  }
  return config.url;
}

export async function sendWebPush(config = readWebPushConfig(), message = {}) {
  if (!isWebPushConfigured(config)) throw new Error('还没配置外部离线推送');
  const endpoint = webPushEndpoint(config);
  const payload = buildWebPushPayload(config, message);
  let res;
  let rawText = '';
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'shuwo-nest-webpush/1.0' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000)
    });
    rawText = await res.text();
  } catch (e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw new Error('推送服务超时，检查网络后再试');
    throw new Error(`连不上推送服务：${e?.message || e}`);
  }
  let data = null;
  try { data = rawText ? JSON.parse(rawText) : null; } catch {}
  checkResponseOk(config.provider, res.status, res.ok, data, rawText);
  return { ok: true, provider: config.provider, providerName: WEBPUSH_PROVIDER_NAMES[config.provider] || config.provider };
}

export async function testWebPush(user) {
  const cfg = readWebPushConfig();
  if (!isWebPushConfigured(cfg)) throw new Error('先保存外部离线推送配置，再发测试通知');
  const name = user?.nickname || user?.username || '鼠窝成员';
  await sendWebPush(cfg, {
    title: '鼠窝 Nest 推送测试',
    text: `${name}：看到这条消息，说明群聊离线通知已经打通。`,
    summary: `${name}：鼠窝 Nest 推送测试`
  });
  return { ok: true, provider: cfg.provider, providerName: WEBPUSH_PROVIDER_NAMES[cfg.provider] };
}

export async function notifyChatMessage({ sender, message } = {}) {
  const cfg = readWebPushConfig();
  if (!isWebPushConfigured(cfg)) return { ok: false, skipped: true, reason: '还没配置外部离线推送' };
  const senderName = sender?.nickname || sender?.username || '哥们';
  const body = previewChatMessage(message);
  try {
    await sendWebPush(cfg, {
      title: '鼠窝 Nest · 新群消息',
      text: `${senderName}：${body}`,
      summary: `${senderName}: ${body}`
    });
    return { ok: true, provider: cfg.provider };
  } catch (e) {
    console.warn('[webpush] 通知群聊失败:', e?.message || e);
    return { ok: false, error: e?.message || String(e) };
  }
}

// 把窝主同步到 Matrix 房间的配置应用到本机；只接受比本机更新的版本
export function applyRemoteWebPushConfig(content = {}, updatedBy = '') {
  const action = content.action === 'clear' ? 'clear' : 'save';
  const ts = Math.max(0, Math.floor(Number(content.updatedAt) || 0));
  const cur = readWebPushConfig();
  if (!ts || ts <= (cur.updatedAt || 0)) return { changed: false };
  if (action === 'clear') {
    clearWebPushConfig({ updatedAt: ts, updatedBy: updatedBy || content.username || '', source: 'matrix' });
    return { changed: true, action: 'clear' };
  }
  const saved = saveWebPushConfig({
    ...content,
    enabled: true,
    source: 'matrix',
    updatedAt: ts,
    updatedBy: updatedBy || content.username || ''
  });
  return { changed: true, action: 'save', status: saved };
}