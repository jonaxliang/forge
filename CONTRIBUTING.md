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

## Pull requests

Explain the user-visible change, affected packages, checks run and remaining risks.
Include screenshots for UI changes and upgrade coverage for schema changes.
Update both README languages when setup or supported behavior changes.
Report vulnerabilities through [SECURITY.md](SECURITY.md).
