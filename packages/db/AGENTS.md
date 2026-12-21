# Forge persistence

- Use Drizzle and repository methods. Keep dialect-specific SQL out of business rules.
- Pair every src/schema/index.ts change with an idempotent in-place migration in src/migrations/sqlite.ts.
  Use CREATE TABLE IF NOT EXISTS or ensureSqliteColumn as appropriate.
- Synchronize src/contracts.ts, mappers, repositories and packages/sdk/src/types. Prefer application-generated text IDs and shared timestamps.
- Test fresh creation, upgrade with existing rows and a second migration on isolated databases.
  Never use the live Forge database for migration tests.
