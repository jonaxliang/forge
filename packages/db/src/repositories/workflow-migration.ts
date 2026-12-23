import Database from "better-sqlite3";
import { and, eq, isNull, ne } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { projectTriggers, workflowFiles } from "../schema/index.js";
import type { WorkflowFileMetadata } from "../contracts.js";

export function retireWorkflowTemplates(
  filename: string,
  changes: Array<{ original: WorkflowFileMetadata; replacement: string | null }>
) {
  if (!changes.length) return;
  const sqlite = new Database(filename, { fileMustExist: true });
  try {
    const db = drizzle(sqlite);
    sqlite.transaction(() => {
      for (const { original, replacement } of changes) {
        const current = db.select({ type: workflowFiles.templateType }).from(workflowFiles)
          .where(eq(workflowFiles.id, original.id)).get();
        if (current?.type === "snapshot") continue;
        const result = db.update(workflowFiles).set({ templateType: "snapshot" }).where(and(
          eq(workflowFiles.id, original.id), eq(workflowFiles.name, original.name),
          eq(workflowFiles.definition, original.definition), ne(workflowFiles.templateType, "snapshot"),
          original.projectId ? eq(workflowFiles.projectId, original.projectId) : isNull(workflowFiles.projectId)
        )).run();
        if (result.changes !== 1) throw new Error("Workflow changed during migration");
        db.update(projectTriggers).set(replacement ? { workflowFileId: replacement } : { enabled: 0 })
          .where(eq(projectTriggers.workflowFileId, original.id)).run();
      }
    }).immediate();
  } finally {
    sqlite.close();
  }
}
