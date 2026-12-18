# 更新日志

## v3.3.6

- 我的页面禁止横向滚动，长内容自动换行
- 群聊：自己发的消息也显示头像和昵称；每条消息显示时间、跨天日期分隔、5 分钟时间分隔；发送后自动滚到底部
- 表情包：支持导入 QQ / 微信表情图片与 GIF，去重、删除、发到群聊并通过 Matrix 同步
- 多人同步（Matrix）：支持选择已有房间、拉人进房，群聊与周五夜数据同步
- 云端推送更新：更新助手账号发 `com.shuwo.update` 事件，App 校验发送者与 APK SHA-256 后下载安装
- Android 包装层源码开源到 `android/`，新增 `scripts/build-android.sh` 可复现构建
- 开源协作：GitHub Actions CI、tag 自动签名发版 Release、手动补推 OTA 工作流