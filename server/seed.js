import { db, getGroupRoom, addRoomMember, insertMessage, hydrateMessage, createUser, getUserById } from './db.js';
import { nowISO, hashPassword, randomId } from './util.js';
import * as bili from './bilibili.js';
import { refreshFeeds, findRadarBin } from './feeds.js';
import { buildDigest } from './digest.js';

const SEED_USERS = [
  { username: 'gby', nickname: 'gby', avatar: '🐭', color: '#c8f560', role: 'admin', fields: ['battery', 'ai', 'digital', 'materials'], keywords: '锌碘电池, 高熵电解液, 小主机' },
  { username: 'pxj', nickname: 'pxj', avatar: '🦊', color: '#ffb454', role: 'member', fields: ['ai', 'programming', 'digital'], keywords: 'Claude Code, Rust, NAS' },
  { username: 'mxc', nickname: 'mxc', avatar: '🐸', color: '#7ad7ff', role: 'member', fields: ['materials', 'catalysis', 'battery'], keywords: 'COF, 电催化' }
];

// 种子视频（真实 BV 号）；网络解析失败时用兜底标题
const SEED_VIDEOS = [
  { bvid: 'BV1rXkfzFE9K', fallbackTitle: '用一台电脑开网吧！32人一机大挑战！', fallbackAuthor: '极客湾Geekerwan', fallbackDuration: 2091 },
  { bvid: 'BV1S1CqzEEoR', fallbackTitle: '一节电池里，电到底是从哪里来的？｜电化学01', fallbackAuthor: '快车奥斯卡', fallbackDuration: 439 },
  { bvid: 'BV1BG4y137mG', fallbackTitle: '【装机教程】全网最好的装机教程，没有之一', fallbackAuthor: '硬件茶谈', fallbackDuration: 4605 },
  { bvid: 'BV12Sc5zuESd', fallbackTitle: '耗时一年，数码博主的终极新家是什么样？', fallbackAuthor: '硬件茶谈', fallbackDuration: 1838 }
];

// 手机端首次启动可能没网：种子视频解析限时并发预取，超时就用兜底标题，不拖慢开窝
function withTimeout(p, ms) {
  let timer;
  const t = new Promise((_, rej) => {
    timer = setTimeout(() => rej(new Error('seed fetch timeout')), ms);
    timer.unref?.();
  });
  return Promise.race([p, t]).finally(() => clearTimeout(timer));
}

async function seedVideoMessage(roomId, userId, bvid, fallback, note, fetched) {
  let video = fetched;
  if (!video) {
    video = {
      bvid,
      aid: 0,
      cid: 0,
      title: fallback.fallbackTitle,
      cover: '',
      author: fallback.fallbackAuthor,
      author_mid: 0,
      author_face: '',
      duration: fallback.fallbackDuration,
      description: '',
      tname: '科技',
      stat: {},
      pubdate: 0
    };
  }
  bili.saveVideo(video, userId);
  const row = insertMessage({ roomId, userId, type: 'video', content: { bvid, note: note || '' } });
  return hydrateMessage(row);
}

export async function seedIfEmpty() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (count > 0) return false;

  console.log('[seed] 空库，开始种窝…');
  const groupInfo = db
    .prepare("INSERT INTO rooms (type, name, created_by, created_at) VALUES ('group', ?, NULL, ?)")
    .run('鼠窝大本营', nowISO());
  const groupId = Number(groupInfo.lastInsertRowid);

  const users = {};
  for (const u of SEED_USERS) {
    const row = createUser({
      username: u.username,
      nickname: u.nickname,
      avatar: u.avatar,
      color: u.color,
      passwordHash: hashPassword(randomId(24)),
      role: u.role,
      fields: u.fields
    });
    db.prepare('UPDATE users SET keywords = ? WHERE id = ?').run(u.keywords || '', row.id);
    addRoomMember(groupId, row.id);
    users[u.username] = getUserById(row.id);
  }

  const say = (username, text) =>
    hydrateMessage(insertMessage({ roomId: groupId, userId: users[username].id, type: 'text', content: { text } }));

  const preloaded = await Promise.all(
    SEED_VIDEOS.map((v) => withTimeout(bili.fetchVideoInfo(v.bvid), 4500).catch(() => null))
  );
  say('gby', '窝开张了🐭 以后 B 站链接直接甩进来，卡片点开就能放，不用再跳来跳去。');
  await new Promise((r) => setTimeout(r, 40));
  const m1 = await seedVideoMessage(groupId, users['pxj'].id, 'BV1rXkfzFE9K', SEED_VIDEOS[0], '这台机子开网吧太离谱了，32 个人一机，先码住周末看', preloaded[0]);
  await new Promise((r) => setTimeout(r, 40));
  const m2 = await seedVideoMessage(groupId, users['mxc'].id, 'BV1S1CqzEEoR', SEED_VIDEOS[1], '顺手分享个电化学入门，讲电池那期挺清楚', preloaded[1]);
  await new Promise((r) => setTimeout(r, 40));
  const m3 = await seedVideoMessage(groupId, users['gby'].id, 'BV1BG4y137mG', SEED_VIDEOS[2], '装机教程天花板，谁要装机器直接甩这个', preloaded[2]);
  await new Promise((r) => setTimeout(r, 40));
  say('mxc', '蹲一个今日进展，我选了材料和电催化，明早看看能捞到啥。');
  await new Promise((r) => setTimeout(r, 40));
  say('gby', '每日 8:00 自动推到「进展」页，没到点也可以自己点刷新。');
  await new Promise((r) => setTimeout(r, 40));
  const m4 = await seedVideoMessage(groupId, users['pxj'].id, 'BV12Sc5zuESd', SEED_VIDEOS[3], '数码博主的终极新家，布线和灯光看得我手痒', preloaded[3]);

  console.log('[seed] 用户、群聊、种子视频已就位:', [m1, m2, m3, m4].map((m) => m.content.bvid).join(', '));
  return true;
}

export async function warmupFeeds() {
  const users = db.prepare('SELECT * FROM users').all();
  const info = db.prepare("SELECT v FROM meta WHERE k = 'last_fetch'").get();
  if (!info && findRadarBin()) {
    console.log('[warmup] 首次抓取进展数据（Rust 雷达启动，约 30-40 秒）…');
    try {
      const summary = await refreshFeeds();
      console.log(`[warmup] 抓取完成: ${summary.inserted} 条新内容 / ${summary.fetched} 条解析 / ${summary.ms}ms`);
    } catch (e) {
      console.warn('[warmup] 首次抓取失败（不影响聊天和视频）:', e.message);
    }
  }
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  for (const u of users) {
    try {
      const row = db.prepare('SELECT * FROM digests WHERE user_id = ? AND date = ?').get(u.id, date);
      let needBuild = !row;
      if (row) {
        const ids = JSON.parse(row.items || '{}');
        const n = (ids.paper?.length || 0) + (ids.wechat?.length || 0) + (ids.tech?.length || 0);
        if (n === 0) needBuild = true;
      }
      if (needBuild) buildDigest(u.id, date);
    } catch (e) {
      console.warn('[warmup] buildDigest:', e.message);
    }
  }
}

// 允许直接 `node server/seed.js`
if (import.meta.url === `file://${process.argv[1]}`) {
  const created = await seedIfEmpty();
  if (!created) console.log('[seed] 库里已经有用户了，跳过。');
  await warmupFeeds();
  console.log('[seed] 完成。固定邀请码：gby（管理员）/ pxj / mxc');
  process.exit(0);
}