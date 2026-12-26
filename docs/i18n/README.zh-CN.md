<div align="center">
  <img src="../../apps/forge/web/public/brand/forge.svg" alt="Forge 标志" width="92" />
  <h1>Forge</h1>
  <p><strong>给 Forge 一个目标，回来验收结果。</strong></p>
  <p>
    自托管 AI 工作编排控制平面，统一调度各类编码 Agent 与模型 API。<br />
    把简短目标拆解为可验证任务，并行驱动 10+ 本地 CLI 与大模型供应商，基于验证证据安心验收产物。
  </p>

  <p>
    <a href="https://github.com/jonaxliang/forge/stargazers"><img src="https://img.shields.io/github/stars/jonaxliang/forge?style=flat-square&logo=github&color=ff7b29" alt="GitHub Stars" /></a>
    <a href="https://github.com/jonaxliang/forge/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/jonaxliang/forge/ci.yml?branch=master&style=flat-square&logo=githubactions&logoColor=white&label=CI" alt="CI" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-3b82f6?style=flat-square" alt="Apache-2.0 License" /></a>
    <img src="https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22+" />
    <img src="https://img.shields.io/badge/TypeScript-5.7%2B-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Self--Hosted-SQLite-0f172a?style=flat-square&logo=sqlite&logoColor=white" alt="Self-Hosted SQLite" />
  </p>

  <p>
    <a href="../../README.md">English</a> ·
    <strong>简体中文</strong> ·
    <a href="./README.ja.md">日本語</a> ·
    <a href="./README.fr.md">Français</a> ·
    <a href="./README.ko.md">한국어</a> ·
    <a href="./README.es.md">Español</a> ·
    <a href="./README.de.md">Deutsch</a>
  </p>
</div>

---

<p align="center">
  <img src="../assets/forge-task-mode-zh-CN.webp" alt="Forge 任务模式界面：独立 Git worktree 验证证据与侧边栏本地 CLI 额度监控" width="100%" />
</p>

## 为什么选择 Forge？

在零散的终端标签页里跑编码 Agent 适合一次性的问答；但一旦面对多步骤需求、并行任务、自动验证修复、额度控制和代码审查，人就会沦为「盯着 Agent 干活的保姆」。

**Forge** 架设在你现有的本地编码 CLI 与模型 API 之上，提供一个**单端口、零外部依赖的自托管控制平面**：

- **目标 → 拆解 → 可验收产物** — 用一句话描述需求，审阅并编辑结构化拆解结果，调度多 Agent 执行任务工作流，围绕真实测试与验证证据完成验收。
- **有界自动修复，拒绝失控死循环** — 将失败的验证命令与未通过的验收条件反馈给 Agent，在明确的预算与重试次数内自动修复并复验；严格区分「执行完成」与「人工验收通过」。
- **Git Worktree 隔离与安全三方合并** — 在独立的 Git worktree 中并行开发，不污染当前工作区；验收前可查看完整 Diff、基于初始快照执行 Git 三方合并、清晰提示冲突文件，并支持验收后自动发布 GitHub PR。
- **把你已有的 Agent 全部用起来** — 在同一个工作台统一编排 **10+ 本地 Agent CLI**（Claude Code、Codex CLI、Antigravity CLI、Gemini CLI、OpenCode、Cursor Agent 等）与 **10 种模型 API 供应商**，支持实时额度条、会话续跑与多模态图片附件。

## 核心能力

### 1. 双工作模式，一个工作台
- **任务模式** — 面向日常开发的轻量对话式任务线程：单条消息支持最多 4 张图片附件、支持只读模式巡检代码库、跨轮次追踪优先级清单、随时切换执行 Agent，并在验收时一键将隔离 worktree 的补丁应用到项目。
- **工作流模式** — 面向完整目标的结构化交付链路（`需求 → 拆解结果 → 任务 → 任务工作流 → 产物`）。默认支持**智能工作流**动态规划，也支持固定**预定义工作流模板**；如需无人值守端到端交付，可显式开启 **Auto-Loop**。

<p align="center">
  <img src="../assets/forge-control-room-zh-CN.webp" alt="Forge 工作流模式概览页：需求列表、进度与关联任务" width="100%" />
</p>

### 2. 声明式 `.wf` DAG 工作流模板
使用可纳入 Git 版本控制的 YAML/JSON 定义串行或并行（`∥`）节点流程，绑定 Skill、Agent 角色、结构化产物、验收条件、重试指令以及模型/人工评审关卡。内置 **6 套开箱即用的系统模板**（代码编写、缺陷修复、调研写作、创意写作、方案对比、发布说明），并提供可视化 DAG 预览。

<p align="center">
  <img src="../assets/forge-workflows-zh-CN.webp" alt="Forge 可视化 DAG 工作流预览：代码编写模板" width="100%" />
</p>

<details>
<summary><strong>查看 <code>.wf</code> 工作流模板示例</strong></summary>

```yaml
name: "代码编写模板"
scope: task
version: "1.1"
inputs:
  - { id: task, type: task, required: true }
skills:
  - { id: planning, ref: "skill:implementation-planning" }
  - { id: coding, ref: "skill:code-change" }
  - { id: verification, ref: "skill:verification" }
  - { id: review, ref: "skill:code-review" }
artifacts:
  - { id: plan, type: markdown, path: plan.md }
  - { id: patch, type: patch, path: diff.patch }
  - { id: verification, type: report, path: verification.md }
  - { id: review, type: markdown, path: review.md }
nodes:
  - id: plan
    type: implementation-plan
    uses: [skill:planning]
    inputs: [task]
    outputs: [{ artifact: plan }]
    exit:
      maxRetries: 1
      review: model
      criteria:
        - 计划列出要修改的文件、主要风险和必要的验证步骤。
  - id: implement
    type: code-change
    dependsOn: plan
    uses: [skill:coding]
    inputs: [artifact:plan]
    outputs: [{ artifact: patch }]
    exit:
      maxRetries: 2
      review: model
      criteria:
        - 补丁精准实现任务目标，不做无关重构。
  - id: verify
    type: test-and-typecheck
    dependsOn: implement
    uses: [skill:verification]
    inputs: [artifact:patch]
    outputs: [{ artifact: verification }]
    exit:
      maxRetries: 1
      review: model
      criteria:
        - 验证输出明确列出执行的命令与跳过项说明。
```

</details>

### 3. Skill 扩展、定时自动化、智能路由与可观测性
- **自动发现 Skill 扩展库** — 支持从链接或 ZIP 导入 Skill，并自动发现 `<workspace>/.forge/skills`、`.agents/skills` 与 `.claude/skills`，按 `工作区 > 项目 > 全局` 优先级解析注入。
- **定时自动化任务** — 按分钟级周期自动运行项目目标，具备防重叠执行与漏跑合并机制；默认以只读模式沉淀提案，并支持配置飞书通知提醒。
- **智能路由与成本质量统计** — 记录各模型的首次验证通过率与单次合格交付消耗的 Token（含返工修复），帮助选出性价比最高的模型或协作团队。
- **本地 CLI 套餐额度实时看板** — 在任务模式侧边栏实时查看 Codex CLI 与 Antigravity CLI 的套餐剩余额度窗口，随时平滑切换工具。
- **中断后安全续跑** — 串行任务失败后可「从失败步骤继续」，不重跑已完成步骤；服务端重启后可从 SQLite 持久化状态恢复运行中的 Auto-Loop。

## 支持的 Agent 与模型供应商

| 本地 Agent CLI（10 个内置预设 + 自定义） | 模型 API 供应商（10 个内置） |
| --- | --- |
| **Claude Code** (`claude`) — 流式输出 + 会话续跑 | **OpenAI** |
| **Codex CLI** (`codex`) — 流式输出 + 会话续跑 + 额度监控 | **Anthropic** |
| **Antigravity CLI** (`agy`) — 流式输出 + 会话续跑 + 额度监控 | **Google Gemini** |
| **Gemini CLI** (`gemini`) | **DeepSeek** |
| **OpenCode** (`opencode`) | **Mistral** |
| **Cursor Agent** (`cursor`) | **Groq** |
| **DeepSeek Harness** (`dsh`) — 流式输出 + 会话续跑 | **OpenRouter** |
| **Pi Coding Agent** (`pi`) | **Ollama**（本地） |
| **TRAE CLI** (`traecli`) | **LM Studio**（本地） |
| **GitHub Copilot CLI** (`copilot`) + **自定义 CLI** | **OpenAI 兼容接口** |

## 快速开始

### 环境要求
- **Node.js 22+**
- **pnpm 9+**
- **Git**（macOS / Linux 下使用 `./forge.sh` 需安装 `lsof`）

### 60 秒本地启动

```bash
git clone https://github.com/jonaxliang/forge.git
cd forge
pnpm install
./forge.sh doctor
./forge.sh start
```

在浏览器打开 **[http://localhost:8666](http://localhost:8666)** — Web 控制台与 API 共用同一端口（健康检查：`http://localhost:8666/api/health`）。

接下来只需三步：
1. 进入 **设置 → 模型配置**，启用本机已安装的 Agent CLI 或添加模型 API 密钥。
2. 创建一个项目（绑定现有 Git 仓库，或让 Forge 在 `~/.forge/workspaces/` 下自动创建默认目录）。
3. 在**任务模式**直接发起对话式任务，或在**工作流模式**创建一个**需求**体验完整拆解与验收。

### 常用 `./forge.sh` 命令

```bash
./forge.sh                     # 打开交互式实例管理菜单
./forge.sh status              # 查看所有已配置实例状态
./forge.sh start main --watch  # 前台热重载模式启动
./forge.sh restart main        # 重新构建并重启本地源码实例
./forge.sh logs main           # 查看最近服务日志
./forge.sh stop main           # 安全停止（若存在运行中任务会保护不中断）
```

如需了解多实例管理（`main` + 由 macOS `launchd` / Linux `systemd` 托管的 `dev` 实例）、共享 SQLite 工作区迁移、脱敏诊断日志导出及 `forgecli` 工具，请查阅 **[运维与实例管理指南](../operations.md)**。

## 系统架构

Forge 将 React 前端与 Hono HTTP/SSE 后端打包为单源自托管服务，默认使用本地 SQLite 持久化。

```mermaid
flowchart LR
  Web["React Web 控制台"] --> UI["@forge/ui"]
  Web --> SDK["@forge/sdk"]
  SDK -->|HTTP| Routes["Hono 路由层"]
  Routes --> Orchestration["编排引擎"]
  Orchestration --> Core["@forge/core (.wf & DAG)"]
  Orchestration --> DB["@forge/db (Drizzle)"]
  DB --> SQLite[(SQLite)]
  Orchestration --> Execution["执行平面"]
  Execution --> CLI["本地 Agent CLI"]
  Execution --> API["模型 API"]
  Orchestration --> Realtime["实时事件流"]
  Realtime -->|SSE| Web
```

| 目录 | 职责 |
| --- | --- |
| `apps/forge` | 一体化 Web 控制台、Hono API 服务、编排与执行引擎 |
| `apps/forgecli` | 独立的本地 Agent 发现、注册与诊断 CLI 工具 |
| `packages/core` | `.wf` 解析器、DAG 规划、CLI 预设与工作流领域逻辑 |
| `packages/db` | SQLite 数据表定义、迁移与 Drizzle 数据访问层 |
| `packages/sdk` | 强类型 TypeScript API 客户端 |
| `packages/ui` | 共享 React 设计系统组件库 |
| `skills` | 内置 Forge Skills（`forge-workflow`、`loop-development`） |
| `examples` | 最小示例工作区（如 `dogfood-calculator`），用于任务冒烟验证 |
| `docs` | [系统架构](../../ARCHITECTURE.md)、[运维指南](../operations.md)、[效率基准](../efficiency.md)、[文档导航](../README.md) |

## 配置与安全边界

| 环境变量 | 说明 | 默认值 |
| --- | --- | --- |
| `PORT` | API 与内置 Web 控制台端口 | `8666` |
| `FORGE_HOST` | 服务监听地址（默认仅监听本机回环） | `127.0.0.1` |
| `FORGE_AUTH_TOKEN` | 服务端访问令牌（非回环监听时强制校验） | 自动生成于 `~/.forge/auth-token` |
| `FORGE_SQLITE_PATH` | SQLite 数据库文件路径 | `apps/forge/.forge/forge.sqlite` |
| `FORGE_WORKFLOWS_ROOT` | 自定义全局 `.wf` 工作流模板目录 | `~/.forge/workflows` |
| `FORGE_WEB_ASSETS_ROOT` | 自定义已构建 Web 静态资源目录 | 应用内置静态资源 |

> **当前状态与安全提示**：Forge 正处于快速演进阶段，定位为可信单用户自托管环境，当前仅实现本地 SQLite 存储（云端产物存储与其他 SQL 数据库暂未实现，API 与数据结构仍可能调整）。如需非本机访问，请务必在反向代理层配置 TLS 与访问控制，并妥善保护 SQLite 文件及宿主机账号。安全披露方式请见 [SECURITY.md](../../SECURITY.md)。

## 本地开发与测试

```bash
pnpm test          # 单元测试与脚本测试
pnpm typecheck     # 全仓库 TypeScript 类型检查
pnpm lint          # ESLint 与模块边界规范检查
pnpm build         # Turborepo 全量构建
```

运行 Playwright 端到端浏览器测试：

```bash
pnpm --filter @forge/forge exec playwright install chromium
pnpm --filter @forge/forge... build
pnpm --filter @forge/forge test:e2e
```

欢迎阅读 [CONTRIBUTING.md](../../CONTRIBUTING.md) 与 [ARCHITECTURE.md](../../ARCHITECTURE.md) 参与贡献。

## Star 与社区

如果 Forge 帮你减少了盯着 Agent 干活的时间、让 AI 交付更加可控可验证，欢迎点一颗 **⭐ Star** 支持我们——这能让更多开发者发现这个项目！

非常欢迎提交 Issue、分享 `.wf` 工作流模板与 Skill 集成，或直接发起 Pull Request。

## 开源协议

Forge 基于 [Apache License 2.0](../../LICENSE) 开源。
