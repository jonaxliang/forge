# Bridge CLI 与常驻 daemon

> 历史方案。当前 `forgecli` 提供本地 Agent 发现、注册、列表与诊断。远端执行仍在规划中，连接方向见 [ADR 0009](0009-local-bridge-outbound-connection.md)。

Forge 本地 agent 接入依赖常驻 Local Agent Bridge daemon。项目必须提供名为 `forgecli` 的本地 CLI，用于启动 daemon、绑定 Forge Server、注册本地 agent、查看连接状态、停止 daemon 和调试任务；daemon 是主路径，不以每次任务临时启动进程作为默认模型。MVP 必须支持 macOS 和 Linux，Windows 尽量兼容但不阻塞首版。
