import Database from "better-sqlite3";
import { expect, it } from "vitest";
import { createWorkflowRunRepository } from "../repositories/workflow-run-repository.js";

it("keeps existing runs and reads saved direct plans separately after reopening", async () => {
  const sqlite = new Database(":memory:");
  try {
    sqlite.exec(`CREATE TABLE workflow_runs (id TEXT PRIMARY KEY, task_id TEXT, workflow_file_id TEXT,
      status TEXT, created_at TEXT, updated_at TEXT);
      INSERT INTO workflow_runs VALUES ('old','task','direct-task','failed','2026','2026')`);
    const runs = createWorkflowRunRepository(sqlite);
    expect(await runs.getDirectPlan("old")).toBeNull();
    const saved = await runs.createWorkflowRun({ taskId: "task", workflowFileId: "direct-task", directPlan: "private plan" });
    const reopened = createWorkflowRunRepository(sqlite);
    expect(await reopened.getDirectPlan(saved.id)).toBe("private plan");
    expect(await reopened.getWorkflowRun("old")).toMatchObject({ status: "failed" });
    expect(await reopened.getWorkflowRun(saved.id)).toEqual(saved);
    expect(JSON.stringify(await reopened.listWorkflowRuns())).not.toContain("private plan");
  } finally {
    sqlite.close();
  }
});
