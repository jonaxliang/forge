# 架构决策记录

这些记录保留了决策时的背景。查阅当前实现请看[系统架构](../../ARCHITECTURE.md)和[技术决策](../forge-technical-decisions.md)。

## 编排与工程

| 主题 | 记录 |
| --- | --- |
| 产品与评审 | [通用 AI 工作编排](0002-general-ai-work-orchestration.md) · [准出条件评审](0003-model-reviewed-exit-criteria.md) |
| 工作流 | [工作流文件](0007-workflow-file-format.md) · [引擎边界](0013-workflow-engine-boundary.md) · [SSE 实时通信](0008-sse-first-realtime.md) |
| 工程组织 | [TypeScript 技术栈](0005-typescript-monorepo-stack.md) · [构建工具](0015-monorepo-build-tooling.md) · [测试方案](0014-testing-stack.md) |

## 历史方案与规划

| 记录 | 当前情况 |
| --- | --- |
| [Agent Connector](0001-agent-connector-protocol-strategy.md) · [Bridge 连接方向](0009-local-bridge-outbound-connection.md) · [Bridge daemon](0010-bridge-cli-daemon.md) | Forge Server 可直接调用模型 API 或本机 CLI。远端 Bridge 仍在规划中。 |
| [产物存储](0004-artifact-storage-modes.md) · [数据库策略](0006-configurable-database-strategy.md) | 当前使用 SQLite，云端产物存储和多数据库支持尚未实现。 |
| [前端技术栈](0011-frontend-stack.md) · [UI 组件与风格](0012-ui-component-and-style.md) | 当前采用 History API、React 状态和本地组件。界面开发请参考 [UI 规范](../forge-ui-spec.md)。 |
