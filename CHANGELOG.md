# 更新日志

## v3.5.4

- 修复 Android 13+ 下载完成后不自动弹出系统安装器：`DownloadManager.ACTION_DOWNLOAD_COMPLETE` 广播改用 `RECEIVER_EXPORTED` 注册（`RECEIVER_NOT_EXPORTED` 在小米 / 华为新系统会漏收，下载停在 100%）
- `getDownloadStatus` 增加轮询兜底：前端每 600ms 查进度时，一旦发现系统下载状态为成功就直接触发校验并拉起安装器，不再单靠广播
- `launchInstaller` 增加 `ACTION_INSTALL_PACKAGE` 回退；校验完成后自动调起系统安装器，取消或安装返回后仍只触发一次，不重复弹窗
- 版本号 v3.5.4 / versionCode 33

## v3.5.3

- 群聊里分享的小黑盒链接改为站内直达：全局点击拦截所有 `http/https` 链接，`xiaoheihe.cn/app/bbs/link/<id>` 直接打开鼠窝内置小黑盒详情弹窗，不再跳系统浏览器；详情限流时弹窗里提供「内置网页」入口
- Android 壳新增内置 WebView 浏览层（`NestUpdate.openInApp`）：所有外部链接（首页原文、进展原文、GitHub、B 站等）都在同一 App 内打开，顶部带返回 / 标题 / 关闭，支持页内返回与视频全屏，外部协议也不再拉起系统应用
- Web 版回退为站内 iframe 弹窗（`.modal.web-modal`），不离开鼠窝页面
- 冒烟测试 91 项全过；Playwright 验证小黑盒链接直达、通用外链弹窗与原生桥接调用
- 版本号 v3.5.3 / versionCode 32

## v3.5.2

- 修复不挂 VPN 打不开片库：默认线路从 yhub（`alipa.mamnvbyiu5od.com`，当前 403）切到暮色 1.0.6 同协议的 mdtv（`spi.d5c4a712.com`，实测直连 200，封面和 m3u8 播放地址也 200）
- 片库模块按线路适配接口：mdtv 频道列表走 `video/listcache`（`page`、`list_row`、`type=4`、`channel=<频道ID>`），搜索走 `video/list`，解析播放地址同步适配；splash 配置同时解析 `mdtv` 与 `yhub` 主机，默认 6 小时缓存，失败回退内置地址
- 新增 `NEST_MEDIA_SOURCE=yhub` 可切回 yhub 线路（默认 `mdtv`）；`/api/media/channels` 返回 `source.line`，片库页顶部显示「源：暮色 1.0.6 · mdtv」
- 冒烟测试 mock 改为 mdtv 协议并新增 listcache 断言，总计 91 项
- 版本号 v3.5.2 / versionCode 31

## v3.5.1

- 检查片库上游暮色：已从 1.0.5 更新到 1.0.6（versionCode 106，包名 `com.look.mbox20261204`）；1.0.6 新增 bilibili 模块并优化 UI，yhub 片库协议、密钥、接口路径与 1.0.5 一致
- 片库模块对齐 1.0.6：主机改为跟暮色一样从 `box/api/splash` 动态读取（AES-128-CBC + gzip、6 小时缓存，失败回退内置 `alipa.mamnvbyiu5od.com`）；请求头 UA 对齐 1.0.6 的 `Dart/3.12 (dart:io)`，403 时给出明确提示
- `/api/media/channels` 返回片库源信息（暮色 1.0.6 / versionCode 106），片库页顶部显示「源：暮色 1.0.6」
- 冒烟测试新增 5 项片库 mock 用例（动态主机、频道、列表、搜索、解析播放地址），总计 90 项
- 版本号 v3.5.1 / versionCode 30

## v3.5.0

- 实用应用新增「GitHub 开源雷达」：每天北京时间 07:00 自动采集 GitHub Trending（日榜 / 周榜 / 月榜 / Python、TypeScript、Rust、Go、JavaScript、Jupyter Notebook、C++ 语言榜）和 GitHub Search API 近 30 天新项目，落本地 SQLite 按天归档，最多保留 120 天
- 开源雷达支持 6 种玩法：今日飙升（按今日新增 star）、本周黑马、本月爆款、新项目、全部宝藏、我的收藏（本机 localStorage）；可按 AI / 开发工具 / 科研 / 效率 / 自托管 / 影音 / 系统 / 安全 8 个领域、语言、关键词筛选，点「随机开一个」随机发现项目
- 项目卡片展示总 star、fork、今日 / 本周 / 本月涨星、分类、语言、在榜天数和今日新上榜标记；手动采集 10 分钟内只跑一次，支持按归档日期回看往期榜单
- 点开项目在 App 内弹窗看详情：star / fork / 涨星统计、每日星标轨迹、topics、license / 官网、GitHub 原始 README 安全渲染预览；GitHub API 限流时自动回退 raw.githubusercontent.com 拉 README，详情缓存 6 小时
- 新增接口 `GET /api/github/overview`、`POST /api/github/refresh`、`GET /api/github/detail`；冒烟测试新增 10 项 GitHub 雷达用例，总计 85 项
- 版本号 v3.5.0 / versionCode 29

## v3.4.1

- 新增「PushPlus（微信通知）」外部离线推送通道：微信里直接收群消息，不用装新 App、不用挂后台、小米华为手机通用；只需 token + 群组编码（topic），支持一对多群组通知
- 窝主保存后同样通过 `com.shuwo.webpush` 事件把 PushPlus 配置同步给 Matrix 房间里的哥们；普通成员只读并可发测试推送
- PushPlus 返回码校验：未实名（905）等错误会明确提示；支持测试推送、清除配置；`NEST_PUSHPLUS_API_URL` 可覆盖测试接口
- 冒烟测试新增 6 项 PushPlus 用例，总计 75 项
- 版本号 v3.4.1 / versionCode 28

## v3.4.0

- 新增「我的 → 外部离线推送」：支持飞书群机器人、企业微信群机器人、钉钉群机器人、WxPusher 和通用 Webhook；不需要注册小米开放平台，不用打开鼠窝 App、不用挂后台即可通过对应软件的官方通知通道收到群聊消息
- 窝主保存一次配置后，通过 Matrix 房间自定义事件 `com.shuwo.webpush` 自动同步给同步房间里的其他成员；非管理员只读展示，可点「发送测试推送」验证，打开软件即自动生效
- 群聊发消息时自动触发：默认作为小米推送的兜底（小米没配或失败才发外部通知），也可勾选「同时发送」两边都发；支持飞书/企微/钉钉/WxPusher 各自响应码校验与明确失败提示
- 「我的」页面离线推送卡片支持配置校验、协议/地址检查、测试推送、清除配置与同步状态提示；Matrix 同步事件通过 WebSocket 实时刷新
- 冒烟测试新增外部离线推送 19 项用例（权限、配置校验、四家消息格式、群聊触发、失败处理、与小米推送的 fallback/always 关系、清除），总计 69 项
- 版本号 v3.4.0 / versionCode 27

## v3.3.9

- 修复在线更新死循环：安装完新版本后仍反复弹出旧包安装器、点取消也不停。根因是旧版下载状态里的 download_id 拉起安装器后没清掉，每次回到 App 的 onResume 都会再次校验并重启安装器。现在拉起系统安装器前就消费掉 download_id，返回/取消后只清理一次，绝不重复弹；安装包版本不高于当前版本或旧版遗留状态也会自动清理
- 当前版本号改为读取 Android 安装包真实 versionCode/versionName，安装新版后不会因为旧网页缓存再次提示更新
- 「我的 → 云端推送」卡片和更新弹窗新增下载进度条：实时显示百分比、已下载/总大小、下载速度；下载校验（SHA-256）、等待「安装未知应用」权限、已调起安装、下载失败都有明确状态
- 更新过程可中途取消下载；弹窗可点「后台下载」关闭，进度继续在卡片显示；失败后可重新下载或忽略；权限缺失时可一键回到授权页
- 首次启动 v3.3.9 会自动清掉 v3.3.8 遗留的安装状态，老用户升级后不再被旧包弹窗纠缠
- 版本号 v3.3.9 / versionCode 26

## v3.3.8
## v3.3.8

- 新增小米推送（MiPush）离线通知：群聊发消息时由发送方本机服务端调用小米推送 REST API，按别名推送给其他成员；对方划掉 App 后仍能在 MIUI 系统通知栏收到群消息，点通知直接进入群聊
- 安卓端接入 MiPush 客户端 SDK：启动自动注册，登录账号后自动设置别名（gby / pxj / mxc）；支持 AppID / AppKey / AppSecret 以及私信 Channel ID、模板 ID、模板参数配置
- 「我的」新增「小米推送」配置卡片：保存配置、发送测试推送、清除配置，显示注册状态和设备是否为小米；配置只存本机，不写入公开仓库
- 小米推送注册成功并设置别名的设备，Android 前台服务不再重复发群聊本地通知；周五夜/更新提醒仍走本机通知
- 冒烟测试新增 11 项小米推送用例（配置校验、默认通道、群聊触发、私信模板参数、测试推送、清除配置），总计 50 项

## v3.3.7

- 首页游戏资讯改为小黑盒热榜（带封面、热度、评论数、话题），点条目直接在 App 内弹窗看正文和热评，不再跳浏览器；分享到群保留
- 底部导航移除单独的「群聊」按钮，新增「实用应用」：片库迁入该栏目，并新增参比电极换算、溶液配制称量（分子式自动算摩尔质量）、浓度换算与稀释、理论比容量、面容量与倍率五个离线科研小工具
- 首页右上角加号改为「功能意见」：所有人可提交修改建议、互相可见，按钮外实时显示建议条数；意见通过 Matrix 房间事件同步
- 群聊点进去不再自动弹出输入法，手动点输入框才聚焦
- 冒烟测试扩充到 39 项

## v3.3.6

- 我的页面禁止横向滚动，长内容自动换行
- 群聊：自己发的消息也显示头像和昵称；每条消息显示时间、跨天日期分隔、5 分钟时间分隔；发送后自动滚到底部
- 表情包：支持导入 QQ / 微信表情图片与 GIF，去重、删除、发到群聊并通过 Matrix 同步
- 多人同步（Matrix）：支持选择已有房间、拉人进房，群聊与周五夜数据同步
- 云端推送更新：更新助手账号发 `com.shuwo.update` 事件，App 校验发送者与 APK SHA-256 后下载安装
- Android 包装层源码开源到 `android/`，新增 `scripts/build-android.sh` 可复现构建
- 开源协作：GitHub Actions CI、tag 自动签名发版 Release、手动补推 OTA 工作流