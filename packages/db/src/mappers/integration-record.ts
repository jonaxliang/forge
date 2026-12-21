import { parseStringList } from "./values.js";
import { type ProjectPublisherRow, type ProjectTriggerRow } from "../schema/index.js";
import type { PublisherEvent, PublisherKind, TriggerKind } from "../domain.js";
import type { ProjectPublisher, ProjectTrigger, PublisherConfig } from "../contracts.js";

export function toProjectTrigger(row: ProjectTriggerRow): ProjectTrigger {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    kind: row.kind as TriggerKind,
    enabled: Boolean(row.enabled),
    secret: row.secret,
    cronExpression: row.cronExpression ?? null,
    workflowFileId: row.workflowFileId,
    requirementTitleTemplate: row.requirementTitleTemplate,
    requirementBodyTemplate: row.requirementBodyTemplate,
    autoLoop: Boolean(row.autoLoop),
    lastTriggeredAt: row.lastTriggeredAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

export function toProjectPublisher(row: ProjectPublisherRow): ProjectPublisher {
  let config: PublisherConfig = {};

  try {
    const parsed = JSON.parse(row.config || "{}") as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      config = parsed as PublisherConfig;
    }
  } catch {
    config = {};
  }

  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    kind: row.kind as PublisherKind,
    enabled: Boolean(row.enabled),
    events: parseStringList(row.events) as PublisherEvent[],
    config,
    lastPublishedAt: row.lastPublishedAt ?? null,
    lastResult: row.lastResult ?? null,
    lastError: row.lastError ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}
