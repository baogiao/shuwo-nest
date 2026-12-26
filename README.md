# 鼠窝 Nest 🐭

> 哥几个的私人基地：群聊、表情包、B 站视频在线一起看、领域进展每日速递，支持 Web + Android APK + Matrix 多人同步 + 云端推送更新。

自托管的小圈子 App：后端 Node.js 22，抓取雷达用 Rust，数据落本地 SQLite，一条命令启动。Android 端把 Web 应用和 Node 运行时一起打进 APK，手机上不用装 Termux / VPN 也能离线跑，再用 Matrix 把群聊、周五夜打卡/预约/照片同步给窝里的哥们。

> ⚠️ **公开部署前先看 [SECURITY.md](SECURITY.md)**：默认邀请码写在前端仓库里只适合熟人自托管；如果要放到公网，请先改掉 `server/fixed-invites.js` 里的固定邀请码，并配置 HTTPS 和强密码 Matrix 账号。

---

## 能干什么

| 模块 | 说明 |
| --- | --- |
| 账号 | 固定邀请码进窝（默认 `gby` 管理员、`pxj` / `mxc` 普通成员，可在 `server/fixed-invites.js` 修改）；登录态本地保存 |
| 群聊 | 「鼠窝大本营」群聊；WebSocket 实时收发、本人消息也显示头像+昵称、每条消息带时间、跨天日期分隔、5 分钟时间分隔、发送后自动滚到最新、撤回；进入聊天不自动弹输入法 |
| 表情包 | 支持导入 QQ / 微信表情图片或 GIF（单张 ≤ 6MB，最多 300 个，自动按内容去重），一键发到群聊；Android 端通过 Matrix 媒体上传同步 |
| 鼠窝影院 | 丢 B 站链接 / BV 号解析标题封面并弹窗在线播放；视频墙、B 站搜索、扫码登录 B 站账号共享 1080P/4K 登录态；在「实用应用 → 片库」进入；片库源对齐暮色 1.0.6（versionCode 106）mdtv / yhub 同协议，默认走 mdtv 线路免 VPN 直连，`NEST_MEDIA_SOURCE=yhub` 可切回 yhub，主机从暮色配置动态读取 |
| 首页资讯 | 小黑盒热榜（封面、热度、评论数、话题），点条目 App 内弹窗看正文和热评，支持分享到群 |
| 站内浏览 | 群聊、资讯原文、小黑盒、GitHub、B 站等链接统一在软件内打开：小黑盒链接直达站内热榜详情（失败可切内置网页）；Android 用内置 WebView 浏览层（返回 / 标题 / 关闭），Web 版用站内弹窗，不再跳系统浏览器 |
| 实用应用 | 片库入口 + GitHub 开源雷达 + 离线科研小工具：参比电极换算（SHE / RHE / SCE / Ag/AgCl / Hg/HgO 等）、溶液配制称量（分子式解析自动取摩尔质量，支持结晶水与纯度折算）、浓度换算与稀释、理论比容量、面容量与倍率 |
| GitHub 开源雷达 | 每天 07:00 自动采集 GitHub Trending（日/周/月 + 7 个语言榜）和 Search API 新项目；今日飙升 / 本周黑马 / 本月爆款 / 新项目 / 全部宝藏 / 收藏，按领域、语言、关键词筛选；归档回看往期榜单，App 内看 README 预览与星标轨迹 |
| 功能意见 | 首页右上角入口，大家提交的修改建议互相可见，实时显示条数，通过 Matrix 房间事件跨设备同步 |
| 周五夜 | 打卡、预约、反悔通报、照片墙，可作为多人同步数据同步到 Matrix 房间 |
| 今日进展 | 每天按每人选的领域生成速递：论文（arXiv + OpenAlex）/ 公众号媒体 / 科技资讯；支持领域筛选、关键词、分享到群、自定义 RSS 源、Webhook |
| 多人同步（Matrix） | 各人用自己的 Matrix 账号登录后，自动创建或选择已有房间，拉哥们进房；群聊消息、周五夜、照片、表情包、功能意见同步；消息先落本地，离线也能看 |
| 云端推送更新 | 管理员装新版后在「我的 → 云端推送」把更新助手拉进同步房间；发版时更新助手往房间发 `com.shuwo.update` 事件，App 校验发送者和 APK SHA-256 后下载，下载完成自动拉起系统安装器 |
| 我的 | 资料、领域多选、关键词、每日推送时间、表情库管理、Matrix 账号与同步房间、外部离线推送、小米推送离线通知、云端推送、B 站账号 |

界面：深色「鼠窝绿」主题，手机底部 tab、桌面侧边栏，同一套响应式代码。

### 截图

| 登录 | 消息列表 | 群聊 |
| --- | --- | --- |
| ![](screenshots/01-login-mobile.png) | ![](screenshots/02-rooms-mobile.png) | ![](screenshots/03-chat-mobile.png) |

| B 站视频在线播放 | 鼠窝影院（视频墙） | B 站搜索 |
| --- | --- | --- |
| ![](screenshots/04-player-mobile.png) | ![](screenshots/05-video-mobile.png) | ![](screenshots/14-video-search-mobile.png) |

| 今日进展 | 公众号分类 | 我的 |
| --- | --- | --- |
| ![](screenshots/06-digest-mobile.png) | ![](screenshots/16-digest-wechat-mobile.png) | ![](screenshots/07-me-mobile.png) |

桌面端：

| 聊天 | 今日进展 | 视频墙 |
| --- | --- | --- |
| ![](screenshots/08-chat-desktop.png) | ![](screenshots/09-digest-desktop.png) | ![](screenshots/10-video-desktop.png) |

### 外部离线推送（推荐，免注册、免挂后台）

不想折腾小米开放平台的话，用「我的 → 外部离线推送」：借用飞书 / 企业微信 / 钉钉 / PushPlus / WxPusher 的官方通知通道，手机锁屏也能收到群聊通知，不需要打开鼠窝 App，也不需要常驻后台或 VPN。小米和华为手机效果一样。

**最省事：PushPlus（微信通知）**——不用装新 App，微信里直接收：

1. 微信扫码登录 `https://www.pushplus.plus/`，按页面提示完成实名认证。
2. 「发送消息 → 一对多消息」→ 新建私密群组，填群组编码（例如 `shuwo-group`）；点「查看二维码」把群组二维码发给哥们用微信扫码加入。
3. 个人中心复制 `token`；打开鼠窝「我的 → 外部离线推送」→ 通道选「PushPlus（微信通知）」→ 填 token 和群组编码 → 保存并同步 → 发送测试推送。
4. 群消息会以「PushPlus 推送加」公众号消息发到微信；免费额度每人每日 200 条、每分钟最多 5 次、相同内容 1 小时最多 3 条，小圈子群聊够用。

> PushPlus 依赖微信消息通知，手机上要允许微信通知；点开消息进入微信里的 PushPlus 页面。其它通道：飞书 / 企业微信 / 钉钉群机器人（各自建群加机器人贴 Webhook），WxPusher（当前主要走它自己的客户端）。

1. 窝主（管理员）在对应软件里建群并添加群机器人复制 Webhook（或用上面的 PushPlus / WxPusher），在鼠窝「我的 → 外部离线推送」里保存。
2. 保存后配置会以 `com.shuwo.webpush` 房间事件通过 Matrix 同步给房间里的其他成员；哥们打开鼠窝后自动生效，不需要每台手机重复填。
3. 群里有人发消息时，发送方鼠窝服务端会把通知 POST 给群机器人（飞书/企微/钉钉）或 WxPusher，由它们的官方推送通道送达手机。
4. 默认只在「小米推送没配置或发送失败」时兜底；也可以勾选「同时发送」两边都发。所有配置只存在本机 SQLite 和你们自己的私密 Matrix 房间，不写入仓库。
5. 安全性：Webhook 地址 / `appToken` 会随 Matrix 事件同步给房间成员，这本身就是让哥们免配置的方案；请只把哥们拉进私密房间，不要公开房间或外传这些凭据。WxPusher 的测试接口可用 `NEST_WXPUSHER_API_URL` 覆盖（仅测试用）。

> 局限：外部通知点开后进入的是飞书 / 企微 / 钉钉 / WxPusher，不是直接进入鼠窝群聊；要做到系统级直达鼠窝，仍需下面的 MiPush。

### 小米推送（MiPush）离线通知

Android 端已内置小米推送 SDK（`android/libs/MiPush_SDK_Client_6_0_1-C.jar`）。小米手机划掉 App 后，群聊消息走小米系统级推送通道：发送方本机服务端在发消息时调用小米推送 REST API，按成员别名（`gby` / `pxj` / `mxc`）推给其他成员；点通知打开 App 并直接进入群聊。

开启步骤（需要一个小米开放平台开发者账号，公开仓库里不包含任何密钥）：

1. 登录 [小米开放平台](https://dev.mi.com/) 完成开发者实名，创建应用「鼠窝 Nest」，包名填 `com.shuwo.nest`（应用签名如需填写：MD5 `0C094E6288A6EC8240AA81FB9684871A`，SHA1 `8276361D9CC93050BC42EAB9D8BEC6230D1D6BB2`）。
2. 在应用服务里启用「推送服务」，拿到 **AppID、AppKey、AppSecret**。
3. 在小米推送运营平台（`admin.xmpush.xiaomi.com`）→「消息分类管理」申请**私信消息 Channel**（场景选即时通讯/群聊），建议再建一个模板，例如标题 `群聊新消息`，内容 `{$keywords1$}：{$keywords2$}`，拿到 **Channel ID、模板 ID**。不配 Channel/模板会走默认通道，小米限制每台设备每天仅 1 条，不够群聊用。
4. 每台小米手机打开鼠窝 →「我的」→「小米推送」，填 AppID / AppKey / AppSecret，Channel ID 和模板 ID（模板参数默认 `{"keywords1":"{sender}","keywords2":"{message}"}`，模板变量名不同就按实际改），点「保存并注册」。
5. 手机设置里允许鼠窝 Nest 通知、自启动；点「发送测试推送」，退到桌面或锁屏应收到通知。

说明：AppSecret 只保存在各台手机本地的 SQLite 配置里，接口不回传 Secret；但它会由发送方手机直接调用小米推送 API，适合本小圈子使用。若不想让任何客户端持有 AppSecret，需要另加一台常驻中继服务。

---

## 快速开始

### 本机跑 Web / 服务端（需要 Node ≥ 22.5）

```bash
npm ci
npm start                  # 默认 http://localhost:8787
```

或者 `./start.sh`（首次会自动补依赖、补建缺失的雷达二进制再启动）。

首次启动会自动建库、写种子数据（3 个固定邀请码账号、群聊、4 个 B 站种子视频），并在后台跑第一次抓取。

默认邀请码：`gby`（管理员）、`pxj`、`mxc`（普通成员）。

### 打 Android APK

需要：Node ≥ 22.5、JDK 17、Android SDK **platforms;android-35** 与 **build-tools;35.0.0**（`ANDROID_SDK_ROOT` 或 `ANDROID_HOME` 指向 SDK 根目录）。

```bash
npm ci
./scripts/build-android.sh                 # 输出 dist/Nest-v<版本>-unsigned.apk
```

带签名构建（可选环境变量）：

```bash
KEYSTORE_PATH=/path/release.keystore \
KEYSTORE_PASSWORD=*** KEY_ALIAS=nest KEY_PASSWORD=*** \
EXPECTED_CERT_SHA256=<签名证书 SHA-256> \
./scripts/build-android.sh                 # 输出 dist/Nest-v<版本>.apk
```

脚本会按 `public/app.js` 顶部的 `APP_VERSION` / `APP_VERSION_CODE` 注入 Android 版本号，把 `package.json node_modules public server` 打成 `assets/nest-app.zip`，加上 `android/libs/arm64-v8a/*.so`（含 libnode）和 `cacert.pem`，用 aapt2 + d8 + zipalign + apksigner 完成构建，并把 `apk_path / sha256 / size / version_name / version_code / cert_sha256` 写到 `$GITHUB_OUTPUT`（CI 用）。

> APK 里的 `android/libs/arm64-v8a/` 是预编译二进制（约 98MB），只支持 arm64 真机。

### Docker Compose 部署 Web

```bash
cp .env.example .env
docker compose up -d --build
```

### 配置项

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `8787` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `NEST_DATA_DIR` | `./data` | SQLite 数据目录 |
| `FETCH_INTERVAL_MIN` | `45` | 自动抓取最小间隔（分钟） |
| `NEST_NO_AUTO_FETCH` | 空 | 设为 `1` 时不自动抓取（测试用） |
| `RADAR_BIN` | `radar/bin/nest-radar` | 雷达二进制路径 |
| `BILI_UA` | `NestApp/1.0 ...` | 调 B 站接口的 UA（别改 Mozilla） |
| `OPENALEX_API_KEY` | 空 | 可选 OpenAlex key |
| `GITHUB_TOKEN` | 空 | 可选 GitHub Token：提高 GitHub Search / 详情 API 额度，不填也能跑（详情 README 会走 raw 回退） |
| `NEST_MEDIA_HOST` | 空 | 可选：强制指定片库源主机（测试用，正常从暮色 splash 配置动态读取） |
| `TZ` | `Asia/Shanghai` | 影响「今天」、推送时间和 GitHub 雷达每日 07:00 自动采集 |
| `NEST_CA_CERT` | 读 `SSL_CERT_FILE` | 额外信任的根证书 PEM |

---

## 开源协作与发版流程

整体流程：

```
朋友 fork → 改代码开 PR ──▶ CI（语法检查 + 冒烟测试 + Rust 测试 + Android 未签名构建）
                                   │
维护者 review & 合并到 main ◀───────┘
       │
       ├─ 日常改动：合并即完成
       └─ 要发新版本：改 public/app.js 的 APP_VERSION / APP_VERSION_CODE → 提交 → 打 tag vX.Y.Z → push tag
                                                       │
                                             GitHub Actions: Release Android APK
                                               1) 校验 tag 与 APP_VERSION 一致
                                               2) 解码签名证书，构建并校验证书指纹
                                               3) 创建 GitHub Release，上传 APK + latest.json
                                               4) （可选）OTA job 发 Matrix 更新事件
```

### 朋友怎么提交代码

1. Fork 仓库，clone 自己的 fork。
2. 新建分支：`git checkout -b feat/xxx`。
3. 本地跑通：`npm ci && npm test`；改了安卓层就跑 `./scripts/build-android.sh`。
4. push 到 fork，在 GitHub 开 PR 到本仓库 `main`，按模板写清改了什么、怎么验证的。
5. 等 CI 变绿、维护者 review 合并。**只有维护者能合并 `main` 和推 tag**，外部 PR 拿不到签名密钥和更新助手凭据。

### 维护者一次性配置（GitHub 网页操作）

1. 新建仓库（建议 public，许可证 MIT），把本仓库推上去。
2. **Settings → Actions → General**：确认允许 Actions 运行；Workflow permissions 保持默认只读，`release.yml` 自带 `contents: write`。
3. **Settings → Secrets and variables → Actions** 添加：

   | 名称 | 内容 |
   | --- | --- |
   | `ANDROID_KEYSTORE_BASE64` | 签名 keystore 的 base64：`base64 -w0 nest-v3.keystore`（macOS：`base64 -i nest-v3.keystore`） |
   | `ANDROID_KEYSTORE_PASSWORD` | keystore 密码 |
   | `ANDROID_KEY_ALIAS` | 密钥别名，如 `nest` |
   | `ANDROID_KEY_PASSWORD` | 密钥密码 |
   | `NEST_UPDATER_ACCOUNT_JSON` | 更新助手账号 JSON 全文（本地 `nest-updater-account.json` 的内容） |
   | `NEST_MATRIX_ROOM_ID` | 要推送的 Matrix 同步房间 ID（如 `!xxxxxxxx:example.org`） |

   可选 Variable：`ANDROID_CERT_SHA256` 覆盖默认的证书指纹 pin（默认已 pin 当前发版证书）。**换签名证书不更新它，Release 会直接失败，这是故意的。**

4. **Settings → Branches** 保护 `main`：Require a pull request before merging + Require status checks（选 CI 的 `语法检查 + 冒烟测试`、`Android 未签名构建检查`）。
5. **Settings → Tags** 保护 `v*`（限制创建/更新 tag 的人）。
6. **Settings → Environments** 新建 `ota-publish`，勾 Required reviewers（填自己），防止发版流程自动把包推到所有人手机上，每次推送前人工点确认。
7. 手机端：安装新版 APK 后进「我的 → 云端推送」，点一次「拉更新助手进当前房间」，助手同意邀请后就会在下次发版时收到更新事件（也可在机器人首次接受邀请前，在 Actions 里手动跑 `Publish OTA update (manual)` 并给 `--room-id`）。

### 发新版本

```bash
# 1. 改 public/app.js 顶部版本号
#    APP_VERSION = '3.3.9'
#    APP_VERSION_CODE = 26   ← 必须比线上大
# 2. 提交并打 tag
git commit -am "Release v3.3.9"
git tag v3.3.9
git push origin main v3.3.9
```

之后 Actions 自动：`Release Android APK` → GitHub Release 附带 `Nest-v3.3.9.apk` 与 `latest.json` → `ota-publish`（若配了凭据）把 `latest.json` 发到同步房间。用户在 App 里打开「我的」看到「发现新版本」即可下载安装。

手动补推 / 重推：Actions → `Publish OTA update (manual)` → Run workflow，填已发布的 tag（如 `v3.3.9`）。

本地手动生成清单：

```bash
node scripts/make-update-manifest.mjs --apk dist/Nest-v3.3.9.apk \
  --apk-url https://github.com/<owner>/<repo>/releases/download/v3.3.9/Nest-v3.3.9.apk \
  --changelog "更新说明" --out latest.json
```

### 更推荐的协作保护

- 合并他人 PR 前至少自己本地 `npm test` 一遍；涉及安卓 / 构建脚本的改动额外看 CI 的未签名构建 artifact。
- 不要把 keystore、更新助手密码、Matrix access_token 提交进仓库；`*.keystore`、`nest-updater-account.json`、`data/` 都已在 `.gitignore`。
- 如果仓库想只给哥们看，用 GitHub 私有仓库 + Settings → Collaborators 加人；流程完全一样。公开仓库的好处是任何人都能提 PR、提 Issue。
- 不想自建 OTA 凭据时，也可以只发 GitHub Release，让朋友用 Obtainium 订阅 Releases 自动更新；本项目内置的 Matrix OTA 不依赖第三方商店。

---

## 目录结构

```
nest/
├── server/                 Node.js 后端（ESM，无构建）
│   ├── index.js            Express 路由 + 静态资源 + 启动
│   ├── matrix.js           Matrix 登录/房间/消息/周五夜同步/OTA 事件
│   ├── fixed-invites.js    固定邀请码账号配置（公网部署请修改）
│   ├── db.js / seed.js / feeds.js / digest.js / fields.js
│   ├── github-trending.js  GitHub 开源雷达：每日采集、归档、分类、详情与 README 缓存
│   ├── ws.js / bus.js / util.js / bilibili.js
├── public/                 原生 JS 单页前端（无构建）
│   ├── app.js / style.css / index.html / vendor/ / icons/
├── android/                Android 包装层源码
│   ├── AndroidManifest.xml
│   ├── src/com/shuwo/nest/ MainActivity / NestCore / UpdateHelper / NestNotifyService / BuildInfo
│   ├── res/ / assets/cacert.pem
│   └── libs/arm64-v8a/*.so 预编译 arm64 库（libnode 等）
├── radar/                  Rust 抓取雷达（Cargo.toml + src + 预编译 bin/nest-radar）
├── scripts/
│   ├── build-android.sh    APK 构建/签名脚本
│   ├── smoke.mjs           接口级冒烟测试（自带临时服务，不依赖外网/Matrix）
│   ├── check-js.mjs        JS 语法检查
│   ├── make-update-manifest.mjs 生成 latest.json
│   └── cloud_publish.py    通过 Matrix 更新助手发布 OTA 事件
├── .github/workflows/
│   ├── ci.yml              PR/push：语法 + 冒烟 + Rust + Android 未签名构建
│   ├── release.yml         tag v*：签名构建 → GitHub Release → OTA
│   └── ota-publish.yml     手动补推 OTA
├── screenshots/            实拍截图
├── data/                   运行时数据（已 gitignore）
├── Dockerfile / docker-compose.yml / .env.example / start.sh
└── package.json
```

---

## 测试

```bash
npm test            # JS 语法检查 + 冒烟测试 91 项（自动起临时端口和临时数据目录）
npm run radar:test  # Rust 雷达单元测试
```

`scripts/smoke.mjs` 覆盖：服务启动与种子数据、邀请码登录与错误邀请码拒绝、群聊成员、种子消息/视频、发送文本与空消息拒绝、表情导入/去重/发送/删除、WebSocket 实时消息、私聊关闭、群成员与已读、领域/速递结构、个人设置校验、自定义源增删与重复、云端更新状态与权限、消息撤回权限等。

---

## 已知限制

- 形态为 Web + Android APK（arm64）；没有上应用商店，iOS 未做原生壳。
- 私聊功能已关闭，只保留群聊。
- 微信公众号没有官方文章 API，默认靠同步媒体 RSS + 自定义 RSSHub 源。
- B 站外链播放受对方播放器策略限制，少数视频只能跳转 B 站；搜索/抓取走公开接口，失败会在「信息源」显示原因。
- Matrix 同步依赖自建/公共 Matrix 服务器和更新助手账号；更新助手凭据只放本地或 GitHub Secrets，不入库。