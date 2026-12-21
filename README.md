<div align="center">
  <img src="./apps/forge/web/public/brand/forge-cat-logo-256.png" alt="Forge logo" width="88" />
  <h1>Forge</h1>
  <p>AI work orchestration control plane.</p>
  <p>
    <a href="./README.md">English</a> ·
    <a href="./README.zh-CN.md">中文</a>
  </p>
</div>

Forge is an early-stage, self-hosted control plane for organizing AI work. It
records Projects, Requirements, Tasks, Workflow Runs, Node Runs, Artifacts, and
acceptance decisions. Forge Server invokes a model API or runs an Agent CLI on
the server host.

The current implementation stores project records, workflow definitions, run
output and execution settings in SQLite on Forge Server. Cloud Artifact storage
and alternative SQL backends are not implemented.
APIs, the storage schema, and UI details may change.

![Forge Control Room in English](./docs/assets/forge-control-room-en.png)

![Forge Artifacts page in English](./docs/assets/forge-artifacts-en.png)

## Run from source

Requirements:

- Node.js 22+
- pnpm 9+

Install dependencies and start Forge:

```bash
pnpm install
pnpm start
```

Open `http://localhost:3001`. The Web console and API use the same port. A
health check is available at `http://localhost:3001/api/health`.

For development watch mode:

```bash
pnpm --filter @forge/forge dev
```

The browser URL remains `http://localhost:3001`.

## Current workflow

```text
Requirement
  -> Decomposition Result
  -> Tasks
  -> Task Workflow Runs
  -> Node Runs
  -> Artifacts
  -> review / retry / accept
```

The current release supports:

- creating and selecting Projects;
- creating Requirements and generating editable Decomposition Results;
- generating Tasks from a confirmed decomposition;
- importing task-scope `.wf` Workflow Files;
- starting Task Workflow Runs and inspecting Node Runs;
- viewing process output and Artifacts;
- retrying Workflow Nodes and accepting Task or Requirement output;
- configuring model providers and local Agent Bindings.

The Workflow engine is DAG-based and uses node-local retries. Arbitrary loops,
`goto`, and runtime node generation are outside the current model.

## Reviewing deliveries

Open **Needs attention** to review direct Tasks and workflow decisions. When
all linked Tasks finish, review the Requirement together with the latest run
and verification records for each Task. Acceptance saves the reviewed run and
node revisions. Stopping Auto-Loop leaves in-flight results for manual review.
Independent Model API Tasks can run in pairs without command or human gates.
In the Task composer, **Auto by goal** previews the strategy before submission.

GitHub PR rules require the **Direct Task accepted** event. Recreate older
rules to opt in. Use an isolated worktree without a local snapshot, based on
the target branch tracked under origin. Forge publishes the verified tree only,
without switching the project branch or staging local edits.

## Automations

Open Automations in the Task Mode sidebar to schedule a project goal. Set the
interval in minutes and choose when to receive alerts. The first run follows
one interval unless you select Run now. Keep Forge Server running. It combines
missed intervals into one run and prevents overlapping runs of the same automation.

The default read-only mode saves proposals in run history. Dismiss a proposal
or turn it into a Task or a Requirement with a workflow template. Report mode
skips decisions. Model API runs are text-only. File access and live research
require a workspace and a capable Codex or Claude Code installation. Scheduled
edits require explicit authorization. Interrupted writes pause the schedule.
Check the workspace before resuming.

For Feishu alerts, subscribe to Automation notification under Settings →
Project automation. Reports may include project content. Deleting an automation
also deletes its history.

## Connect agents

Configure the model or local CLI in the Web console. For local execution,
install the Agent CLI on the machine running Forge Server and make it available
to the server process. A remote Bridge is planned for separate machines.

Optionally, use `forgecli` to discover executables and manage its local Agent
registry. The registry is independent of the Web console's execution settings.

```bash
pnpm build:forgecli
apps/forgecli/dist/index.js doctor
apps/forgecli/dist/index.js agent discover
apps/forgecli/dist/index.js agent add codex --preset codex
apps/forgecli/dist/index.js agent list
```

The registry defaults to `~/.config/forgecli/state.json`. Set `FORGECLI_HOME`
to choose the directory containing `state.json`.

## Workflow Files

Forge imports `.wf` files as Workflow Templates. A Workflow File can declare
Workflow Nodes, inputs, outputs, dependencies, Skills, Artifacts, Agent roles,
Exit Criteria, retry instructions, and optional human review.

Example templates are available through the Web console. Parsing, validation,
DAG planning, and workflow state transitions live in `packages/core`.

## Repository layout

[Architecture](ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md) · [Documentation](docs/README.md)

| Path | Purpose |
| --- | --- |
| `apps/forge` | Forge Web console and API server |
| `apps/forgecli` | Local Agent discovery, registration and diagnostics |
| `packages/core` | `.wf` parsing, DAG planning, output normalization, and workflow domain logic |
| `packages/db` | SQLite and Drizzle data access |
| `packages/sdk` | TypeScript client SDK |
| `packages/ui` | Shared React UI components |
| `docs/adr` | Architecture decision records |

## Data and configuration

The default SQLite database is:

```text
apps/forge/.forge/forge.sqlite
```

| Setting | Description | Default |
| --- | --- | --- |
| `PORT` | API and bundled Web server port | `3001` |
| `FORGE_HOST` | Server listen address | `127.0.0.1` |
| `FORGE_AUTH_TOKEN` | Server token; generated under `~/.forge/auth-token` when omitted | generated |
| `FORGE_WEB_ASSETS_ROOT` | Directory containing built Web assets | bundled app assets |
| `FORGE_SQLITE_PATH` | SQLite database file path | `apps/forge/.forge/forge.sqlite` |

Non-loopback listeners require the server token. Put TLS and additional network
access controls in front of any remote deployment.

Provider API keys are stored unencrypted in the Forge Server SQLite database.
Their values are omitted from settings API responses after saving. Protect the
database, its backups, the host account, and generated Artifacts.

For the deployment boundary and private vulnerability reporting process, read
[SECURITY.md](./SECURITY.md).

## Current limitations

- SQLite is the only implemented database backend.
- Artifact and run output are stored by the Forge Server; Cloud Artifact storage
  is not implemented.
- APIs and persisted data structures are not yet stable.
- Agent Connector coverage and Exit Criteria behavior are still evolving.

## Development checks

```bash
pnpm test
pnpm typecheck
pnpm build
pnpm lint
```

Focused checks:

```bash
pnpm --filter @forge/forge exec vitest run tests/integration web/src/App.test.tsx
pnpm --filter @forge/db exec vitest run src/repositories/project-repository.test.ts
pnpm --filter @forge/sdk exec vitest run src/api/api-paths.test.ts
pnpm --filter @forge/forge typecheck
```

Run the browser test against a fresh build. Install Chromium once per Playwright version.

```bash
pnpm --filter @forge/forge exec playwright install chromium
pnpm --filter @forge/forge... build
pnpm --filter @forge/forge test:e2e
```

## License

Forge is licensed under the [Apache License 2.0](./LICENSE).
