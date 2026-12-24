import { type RequirementRow, type DecompositionResultRow } from "../schema/index.js";
import { executorTypes } from "../domain.js";
import type { RequirementLoopStatus, RequirementStatus } from "../domain.js";
import type {
  DecompositionResult,
  DecompositionResultItem,
  DecompositionResultItemInput,
  Requirement,
  RequirementWorkspace
} from "../contracts.js";

export function normalizeDecompositionItems(items: DecompositionResultItemInput[]) {
  const itemIds = items.map((item, index) => item.id?.trim() || `item_${index + 1}`);
  const knownIds = new Set(itemIds);

  const normalizedItems = items.map((item, index) => {
    const id = itemIds[index]!;
    const dependsOn = (item.dependsOn ?? []).map((dependency) => dependency.trim());
    const unknownDependency = dependsOn.find((dependency) => !knownIds.has(dependency));

    if (unknownDependency) {
      throw new Error(
        `Unknown decomposition item dependency "${unknownDependency}" for item "${id}"`
      );
    }

    if (dependsOn.includes(id)) {
      throw new Error(`Decomposition item "${id}" cannot depend on itself`);
    }

    return {
      id,
      body: item.body.trim(),
      dependsOn,
      orderOnly: item.orderOnly?.filter(source => dependsOn.includes(source)) ?? [],
      executorLabel:
        item.executorLabel?.trim() ||
        (item.executorType === "local-cli" ? "Local CLI" : "Model API"),
      executorType: executorTypes.includes(item.executorType)
        ? item.executorType
        : "model-api",
      sortOrder: item.sortOrder ?? index,
      title: item.title.trim()
    };
  });

  assertNoDecompositionItemDependencyCycles(normalizedItems);

  return normalizedItems;
}

function assertNoDecompositionItemDependencyCycles(
  items: DecompositionResultItem[]
) {
  const itemsById = new Map(items.map((item) => [item.id, item]));
  const visited = new Set<string>();
  const visiting = new Set<string>();

  function visit(itemId: string, path: string[]) {
    if (visiting.has(itemId)) {
      throw new Error(
        `Decomposition item dependency cycle detected: ${[...path, itemId].join(" -> ")}`
      );
    }

    if (visited.has(itemId)) {
      return;
    }

    const item = itemsById.get(itemId);

    if (!item) {
      return;
    }

    visiting.add(itemId);

    for (const dependency of item.dependsOn) {
      visit(dependency, [...path, itemId]);
    }

    visiting.delete(itemId);
    visited.add(itemId);
  }

  for (const item of items) {
    visit(item.id, []);
  }
}

export function serializeRequirementWorkspace(input: {
  isolated?: boolean;
  workspace?: RequirementWorkspace | null;
}): string | null {
  const isolated = Boolean(input.isolated || input.workspace);
  if (!isolated && !input.workspace) return null;
  return JSON.stringify({
    isolated,
    ...(input.workspace ? { workspace: input.workspace } : {})
  });
}

function parseRequirementWorkspace(raw: string | null | undefined): {
  isolated?: boolean;
  workspace?: RequirementWorkspace;
} {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as { isolated?: boolean; workspace?: RequirementWorkspace };
    const workspace = parsed?.workspace && typeof parsed.workspace.path === "string" &&
      typeof parsed.workspace.root === "string" && typeof parsed.workspace.base === "string"
      ? parsed.workspace
      : undefined;
    const isolated = parsed?.isolated ? true : workspace ? true : undefined;
    return {
      ...(isolated ? { isolated: true } : {}),
      ...(workspace ? { workspace } : {})
    };
  } catch {
    return {};
  }
}

export function toRequirement(row: RequirementRow): Requirement {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    body: row.body,
    ...(row.workflowMode === "dynamic" || row.workflowMode === "predefined" ? { workflowMode: row.workflowMode } : {}),
    ...parseRequirementWorkspace(row.workspaceJson),
    workflowFileId: row.workflowFileId,
    status: row.status as RequirementStatus,
    autoLoop: Boolean(row.autoLoop),
    loopStatus: (row.loopStatus as RequirementLoopStatus | null) ?? "idle",
    triggerSource: row.triggerSource ?? null,
    externalRef: row.externalRef ?? null,
    errorMessage: row.errorMessage,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

export function toDecompositionResult(
  row: DecompositionResultRow
): DecompositionResult {
  return {
    id: row.id,
    projectId: row.projectId,
    requirementId: row.requirementId,
    summary: row.summary,
    items: normalizeDecompositionItems(JSON.parse(row.items) as DecompositionResultItem[]),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}
