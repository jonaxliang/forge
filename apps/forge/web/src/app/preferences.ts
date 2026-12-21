type ProjectSelectionStorage = Pick<Storage, "getItem" | "removeItem" | "setItem">;

const selectedProjectStorageKey = "forge:selected-project-id";

const taskBoardRequirementStorageKey = "forge:task-board-requirement-id";
const taskWorkflowSelectionStorageKey = "forge:task-workflow-selections";

export function getBrowserStorage(): Storage | undefined {
  return typeof window === "undefined" ? undefined : window.localStorage;
}

export function readStoredProjectId(storage?: ProjectSelectionStorage) {
  try {
    return storage?.getItem(selectedProjectStorageKey)?.trim() ?? "";
  } catch {
    return "";
  }
}

export function saveStoredProjectId(
  storage: ProjectSelectionStorage | undefined,
  projectId: string
) {
  try {
    const normalizedProjectId = projectId.trim();

    if (normalizedProjectId) {
      storage?.setItem(selectedProjectStorageKey, normalizedProjectId);
    } else {
      storage?.removeItem(selectedProjectStorageKey);
    }
  } catch {
    // Ignore storage failures so project switching still works in restricted browsers.
  }
}

export function readStoredTaskBoardRequirementId(
  storage?: ProjectSelectionStorage
) {
  try {
    return storage?.getItem(taskBoardRequirementStorageKey)?.trim() ?? "";
  } catch {
    return "";
  }
}

export function saveStoredTaskBoardRequirementId(
  storage: ProjectSelectionStorage | undefined,
  requirementId: string
) {
  try {
    const normalizedRequirementId = requirementId.trim();

    if (normalizedRequirementId) {
      storage?.setItem(taskBoardRequirementStorageKey, normalizedRequirementId);
    } else {
      storage?.removeItem(taskBoardRequirementStorageKey);
    }
  } catch {
    // Ignore storage failures so Task Board filtering still works in-session.
  }
}

export function readStoredTaskWorkflowSelections(
  storage?: ProjectSelectionStorage
) {
  try {
    const parsed = JSON.parse(
      storage?.getItem(taskWorkflowSelectionStorageKey) ?? "{}"
    ) as unknown;

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }

    return Object.fromEntries(
      Object.entries(parsed)
        .map(([taskId, workflowFileId]) => [
          taskId.trim(),
          typeof workflowFileId === "string" ? workflowFileId.trim() : ""
        ])
        .filter(([taskId, workflowFileId]) => taskId && workflowFileId)
    );
  } catch {
    return {};
  }
}

export function saveStoredTaskWorkflowSelection(
  storage: ProjectSelectionStorage | undefined,
  taskId: string,
  workflowFileId: string
) {
  try {
    const normalizedTaskId = taskId.trim();
    const normalizedWorkflowFileId = workflowFileId.trim();
    const selections = readStoredTaskWorkflowSelections(storage);

    if (normalizedTaskId && normalizedWorkflowFileId) {
      selections[normalizedTaskId] = normalizedWorkflowFileId;
    } else if (normalizedTaskId) {
      delete selections[normalizedTaskId];
    }

    if (Object.keys(selections).length > 0) {
      storage?.setItem(taskWorkflowSelectionStorageKey, JSON.stringify(selections));
    } else {
      storage?.removeItem(taskWorkflowSelectionStorageKey);
    }
  } catch {
    // Ignore storage failures so Task Workflow selection still works in-session.
  }
}
