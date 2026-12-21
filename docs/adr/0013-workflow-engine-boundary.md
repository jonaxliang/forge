# Workflow Engine 边界

Forge 的纯工作流逻辑放在 `packages/core`，包括 `.wf` 类型、校验、DAG 规划、节点状态规则、验收条件和产物领域类型。`packages/core` 不访问 DB、HTTP 或本地进程。`apps/forge` 负责持久化、编排、SSE 事件分发、模型调用、本机 CLI 执行和内置 Web 控制台。`apps/forgecli` 独立管理本地 Agent 注册表及连接参数。
