import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { prepareWorkspace } from "./share-workspace.mjs";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

function execSql(file, sql) {
  const db = new DatabaseSync(file);
  try {
    db.exec(sql);
  } finally {
    db.close();
  }
}

function queryScalar(file, sql) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const row = db.prepare(sql).get();
    return String(Object.values(row ?? {})[0] ?? "");
  } finally {
    db.close();
  }
}

test("adopts duplicate bootstrap data once and refuses divergent history", () => {
  const dir = mkdtempSync(join(tmpdir(), "forge-share-"));
  const source = join(dir, "main.sqlite");
  const legacy = join(dir, "legacy.sqlite");
  const target = join(dir, "new.sqlite");
  try {
    for (const db of [source, legacy]) execSql(db, `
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
    execSql(source, "INSERT INTO tasks VALUES(7);");
    prepareWorkspace(source, legacy, target);
    assert.equal(queryScalar(target, "SELECT id FROM tasks;"), "7");
    assert.throws(() => prepareWorkspace(source, legacy, target), /overwrite/);
    execSql(legacy, "INSERT INTO tasks VALUES(9);");
    const conflict = join(dir, "conflict.sqlite");
    assert.throws(() => prepareWorkspace(source, legacy, conflict), /independent data/);
    assert.equal(existsSync(conflict), false);
    assert.equal(queryScalar(source, "SELECT id FROM tasks;"), "7");
    assert.equal(queryScalar(legacy, "SELECT id FROM tasks;"), "9");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
