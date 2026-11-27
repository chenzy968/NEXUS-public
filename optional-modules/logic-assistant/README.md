# 编程助手（封存模块）

此文件夹保存从 NEXUS 拆出的完整集成模块，供以后接回或移植使用。
它不参与当前应用编译、打包、插件注册或后台启动。

## 内容

- `src/main/services/logic.ts`：本地端口探测、Python 进程管理及 API 连接。
- `src/shared/logic.ts`：共享类型、状态与审计数据校验。
- `src/renderer/plugins/logic/`：工作台、灵动岛组件、插件清单与专属样式。
- `docs/logic-assistant.md`：原集成边界、接口、运行环境和验证说明。
- `integration/restore-in-nexus.patch`：恢复到 NEXUS 的完整接线补丁。
- `module.json`：来源版本、外部后台依赖和归档文件的 SHA-256。

归档中的 TypeScript 文件保留原内容和导入路径，方便放回原目录。
这是一份集成模块，仍依赖 Electron、React、lucide-react、Zod 及宿主的
Typography、插件接口和数据上下文，并非独立运行的应用。

## 原后台与数据

Python 后台继续位于 `D:\编程助手\logic`，使用 Python 3.9。
该工程的代码、配置、记忆、状态和审计记录均未复制、移动或删除。
NEXUS 用户数据目录中的 `logic-service.json` 也保留原样。
当前 NEXUS 不再探测或自动启动此后台。

旧布局中的 `logic-assistant.companion` 会在加载时移除，避免空组件占位。
如果发生这项迁移，原布局会先备份为
`userData/layout.json.before-module-removal.json`，其中保留了原位置、属性与字体设置。

## 接回 NEXUS

在项目根目录执行以下命令，先检查补丁，再应用：

```powershell
git apply --check optional-modules/logic-assistant/integration/restore-in-nexus.patch
git apply optional-modules/logic-assistant/integration/restore-in-nexus.patch
npm run typecheck
npm test
npm run build
```

补丁恢复模块源码、专属样式、IPC、Preload、数据上下文、插件注册、工作区和
进程生命周期，并撤销组件移除规则及其对应测试。它以拆出时的 NEXUS 为基线；
未来宿主变化较大时，检查可能提示冲突，请参照补丁逐处接入，不要覆盖整个宿主文件。

如需恢复原组件位置，可从布局备份中取出对应条目并合并到当前布局。
不要整份覆盖后来修改过的布局。原 Python 服务的 API 与运行要求见归档说明。

## 移植到其他宿主

复用主进程服务与共享类型，为 UI 实现 `useNexusData` 中的 Logic 状态和动作接口。
用窄 IPC 暴露操作，将 `styles.css` 和所需的通用控件样式接入新宿主。
恢复补丁展示了全部宿主接线位置，可作为参考。
