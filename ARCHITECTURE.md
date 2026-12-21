# Forge architecture

Forge serves the bundled React app and Hono API on one origin. Start at
[app.ts](apps/forge/src/app.ts) for dependency wiring and [App.tsx](apps/forge/web/src/App.tsx)
for browser composition. The CLI discovers and manages local Agent configurations.

```mermaid
flowchart LR
  Web --> UI["@forge/ui"]
  Web --> SDK["@forge/sdk"]
  SDK -->|HTTP| Routes
  Routes --> Orchestration
  Orchestration --> Core["@forge/core"]
  Orchestration --> DB["@forge/db"]
  DB --> SQLite
  Orchestration --> Execution
  Execution --> CLI[Local CLI]
  Execution --> API[Model API]
  Orchestration --> Realtime
  Realtime -->|SSE| Web
```

## Trace a change

1. The Web client sends an action through [SDK methods](packages/sdk/src/api).
   [Routes](apps/forge/src/routes) validate input and invoke services. Keep request and response types in sync with [SDK types](packages/sdk/src/types).
2. Requirement planning produces an editable Decomposition Result. Confirming it creates Tasks.
   Direct Tasks can also enter through [Task Mode](apps/forge/src/routes/direct-task.ts).
3. [Workflow start](apps/forge/src/orchestration/workflow-start.ts) and the
   [runner](apps/forge/src/orchestration/task-workflow-runner.ts) coordinate Workflow Runs and Node Runs.
   [Core](packages/core/src/workflow) owns .wf parsing, DAG planning and domain transitions.
   [Execution](apps/forge/src/execution) invokes agents. [Workspace](apps/forge/src/workspace) manages Git and files.
4. [Repositories](packages/db/src/repositories) persist records. [Events](apps/forge/src/orchestration/events.ts)
   feed realtime updates. On reconnect the [task workspace](apps/forge/web/src/features/tasks/use-task-workspace.ts)
   reconciles state with the server.

## Web ownership

[useWorkbench](apps/forge/web/src/app/useWorkbench.ts) combines navigation, projects, planning, templates,
the task board, artifacts and settings. Keep state that survives page switches above the page components.
[useWorkbenchSync](apps/forge/web/src/app/useWorkbenchSync.ts) handles initial data loading and browser navigation.
The project, requirement and workflow action modules in the same directory coordinate changes across these groups.
For editing a requirement or browsing templates, start with the feature hooks
[useRequirementEditor](apps/forge/web/src/features/requirements/use-requirement-editor.ts) and
[useTemplateLibrary](apps/forge/web/src/features/workflows/use-template-library.ts).

## Module entry points

| Change | Start here | Responsibility |
| --- | --- | --- |
| Model configuration | [ModelConfigSettingsPanel](apps/forge/web/src/features/settings/ModelConfigSettingsPanel.tsx) | Cards and defaults. [useModelEditor](apps/forge/web/src/features/settings/use-model-editor.ts) owns drafts, connection tests and saves. |
| Task Mode | [TaskModeWorkspace](apps/forge/web/src/features/tasks/TaskModeWorkspace.tsx) | Thread selection, history and task actions. Both the header and follow-up composer open [TaskModelSwitcher](apps/forge/web/src/features/tasks/TaskModelSwitcher.tsx). |
| Git | [Git operations](apps/forge/src/workspace/git-workspace.ts) | Status, diff, checkout, revert and commit. [Discovery](apps/forge/src/workspace/workspace-discovery.ts) handles directory browsing and [command detection](apps/forge/src/workspace/verify-commands.ts) suggests checks. |
| Workflow Run | [Runner](apps/forge/src/orchestration/task-workflow-runner.ts) | Serializes scheduling and cancellation per run. [Node execution](apps/forge/src/orchestration/workflow-node-execution.ts) runs outside the scheduling lock. [Review and retry](apps/forge/src/orchestration/workflow-review.ts) prepare transitions inside the lock. |

## Dependency boundaries

Use workspace entry points. Core has no infrastructure dependencies. UI stays independent of application logic.
The SDK can use Core and stays independent of server internals. Only server code accesses the live SQLite database.
HTTP wiring depends on orchestration and execution. Neither imports routes.

Web pages compose features. Shared components have no feature dependencies. Cross-feature imports use
explicit public exports. See [lint rules](eslint.config.js), [ADRs](docs/adr/) and [development checks](CONTRIBUTING.md).
