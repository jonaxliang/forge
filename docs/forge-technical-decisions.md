# Forge 技术选型与架构决策

> 状态：本文描述当前已实现架构。未实现的备选方案不作为当前能力。
> 当前能力和运行方式以仓库根目录 README 为准。

## 总体判断

Forge Server 统一托管 Web 控制台与 API，负责任务编排和执行。用户在控制台选择模型 API 或服务端本机的 Agent CLI。独立工具 `forgecli` 管理自己的本地 Agent 注册表。

## 核心技术栈

```text
Language: TypeScript
Package Manager: pnpm workspace
Monorepo Runner: Turborepo
Frontend: React + Vite
Routing: History API + local route helpers
Server State: React state + typed SDK calls
Styling: CSS
UI: local React components + packages/ui
Backend: Hono
Schema: Zod
ORM: Drizzle
Database: SQLite
Realtime: SSE first
CLI: Node.js, binary name forgecli
Testing: Vitest + Playwright (Chromium)
```

## Monorepo 结构

```text
apps/forge
  Forge 主体，包含 Hono API Server 和 React + Vite Web 控制台源码。Server 负责 HTTP API、SSE、工作流编排、持久化和本机执行，并在生产态托管 Web 控制台。

apps/forgecli
  提供本地 Agent 发现、注册、列表和诊断命令。

packages/core
  纯领域逻辑：`.wf` 类型、Zod schema、DAG planning、Node Status 状态机、Exit Criteria 类型、Artifact domain 类型。

packages/db
  SQLite、Drizzle schema、migration 和 repository 实现。

packages/sdk
  TypeScript 客户端，封装 HTTP 请求与 SSE 事件类型。

packages/ui
  清爽、专业、低噪音的共享 UI 组件。
```

## 代码目录与依赖方向

| 目录 | 职责 |
| --- | --- |
| `apps/forge/src/app.ts`、`server/`、`config/` | 组装服务、依赖和运行配置 |
| `apps/forge/src/routes/` | 注册 HTTP 路由，调用业务模块 |
| `apps/forge/src/orchestration/`、`execution/`、`workspace/` | 分别负责流程编排、执行和工作区操作，避免反向引用路由 |
| `apps/forge/src/realtime/`、`integrations/` | SSE 和外部集成 |
| `apps/forge/web/src/app/`、`features/`、`shared/` | 导航与偏好、业务功能、跨功能组件和工具，由 App.tsx 组装 |
| `apps/forge/web/src/i18n/`、`styles/` | 双语文案和按层叠顺序加载的样式 |
| `packages/core/src/` | 按 workflow、agent、artifact 和 scheduling 组织纯领域逻辑 |
| `packages/db/src/` | schema、migrations、repositories 和 mappers 分开维护 |
| `packages/sdk/src/` | api 提供请求方法，types 定义接口与实时事件 |

跨包引用使用公开入口。单元测试与实现放在一起，跨模块测试集中在 `apps/forge/tests/integration/`。

## 执行与恢复

```text
浏览器 → Forge Server（HTTP + SSE，端口 8666）
           ├── SQLite
           └── 任务工作流编排 → 模型 API / 本机 Agent CLI
```

任务执行状态在服务端持久化。启动恢复与页面读取分离。每次节点执行单独控制超时和进度写入，重试开始后忽略上一次的迟到输出。只有当前仍在运行的任务工作流可以取消。

Workflow Run 与初始 Node Run 集合在同一个 SQLite 事务内创建，提交后才发布创建事件。服务重启时，Workflow Mode 核对持久化的节点和依赖，继续调度符合条件的节点，保留人工评审暂停，并为已完成的运行补写终态。节点集合或依赖与定义不一致时，运行标记为失败。已经成功的节点不会重跑，中断时仍在执行的节点可能再次调用外部工具。直接执行的 Task 仍按中断失败处理，需要检查工作区后再重试。

远端 Bridge 属于跨机器部署规划。按 [ADR 0009](adr/0009-local-bridge-outbound-connection.md)，Bridge 应主动连接 Forge Server，服务端不得反连用户机器。

## `.wf` 工作流文件

`.wf` 是 Forge 工作流定义、导入、分享和版本化的核心单位。格式采用 YAML-like 语法，MVP 只支持 DAG 和节点内 `maxRetries`，不支持任意循环、`goto` 或运行时动态生成节点。

示例：

```yaml
name: software.change

inputs:
  task: required
  repo: optional

nodes:
  - id: plan
    type: agent
    executor:
      role: planner
      skill: skills/software-plan.md
    outputs:
      - artifact: implementation_plan
    exit:
      review: prompts/plan-review.md
      maxRetries: 2

  - id: implement
    type: agent
    after: plan
    executor:
      role: executor
      skill: skills/code-change.md
    outputs:
      - artifact: patch
      - artifact: test_report
    exit:
      review: prompts/code-review.md
      maxRetries: 3
```

## 数据库策略

当前版本只实现 SQLite。项目记录、工作流定义、节点输出和执行配置
都由 Forge Server 保存到同一个 SQLite 数据库。Postgres、MySQL 和云端产物存储
尚未实现，也不在当前 UI 中作为可选后端展示。

实现约束：

- 使用 Drizzle 和 `better-sqlite3`。
- ID 使用应用层生成的 text ID。
- JSON 字段通过 text + Zod parse 处理。
- timestamp 使用统一应用层 helper。
- SQLite 同时作为本地运行和测试数据库。

## 实时通信

Web 控制台通过 `GET /api/events` 订阅任务、需求、任务工作流和节点执行的更新。完整事件类型见 [SDK RealtimeEvent](../packages/sdk/src/types/realtime.ts)。HTTP 操作与 SSE 事件可能以不同顺序到达，客户端按记录 ID 合并。

SSE 重新连接后，控制台重新请求 Task、Requirement、拆解结果、当前 Project 的运行摘要和已打开的运行详情。客户端使用时间戳与请求开始时的快照合并数据，保留请求期间的编辑和新事件。服务端不保存 SSE 重放队列。

任务工作流的控制请求包括

```text
POST /api/tasks/:id/workflow-runs
POST /api/tasks/:taskId/workflow-runs/:workflowRunId/cancel
POST /api/tasks/:taskId/workflow-runs/:workflowRunId/node-runs/:nodeRunId/retry
POST /api/tasks/:taskId/workflow-runs/:workflowRunId/node-runs/:nodeRunId/review
```

## Agent Connector 与 `forgecli`

在 Web 控制台配置模型和本机 CLI。命令行工具支持本地登记 CLI 和 MCP 连接参数，登记操作不会同步到 Forge Server，也不会启动常驻进程。

```bash
pnpm build:forgecli
apps/forgecli/dist/index.js doctor
apps/forgecli/dist/index.js agent discover
apps/forgecli/dist/index.js agent add codex --preset codex
apps/forgecli/dist/index.js agent list
```

## UI 原则

- 整体风格清爽、专业、低噪音。
- 不使用重型组件库。
- 使用仓库内 React 组件和 CSS，避免仅为视觉样式引入大型组件库。
- Cat Factory View 是 Control Room 的默认交互隐喻，但状态、阻塞、日志、Artifact、审批和重跑控制必须保持清晰。

## 测试策略

```text
packages/core:
  Vitest 覆盖 .wf parser、DAG、状态机、retry、exit criteria 类型。

apps/forge:
  Vitest + Hono test client 覆盖 API、编排、SSE 事件生成和本机执行。
  Vitest 覆盖关键 Web 组件行为。

apps/forgecli:
  Vitest 覆盖命令参数、本地配置写入、文档示例和 CLI 调用。

E2E:
  apps/forge/tests/e2e 使用 Playwright 和内存仓库，验证 Task 的创建和删除通过 SSE 同步到两个模式。
```

## 当前已确认决策

- TypeScript monorepo。
- Hono + Drizzle + Zod。
- React + Vite，使用本地路由 helper、React state 和 typed SDK calls。
- SQLite 是当前唯一数据库后端。
- `.wf` YAML-like 文件作为 workflow 核心定义。
- Workflow engine 放在 `packages/core`，保持纯逻辑。
- Web 实时用 SSE first。
- Forge Server 调用模型 API 或本机 Agent CLI，`forgecli` 独立管理本地注册表。
- UI 使用仓库内组件和 CSS。
- Vitest 覆盖单元与集成测试，Playwright 验证浏览器中的实时同步。
