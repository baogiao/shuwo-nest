import { db, getMeta, setMeta } from './db.js';

const APP_PACKAGE = 'com.shuwo.nest';
const DEFAULT_API_URL = 'https://api.xmpush.xiaomi.com/v3/message/alias';
const DEFAULT_TEMPLATE_PARAM = '{"keywords1":"{sender}","keywords2":"{message}"}';

function clean(value, max = 200) {
  return String(value ?? '').trim().slice(0, max);
}

export function readPushConfig() {
  return {
    appId: clean(getMeta('mipush.app_id', '')),
    appKey: clean(getMeta('mipush.app_key', '')),
    appSecret: clean(getMeta('mipush.app_secret', '')),
    channelId: clean(getMeta('mipush.channel_id', '')),
    templateId: clean(getMeta('mipush.template_id', '')),
    templateParam: clean(getMeta('mipush.template_param', ''), 1000)
  };
}

export function isPushConfigured(cfg = readPushConfig()) {
  return !!(cfg.appId && cfg.appKey && cfg.appSecret);
}

export function pushStatus() {
  const cfg = readPushConfig();
  return {
    configured: isPushConfigured(cfg),
    appId: cfg.appId,
    appKey: cfg.appKey,
    channelId: cfg.channelId,
    templateId: cfg.templateId,
    templateParam: cfg.templateParam,
    hasSecret: !!cfg.appSecret,
    templateMode: !!(cfg.channelId && cfg.templateId),
    packageName: APP_PACKAGE
  };
}

function validateTemplateParam(raw) {
  const text = clean(raw, 1000);
  if (!text) return '';
  let parsed;
  try { parsed = JSON.parse(text); } catch {
    throw new Error('模板参数要填 JSON 对象，例如 {"keywords1":"{sender}","keywords2":"{message}"}');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('模板参数必须是 JSON 对象，例如 {"keywords1":"{sender}","keywords2":"{message}"}');
  }
  return JSON.stringify(parsed);
}

export function savePushConfig(input = {}) {
  const prev = readPushConfig();
  const appId = clean(input.appId, 120);
  const appKey = clean(input.appKey, 160);
  const appSecret = clean(input.appSecret, 200) || prev.appSecret;
  const channelId = clean(input.channelId, 80);
  const templateId = clean(input.templateId, 80);
  let templateParam = validateTemplateParam(input.templateParam);

  if (!appId || !appKey) throw new Error('请填写小米开放平台的 AppID 和 AppKey');
  if (!appSecret) throw new Error('请填写小米开放平台的 AppSecret');
  if ((channelId && !templateId) || (!channelId && templateId)) {
    throw new Error('Channel ID 和模板 ID 需要一起填写（小米私信通道要求两者配套）');
  }
  if (templateId && !templateParam) templateParam = DEFAULT_TEMPLATE_PARAM;

  setMeta('mipush.app_id', appId);
  setMeta('mipush.app_key', appKey);
  setMeta('mipush.app_secret', appSecret);
  setMeta('mipush.channel_id', channelId);
  setMeta('mipush.template_id', templateId);
  setMeta('mipush.template_param', templateParam);
  return pushStatus();
}

export function clearPushConfig() {
  for (const key of [
    'mipush.app_id',
    'mipush.app_key',
    'mipush.app_secret',
    'mipush.channel_id',
    'mipush.template_id',
    'mipush.template_param'
  ]) {
    try { db.prepare('DELETE FROM meta WHERE k = ?').run(key); } catch {}
  }
  return pushStatus();
}

export function previewChatMessage(message = {}) {
  const type = message.type || 'text';
  const content = message.content || {};
  if (type === 'text') return clean(content.text, 120) || '[消息]';
  if (type === 'sticker') return `[表情] ${clean(content.name, 40) || '表情包'}`;
  if (type === 'video') return `[视频] ${clean(content.title || content.bvid, 80) || 'B站视频'}`;
  if (type === 'item') return `[进展] ${clean(content.title, 80) || '进展分享'}`;
  if (type === 'friday_cancel') return clean(content.text, 100) || '取消了周五夜预约';
  return '[消息]';
}

export function fillTemplateParams(templateParam, context = {}) {
  let source = clean(templateParam, 1000);
  if (!source) source = DEFAULT_TEMPLATE_PARAM;
  let parsed;
  try { parsed = JSON.parse(source); } catch { parsed = JSON.parse(DEFAULT_TEMPLATE_PARAM); }
  const values = {
    sender: String(context.sender ?? ''),
    message: String(context.message ?? ''),
    title: String(context.title ?? ''),
    body: String(context.message ?? '')
  };
  const fill = (value) => String(value ?? '').replace(/\{(sender|message|title|body)\}/g, (_, k) => values[k] ?? '');
  const out = {};
  for (const [k, v] of Object.entries(parsed || {})) {
    if (v !== null && typeof v === 'object') out[k] = JSON.stringify(v);
    else out[k] = fill(v);
  }
  return JSON.stringify(out);
}

export function buildPushForm({
  aliases = [],
  title = '',
  description = '',
  payload = {},
  notifyId = Date.now(),
  notifyForeground = false,
  context = {},
  config = readPushConfig()
} = {}) {
  const list = aliases.map((a) => clean(a, 128)).filter(Boolean);
  if (!list.length) throw new Error('没有可推送的目标账号');
  const form = new URLSearchParams();
  form.set('alias', list.join(','));
  form.set('restricted_package_name', APP_PACKAGE);
  form.set('payload', JSON.stringify(payload || {}));
  form.set('notify_id', String(Math.abs(Math.floor(Number(notifyId) || Date.now())) % 2147483647));
  form.set('time_to_live', String(24 * 60 * 60 * 1000));
  form.set('extra.notify_effect', '1');
  form.set('extra.notify_foreground', notifyForeground ? '1' : '0');
  form.set('extra.nest_open', 'chats');

  if (config.channelId && config.templateId) {
    const param = fillTemplateParams(config.templateParam, {
      title,
      message: description,
      ...(context || {})
    });
    form.set('extra.channel_id', config.channelId);
    form.set('extra.template_id', config.templateId);
    form.set('extra.template_param', param);
  } else {
    form.set('title', clean(title || '鼠窝 Nest', 48));
    form.set('description', clean(description || '你有一条新消息', 120));
  }
  return form;
}

async function postXiaomi(form, config, timeoutMs = 8000) {
  const url = process.env.NEST_MIPUSH_API_URL || DEFAULT_API_URL;
  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort(); } catch {} }, timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `key=${config.appSecret}`,
        'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8'
      },
      body: form.toString(),
      signal: ctrl.signal
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch {}
    const ok = res.ok && data && (data.result === 'ok' || Number(data.code) === 0);
    if (!ok) {
      const reason = data?.description || data?.reason || data?.info || text.slice(0, 200) || `HTTP ${res.status}`;
      const code = data?.code != null ? ` (${data.code})` : '';
      throw new Error(`小米推送失败：${reason}${code}`);
    }
    return { ok: true, messageId: data?.data?.id || data?.data?.msg_id || '', response: data };
  } catch (e) {
    if (e?.name === 'AbortError') throw new Error('小米推送超时，检查手机网络后再试');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export async function sendPushToAliases(aliases, options = {}) {
  const config = readPushConfig();
  if (!isPushConfigured(config)) return { ok: false, skipped: true, reason: '还没配置小米推送' };
  const form = buildPushForm({ ...options, aliases, config });
  return postXiaomi(form, config);
}

export async function testPush(user) {
  if (!user?.username) throw new Error('当前账号没有别名，无法测试');
  const config = readPushConfig();
  if (!isPushConfigured(config)) throw new Error('先保存小米推送配置，再发测试通知');
  const result = await sendPushToAliases([user.username], {
    title: '鼠窝 Nest 推送测试',
    description: '看到这条通知，说明你的小米手机不开软件也能收到消息。',
    payload: { type: 'test', alias: user.username },
    notifyId: Date.now(),
    notifyForeground: true,
    context: { sender: '鼠窝 Nest', message: '推送测试成功' },
    config
  });
  return result;
}

export async function notifyChatMessage({ roomId, sender, message } = {}) {
  const config = readPushConfig();
  if (!isPushConfigured(config)) return { ok: false, skipped: true, reason: '还没配置小米推送' };
  try {
    const rows = db
      .prepare(
        `SELECT u.username FROM room_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.room_id = ? AND m.user_id <> ?`
      )
      .all(Number(roomId), Number(sender?.id || 0));
    const aliases = rows
      .map((r) => String(r.username || '').trim().toLowerCase())
      .filter(Boolean);
    if (!aliases.length) return { ok: false, skipped: true, reason: '没有其他接收人' };
    const senderName = sender?.nickname || sender?.username || '群友';
    const body = previewChatMessage(message);
    return await sendPushToAliases(aliases, {
      title: `${senderName} · 群聊`,
      description: body,
      payload: {
        type: 'chat',
        roomId: Number(roomId) || 0,
        messageId: message?.id || 0,
        sender: sender?.username || ''
      },
      notifyId: Number(message?.id || Date.now()) + 100000,
      notifyForeground: false,
      context: { sender: senderName, message: body },
      config
    });
  } catch (e) {
    console.warn('[mipush] notify chat:', e.message || e);
    return { ok: false, error: e.message || String(e) };
  }
}
