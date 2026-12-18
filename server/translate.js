import { db } from './db.js';

const CJK_RE = /[\u3400-\u9fff]/;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';

function decodeEntities(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}

export function needsTranslation(text) {
  const s = String(text || '').trim();
  return s.length >= 8 && !CJK_RE.test(s);
}

let bingAuth = null;
let bingAuthPromise = null;

async function fetchBingAuth() {
  if (bingAuth && Date.now() - bingAuth.ts < 30 * 60_000) return bingAuth;
  if (bingAuthPromise) return bingAuthPromise;
  bingAuthPromise = (async () => {
    const res = await fetch('https://www.bing.com/translator', {
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
      redirect: 'follow',
      signal: AbortSignal.timeout(9000)
    });
    if (!res.ok) throw new Error(`bing auth http ${res.status}`);
    const html = await res.text();
    const finalUrl = res.url || 'https://cn.bing.com/translator';
    let sub = 'cn';
    try {
      sub = new URL(finalUrl).hostname.split('.')[0] || 'cn';
    } catch {}
    const ig = html.match(/IG:"([^"]+)"/)?.[1];
    const iid = html.match(/data-iid="([^"]+)"/)?.[1];
    const arrRaw = html.match(/params_AbusePreventionHelper\s?=\s?(\[[^\]]+\])/)?.[1];
    let arr = null;
    try { arr = JSON.parse(arrRaw || ''); } catch {}
    const key = arr?.[0];
    const token = arr?.[1];
    if (!ig || !iid || !key || !token) throw new Error('bing auth parse failed');
    let cookie = '';
    try {
      if (typeof res.headers.getSetCookie === 'function') {
        cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
      }
    } catch {}
    if (!cookie) cookie = String(res.headers.get('set-cookie') || '').split(',').map((c) => c.split(';')[0]).join('; ');
    bingAuth = { sub, ig, iid, key, token, cookie, ts: Date.now() };
    return bingAuth;
  })();
  try {
    return await bingAuthPromise;
  } finally {
    bingAuthPromise = null;
  }
}

async function translateViaBing(text) {
  const q = text.slice(0, 900);
  let lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const auth = await fetchBingAuth();
      const body = new URLSearchParams({
        fromLang: 'en',
        to: 'zh-Hans',
        text: q,
        token: auth.token,
        key: String(auth.key)
      });
      const url = `https://${auth.sub}.bing.com/ttranslatev3?isVertical=1&&IG=${encodeURIComponent(auth.ig)}&IID=${encodeURIComponent(auth.iid)}`;
      const headers = {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      };
      if (auth.cookie) headers.Cookie = auth.cookie;
      const res = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(9000) });
      if (res.status === 401 || res.status === 403) {
        bingAuth = null;
        lastErr = `bing http ${res.status}`;
        continue;
      }
      if (!res.ok) throw new Error(`bing http ${res.status}`);
      const json = await res.json();
      if (json?.ShowCaptcha) throw new Error('bing captcha');
      const out = json?.[0]?.translations?.[0]?.text || json?.[0]?.translation || '';
      const clean = decodeEntities(out).replace(/\s+/g, ' ').trim();
      if (!clean || !CJK_RE.test(clean)) throw new Error('bing empty translation');
      return clean.slice(0, 300);
    } catch (e) {
      lastErr = e.message;
      if (attempt === 0) bingAuth = null;
    }
  }
  throw new Error(lastErr || 'translate failed');
}

export async function translateToZh(text) {
  const src = String(text || '').trim();
  if (!needsTranslation(src)) return '';
  return translateViaBing(src);
}

let translating = null;

export async function translateMissingTitles(limit = 18) {
  if (translating) return translating;
  translating = (async () => {
    const rows = db
      .prepare(
        `SELECT id, title FROM feed_items
         WHERE (title_zh IS NULL OR title_zh = '')
         ORDER BY published_at DESC, id DESC LIMIT 250`
      )
      .all()
      .filter((r) => needsTranslation(r.title))
      .slice(0, limit);
    if (!rows.length) return 0;
    const upd = db.prepare('UPDATE feed_items SET title_zh = ? WHERE id = ?');
    let done = 0;
    let cursor = 0;
    const worker = async () => {
      while (cursor < rows.length) {
        const row = rows[cursor++];
        try {
          const zh = await translateToZh(row.title);
          if (zh) {
            upd.run(zh, row.id);
            done++;
          }
        } catch {}
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    return done;
  })();
  try {
    return await translating;
  } finally {
    translating = null;
  }
}
