# Forge Server

- Wire Hono dependencies in app.ts and server/services.ts. Register endpoints in routes/.
- Validate requests and map HTTP errors at the boundary. Update packages/sdk/src/api and types with public changes.
- Keep orchestration, execution, integrations, workspace and realtime independent of HTTP handlers.
  Use orchestration for run coordination and recovery, execution for Local CLI and outbound Model API calls.
- Send user actions over HTTP. Publish state changes over SSE and test reconnection and reconciliation.
- Use Vitest and Hono request tests under ../tests/integration/server. Inject fake executors and isolated storage.
  Check both success and failure paths, including persisted status and events.
