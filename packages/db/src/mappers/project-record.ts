import { normalizeExecutorType } from "./values.js";
import { type ProjectRow, type WorkflowFileRow, type SkillRow } from "../schema/index.js";
import type { ArtifactStorageMode, AutonomyMode, DbStrategy } from "../domain.js";
import type { Project, Skill, WorkflowFileMetadata } from "../contracts.js";

export function toProject(row: ProjectRow): Project {
  return {
    shortId: row.shortId ?? undefined,
    id: row.id,
    name: row.name,
    artifactStorageMode: row.artifactStorageMode as ArtifactStorageMode,
    dbStrategy: row.dbStrategy as DbStrategy,
    defaultExecutorType: normalizeExecutorType(
      row.defaultExecutorType,
      row.defaultLocalCliPreset
    ),
    defaultLocalCliPreset: row.defaultLocalCliPreset ?? null,
    workspacePath: row.workspacePath ?? null,
    taskDefaults: row.taskDefaults ?? undefined,
    autonomyMode: (row.autonomyMode as AutonomyMode | null) ?? "manual",
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

export function toWorkflowFileMetadata(row: WorkflowFileRow): WorkflowFileMetadata {
  return {
    id: row.id,
    name: row.name,
    nodeCount: row.nodeCount,
    definition: row.definition,
    ...(row.projectId ? { projectId: row.projectId } : {}),
    templateType: row.templateType as WorkflowFileMetadata["templateType"],
    createdAt: row.createdAt
  };
}

export function toSkill(row: SkillRow): Skill {
  return {
    body: row.body,
    createdAt: row.createdAt,
    description: row.description,
    files: parseJsonArray(row.files).map((file) => ({
      content: typeof file.content === "string" ? file.content : "",
      path: typeof file.path === "string" ? file.path : "SKILL.md"
    })),
    id: row.id,
    name: row.name,
    projectId: row.projectId,
    ref: row.ref,
    sourceUrl: row.sourceUrl,
    storagePath: row.storagePath,
    updatedAt: row.updatedAt
  };
}

export function parseJsonArray(value: string): Array<Record<string, unknown>> {
  try {
    const parsed = JSON.parse(value) as unknown;

    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
