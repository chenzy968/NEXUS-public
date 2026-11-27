# 硬件监控

内置插件 `hardware.monitor` 可加入收起态和展开态。布局设置中选中该组件后，可选择指标、修改名称、设置 1–30 秒刷新间隔、隐藏名称或单位，并为超过关注线的数值设置点缀色。收起态最多三项，展开态最多八项；指标较多时可放大组件。设置随布局保存，支持撤销和导入导出。

## 来源与边界

- CPU：Node `os.cpus()` 累计时间的相邻采样差值。首次和长时间停采后的首次显示 `—`，不把历史均值当作当前负载。
- 内存：系统可用/总内存与占用比例。与任务管理器统计口径可能存在差异。
- NVIDIA GPU：读取驱动提供的 `nvidia-smi.exe`，固定查询使用率、温度、显存和功耗。不同型号支持的字段不同，`N/A` 显示 `—`。
- 其他温度与显卡：可读取用户已经运行、发布 WMI 的 LibreHardwareMonitor `root/LibreHardwareMonitor:Sensor`。不自动安装驱动、启动传感器程序或提权，不将 ACPI 温区猜测为 CPU 温度。

监测在本机完成，不使用模型或上传硬件信息。预加载只暴露严格校验的三个布尔选项；不接受路径、脚本或任意命令。主进程对 GPU 查询合并并缓存至少两秒，WMI 成功缓存十秒、不可用缓存三十秒；手动刷新仍有一秒下限。外 UI 隐藏或组件卸载时停止轮询。没有读数或读取失败时显示 `—`。

参考：[NVIDIA SMI 文档](https://docs.nvidia.com/deploy/nvidia-smi/index.html)、[LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor)。当前实现只调用已有来源，没有嵌入第三方驱动或库。

## 桌面形态

任务栏长条已可从设置启用，采用独立置顶窗口，只覆盖任务栏空闲区域，不占用桌面工作区。沿用透明、磨砂和纯色外观及硬件指标，详见 [任务栏长条](taskbar-overlay.md)。

Windows 11 限制应用定制任务栏区域，后续不依赖向任务栏注入界面；可参考 [Windows 11 规格](https://www.microsoft.com/en-us/windows/windows-11-specifications)、[Electron 窗口层级](https://www.electronjs.org/docs/latest/api/base-window#winsetalwaysontopflag-level-relativelevel)。独立窗口不等同于会预留工作区的 [AppBar](https://learn.microsoft.com/en-us/windows/win32/shell/application-desktop-toolbars)。

桌宠仍仅保留方案，可复用提醒、专注和硬件的数据层。精灵帧、透明动画或 Live2D 资产及许可待后续评估，本轮未实现桌宠窗口或美术。
