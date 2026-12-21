<div align="center">
  <img src="./apps/forge/web/public/brand/forge-cat-logo-256.png" alt="Forge logo" width="88" />
  <h1>Forge</h1>
  <p>Give Forge a goal. Come back to review the results.</p>
  <p>
    <a href="./README.md">English</a> ·
    <a href="./README.zh-CN.md">中文</a>
  </p>
</div>

Forge is an early-stage, self-hosted platform for delivering work with AI. Its orchestration control plane
records Projects, Requirements, Tasks, Workflow Runs, Node Runs, Artifacts, and
acceptance decisions. Forge Server invokes a model API or runs an Agent CLI on
the server host.

The current implementation stores project records, workflow definitions, run
output and execution settings in SQLite on Forge Server. Cloud Artifact storage
and alternative SQL backends are not implemented.
APIs, the storage schema, and UI details may change.

![Forge Control Room in English](./docs/assets/forge-control-room-en.png)

![Forge Artifacts page in English](./docs/assets/forge-artifacts-en.png)

## Product direction

Our goal is to reduce the time people spend supervising agents. For a permissions
feature, a reviewer should be able to see which roles were implemented, which
access checks passed and which cases still need a decision.

Our four P0 priorities are to turn a short goal into an executable plan, use
failed checks to guide bounded repairs, connect each requirement to deliverables
and verification gaps, and resume unattended work safely after interruptions.
We measure progress by hands-on time, interventions, first-pass acceptance and
cost per accepted result. These are design goals. The current workflow is described below.

In the manual flow, a successful run leaves the task awaiting acceptance.
Explicitly starting Auto-Loop allows Forge to accept finished tasks and close
the requirement automatically. Use a human review node for mandatory sign-off.

After a restart, an active Auto-Loop can continue from a saved decomposition
or between tasks. If planning was interrupted or the planner needs clarification,
review the requirement and restart Auto-Loop. Completion notifications include
each task's run ID and count of nodes with verification records. Inspect the
node runs for the actual checks and results.

## Run from source

Requirements:

- Node.js 22+
- pnpm 9+

On macOS, use the management script from the repository root with Git and `lsof` installed.

```bash
pnpm install
./forge.sh doctor
./forge.sh start
```

Open `http://localhost:8666`. The Web console and API use the same port. A
health check is available at `http://localhost:8666/api/health`.

Run `./forge.sh` for an interactive menu or invoke a command directly.

| Command | Action |
| --- | --- |
| `./forge.sh status` | Show both instances, ports, health, PIDs and versions |
| `./forge.sh doctor` | Check tools, dependencies and instance status |
| `./forge.sh start` | Build and start the ordinary server in the background, or report its status if running |
| `./forge.sh restart` | Rebuild and restart the ordinary server |
| `./forge.sh stop` | Stop the ordinary server |
| `./forge.sh logs` | Show the last 100 background server log lines |
| `./forge.sh dev` | Switch to foreground watch mode until Ctrl+C |

The script manages loopback servers. Before stopping a server it checks process
identity and refuses to interrupt running Tasks or Workflow Runs. Pass the same
custom `PORT` to each command. A `-dirty` suffix indicates uncommitted changes
at build time. You can still run `pnpm start` or `pnpm --filter @forge/forge dev` in the foreground.

## Running multiple instances on macOS

Use a stable process on 18666 to develop Forge while testing local changes on 8666.
Each process serves its own Web client, API, agent execution and event stream.
Either can run alone. Stop the ordinary server before the initial database migration.

```sh
./forge.sh start --port 18666 --daemon
./forge.sh start --port 8666
./forge.sh restart                  # rebuild and restart 8666 only
./forge.sh status
```

Use `./forge.sh stop --daemon` or `./forge.sh restart --daemon` for the managed
process. One launchd service is supported. Additional ordinary instances can use
other free ports. The first managed start builds a standalone release from
Git HEAD, excluding uncommitted changes. Subsequent starts reuse it. A user
LaunchAgent starts it at login and restarts it after a crash.

The original `pnpm bootstrap:<command>` aliases are still available.

- `./forge.sh bootstrap status` checks health. `./forge.sh bootstrap logs` shows the last 100 log lines.
- `./forge.sh bootstrap stop` unloads the agent and disables login startup until the next start.
- `./forge.sh bootstrap upgrade` builds from HEAD. `./forge.sh bootstrap rollback` switches to the
  previous executable. Back up the database and check compatibility before switching.
  Rollback does not reverse schema migrations.
- Stop first to change the saved port with `FORGE_BOOTSTRAP_PORT=19666 ./forge.sh bootstrap start`.
  The ordinary server uses `PORT`. Keep the ports distinct.

### Shared workspace

Processes for the same user open `~/.forge/workspace.sqlite` and share projects,
models, Agent Bindings, Skills, templates, Requirements, Tasks, history and Artifacts.
Browser preferences remain per origin. A sibling `.instances` file tracks heartbeats,
execution locks and change notifications. One process schedules recurring work.
Another takes over when it exits. Control active tasks from the port that started them.
Other ports return 409 on conflicting actions. Stop checks are scoped to the selected process.

To migrate older independent or proxy-based instances, wait for work to finish, back up both
databases and run

```sh
./forge.sh stop
./forge.sh bootstrap share
./forge.sh start
```

`share` builds the first shared release with local source edits, including
uncommitted code. It reuses an existing shared database. On first migration it snapshots the ordinary database into
`~/.forge/bootstrap/data/workspace.sqlite` and retains both original databases.
If the bootstrap instance has unmatched projects, tasks or model data,
reconcile them before retrying. Reload both pages and reselect the project.
Upgrades require a committed release with sharing support. Rollback is limited
to installed shared releases.

Rebuilding 8666 updates both the local server and Web client. Versions must
use compatible schemas. For migration tests or changes with side effects use
a free port and a fresh database, for example
`PORT=28666 FORGE_SQLITE_PATH="$(mktemp -d)/test.sqlite" ./forge.sh dev`.
Never point test processes at the shared or original databases.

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

## Cost and quality

For direct tasks, configure multiple models and verification commands with smart
routing. Forge can use comparable runs in the same project to select an executor.
Open **Model routing and usage** to see first-pass verification rates and reported
tokens per verified run, including repairs. Token counts measure usage. Actual
charges depend on provider pricing. See the [routing rules](docs/task-collaboration.md) (Chinese).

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

Without workspace sharing, the source checkout uses this SQLite database by default.

```text
apps/forge/.forge/forge.sqlite
```

| Setting | Description | Default |
| --- | --- | --- |
| `PORT` | API and bundled Web server port | `8666` |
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
