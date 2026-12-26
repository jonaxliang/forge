import { apiUrl } from "./http.js";
import type {
  Task,
  CreateDirectTaskRequest,
  UpdateDirectTaskRequest,
  RunDirectTaskRequest,
  WorkflowRunWithNodes,
  StartedWorkflowRunWithTask,
  RetriedWorkflowRunWithTask,
  StartTaskWorkflowRunRequest
} from "../types/index.js";

export { excerptVerificationLog, goalStrategy, inferParallelScopes, scopesOverlap, validScope } from "@forge/core";
export { parseTaskImages, taskImageRef, taskImageLimit, taskImageBytes, taskImageTypes } from "@forge/core";

export function taskImageUrl(projectId: string, id: string, baseUrl = "") {
  const path = `/projects/${encodeURIComponent(projectId)}/task-images`;
  return apiUrl(baseUrl, id ? path + "/" + encodeURIComponent(id) : path);
}

export async function uploadTaskImage(projectId: string, file: File, baseUrl = "") {
  const response = await fetch(taskImageUrl(projectId, "", baseUrl), {
    method: "POST", body: file
  });
  if (!response.ok) throw new Error("Image upload failed (" + response.status + ")");
  return (await response.json() as { id: string }).id;
}

export async function listTasks(baseUrl = ""): Promise<Task[]> {
  const response = await fetch(apiUrl(baseUrl, "/tasks"));

  if (!response.ok) {
    throw new Error(`Task list failed with status ${response.status}`);
  }

  const body = (await response.json()) as { tasks: Task[] };

  return body.tasks;
}

export async function createDirectTask(
  input: CreateDirectTaskRequest,
  baseUrl = ""
): Promise<Task> {
  const response = await fetch(apiUrl(baseUrl, "/tasks"), {
    body: JSON.stringify(input),
    headers: { "content-type": "application/json" },
    method: "POST"
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Direct task creation failed");
  }

  const body = (await response.json()) as { task: Task };
  return body.task;
}

export async function updateDirectTask(
  taskId: string,
  input: UpdateDirectTaskRequest,
  baseUrl = ""
): Promise<Task> {
  const response = await fetch(apiUrl(baseUrl, `/tasks/${taskId}`), {
    body: JSON.stringify(input),
    headers: { "content-type": "application/json" },
    method: "PATCH"
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Task update failed");
  }

  const body = (await response.json()) as { task: Task };
  return body.task;
}

export async function listDeletedDirectTasks(projectId: string, baseUrl = "") {
  const response = await fetch(apiUrl(baseUrl, `/projects/${encodeURIComponent(projectId)}/deleted-tasks`));
  if (!response.ok) throw new Error("Failed to load deleted tasks");
  const body = await response.json() as { tasks: Pick<Task, "id" | "title" | "deletedAt">[] };
  return body.tasks;
}

export async function restoreDirectTask(projectId: string, taskId: string, baseUrl = "") {
  const response = await fetch(apiUrl(baseUrl,
    `/projects/${encodeURIComponent(projectId)}/deleted-tasks/${encodeURIComponent(taskId)}/restore`
  ), { method: "POST" });
  if (!response.ok) throw new Error("Failed to restore task");
  return (await response.json() as { task: Task }).task;
}

export async function deleteDirectTask(
  taskId: string,
  baseUrl = ""
): Promise<void> {
  const response = await fetch(apiUrl(baseUrl, `/tasks/${taskId}`), {
    method: "DELETE"
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Task deletion failed");
  }
}

export async function runDirectTask(
  taskId: string,
  input: RunDirectTaskRequest = {},
  baseUrl = ""
): Promise<StartedWorkflowRunWithTask> {
  const response = await fetch(apiUrl(baseUrl, `/tasks/${taskId}/run`), {
    body: JSON.stringify(input),
    headers: { "content-type": "application/json" },
    method: "POST"
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Direct task run failed");
  }

  return response.json() as Promise<StartedWorkflowRunWithTask>;
}

export type TaskWorkspaceResult = {
  task: Task;
  revision?: string;
  diff?: string;
  summary?: string;
  truncated?: boolean;
  conflicts?: string[];
  results?: { command: string; passed: boolean; stdout: string; stderr: string }[];
};

export async function taskWorkspaceAction(taskId: string,
  action: "diff" | "apply" | "discard" | "verify" | "clear" | "fork" | "restore" | "rebase", revision?: string, baseUrl = "", checkpoint?: string, title?: string) {
  const response = await fetch(apiUrl(baseUrl, `/tasks/${taskId}/workspace`), {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, revision, checkpoint, title })
  });
  const result = await response.json() as TaskWorkspaceResult & { error?: string };
  if (!response.ok) throw new Error(result.error ?? "Task action failed");
  return result;
}

export async function submitTaskFeedback(taskId: string, input: { feedback: string } | { consumePending: true }, baseUrl = "") {
  const response = await fetch(apiUrl(baseUrl, `/tasks/${taskId}/run`), {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input)
  });
  const result = await response.json() as (StartedWorkflowRunWithTask | { queued: true; task: Task }) & { error?: string };
  if (!response.ok) throw new Error(result.error ?? "Task feedback failed");
  return result;
}

export type AcceptanceReview = {
  action: "manual" | "verify" | "rerun";
  revision: string;
  files: string[];
  diff: string;
  truncated: boolean;
};

export class AcceptanceReviewRequired extends Error {
  constructor(message: string, readonly review: AcceptanceReview) {
    super(message);
  }
}

export async function acceptTask(taskId: string, baseUrl = "", reviewedRevision?: string, force?: boolean): Promise<Task> {
  const response = await fetch(apiUrl(baseUrl, `/tasks/${taskId}/acceptance`), {
    method: "POST",
    ...(reviewedRevision && {
      headers: { "content-type": "application/json" },
      body: JSON.stringify(force ? { reviewedRevision, force: true } : { reviewedRevision })
    })
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
      review?: AcceptanceReview;
    } | null;

    if (response.status === 409 && body?.review) {
      throw new AcceptanceReviewRequired(body.error ?? "Review changes", body.review);
    }
    throw new Error(body?.error ?? "Task acceptance failed");
  }

  const body = (await response.json()) as { task: Task };

  return body.task;
}

export async function startTaskWorkflowRun(
  taskId: string,
  workflowFileId: string,
  request: Omit<StartTaskWorkflowRunRequest, "workflowFileId"> = {},
  baseUrl = ""
): Promise<StartedWorkflowRunWithTask> {
  const response = await fetch(apiUrl(baseUrl, `/tasks/${taskId}/workflow-runs`), {
    body: JSON.stringify({ ...request, workflowFileId }),
    headers: {
      "content-type": "application/json"
    },
    method: "POST"
  });

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Workflow run start failed");
  }

  return response.json() as Promise<StartedWorkflowRunWithTask>;
}

export async function listLatestTaskWorkflowRuns(
  projectId?: string,
  baseUrl = ""
): Promise<Record<string, WorkflowRunWithNodes[]>> {
  const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
  const response = await fetch(apiUrl(baseUrl, `/workflow-runs/latest${query}`));
  if (!response.ok) {
    throw new Error(`Workflow run summary failed with status ${response.status}`);
  }
  const body = (await response.json()) as {
    workflowRunsByTaskId: Record<string, WorkflowRunWithNodes[]>;
  };
  return body.workflowRunsByTaskId;
}

export async function listTaskWorkflowRuns(
  taskId: string,
  baseUrl = ""
): Promise<WorkflowRunWithNodes[]> {
  const response = await fetch(apiUrl(baseUrl, `/tasks/${taskId}/workflow-runs`));

  if (!response.ok) {
    throw new Error(`Workflow run list failed with status ${response.status}`);
  }

  const body = (await response.json()) as {
    workflowRuns: WorkflowRunWithNodes[];
  };

  return body.workflowRuns;
}

export async function retryTaskWorkflowNodeRun(
  taskId: string,
  workflowRunId: string,
  nodeRunId: string,
  baseUrl = ""
): Promise<RetriedWorkflowRunWithTask> {
  const response = await fetch(
    apiUrl(
      baseUrl,
      `/tasks/${taskId}/workflow-runs/${workflowRunId}/node-runs/${nodeRunId}/retry`
    ),
    {
      method: "POST"
    }
  );

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;

    throw new Error(body?.error ?? "Workflow Node retry failed");
  }

  return response.json() as Promise<RetriedWorkflowRunWithTask>;
}

export async function reviewTaskWorkflowNodeRun(
  taskId: string,
  workflowRunId: string,
  nodeRunId: string,
  input: { decision: "approve" | "request_changes"; feedback?: string },
  baseUrl = ""
): Promise<RetriedWorkflowRunWithTask> {
  const response = await fetch(
    apiUrl(
      baseUrl,
      `/tasks/${taskId}/workflow-runs/${workflowRunId}/node-runs/${nodeRunId}/review`
    ),
    {
      body: JSON.stringify(input),
      headers: { "content-type": "application/json" },
      method: "POST"
    }
  );

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Workflow Node review failed");
  }

  return response.json() as Promise<RetriedWorkflowRunWithTask>;
}

export async function cancelTaskWorkflowRun(
  taskId: string,
  workflowRunId: string,
  baseUrl = ""
): Promise<RetriedWorkflowRunWithTask> {
  const response = await fetch(
    apiUrl(baseUrl, `/tasks/${taskId}/workflow-runs/${workflowRunId}/cancel`),
    { method: "POST" }
  );

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Workflow run cancel failed");
  }

  return response.json() as Promise<RetriedWorkflowRunWithTask>;
}
