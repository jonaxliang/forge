# Forge agent guide

Forge is the AI work orchestration control plane. Harness is the execution plane.
Use the [README](README.md) for shipped behavior, [architecture](ARCHITECTURE.md)
for dependencies and [terminology](docs/terminology.md) for product copy.
The planning flow is Requirement → Decomposition Result → Task → Workflow Run
→ Node Run → Artifact. Preserve Workflow Node, Exit Criteria and Artifact Version
as distinct concepts. See the [docs index](docs/README.md) for design proposals.

## Product direction

Give Forge a goal and come back to review the results. Prioritize delivery of
the whole Requirement and minimize the time people spend supervising agents.
Keep these P0 goals in scope when changing orchestration or user flows.

- Turn a short goal into executable Tasks using project defaults. Ask only for
  decisions that materially change scope, authorization or acceptance.
- Feed failed checks back into bounded repair attempts and verify the new result.
  Respect budgets, retry limits and human review gates.
- Link acceptance decisions to Artifact Versions, evidence and remaining gaps.
  Preserve separate execution and acceptance states. Only explicit Auto-Loop
  authorization permits automatic acceptance and closure.
- Resume unattended work from persisted state. Avoid replaying completed work
  or repeating unsafe side effects. Surface blockers and required decisions.

Evaluate changes by hands-on time, interventions, first-pass acceptance and
cost per accepted result. Prefer reusing existing Harness capabilities.

Treat delivery efficiency as a P0 product requirement. For the same goal,
workspace snapshot and acceptance criteria, aim to beat the native Agent CLI
on total tokens, reported cost and elapsed time without lowering acceptance.
Include failed attempts, planning, review and repairs. Keep missing usage
unknown. Prefer the smallest capable team, reuse valid context and run required
checks. Never trade away permissions, evidence or review gates for speed.
Use the [efficiency benchmark](docs/efficiency.md) before claiming savings.

## Find the owner

Read the listed local instructions before editing the corresponding area, even
when starting from the repository root. Apply them together with this guide.

| Change | Entry point | Additional guidance |
| --- | --- | --- |
| React Web | apps/forge/web/src/features | [Web](apps/forge/web/AGENTS.md) |
| Shared UI | packages/ui/src | [Web](apps/forge/web/AGENTS.md) and [UI spec](docs/forge-ui-spec.md) |
| HTTP, execution, SSE | apps/forge/src/app.ts | [Server](apps/forge/src/AGENTS.md) |
| Workflow engine | packages/core/src/workflow | [Core](packages/core/AGENTS.md) |
| Schema, persistence | packages/db/src | [Database](packages/db/AGENTS.md) |
| API client | packages/sdk/src/api and types | [Server contract](apps/forge/src/AGENTS.md) |
| Agent discovery | apps/forgecli/src | Test parsing, configuration writes and diagnostics |

## Working rules

- Forge is a new product. Default to the current design and skip backward
  compatibility unless the owner requests it. Update callers, tests and docs
  together. Prefer a one-time migration for existing user data. If there is a
  concrete reason to retain an old interface or format, ask the owner before
  adding compatibility code. The data safety rules below still apply.
- Brand mark: always use the canonical Forge black cat with hammer mark
  (`apps/forge/web/public/brand/forge.svg` / `/brand/forge.svg`, its semantic
  SVG variants `/brand/forge-{guide,info,thinking,success,warning,blocked}.svg`,
  and `/brand/forge-touch.png` for touch icons) wherever a Forge logo, icon or
  mascot cue is shown. Never reintroduce or reference the retired yellow/orange
  cat assets.

- Read callers, tests and existing changes first. State important assumptions and define how to verify the result.
- Prefer small changes using existing helpers. Avoid speculative abstractions, incidental cleanup and unrelated formatting.
- Use public workspace exports and Zod at structured boundaries. Respect [ESLint dependency rules](eslint.config.js).
- Use NodeNext ESM with relative `.js` imports in server, CLI and workspace packages.
- Use pnpm and Turborepo. See [contributing](CONTRIBUTING.md) for setup and checks.
- Start the integrated server with `pnpm start` or `pnpm --filter @forge/forge dev` for watch mode.
  Web and API share http://localhost:8666. Never direct users to a separate Vite port.
- The managed bootstrap instance at http://localhost:18666 is managed by launchd on macOS or systemd user service on Linux.
  Keep it running during development. Never use its database for tests or restart
  it to pick up local edits. See the README for explicit release management.

## Data and workspace safety

- Never delete, wipe or overwrite the live database at `apps/forge/.forge/forge.sqlite`.
- In shared mode the live database is `~/.forge/bootstrap/data/workspace.sqlite`.
  Protect both original databases and the shared one. Use an isolated temporary
  `FORGE_SQLITE_PATH` and a free port for backend tests. Both instances run their
  own API and execution services. Never remove the live database's .instances file.
- Use `rg` or `rg --files` for searching whenever possible.
- Before editing a file, inspect the surrounding code, exports, callers, and tests that define the local pattern.
- Use `apply_patch` for manual edits.
- For local automated, manual, or browser testing against a live Forge instance that needs a Project, always reuse `TEST-测试项目` (if it does not exist on the current machine, create `TEST-测试项目` by default and reuse it). All Projects starting with `TEST-` are treated as test Projects:
  - When testing Local CLI execution, file writes, or Git worktree behaviors under `TEST-测试项目`, bind `workspacePath` to an isolated temporary directory (such as `/tmp/forge-test-workspace`) rather than real user repositories.
  - Any additional `TEST-*` Project created specifically to test Project lifecycle must be deleted after the test completes; records inside `TEST-测试项目` may be retained for inspection or cleaned up as needed.
  - Never modify, pollute, or treat non-`TEST-` Projects as disposable test data.
- For live verification on `http://localhost:8666`, remember the single-port server serves bundled web assets. Check for active `running` Tasks or Workflow Runs before restarting: if idle, you may rebuild (`pnpm --filter @forge/forge build`) and restart `:8666` (e.g. with `FORGE_AUTO_KILL_PORT=1`) to verify changes end-to-end; if any Task or Workflow Run is currently running, ask the user before restarting.
- After completing a task and passing the relevant checks, automatically commit
  the task's changes and push the current branch to its upstream unless the user
  requests otherwise. No separate confirmation is needed. Review the staged
  diff and outgoing commits first. Exclude unrelated changes and preserve
  user-owned work. Verify the remote commit and report its hash or any blocker.
- Do not force-push or use destructive Git commands such as `git reset --hard`
  or `git checkout --` unless explicitly requested.
- Never expose, print, or commit real `model_api_key` secrets, auth tokens, or `.forge/` runtime data.
- Treat dirty or untracked files as user-owned unless you created them in the current task.
- Keep comments sparse and useful. Do not narrate obvious code.
- Default to ASCII in new files unless the file or product copy clearly requires Chinese or other Unicode text.

## Verify and report

- Colocate Vitest unit tests. Put cross-module tests under `apps/forge/tests/integration/{server,web}`.
- Start with the affected tests. Broaden to `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` as warranted.
- For browser coverage in `apps/forge/tests/e2e`, run `pnpm --filter @forge/forge... build` before `pnpm --filter @forge/forge test:e2e`.
- Report checks run, skipped checks and reasons, plus remaining risks.

## Communication

- Match the user's language; this project owner commonly writes in Chinese, so Chinese is preferred for progress updates and summaries unless the user uses another language.
- Be direct and concise. Lead with what changed, what was verified, and what remains risky.
- When reviewing code, list findings first with file and line references.
- When implementing, keep the user informed before significant edits and after verification.
