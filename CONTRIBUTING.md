# 参与贡献

欢迎哥们提 PR！不管是修 Bug、加功能、改文案还是补文档，都按下面的小流程走，避免把发版流程搞乱。

## 开发环境

- Node.js ≥ 22.5
- Rust stable（只改 `radar/` 时需要）
- JDK 17 + Android SDK `platforms;android-35`、`build-tools;35.0.0`（只改 Android 包装层时需要）

```bash
npm ci
npm test            # 语法检查 + 冒烟测试（自动起临时服务，无需手动起 8787）
npm run radar:test  # 改了雷达跑这个
./scripts/build-android.sh   # 改了 android/ 或打包内容跑这个（未签名构建即可）
```

## 提 PR

1. Fork 仓库并从 `main` 切分支：`git checkout -b fix/xxx` 或 `feat/xxx`。
2. 改动尽量聚焦，一个 PR 只做一件事；不要顺手格式化整份文件。
3. 提交前跑通 `npm test`；涉及界面改动请附手机宽度（390×844）截图或说明。
4. 在 PR 描述里写清楚：改了什么、为什么、怎么验证、是否影响 Android 构建 / Matrix 同步 / OTA。
5. 等 CI 全绿（语法 + 冒烟 + Rust + Android 未签名构建），维护者 review 后合并。

## 代码约定

- 后端：ESM，无构建步骤；数据库用 Node 内置 `node:sqlite`，不引入 ORM。
- 前端：原生 JS 单文件 `public/app.js` + `public/style.css`，不引入打包器；新增 UI 保持深色鼠窝绿主题，注意手机端不要横向溢出（长内容换行）。
- Android：`android/src/com/shuwo/nest/` 下 Java 源码；JS 桥 `NestUpdate.downloadAndInstall(apkUrl, sha256, versionName, versionCode)` 参数顺序不要改，改了要同步 `public/app.js`。
- 安全：不要把 keystore、密码、token、真实账号 JSON 写进代码或测试；测试用临时目录和假数据。
- 版本号：只在维护者发版时改 `public/app.js` 的 `APP_VERSION` / `APP_VERSION_CODE`；普通 PR 不要改版本号，也不要打 tag。

## 绝对不要提交的东西

- `*.keystore` / `*.jks` / `*.p12`、任何签名密码
- `nest-updater-account.json`、Matrix access_token、真实 Matrix 账号密码
- `data/` 下的本地数据库和上传文件
- `.env`、构建产物 `dist/`、`latest.json`

## 安全问题

发现安全漏洞（比如 OTA 伪造、邀请码/权限绕过、XSS/注入）不要开公开 Issue，按 [SECURITY.md](SECURITY.md) 私下联系维护者。

## 提交信息

建议用简短祈使句：`fix: 群聊自己消息显示头像`、`feat: 表情包支持拖拽导入`、`docs: 更新发版说明`。