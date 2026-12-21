import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { expect, it } from "vitest";
import { migrateShortIds } from "./sqlite.js";

it("backfills stable short IDs in creation order, including timestamp ties", () => {
  const sqlite = new Database(":memory:");
  const db = drizzle(sqlite);
  sqlite.exec(`
    CREATE TABLE projects (id TEXT PRIMARY KEY);
    INSERT INTO projects VALUES ('proj_a'), ('proj_b');
    CREATE TABLE tasks (id TEXT PRIMARY KEY, created_at TEXT);
    INSERT INTO tasks VALUES ('tsk_c', '2026-01-02'), ('tsk_a', '2026-01-01'), ('tsk_b', '2026-01-01');
  `);
  migrateShortIds(db, sqlite);
  const projects = sqlite.prepare("SELECT short_id FROM projects ORDER BY id").pluck().all();
  expect(new Set(projects).size).toBe(2);
  for (const id of projects) expect(id).toMatch(/^[a-z]{8}$/);
  const numbers = sqlite.prepare("SELECT task_number FROM tasks ORDER BY id").pluck();
  const first = Date.UTC(2026, 0, 1) - Date.UTC(2020, 0, 1);
  expect(numbers.all()).toEqual([first, first + 1, first + 86400000]);
  migrateShortIds(db, sqlite);
  expect(sqlite.prepare("SELECT short_id FROM projects ORDER BY id").pluck().all()).toEqual(projects);
  expect(numbers.all()).toEqual([first, first + 1, first + 86400000]);
  sqlite.close();
});
