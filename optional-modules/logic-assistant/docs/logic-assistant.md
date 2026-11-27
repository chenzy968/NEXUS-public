# 编程助手插件

NEXUS 的“编程助手”插件复用 `D:\编程助手\logic`，而不是复制一套新的状态和记忆。
原工程继续负责文件/窗口监听、规则、状态、记忆、模型调用和审计；NEXUS 负责原生
工作台、灵动岛组件和安全的进程集成。

## Why this is a native plugin

源目录里有两种无关的实现：

- `dsh-plugin-think-supervisor` 依赖 DSH/Cordis 的 agent 事件和 harness 包，不能直接
  放入 Electron/NEXUS 插件运行时。
- `logic` 本来就有只监听 `127.0.0.1` 的 JSON API，适合由 NEXUS main process 托管。

Forge 插件只允许声明式只读 GET，不适合聊天、静默控制、离开申请或急停。因此这个集成
使用 NEXUS 的原生插件贡献接口和窄 IPC，而不是把 Python 项目伪装成一个 Forge JSON。

## Runtime

```text
NEXUS renderer
  └─ logic-assistant widget / workspace
       └─ preload + typed IPC
            └─ main/services/logic.ts
                 ├─ discover 127.0.0.1:8765..8774
                 ├─ optional managed py -3.9 app.py
                 └─ GET/POST local JSON API
                      └─ D:\编程助手\logic
                           └─ data, memory, ledger (unchanged)
```

- NEXUS 启动时会先探测已有的“逻辑”实例；已经运行时只连接，不启动第二套监听。
- 没有实例时，后台用 `LOGIC_NO_WINDOW=1` 启动，避免再弹出原工程窗口。
- NEXUS 只停止由自己启动的进程；用户手动启动的实例不会被 NEXUS 退出流程杀掉。
- 工程路径保存在 NEXUS `userData/logic-service.json`，也可设置
  `LOGIC_ASSISTANT_ROOT` 作为默认路径。
- 不希望 NEXUS 自动启动后台时，设置 `NEXUS_DISABLE_LOGIC_AUTOSTART=1`。

## Contributions

- 插件 ID：`logic-assistant`
- Widget：`logic-assistant.companion`
- Studio 工作区：`logic`
- Compact widget：连接状态与助手标识
- Expanded widget：当前态度、心情、关系、今日额度和最近一句回应

在“编程助手”工作区点击“加入灵动岛”，会把组件加入展开态画布；也可以从 Studio
组件库单独添加收起态组件。

## Data and safety boundary

- Renderer 不能访问任意 URL，也不会拿到 Python 路径之外的文件或 shell 能力。
- Main process 只访问固定的本机回环端口，并限制消息长度与返回数据结构。
- 原 `logic` API、三层锁、急停热键、真实审计和记忆逻辑保持不变。
- 插件界面不会重算或隐藏保险丝数值；“真实状态与审计”直接读取原 `/api/truth`。
- 急停按钮调用原 `/api/safeword`，与原有 UI 的归零路径一致。

## Verification

```powershell
npm run typecheck
npm run build
cd D:\编程助手\logic
py selftest.py
```

真实联调还应确认 `/api/ping`、`/api/state`、`/api/messages`、`/api/truth`，以及
从 NEXUS 触发的静默切换。涉及模型的对话会消耗原工程配置的 API 额度，不要把它当成
免费的连通性检查。
