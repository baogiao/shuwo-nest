# 安全说明

## 公开仓库前请注意

这个仓库是「熟人小圈子自托管」定位，开源时请确认下面几件事：

1. **固定邀请码**：`server/fixed-invites.js` 默认内置 `gby`（管理员）/ `pxj` / `mxc` 三个邀请码，公开仓库后所有人都能看到。如果你的实例在公网可访问，请先改成只有你们知道的邀请码（改 `code` 和 `username` 即可），或者只在内网 / 私有仓库部署。
2. **不要提交密钥**：以下内容永不入库，`.gitignore` 已覆盖：
   - 签名密钥 `*.keystore` / `*.jks` / `*.p12`
   - `nest-updater-account.json`（Matrix 更新助手账号密码 / access_token）
   - `data/`（SQLite 数据库、上传的表情与照片）
   - `.env`、`latest.json`、`dist/`
3. **签名证书**：Android 更新包必须和已安装的 App 使用同一张证书签名，否则系统装不上。发版工作流用 `EXPECTED_CERT_SHA256` 固定证书指纹；换证书会直接让 Release 失败，请不要绕过。
4. **OTA 信任链**：App 只接受 `com.shuwo.update` 事件中发送者为更新助手账号（`server/matrix.js` 里的 `UPDATE_BOT_USER_ID`）的消息，并按事件里的 SHA-256 校验下载的 APK。不要在 PR 里放宽这个校验。
5. **更新助手凭据**：只放 GitHub Secrets（`NEST_UPDATER_ACCOUNT_JSON`）或本地 chmod 600 的仓库外文件；工作流里不会打印它。
6. **Actions 权限**：`ci.yml` 是只读 `contents: read`，PR 来自 fork 也拿不到 Secrets。`release.yml` 只在 `v*` tag push 时触发，请只让维护者拥有打 tag / 合并 main 的权限，并给 `ota-publish` Environment 配 Required reviewers。
7. **公网部署**：建议挂 HTTPS 反向代理（透传 WebSocket Upgrade），不要直接把 8787 明文暴露在公网；定期备份 `data/`。

## 报告漏洞

请不要在公开 Issue 里贴利用细节、真实账号或密钥。私下联系仓库维护者（GitHub 主页邮箱 / 私信），写清影响范围、复现步骤和建议修复方式。维护者确认后会尽快修复并在 Release 说明里致谢。

## 支持范围

只维护 `main` 分支最新版本；旧版本 APK 请升级到最新 Release。