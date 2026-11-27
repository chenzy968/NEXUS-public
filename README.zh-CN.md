# NEXUS

[English](https://github.com/chenzy968/NEXUS/blob/main/README.md)

NEXUS 把日程、课表、Markdown 笔记和 AI 助手放在同一个工作台。Windows 端可以从屏幕顶部的灵动岛快速对话、速记和开启专注。Android 端可以查看同一份日程和课表、编辑笔记，也可以把图片交给助手处理。

## 主要功能

| 功能 | 可以做什么 |
| --- | --- |
| 日程与课表 | 在电脑导入 Excel 课表，自设开学日期和节次时间。课程与日程共用周视图，同一时间的安排可以叠放。支持标记考试、课堂重点和轻松课程。 |
| AI 助手 | 用自然语言安排日程、写笔记、查询个人记忆或检索行业新闻。电脑端支持语音快捷键，可选直接执行或确认后执行。手机端支持图片输入，图片识别需要配置支持视觉的模型。 |
| 笔记与知识库 | 用 Markdown 写自己的笔记。从 Obsidian 仓库或 Markdown 文件导入资料时，AI 可以提炼出独立的记忆，并保留来源链接。电脑端的立体知识图谱可按主题或时间查看。 |
| 桌面与专注 | 双击灵动岛打开对话，使用 `Ctrl+Shift+Space` 打开 Markdown 速记。内置专注计时与休息周期。同步中的 Android 手机可以选择跟随电脑专注开启免打扰。 |
| 多端同步 | 两端各自保存本地数据，通过已配对的连接同步课表、日程、笔记和记忆。外出可用 Tailscale 连接，离线修改会在设备重连后同步。 |
| 插件与工作消息 | Windows 端可以管理 API 插件，也可以从已授权的飞书工作群提取安排并加入日程。 |

## 开始使用

### Windows

1. 在「日程 → 导入课表」选择 Excel 文件，填写第 1 周周一的日期，核对每节课的时间后导入。
2. 点工作台左下角的用户入口，进入「设置 → API 管理」，按需配置对话、语音或向量服务。日程、课表和本地笔记可以离线使用。
3. 在「设置 → 助手执行方式」选择操作是否需要确认。需要找回支持恢复的删除记录时，打开「设置 → 回收站」，记录保留 30 天。

### Android 与电脑配对

Android 端支持 Android 10 及以上。使用 Tailscale 同步时，两端都要登录同一 Tailscale 网络并保持连接。

1. 电脑端打开「设置 → 手机同步」，启用同步，选择 Tailscale 并生成配对口令。
2. 手机端打开「设置 → 设备同步」，启用同步，粘贴电脑生成的配对口令，点击「连接设备」。配对成功后，两端重连会自动同步。
3. 手机端的 AI 服务在「设置 → 模型」单独配置。服务地址、模型名和 API 密钥按所选服务填写，密钥仅保存在配置它的设备上。

### 会话历史与长期记忆

电脑助手右上角的「历史对话」可以查看正式聊天、转入工作台的灵动岛聊天和同步来的安卓聊天。灵动岛会话在点「打开助手」后保存。安卓通过已配对的加密连接增量同步已完成的文字轮次，原始附件保存在手机。

电脑开启「允许从对话补充个人记忆」后，模型会将有原话依据的新信息整理成知识图谱节点。原始对话存入独立的 SQLite 库。本地检索结合关键词、会话间的关联和时间衰减，每次最多向模型提供 3 段相关旧对话。

手机首次打开时，可以选择「保留通知」或「同步免打扰」，也可以直接关闭提示并保留通知。之后可以在「设置 → 设备同步 → 跟随电脑专注开启免打扰」修改。开启时需要在 Android 系统里授权。同步连接期间，电脑开始或继续专注时，手机开启 NEXUS 的免打扰规则，暂停或结束时撤回该规则。

## 开发与打包

Windows 开发使用 Node.js 24 和 npm。在仓库根目录运行：

```powershell
npm ci
npm run dev
```

```powershell
npm test          # 运行测试
npm run build     # 类型检查和生产构建
npm run dist:win  # 生成 Windows x64 便携版
```

Windows 便携版输出到 `release/NEXUS-<版本>-x64.exe`。

在 Windows 上构建 Android 版时，准备 JDK 21 和 Android SDK 36，并设置 `JAVA_HOME`、`ANDROID_HOME`。SDK 需要安装 `platform-tools`、`platforms;android-36` 和 `build-tools;35.0.0`，并接受 SDK 许可。

```powershell
npm --prefix mobile ci
npm run build:android
```

APK 和 SHA-256 校验文件输出到 `release/`。首次构建会在 `.private/android-signing/` 生成发布签名。以后给同一应用做覆盖更新时，需使用同一份签名。

## 项目结构

- `src/main/` 和 `src/preload/` 管理 Windows 窗口、本地存储和应用接口。
- `src/renderer/` 是工作台、灵动岛和设置等 Windows 界面。
- `src/shared/` 包含两端共用的数据模型、日程逻辑和同步机制。
- `mobile/` 是 Android 端，使用 React、Capacitor 和 Android 原生组件。
- `docs/` 和 `tests/` 存放功能说明、技术记录与测试。

进一步阅读 [课表导入](https://github.com/chenzy968/NEXUS/blob/main/docs/timetable.md)、[API 管理](https://github.com/chenzy968/NEXUS/blob/main/docs/api-management.md) 和 [个人知识库](https://github.com/chenzy968/NEXUS/blob/main/docs/personal-understanding.md)。
