<div align="center">
  <img src="./apps/forge/web/public/brand/forge.svg" alt="Forge logo" width="88" />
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

In the manual flow, a successful run leaves the task awaiting confirmation.
**Mark complete** confirms the reviewed result and can trigger configured task publishers.
Direct edits already affect the project directory. For isolated work, choose **View file changes**
or select **Apply to project and complete** in the task header to review and apply the patch before completing the task.
When both sides edited a file, Forge uses Git to merge the changes against the task's starting snapshot.
If conflicts remain, Forge lists the affected files and leaves the entire patch unapplied.
**Mark complete only** leaves the patch in the isolated directory. Use **Apply to project** in the header to apply it later.
For a failed sequential task with a saved plan, **Resume failed step** keeps successful steps and
retries the failed step in the same run, with the original checks and remaining budget.
Check for side effects before retrying. **Restart from beginning** starts a new run.
For runs without a saved plan, **Check changes and retry** starts a new run after a timeout.
Applying a patch does not commit it. Requirement acceptance remains a separate decision.
For saved requirements, choose **Start requirement** to preview a plan by default or select immediate execution.
**Confirm and run** saves your plan edits first. If saving fails, the drafts stay open and execution waits.
The Requirements page lists the newest goals first. Editing an older Requirement keeps its place.
During acceptance, use **Preview output** for earlier Tasks and open the final Artifact by its filename.
Press Escape to return from a preview to the review. If acceptance fails, the dialog shows the error and stays open.
For legacy requirements, explicitly starting Auto-Loop allows Forge to accept finished tasks and close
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

On macOS and Linux, use the management script from the repository root with Git and `lsof` installed.

```bash
pnpm install
./forge.sh doctor
./forge.sh start
```

Open `http://localhost:8666`. The Web console and API use the same port. A
health check is available at `http://localhost:8666/api/health`.

## Managing Forge instances

Run `./forge.sh` for the interactive menu. Enter an instance number to manage it
or type `r1` to restart the first instance directly. If a restart, upgrade or
rollback fails, the menu shows the cause and refreshed service status above
the prompt. Check the reported version even if the service is healthy.
Restarting rebuilds local
source or follows local Git HEAD for managed instances by default. The repository ships
[`forge.instances.json`](forge.instances.json) with two instances. `main` (8666)
builds the checkout and runs in the background. `dev` (18666) runs a stable
release under macOS launchd or Linux systemd user services (with a detached daemon fallback when systemd is unavailable) so it can manage development while you rebuild
`main`. Stop the original server before the first database migration.

```sh
./forge.sh status                 # all configured instances
./forge.sh start                  # default instance (main initially)
./forge.sh restart main           # rebuild and restart only main
./forge.sh logs main              # last 100 lines per active log
./forge.sh export-logs main       # private temporary .jsonl.gz for review
./forge.sh export-logs dev        # same for the managed instance
./forge.sh stop main
./forge.sh start main --watch     # foreground, Ctrl+C to stop
./forge.sh start dev
./forge.sh restart dev            # rebuild only if the local commit changed
./forge.sh restart dev --restart-policy installed  # reuse the installed release once
./forge.sh upgrade dev            # build a fresh release from HEAD
./forge.sh rollback dev           # switch to the previous release
./forge.sh doctor
```

### Personal configuration

The first edit creates a full copy in `forge.instances.local.json` at the
repository root. This Git-ignored file takes precedence over the tracked file.
Back it up and move it aside to restore repository defaults. Stop affected
instances before changing ports, workspaces or runtimes.

```sh
./forge.sh instance list
./forge.sh instance add preview --port 28666 --workspace sandbox
./forge.sh instance edit preview --name Preview --port 29666
./forge.sh instance add stable --runtime managed --port 38666
./forge.sh instance edit stable --restart-policy installed
./forge.sh instance default preview
./forge.sh instance default main
./forge.sh instance remove preview
./forge.sh config edit            # VISUAL, EDITOR or vi
./forge.sh config validate
```

Use lowercase IDs starting with a letter, followed by letters, digits or
hyphens (48 characters total). Ports must be unique integers from 1024 to
65535. The supported source/runtime pairs are `local/background` (default)
and `release/managed` (`--runtime launchd` and `systemd` remain accepted aliases). The first managed start builds Git HEAD without local
changes. Later starts reuse that release. Each service starts at login and
after crashes until stopped. Back up data before upgrading or rolling back.
Rollback does not reverse migrations.

Managed instances default to `restartPolicy: "head"` for manual restarts in the
menu and CLI. A changed local HEAD triggers a build before the old service stops.
This excludes uncommitted changes and does not fetch remote commits. Set the policy
to `installed` to keep the installed version across restarts, including after a
rollback. The `upgrade` command always rebuilds HEAD.

Each new instance has separate release state in
`.forge/instances/<id>/`. Removing a registration keeps these files and data.
The reserved `dev` service retains the original service label, installation
and default workspace. The aliases `./forge.sh bootstrap <action>`,
`pnpm bootstrap:<action>` and `--daemon` still select it. `./forge.sh dev`
runs watch mode on `main`. Use `--port` or `PORT` consistently for temporary
local overrides. The script checks loopback process identity and refuses to
interrupt running Tasks or Workflow Runs. A `-dirty` revision indicates local edits.

Forge writes diagnostics to `~/.forge/logs/<port>/events.jsonl` on startup,
including foreground runs. Each port keeps five segments of about 5 MiB each.
The background and managed launchers also redirect raw stdout and stderr to
`server.log` there. Older logs remain at their original locations.
The new paths take effect when each instance starts with the updated code.

To report an issue, note the time, port and the response's `X-Request-Id`.
Choose **导出诊断日志** in the instance menu or use `export-logs` above.
The command prints the local archive path and never uploads it. Inspect it with
`gzip -dc <archive> | less` before sharing. It includes retained events for
all projects on that port, with UTC timestamps, request and entity IDs,
route templates, status, timing, retries, Git summaries and error categories.
It excludes raw console output, conflict filenames, headers, query strings,
request bodies, prompts, model output and raw exceptions. Keep the original
log directory private. Raw console output is outside the rotation policy.

Instances share the `default` database unless a different workspace ID is
specified. Matching custom IDs share `.forge/workspaces/<id>/workspace.sqlite`
in this checkout. A workspace separates SQLite data only. Local builds still
share build output, and server configuration and Skills may be shared.

### Shared workspace

After migration, instances using `default` open `~/.forge/workspace.sqlite` and share projects,
models, Agent Bindings, Skills, templates, Requirements, Tasks, history and Artifacts.
Browser preferences remain per origin. A sibling `.instances` file tracks heartbeats,
execution locks and change notifications. One process schedules recurring work.
Another takes over when it exits. Control active tasks from the port that started them.
Other ports return 409 on conflicting actions. Stop checks are scoped to the selected process.

To migrate older independent or proxy-based instances, wait for work to finish, back up both
databases and run

```sh
./forge.sh stop main
./forge.sh share dev
./forge.sh start main
```

`share` builds the first shared release with local source edits, including
uncommitted code. It reuses an existing shared database. On first migration it snapshots the ordinary database into
`~/.forge/bootstrap/data/workspace.sqlite` and retains both original databases.
If the development service has unmatched projects, tasks or model data,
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
Enable **Dynamic execution strategy** under **Settings → Model settings → Execution guardrails and dynamic strategy**
to preview **Auto by goal** and allow history-based model selection in smart teams. It is off by default.

GitHub PR rules require the **Direct Task accepted** event. Recreate older
rules to opt in. Use an isolated worktree without a local snapshot, based on
the target branch tracked under origin. Forge publishes the verified tree only,
without switching the project branch or staging local edits.

For quick smart-team Tasks in a shared Git directory, Forge compares the files
changed during execution with later edits. If only other files changed, run
the configured checks again and confirm completion without repeating planning,
implementation or model review. Changes to delivered files, missing evidence
or required browser checks still require a new run.

## Project directories

When creating a Project, specify a case-sensitive Project ID (`shortId`) for task links
or leave it blank to generate one. Use up to 64 ASCII letters, digits or hyphens, starting with a letter or digit.
Leaving the directory blank during creation or confirming **Use default folder** in Task Mode
creates a folder such as `~/.forge/workspaces/Demo` on the server. If taken, Forge tries
`Demo-2`, `Demo-3` and so on. Existing files stay in place. In **Browse Folders**,
**Create and open** creates the folder immediately. Save to bind it to the Project.
Select an existing Git
repository for Git features. The picker remembers the last five saved paths in
this browser. Clearing history or unlinking a folder leaves files intact.
API clients can request a new folder with `createWorkspace: true` on create or update.

## Task Mode

New Tasks use saved task model choices first, then a ready model matching the Project executor.
Search by task number, title, message, model or status. Batch runs include only queued Tasks
in the current results. Creating a Task clears the search and filter so the new thread is visible.

Choose **Inspect project** in an empty composer, edit the scope and run with a read-only capable CLI.
The task checklist tracks priority bullets such as `- [P0] Missing guard` across runs in this thread.
To compare with an earlier checklist in this project, choose **Compare with**. This copies findings only.
Select findings or type “Implement all” to review the scope before enabling edits. A simple solo task
can use another agent for that implementation run. Pin decisions in the checklist to carry them across
models. Use **Recheck** to compare findings with the current workspace. Model reports do not constitute
acceptance. Check the evidence before accepting.

Antigravity CLI (agy) supports streamed results and named session resumption on eligible quick follow-ups.
Its plan mode can write files, so use a read-only capable CLI or Model API for inspections.

## Task images

Paste images or choose **Add image** in a new task or follow-up. Each message accepts up to four PNG, JPEG or WebP files of up to 5 MiB each. Sending stores images in SQLite under the project. Execution and review receive up to four recent images. Resumed CLI sessions receive only new images.

Forge sends native attachments to model APIs, TRAE CLI, Codex CLI, Claude Code, Pi and OpenCode. Other CLIs receive temporary image paths in the prompt. Forge removes these files when the process ends. Image analysis requires a vision-capable model and, for path-based input, a tool that can read the files.

## Automations

Open Automations in the Task Mode sidebar to schedule a project goal. Set the
interval in minutes and choose when to receive alerts. The first run follows
one interval unless you select Run now. Keep Forge Server running. It combines
missed intervals into one run and prevents overlapping runs of the same automation.

The default read-only mode saves proposals in run history. Dismiss a proposal
or turn it into a Task or a Requirement with a workflow template. Report mode
skips decisions. Model API runs are text-only. Workspace access and live
research require a workspace and a read-only capable Local CLI installation.
Scheduled edits require explicit authorization. Interrupted writes pause the
schedule. Check the workspace before resuming.

For Feishu alerts, subscribe to Automation notification under Settings →
Project automation. Reports may include project content. Deleting an automation
also deletes its history.

## Settings

Open `/settings?section=model` to manage models and execution timeouts.
Open the Extension library at `/settings?section=skills` to import a Skill from
a link or ZIP archive, or inspect read-only Skills discovered automatically from
`<workspace>/.forge/skills`, `<workspace>/.agents/skills` and
`<workspace>/.claude/skills`. Smart workflow planning and Workflow Nodes with
`uses: ["skill:..."]` resolve Skills in `Workspace > Project > Global` order.
Copying a source URL omits credentials, query parameters and fragments. Refresh
uses the original link. The MCP and Plugin tabs let you save, edit and remove
addresses and descriptions per Project. These entries do not install software,
connect to services or change CLI settings. Forge asks for confirmation
before deleting a Skill or model configuration. Refresh and browser history
preserve the selected section.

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

New requirements default to **Smart workflow**. The planner selects a sequence of analysis, research, implementation, writing, verification and review steps. All tasks in a requirement share those steps. **Predefined workflow** pins a selected template at creation. Save a draft, preview the plan or start immediately. Both flows wait for human acceptance before closing.

After acceptance, use **Save as template** on the Requirements page to reuse the steps of a smart workflow. The template excludes task details, task dependencies, outputs and permissions. Choose the same scope as when creating, importing or copying a workflow.

| Scope | Definition | Availability |
| --- | --- | --- |
| Current project (default) | `<project>/.forge/workflows/*.wf` | Shared by projects pointing at that directory. Can be tracked in Git |
| Global | `~/.forge/workflows/*.wf` | All projects for this OS user. Override with `FORGE_WORKFLOWS_ROOT` on the server |
| System template | `apps/forge/workflows/*.wf` | Read-only, bundled at build time. Use **Save a copy** to customize |

On startup Forge migrates SQLite task templates once to project or global `.wf` files. Retired requirement definitions go into the corresponding `archive/` directory. Triggers follow the new files or are disabled for archived definitions. Existing requirements and runs keep their original snapshots. Deleting a migrated file will not recreate it on restart.

The library supports scope filters. Projects without a directory default to global storage. If a bound directory becomes unavailable, saving fails without changing scope. Refresh after external file edits. Use `version: "1.1"` and `scope: task`. Imports, copies and renames normalize the definition to formatted JSON compatible with YAML, dropping comments and original formatting. Renaming from Forge keeps the filename stable. Check automation references before moving files manually. Review external templates for verification commands before use.

Execution snapshots remain in SQLite (`workflow_files.definition`). Predefined workflows freeze the selected definition when creating a requirement. Smart workflows only create a file when explicitly saved. Upgrade all instances sharing a database together.

Forge imports `.wf` files as Workflow Templates. A Workflow File can declare
Workflow Nodes, inputs, outputs, dependencies, Skills, Artifacts, Agent roles,
Exit Criteria, retry instructions, and optional human review.

The Templates page includes six system examples covering software changes,
bug fixes, research and writing, creative writing, option comparisons and release
notes. Choose **Preview** and select a node to inspect its dependencies, files,
review mode, retries and Exit Criteria. Steps separated by ∥ can run in parallel.
For example, Option comparison evaluates features and costs independently
before combining them into a recommendation.

Parsing, validation, DAG planning, and workflow state transitions live in
`packages/core`.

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
