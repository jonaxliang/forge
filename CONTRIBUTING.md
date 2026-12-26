# Contributing to Forge

Use Node.js 22 and the pnpm version pinned in [package.json](package.json).
Run commands from the repository root. With Corepack enabled:

```sh
pnpm install --frozen-lockfile
pnpm start
```

Open http://localhost:8666. For watch mode use `pnpm --filter @forge/forge dev` instead.
Both commands serve the Web app and API together. Check for active work before restarting.

## Develop and verify

Find the owner in [Architecture](ARCHITECTURE.md). Follow the [repository rules](AGENTS.md)
and the relevant local guide. Keep changes focused and add regression coverage near the affected code.

```sh
# Example focused check
pnpm --filter @forge/forge exec vitest run web/src/App.test.tsx

# Full checks on a clean checkout
pnpm build
pnpm lint
pnpm typecheck
pnpm test
pnpm --filter @forge/forge exec playwright install chromium
pnpm --filter @forge/forge test:e2e
```

Browser tests launch an isolated server using the built assets. After edits, rebuild with
`pnpm --filter @forge/forge... build` before rerunning them. For manual testing use
`TEST-测试项目` with a temporary workspace. Keep live data, credentials and local configuration private.

## Local CLI changes

Check the installed CLI's help for the exact subcommand Forge invokes, including
resume when relevant. Record the version and which invocation you verified.
Keep capability decisions in `packages/core/src/agent/local-cli-presets.ts` so
the picker and executor agree. Distinguish native attachments from file paths
and from the model's ability to interpret images. Preserve read-only permissions
and automation authorization when choosing how to pass inputs.

The preset and runner tests cover argument formatting and the bytes received by
a subprocess. Run both when adding a preset. For multimodal changes also test
the task image API, follow-ups and retries. Report live model checks separately
from simulated runs.

## Pull requests

Explain the user-visible change, affected packages, checks run and remaining risks.
Include screenshots for UI changes and upgrade coverage for schema changes.
Update the relevant README files when setup or supported behavior changes.
Report vulnerabilities through [SECURITY.md](SECURITY.md).
