## Summary

- What user-visible or engineering problem does this PR solve?
- Affected packages/apps: (e.g. `apps/forge`, `apps/forgecli`, `packages/core`, `packages/db`, `packages/sdk`, `packages/ui`)

## Related Issues

Closes #

## Verification

List the checks run and any skipped checks with reasons:

- [ ] `pnpm lint`
- [ ] `pnpm typecheck`
- [ ] `pnpm test`
- [ ] `pnpm build`
- [ ] `pnpm --filter @forge/forge test:e2e` (after fresh build, if UI/API flows changed)

## Checklist

- [ ] Changes stay within module boundaries ([ARCHITECTURE.md](ARCHITECTURE.md))
- [ ] Added or updated regression tests near affected code
- [ ] Included screenshots or recordings for UI changes (if applicable)
- [ ] Added schema migration / upgrade coverage for database changes (if applicable)
- [ ] Updated README / docs when setup or supported behavior changed
- [ ] Confirmed no secrets, `.forge/` runtime data, or real API keys are included

## Remaining Risks

Note any edge cases, follow-up work, or manual verification limits.
