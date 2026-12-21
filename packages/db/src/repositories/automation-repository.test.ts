import Database from "better-sqlite3";
import { expect, it } from "vitest";
import { createAutomationRepository } from "./automation-repository.js";
import type { AutomationRun } from "../contracts.js";

it("upgrades existing projects twice, claims one run and pauses interrupted writes", () => {
  const sqlite = new Database(":memory:");
  sqlite.exec(`CREATE TABLE projects (
    id TEXT PRIMARY KEY, name TEXT, artifact_storage_mode TEXT, db_strategy TEXT,
    created_at TEXT, updated_at TEXT
  );
  INSERT INTO projects VALUES ('p','TEST-测试项目','local-only','sqlite','2026','2026');`);
  const repo = createAutomationRepository(sqlite);
  repo.save({
    id: "a", projectId: "p", nextAt: "2026", enabled: true,
    config: { name: "T", goal: "Edit", intervalMinutes: 60, mode: "execute", notify: "changes", modelConfigId: null }
  });
  const run: AutomationRun = {
    id: "r", automationId: "a", startedAt: "2027", finishedAt: null, status: "running", unread: false,
    result: { mode: "execute", summary: "", findings: [] }
  };
  expect(repo.start(run, "2028")).toBe(true);
  expect(repo.start({ ...run, id: "r2" })).toBe(false);
  expect(repo.due("2027")).toEqual([]);
  const reopened = createAutomationRepository(sqlite);
  reopened.recover();
  expect(reopened.history("a")).toMatchObject([{ status: "failed", unread: true }]);
  expect(reopened.list("p")).toMatchObject([{ enabled: false }]);
  expect(sqlite.prepare("SELECT name FROM projects").get()).toEqual({ name: "TEST-测试项目" });
  sqlite.exec("DELETE FROM projects");
  expect(repo.history("a")).toEqual([]);
  expect(repo.list("p")).toEqual([]);
  sqlite.close();
});
