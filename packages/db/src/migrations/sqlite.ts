import type Database from "better-sqlite3";
import { nextProjectShortId, taskNumberAllocator } from "../short-ids.js";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";

export function initializeSqliteSchema(db: BetterSQLite3Database, sqlite: Database.Database) {
  db.run(`CREATE TABLE IF NOT EXISTS delivery_decisions (
    id TEXT PRIMARY KEY NOT NULL, requirement_id TEXT NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
    accepted_at TEXT NOT NULL, automatic INTEGER NOT NULL, versions TEXT NOT NULL
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS automations (
    id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL, config TEXT NOT NULL,
    enabled INTEGER NOT NULL, next_at TEXT NOT NULL
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS automation_runs (
    id TEXT PRIMARY KEY NOT NULL, automation_id TEXT NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
    started_at TEXT NOT NULL, finished_at TEXT, status TEXT NOT NULL,
    unread INTEGER NOT NULL, result TEXT NOT NULL
  )`);
  db.run("CREATE UNIQUE INDEX IF NOT EXISTS automation_running ON automation_runs(automation_id) WHERE status = 'running'");
  db.run("CREATE INDEX IF NOT EXISTS automation_history ON automation_runs(automation_id, started_at)");
  db.run(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      artifact_storage_mode TEXT NOT NULL,
      db_strategy TEXT NOT NULL,
      default_executor_type TEXT NOT NULL DEFAULT 'model-api',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  ensureSqliteColumn(
    db,
    "projects",
    "default_executor_type",
    "TEXT NOT NULL DEFAULT 'model-api'"
  );
  db.run(`CREATE TRIGGER IF NOT EXISTS delete_project_automations AFTER DELETE ON projects
    BEGIN DELETE FROM automations WHERE project_id = OLD.id; END`);
  ensureSqliteColumn(db, "projects", "default_local_cli_preset", "TEXT");
  ensureSqliteColumn(db, "projects", "workspace_path", "TEXT");
  ensureSqliteColumn(db, "projects", "task_defaults", "TEXT");
  ensureSqliteColumn(db, "projects", "autonomy_mode", "TEXT NOT NULL DEFAULT 'manual'");
  db.run(`
    CREATE TABLE IF NOT EXISTS workflow_files (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      node_count INTEGER NOT NULL,
      definition TEXT NOT NULL DEFAULT '{}',
      template_type TEXT NOT NULL DEFAULT 'custom',
      created_at TEXT NOT NULL
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS skills (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT,
      name TEXT NOT NULL,
      ref TEXT NOT NULL,
      description TEXT NOT NULL,
      body TEXT NOT NULL,
      files TEXT NOT NULL DEFAULT '[]',
      source_url TEXT,
      storage_path TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  ensureSqliteColumn(db, "skills", "files", "TEXT NOT NULL DEFAULT '[]'");
  ensureSqliteColumn(db, "skills", "source_url", "TEXT");
  ensureSqliteColumn(db, "skills", "storage_path", "TEXT NOT NULL DEFAULT ''");
  db.run(`
    CREATE TABLE IF NOT EXISTS extension_registrations (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  db.run(
    "CREATE INDEX IF NOT EXISTS extension_registrations_by_project ON extension_registrations(project_id, kind, created_at)"
  );
  db.run(`
    CREATE TABLE IF NOT EXISTS execution_settings (
      id TEXT PRIMARY KEY NOT NULL,
      default_executor_type TEXT NOT NULL DEFAULT 'model-api',
      model_provider TEXT NOT NULL,
      model_base_url TEXT NOT NULL,
      model_name TEXT NOT NULL,
      model_api_key TEXT NOT NULL,
      agent_proxy_url TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS requirements (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      workflow_file_id TEXT NOT NULL,
      status TEXT NOT NULL,
      error_message TEXT,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS decomposition_results (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT,
      requirement_id TEXT NOT NULL UNIQUE,
      summary TEXT NOT NULL,
      items TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS task_images (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      media_type TEXT NOT NULL,
      data TEXT NOT NULL
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT,
      requirement_id TEXT NOT NULL,
      source_item_id TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      depends_on TEXT NOT NULL DEFAULT '[]',
      order_only TEXT NOT NULL DEFAULT '[]',
      executor_type TEXT NOT NULL DEFAULT 'model-api',
      executor_label TEXT NOT NULL DEFAULT 'Model API',
      status TEXT NOT NULL,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS workflow_runs (
      id TEXT PRIMARY KEY NOT NULL,
      task_id TEXT NOT NULL,
      workflow_file_id TEXT NOT NULL,
      executor_assignments TEXT NOT NULL DEFAULT '{}',
      direct_plan TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  ensureSqliteColumn(db, "workflow_runs", "direct_plan", "TEXT");
  ensureSqliteColumn(
    db,
    "workflow_runs",
    "executor_assignments",
    "TEXT NOT NULL DEFAULT '{}'"
  );
  db.run(`
    CREATE TABLE IF NOT EXISTS node_runs (
      id TEXT PRIMARY KEY NOT NULL,
      workflow_run_id TEXT NOT NULL,
      node_id TEXT NOT NULL,
      depends_on TEXT NOT NULL,
      status TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      output TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  ensureSqliteColumn(db, "node_runs", "output", "TEXT");
  ensureSqliteColumn(db, "node_runs", "error_message", "TEXT");
  ensureSqliteColumn(db, "node_runs", "attempt_count", "INTEGER NOT NULL DEFAULT 0");
  ensureSqliteColumn(db, "node_runs", "verification_output", "TEXT");
  ensureSqliteColumn(db, "node_runs", "review_feedback", "TEXT");
  ensureSqliteColumn(db, "node_runs", "started_at", "TEXT");
  ensureSqliteColumn(db, "node_runs", "finished_at", "TEXT");
  ensureSqliteColumn(db, "node_runs", "trace_json", "TEXT");
  ensureSqliteColumn(db, "node_runs", "session_id", "TEXT");
  ensureSqliteColumn(
    db,
    "execution_settings",
    "default_executor_type",
    "TEXT NOT NULL DEFAULT 'model-api'"
  );
  ensureSqliteColumn(
    db,
    "tasks",
    "executor_type",
    "TEXT NOT NULL DEFAULT 'model-api'"
  );
  ensureSqliteColumn(
    db,
    "tasks",
    "executor_label",
    "TEXT NOT NULL DEFAULT 'Model API'"
  );
  ensureSqliteColumn(db, "tasks", "collaboration_mode", "TEXT NOT NULL DEFAULT 'single'");
  ensureSqliteColumn(db, "tasks", "collaborators_json", "TEXT NOT NULL DEFAULT '[]'");
  ensureSqliteColumn(db, "workflow_files", "template_type", "TEXT NOT NULL DEFAULT 'custom'");
  dropLegacyWorkflowFileScopeColumn(sqlite);
  ensureSqliteColumn(db, "workflow_files", "project_id", "TEXT");
  ensureSqliteColumn(db, "requirements", "workflow_mode", "TEXT");
  ensureSqliteColumn(db, "requirements", "workspace_json", "TEXT");
  ensureSqliteColumn(db, "requirements", "project_id", "TEXT");
  ensureSqliteColumn(db, "tasks", "project_id", "TEXT");
  ensureSqliteColumn(db, "tasks", "source_item_id", "TEXT NOT NULL DEFAULT ''");
  ensureSqliteColumn(db, "tasks", "depends_on", "TEXT NOT NULL DEFAULT '[]'");
  ensureSqliteColumn(db, "tasks", "order_only", "TEXT NOT NULL DEFAULT '[]'");
  ensureSqliteColumn(db, "requirements", "deleted_at", "TEXT");
  ensureSqliteColumn(db, "requirements", "auto_loop", "INTEGER NOT NULL DEFAULT 0");
  ensureSqliteColumn(db, "requirements", "loop_status", "TEXT NOT NULL DEFAULT 'idle'");
  ensureSqliteColumn(db, "requirements", "trigger_source", "TEXT");
  ensureSqliteColumn(db, "requirements", "external_ref", "TEXT");
  ensureSqliteColumn(db, "tasks", "deleted_at", "TEXT");
  ensureSqliteColumn(db, "tasks", "local_cli_preset", "TEXT");
  ensureSqliteColumn(db, "tasks", "execution_json", "TEXT");
  ensureSqliteColumn(db, "tasks", "verify_commands", "TEXT NOT NULL DEFAULT '[]'");
  ensureSqliteColumn(db, "tasks", "mode", "TEXT NOT NULL DEFAULT 'workflow'");
  migrateShortIds(db, sqlite);
  ensureSqliteColumn(
    db,
    "execution_settings",
    "default_local_cli_preset",
    "TEXT NOT NULL DEFAULT ''"
  );
  ensureSqliteColumn(
    db,
    "execution_settings",
    "local_cli_command_override",
    "TEXT NOT NULL DEFAULT ''"
  );
  ensureSqliteColumn(
    db,
    "execution_settings",
    "local_cli_extra_args",
    "TEXT NOT NULL DEFAULT ''"
  );
  ensureSqliteColumn(
    db,
    "execution_settings",
    "local_cli_model",
    "TEXT NOT NULL DEFAULT ''"
  );
  ensureSqliteColumn(
    db,
    "execution_settings",
    "local_cli_permission_mode",
    "TEXT NOT NULL DEFAULT 'auto-approve'"
  );
  ensureSqliteColumn(db, "execution_settings", "dynamic_strategy", "INTEGER NOT NULL DEFAULT 0");
  ensureSqliteColumn(
    db,
    "execution_settings",
    "node_timeout_seconds",
    "INTEGER NOT NULL DEFAULT 600"
  );
  ensureSqliteColumn(
    db,
    "execution_settings",
    "max_workflow_duration_seconds",
    "INTEGER NOT NULL DEFAULT 3600"
  );
  ensureSqliteColumn(
    db,
    "execution_settings",
    "model_configs_json",
    "TEXT NOT NULL DEFAULT ''"
  );
  ensureSqliteColumn(
    db,
    "execution_settings",
    "default_model_config_id",
    "TEXT NOT NULL DEFAULT ''"
  );
  db.run(`
    CREATE TABLE IF NOT EXISTS project_triggers (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      secret TEXT NOT NULL,
      cron_expression TEXT,
      workflow_file_id TEXT NOT NULL,
      requirement_title_template TEXT NOT NULL,
      requirement_body_template TEXT NOT NULL,
      auto_loop INTEGER NOT NULL DEFAULT 1,
      last_triggered_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS project_publishers (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      events TEXT NOT NULL DEFAULT '[]',
      config TEXT NOT NULL DEFAULT '{}',
      last_published_at TEXT,
      last_result TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  db.run("CREATE INDEX IF NOT EXISTS requirements_by_project ON requirements(project_id, created_at) WHERE deleted_at IS NULL");
  db.run("CREATE INDEX IF NOT EXISTS tasks_by_project ON tasks(project_id, created_at) WHERE deleted_at IS NULL");
  db.run("CREATE INDEX IF NOT EXISTS tasks_by_requirement ON tasks(requirement_id) WHERE deleted_at IS NULL");
  // Older databases may contain duplicates. Preserve them but reject new ones.
  db.run(`
    CREATE TRIGGER IF NOT EXISTS prevent_duplicate_generated_task
    BEFORE INSERT ON tasks
    WHEN NEW.deleted_at IS NULL AND NEW.source_item_id != '' AND EXISTS (
      SELECT 1 FROM tasks WHERE requirement_id = NEW.requirement_id
        AND source_item_id = NEW.source_item_id AND deleted_at IS NULL
    )
    BEGIN
      SELECT RAISE(ABORT, 'Duplicate active task for decomposition item');
    END
  `);
  db.run("CREATE INDEX IF NOT EXISTS runs_by_task ON workflow_runs(task_id, created_at)");
  db.run("CREATE INDEX IF NOT EXISTS runs_by_status ON workflow_runs(task_id, status, created_at)");
  db.run("CREATE INDEX IF NOT EXISTS nodes_by_run ON node_runs(workflow_run_id, sort_order)");
}

export function migrateShortIds(db: BetterSQLite3Database, sqlite: Database.Database) {
  sqlite.transaction(() => {
    ensureSqliteColumn(db, "projects", "short_id", "TEXT");
    ensureSqliteColumn(db, "tasks", "task_number", "INTEGER");
    db.run("CREATE UNIQUE INDEX IF NOT EXISTS projects_short_id ON projects(short_id)");
    db.run("CREATE UNIQUE INDEX IF NOT EXISTS tasks_number ON tasks(task_number)");
    const projects = sqlite.prepare("SELECT id FROM projects WHERE short_id IS NULL").pluck().all();
    const setProject = sqlite.prepare("UPDATE projects SET short_id = ? WHERE id = ?");
    for (const id of projects) setProject.run(nextProjectShortId(sqlite), id);

    const tasks = sqlite.prepare(
      "SELECT id, created_at FROM tasks WHERE task_number IS NULL ORDER BY created_at, rowid"
    ).all() as { id: string; created_at: string }[];
    const allocate = taskNumberAllocator(sqlite);
    const setTask = sqlite.prepare("UPDATE tasks SET task_number = ? WHERE id = ?");
    for (const task of tasks) setTask.run(allocate(task.created_at), task.id);
  }).immediate();
}

function dropLegacyWorkflowFileScopeColumn(sqlite: Database.Database) {
  const columns = sqlite
    .prepare("PRAGMA table_info(workflow_files)")
    .all() as Array<{ name: string }>;

  if (!columns.some((column) => column.name === "scope")) {
    return;
  }

  sqlite.exec(`
    CREATE TABLE workflow_files_next (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      node_count INTEGER NOT NULL,
      definition TEXT NOT NULL DEFAULT '{}',
      template_type TEXT NOT NULL DEFAULT 'custom',
      created_at TEXT NOT NULL
    );
    INSERT INTO workflow_files_next (
      id,
      name,
      node_count,
      definition,
      template_type,
      created_at
    )
    SELECT
      id,
      name,
      node_count,
      definition,
      template_type,
      created_at
    FROM workflow_files;
    DROP TABLE workflow_files;
    ALTER TABLE workflow_files_next RENAME TO workflow_files;
  `);
}

function ensureSqliteColumn(
  db: BetterSQLite3Database,
  tableName: string,
  columnName: string,
  definition: string
) {
  try {
    db.run(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
  } catch (error) {
    if (!getSqliteErrorMessage(error).includes("duplicate column name")) {
      throw error;
    }
  }
}

function getSqliteErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    const causeMessage: string =
      "cause" in error && error.cause
        ? ` ${getSqliteErrorMessage(error.cause)}`
        : "";

    return `${error.message}${causeMessage}`;
  }

  return String(error);
}
