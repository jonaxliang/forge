import Database from "better-sqlite3";
import { expect, it } from "vitest";
import { createExtensionRegistrationRepository } from "../repositories/extension-registration-repository.js";

it("adds extension registrations alongside existing Skills and retains both on reopen", async () => {
  const sqlite = new Database(":memory:");
  try {
    sqlite.exec(`
      CREATE TABLE skills (id TEXT PRIMARY KEY, name TEXT, ref TEXT, body TEXT);
      INSERT INTO skills VALUES ('skl_review', 'review', 'skill:review', '# Review');
    `);
    const registry = createExtensionRegistrationRepository(sqlite);
    const saved = await registry.createRegistration({
      projectId: "proj_test", kind: "plugin", name: "Review", url: "https://example.org/review"
    });
    const reopened = createExtensionRegistrationRepository(sqlite);
    expect(await reopened.listRegistrations("proj_test")).toEqual([saved]);
    expect(sqlite.prepare("SELECT body FROM skills WHERE id = 'skl_review'").pluck().get()).toBe("# Review");
  } finally {
    sqlite.close();
  }
});
