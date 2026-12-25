import { execFileSync } from "node:child_process";
import { existsSync, linkSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

let cachedSqlite;
function loadNodeSqlite() {
  if (cachedSqlite !== undefined) return cachedSqlite;
  try {
    cachedSqlite = createRequire(import.meta.url)("node:sqlite");
  } catch {
    cachedSqlite = null;
  }
  return cachedSqlite;
}

function queryCli(database, sql, cwd) {
  return execFileSync("sqlite3", ["-batch", "-bail", "-readonly", database], {
    cwd, input: sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"]
  }).trim();
}

const unmatchedQuery = `SELECT EXISTS (
  SELECT 1 FROM projects b WHERE NOT EXISTS (
    SELECT 1 FROM original.projects a WHERE a.name=b.name AND a.workspace_path IS b.workspace_path
      AND a.task_defaults IS b.task_defaults AND a.default_executor_type=b.default_executor_type
      AND a.default_local_cli_preset IS b.default_local_cli_preset)
  UNION ALL SELECT 1 FROM workflow_files b WHERE b.template_type='custom' AND NOT EXISTS (
    SELECT 1 FROM original.workflow_files a WHERE a.name=b.name AND a.definition=b.definition)
  UNION ALL SELECT 1 FROM requirements b WHERE NOT EXISTS (
    SELECT 1 FROM original.requirements a JOIN original.projects p ON p.id=a.project_id
      JOIN main.projects q ON q.name=p.name AND q.id=b.project_id
      WHERE a.title=b.title AND a.body=b.body AND a.status=b.status AND a.deleted_at IS b.deleted_at)
  UNION ALL SELECT 1 FROM execution_settings WHERE model_configs_json NOT IN ('','[]') OR model_api_key<>''
  UNION ALL SELECT 1 FROM tasks UNION ALL SELECT 1 FROM workflow_runs
  UNION ALL SELECT 1 FROM automations UNION ALL SELECT 1 FROM skills
  UNION ALL SELECT 1 FROM decomposition_results UNION ALL SELECT 1 FROM project_triggers
  UNION ALL SELECT 1 FROM project_publishers
);`;

export function databaseHolders(source) {
  if (!existsSync(source)) return [];
  try {
    const output = execFileSync("lsof", ["-t", source], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    if (!output) return [];
    const pids = new Set(output.split(/\s+/));
    if ([...pids].some(pid => !/^[1-9]\d*$/.test(pid))) throw new Error("无法识别占用数据库的进程。");
    return [...pids].map(Number);
  } catch (error) {
    if (error.status === 1 && !error.stderr?.length) return [];
    throw error;
  }
}

export function assertWorkspaceReady(source, legacy, target, { allowedPids = [] } = {}) {
  if (existsSync(target)) throw new Error("Shared database already exists. Refusing to overwrite it.");
  if (!existsSync(source)) {
    if (existsSync(legacy)) throw new Error("Missing original Forge database.");
    return false;
  }
  const allowed = new Set(allowedPids.map(Number));
  const blocking = databaseHolders(source).filter(pid => !allowed.has(pid));
  if (blocking.length) {
    throw new Error(
      "原数据库正被其他进程占用（PID " + blocking.join(", ") + "），请先停止占用进程后再启动开发服务。"
    );
  }
  return true;
}

// Adopt only a verified subset. Never replace either pre-existing database.
export function prepareWorkspace(source, legacy, target) {
  if (!assertWorkspaceReady(source, legacy, target)) return;

  const sqlite = loadNodeSqlite();
  const temp = mkdtempSync(join(dirname(target), "snapshot-"));
  const snapshot = join(temp, basename(target));
  try {
    if (sqlite?.DatabaseSync) {
      const { DatabaseSync } = sqlite;
      const escapedSnapshot = snapshot.replaceAll("'", "''");
      const srcDb = new DatabaseSync(source, { readOnly: true });
      try {
        srcDb.exec(`VACUUM INTO '${escapedSnapshot}';`);
      } finally {
        srcDb.close();
      }
      const snapDb = new DatabaseSync(snapshot, { readOnly: true });
      try {
        const row = snapDb.prepare("PRAGMA integrity_check;").get();
        if (Object.values(row ?? {})[0] !== "ok") throw new Error("Snapshot verification failed.");
      } finally {
        snapDb.close();
      }
      if (existsSync(legacy)) {
        const legacyDb = new DatabaseSync(legacy, { readOnly: true });
        try {
          legacyDb.exec(`ATTACH '${escapedSnapshot}' AS original;`);
          const row = legacyDb.prepare(unmatchedQuery).get();
          if (String(Object.values(row ?? {})[0]) !== "0") {
            throw new Error("Bootstrap has independent data. Reconcile it before sharing.");
          }
        } finally {
          legacyDb.close();
        }
      }
    } else {
      queryCli(source, ".backup " + basename(target), temp);
      if (queryCli(snapshot, "PRAGMA integrity_check;") !== "ok") throw new Error("Snapshot verification failed.");
      if (existsSync(legacy)) {
        const uri = pathToFileURL(snapshot).href.replaceAll("'", "''");
        const unmatched = queryCli(legacy, `ATTACH '${uri}?mode=ro' AS original;\n${unmatchedQuery}`);
        if (unmatched !== "0") throw new Error("Bootstrap has independent data. Reconcile it before sharing.");
      }
    }
    linkSync(snapshot, target);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
