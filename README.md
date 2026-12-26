<div align="center">
  <img src="./apps/forge/web/public/brand/forge.svg" alt="Forge logo" width="92" />
  <h1>Forge</h1>
  <p><strong>Give Forge a goal. Come back to review the results.</strong></p>
  <p>
    Self-hosted AI work orchestration control plane for coding agents and model APIs.<br />
    Turn short goals into verified tasks, run 10+ local CLIs &amp; LLM providers in parallel, and accept deliverables with evidence.
  </p>

  <p>
    <a href="https://github.com/jonaxliang/forge/stargazers"><img src="https://img.shields.io/github/stars/jonaxliang/forge?style=flat-square&logo=github&color=ff7b29" alt="GitHub Stars" /></a>
    <a href="https://github.com/jonaxliang/forge/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/jonaxliang/forge/ci.yml?branch=master&style=flat-square&logo=githubactions&logoColor=white&label=CI" alt="CI" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-3b82f6?style=flat-square" alt="Apache-2.0 License" /></a>
    <img src="https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22+" />
    <img src="https://img.shields.io/badge/TypeScript-5.7%2B-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Self--Hosted-SQLite-0f172a?style=flat-square&logo=sqlite&logoColor=white" alt="Self-Hosted SQLite" />
  </p>

  <p>
    <strong>English</strong> ·
    <a href="./docs/i18n/README.zh-CN.md">简体中文</a> ·
    <a href="./docs/i18n/README.ja.md">日本語</a> ·
    <a href="./docs/i18n/README.fr.md">Français</a> ·
    <a href="./docs/i18n/README.ko.md">한국어</a> ·
    <a href="./docs/i18n/README.es.md">Español</a> ·
    <a href="./docs/i18n/README.de.md">Deutsch</a>
  </p>
</div>

---

<p align="center">
  <img src="./docs/assets/forge-task-mode-en.webp" alt="Forge Task Mode with isolated worktree verification and live Local CLI quota bars" width="100%" />
</p>

## Why Forge?

Running coding agents in scattered terminal tabs works for one-off prompts, but breaks down as soon as you manage multi-step requirements, parallel tasks, verification loops, quota limits, and code reviews.

**Forge** sits above your existing coding CLIs and model APIs as a **single-port, self-hosted control plane**:

- **Goal → Plan → Verified Deliverable** — Describe a short Requirement, review the editable Decomposition Result, execute Tasks across agents, and accept final Artifacts backed by test and check evidence.
- **Bounded Self-Repair, Not Runaway Loops** — Feed failed verification commands and unmet Exit Criteria back to the agent within explicit retry limits and budgets. Execution completion and human acceptance stay strictly separate.
- **Git Worktree Isolation & Safe 3-Way Merge** — Run tasks in isolated Git worktrees without touching your working tree. Inspect diffs, merge cleanly against the task's starting snapshot, surface conflicts safely, and optionally open GitHub PRs on acceptance.
- **Bring Every Agent You Already Use** — Orchestrate **10+ local Agent CLIs** (Claude Code, Codex CLI, Antigravity CLI, Gemini CLI, OpenCode, Cursor Agent, and more) alongside **10 Model API providers** from one workspace — with live CLI plan quota bars, session resumption, and multimodal image attachments.

## Key Capabilities

### 1. Two Modes, One Workspace
- **Task Mode** — Fast, thread-based execution for day-to-day engineering: attach up to 4 images per message, inspect codebases in read-only mode, track prioritized checklists across turns, switch agents mid-thread, and apply verified worktree patches in one click.
- **Workflow Mode** — Structured delivery for larger goals (`Requirement → Decomposition Result → Tasks → Workflow Runs → Node Runs → Artifacts`). Start with **Smart workflow** planning or pin a reusable **Predefined workflow** template, and opt into **Auto-Loop** when you want unattended end-to-end execution.

<p align="center">
  <img src="./docs/assets/forge-control-room-en.webp" alt="Forge Workflow Mode overview showing Requirements and Linked Tasks" width="100%" />
</p>

### 2. Declarative `.wf` DAG Workflows
Define multi-step pipelines with sequential or parallel (`∥`) branches, Skill bindings, Agent roles, typed Artifacts, Exit Criteria, retry instructions, and model or human review gates. Forge ships with **6 built-in system templates** covering software changes, bug fixes, research & writing, creative writing, option comparisons, and release notes — plus a visual DAG previewer.

<p align="center">
  <img src="./docs/assets/forge-workflows-en.webp" alt="Forge visual DAG Workflow Preview for the Software Change template" width="100%" />
</p>

<details>
<summary><strong>See an example <code>.wf</code> workflow definition</strong></summary>

```yaml
name: "Software change"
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
        - Plan names target files, risks, and the narrow verification path.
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
        - Patch implements the Task without unrelated refactors.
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
        - Verification output lists commands run and any skipped checks.
```

</details>

### 3. Skills, Automations, Routing & Observability
- **Auto-Discovered Skills Library** — Import Skills from URLs or ZIP archives, or automatically discover workspace Skills from `.forge/skills`, `.agents/skills`, and `.claude/skills` with `Workspace > Project > Global` precedence.
- **Scheduled Automations** — Schedule recurring project goals at fixed intervals with overlap protection, missed-run coalescing, read-only proposal mode by default, and optional Feishu alerts.
- **Smart Routing & Cost/Quality Analytics** — Track first-pass verification rates and reported tokens per verified run (including repair attempts) to choose the smallest capable model or team.
- **Live Local CLI Quotas** — Monitor remaining Codex CLI and Antigravity CLI plan quota windows right in the Task Mode sidebar so you never hit a rate limit blindly.
- **Resume Safely After Interruptions** — Resume failed sequential tasks from the failed step without replaying completed steps, and continue active Auto-Loops after server restarts from persisted SQLite state.

## Supported Agents & Providers

| Local Agent CLIs (10 presets + Custom) | Model API Providers (10 built-in) |
| --- | --- |
| **Claude Code** (`claude`) — streaming + session resume | **OpenAI** |
| **Codex CLI** (`codex`) — streaming + session resume + quota | **Anthropic** |
| **Antigravity CLI** (`agy`) — streaming + session resume + quota | **Google Gemini** |
| **Gemini CLI** (`gemini`) | **DeepSeek** |
| **OpenCode** (`opencode`) | **Mistral** |
| **Cursor Agent** (`cursor`) | **Groq** |
| **DeepSeek Harness** (`dsh`) — streaming + session resume | **OpenRouter** |
| **Pi Coding Agent** (`pi`) | **Ollama** (local) |
| **TRAE CLI** (`traecli`) | **LM Studio** (local) |
| **GitHub Copilot CLI** (`copilot`) + **Custom CLI** | **OpenAI-compatible** endpoints |

## Quick Start

### Prerequisites
- **Node.js 22+**
- **pnpm 9+**
- **Git** (and `lsof` on macOS/Linux for `./forge.sh`)

### Run locally in 60 seconds

```bash
git clone https://github.com/jonaxliang/forge.git
cd forge
pnpm install
./forge.sh doctor
./forge.sh start
```

Open **[http://localhost:8666](http://localhost:8666)** — both the React Web console and Hono API run on the same port (health check: `http://localhost:8666/api/health`).

Next:
1. Open **Settings → Model settings** to connect an installed Local Agent CLI or add a Model API key.
2. Create a Project (bind an existing Git repo or let Forge create a default folder under `~/.forge/workspaces/`).
3. Start a thread in **Task Mode** or draft a **Requirement** in **Workflow Mode**.

### Everyday `./forge.sh` commands

```bash
./forge.sh                  # interactive instance manager menu
./forge.sh status           # inspect all configured instances
./forge.sh start main --watch  # run in foreground watch mode
./forge.sh restart main     # rebuild and restart local checkout
./forge.sh logs main        # tail recent server logs
./forge.sh stop main        # safely stop when idle
```

For multi-instance setup (`main` + managed `launchd`/`systemd` `dev` instance), shared SQLite workspace migration, diagnostic log exports, and `forgecli` usage, read the **[Operations & Instance Management Guide](./docs/operations.md)** (Chinese).

## Architecture

Forge bundles the React frontend and Hono HTTP/SSE server into a single self-hosted origin backed by local SQLite.

```mermaid
flowchart LR
  Web["React Web Console"] --> UI["@forge/ui"]
  Web --> SDK["@forge/sdk"]
  SDK -->|HTTP| Routes["Hono Routes"]
  Routes --> Orchestration["Orchestration Engine"]
  Orchestration --> Core["@forge/core (.wf & DAG)"]
  Orchestration --> DB["@forge/db (Drizzle)"]
  DB --> SQLite[(SQLite)]
  Orchestration --> Execution["Execution Plane"]
  Execution --> CLI["Local Agent CLIs"]
  Execution --> API["Model APIs"]
  Orchestration --> Realtime["Event Stream"]
  Realtime -->|SSE| Web
```

| Path | Responsibility |
| --- | --- |
| `apps/forge` | Integrated Web console, Hono API server, orchestration & execution |
| `apps/forgecli` | Standalone local Agent discovery, registration, and diagnostics CLI |
| `packages/core` | `.wf` parser, DAG planner, CLI presets, and workflow domain logic |
| `packages/db` | SQLite schema, migrations, and Drizzle repositories |
| `packages/sdk` | Typed TypeScript API client |
| `packages/ui` | Shared React design system components |
| `skills` | Built-in Forge Skills (`forge-workflow`, `loop-development`) |
| `examples` | Minimal sample workspaces (e.g. `dogfood-calculator`) for smoke-testing tasks |
| `docs` | [Architecture](./ARCHITECTURE.md), [Operations](./docs/operations.md) (Chinese), [Efficiency Benchmark](./docs/efficiency.md) (Chinese), [ADRs](./docs/adr/README.md) (Chinese) |

## Configuration & Security

| Environment Variable | Description | Default |
| --- | --- | --- |
| `PORT` | API and bundled Web server port | `8666` |
| `FORGE_HOST` | Server listen address (loopback by default) | `127.0.0.1` |
| `FORGE_AUTH_TOKEN` | Server auth token (required for non-loopback) | auto-generated in `~/.forge/auth-token` |
| `FORGE_SQLITE_PATH` | Path to SQLite database file | `apps/forge/.forge/forge.sqlite` |
| `FORGE_WORKFLOWS_ROOT` | Override global `.wf` workflow templates directory | `~/.forge/workflows` |
| `FORGE_WEB_ASSETS_ROOT` | Override built Web assets directory | bundled app assets |

> **Status & Security Boundary**: Forge is an actively evolving, single-user self-hosted platform backed by local SQLite (cloud artifact storage and alternative SQL backends are not implemented yet, and APIs/schemas may evolve). Always place TLS and access controls in front of non-loopback deployments and protect your SQLite file and host account. See [SECURITY.md](./SECURITY.md) for details and private vulnerability reporting.

## Development

```bash
pnpm test          # unit & script tests
pnpm typecheck     # TypeScript type checks across the monorepo
pnpm lint          # ESLint + module boundary rules
pnpm build         # full Turborepo build
```

Run end-to-end Playwright browser tests against a fresh build:

```bash
pnpm --filter @forge/forge exec playwright install chromium
pnpm --filter @forge/forge... build
pnpm --filter @forge/forge test:e2e
```

See [CONTRIBUTING.md](./CONTRIBUTING.md), [ARCHITECTURE.md](./ARCHITECTURE.md), and [CHANGELOG.md](./CHANGELOG.md) to get started with contributions.

## Star & Community

If Forge helps you spend less time babysitting agents and more time shipping verified work, please consider **starring the repository** — it helps other builders discover the project!

Issues, workflow templates, Skill integrations, and pull requests are always welcome.

## License

Forge is open-source software licensed under the [Apache License 2.0](./LICENSE).
