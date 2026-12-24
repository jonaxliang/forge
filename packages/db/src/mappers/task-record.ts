import { taskCollaborationModes, type TaskStatus, type TaskCollaborationMode } from "../domain.js";
import type { Task, TaskCollaborator, TaskMode } from "../contracts.js";
import type { TaskRow } from "../schema/index.js";

import { normalizeExecutorType, parseStringList } from "./values.js";

export function normalizeTaskCollaborators(
  collaborators: TaskCollaborator[]
): TaskCollaborator[] {
  const seen = new Set<string>();
  const normalized: TaskCollaborator[] = [];

  for (const item of collaborators) {
    const executorType = normalizeExecutorType(
      item.executorType,
      item.localCliPreset
    );
    const localCliPreset =
      executorType === "local-cli" ? item.localCliPreset?.trim() || null : null;
    const id =
      item.id?.trim() ||
      (executorType === "local-cli"
        ? `local-cli:${localCliPreset || "custom"}`
        : "model-api");
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    normalized.push({
      ...item,
      executorType,
      id,
      label:
        item.label?.trim() ||
        (executorType === "local-cli" ? localCliPreset || "Local CLI" : "Model API"),
      localCliPreset,
      ...(item.modelConfigId?.trim()
        ? { modelConfigId: item.modelConfigId.trim() }
        : {}),
      role: item.role?.trim() || null
    });
  }

  return normalized;
}

export function parseTaskCollaborators(value: string | null | undefined): TaskCollaborator[] {
  if (!value) {
    return [];
  }
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return normalizeTaskCollaborators(
      parsed.filter(
        (entry): entry is TaskCollaborator =>
          Boolean(entry && typeof entry === "object")
      )
    );
  } catch {
    return [];
  }
}

export function resolveCollaborationMode(
  requested: TaskCollaborationMode | string | null | undefined,
  collaboratorCount: number
): TaskCollaborationMode {
  if (requested === "smart" && collaboratorCount > 0) return "smart";
  if (collaboratorCount <= 1) {
    return "single";
  }
  if (
    requested &&
    taskCollaborationModes.includes(requested as TaskCollaborationMode) &&
    requested !== "single"
  ) {
    return requested as TaskCollaborationMode;
  }
  return "sequential";
}

export function toTask(row: TaskRow): Task {
  const collaborators = parseTaskCollaborators(row.collaboratorsJson);
  return {
    taskNumber: row.taskNumber ?? undefined,
    id: row.id,
    projectId: row.projectId,
    requirementId: row.requirementId,
    title: row.title,
    body: row.body,
    dependsOn: parseStringList(row.dependsOn),
    orderOnly: parseStringList(row.orderOnly),
    localCliPreset: row.localCliPreset ?? null,
    executorLabel: row.executorLabel,
    executorType: normalizeExecutorType(row.executorType, row.localCliPreset),
    collaborationMode: resolveCollaborationMode(
      row.collaborationMode,
      collaborators.length
    ),
    collaborators,
    execution: row.executionJson ? JSON.parse(row.executionJson) ?? undefined : undefined,
    verifyCommands: parseStringList(row.verifyCommands || "[]"),
    mode: ((row.mode as TaskMode | null) ?? "workflow"),
    sourceItemId: row.sourceItemId || row.id,
    status: row.status as TaskStatus,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}
