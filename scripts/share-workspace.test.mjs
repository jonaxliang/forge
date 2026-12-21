import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { prepareWorkspace } from "./share-workspace.mjs";

test("adopts duplicate bootstrap data once and refuses divergent history", { skip: process.platform !== "darwin" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "forge-share-"));
  const source = join(dir, "main.sqlite");
  const legacy = join(dir, "legacy.sqlite");
  const target = join(dir, "new.sqlite");
  const sql = (db, input) => execFileSync("sqlite3", [db], { input, encoding: "utf8" }).trim();
  try {
    for (const db of [source, legacy]) sql(db, `
      CREATE TABLE projects(id, name, workspace_path, task_defaults, default_executor_type, default_local_cli_preset);
      INSERT INTO projects VALUES (1, 'TEST-测试项目', null, null, 'local-cli', 'codex');
      CREATE TABLE requirements(project_id, title, body, status, deleted_at);
      INSERT INTO requirements VALUES(1, 'Plan', 'Details', 'draft', null);
      CREATE TABLE workflow_files(template_type, name, definition);
      CREATE TABLE execution_settings(model_configs_json, model_api_key);
      CREATE TABLE tasks(id); CREATE TABLE workflow_runs(id); CREATE TABLE skills(id);
      CREATE TABLE automations(id); CREATE TABLE decomposition_results(id);
      CREATE TABLE project_triggers(id); CREATE TABLE project_publishers(id);
    `);
    sql(source, "INSERT INTO tasks VALUES(7);");
    prepareWorkspace(source, legacy, target);
    assert.equal(sql(target, "SELECT id FROM tasks;"), "7");
    assert.throws(() => prepareWorkspace(source, legacy, target), /overwrite/);
    sql(legacy, "INSERT INTO tasks VALUES(9);");
    const conflict = join(dir, "conflict.sqlite");
    assert.throws(() => prepareWorkspace(source, legacy, conflict), /independent data/);
    assert.equal(existsSync(conflict), false);
    assert.equal(sql(source, "SELECT id FROM tasks;"), "7");
    assert.equal(sql(legacy, "SELECT id FROM tasks;"), "9");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
