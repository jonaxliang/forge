# Forge Core

- Keep domain decisions pure and independent of Node, Hono, databases and other Forge packages.
- Validate structured inputs with Zod. Expose supported operations through src/index.ts.
- Preserve .wf DAG semantics and node-local retries. Arbitrary loops, goto and runtime node generation require explicit scope.
- Colocate Vitest cases for parsing, invalid graphs, planning, status transitions, retries and Exit Criteria.
  Check [the engine boundary](../../docs/adr/0013-workflow-engine-boundary.md) before changing execution semantics.
