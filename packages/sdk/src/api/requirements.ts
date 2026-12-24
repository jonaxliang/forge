import { apiUrl } from "./http.js";
import type {
  WorkflowFileMetadata,
  Requirement,
  DecompositionResult,
  CreateRequirementRequest,
  UpdateRequirementRequest,
  UpdateDecompositionResultRequest,
  CreateDecompositionResultRequest,
  CreateRequirementResponse,
  CreateDecompositionResultResponse,
  GenerateTasksResponse,
  ResetRequirementResponse,
  AcceptRequirementResponse
} from "../types/index.js";

export async function getRequirementSnapshot(
  id: string, projectId: string, baseUrl = "", runId?: string
): Promise<WorkflowFileMetadata> {
  const response = await fetch(apiUrl(baseUrl,
    `/requirements/${encodeURIComponent(id)}/snapshot?projectId=${encodeURIComponent(projectId)}` + (runId ? "&runId=" + encodeURIComponent(runId) : "")));
  if (!response.ok) throw new Error("Snapshot not found");
  return (await response.json() as { workflowFile: WorkflowFileMetadata }).workflowFile;
}

export async function saveRequirementTemplate(
  id: string, input: { workflowFileId: string; name: string; shared: boolean }, baseUrl = ""
): Promise<WorkflowFileMetadata> {
  const response = await fetch(apiUrl(baseUrl, `/requirements/${encodeURIComponent(id)}/template`), {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input)
  });
  if (!response.ok) throw new Error((await response.json() as { error: string }).error);
  return (await response.json() as { workflowFile: WorkflowFileMetadata }).workflowFile;
}

export async function listRequirements(baseUrl = ""): Promise<Requirement[]> {
  const response = await fetch(apiUrl(baseUrl, "/requirements"));

  if (!response.ok) {
    throw new Error(`Requirement list failed with status ${response.status}`);
  }

  const body = (await response.json()) as { requirements: Requirement[] };

  return body.requirements;
}

export async function createRequirement(
  input: CreateRequirementRequest,
  baseUrl = ""
): Promise<CreateRequirementResponse> {
  const response = await fetch(apiUrl(baseUrl, "/requirements"), {
    body: JSON.stringify(input),
    headers: {
      "content-type": "application/json"
    },
    method: "POST"
  });

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Requirement creation failed");
  }

  return response.json() as Promise<CreateRequirementResponse>;
}

export async function createRequirementDecompositionResult(
  id: string,
  baseUrl?: string
): Promise<CreateDecompositionResultResponse>;
export async function createRequirementDecompositionResult(
  id: string,
  input?: CreateDecompositionResultRequest,
  baseUrl?: string
): Promise<CreateDecompositionResultResponse>;
export async function createRequirementDecompositionResult(
  id: string,
  inputOrBaseUrl: CreateDecompositionResultRequest | string = {},
  baseUrl = ""
): Promise<CreateDecompositionResultResponse> {
  const input =
    typeof inputOrBaseUrl === "string" ? {} : inputOrBaseUrl;
  const resolvedBaseUrl =
    typeof inputOrBaseUrl === "string" ? inputOrBaseUrl : baseUrl;
  const response = await fetch(
    apiUrl(resolvedBaseUrl, `/requirements/${id}/decomposition-result`),
    {
      body: JSON.stringify(input),
      headers: { "Content-Type": "application/json" },
      method: "POST"
    }
  );

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Requirement decomposition failed");
  }

  return response.json() as Promise<CreateDecompositionResultResponse>;
}

export async function listDeletedRequirements(projectId: string, baseUrl = "") {
  const response = await fetch(apiUrl(baseUrl, `/projects/${encodeURIComponent(projectId)}/requirements/trash`));
  if (!response.ok) throw new Error("Failed to load deleted Requirements");
  const data = await response.json() as { requirements: Array<{ id: string; title: string; deletedAt: string }> };
  return data.requirements;
}

export async function restoreRequirement(projectId: string, id: string, baseUrl = "") {
  const path = `/projects/${encodeURIComponent(projectId)}/requirements/${encodeURIComponent(id)}/restore`;
  const response = await fetch(apiUrl(baseUrl, path), { method: "POST" });
  if (response.status === 409) return false;
  if (!response.ok) throw new Error("Requirement restoration failed");
  return true;
}

export async function deleteRequirement(
  id: string,
  baseUrl = ""
): Promise<void> {
  const response = await fetch(apiUrl(baseUrl, `/requirements/${id}`), {
    method: "DELETE"
  });

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Requirement deletion failed");
  }
}

export async function resetRequirement(
  id: string,
  baseUrl = ""
): Promise<ResetRequirementResponse> {
  const response = await fetch(apiUrl(baseUrl, `/requirements/${id}/reset`), {
    method: "POST"
  });

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Requirement reset failed");
  }

  return response.json() as Promise<ResetRequirementResponse>;
}

export async function acceptRequirement(
  id: string,
  baseUrl = "",
  versions?: Array<{ taskId: string; updatedAt: string; runId: string }>
): Promise<AcceptRequirementResponse> {
  const response = await fetch(apiUrl(baseUrl, `/requirements/${id}/acceptance`), {
    ...(versions ? { body: JSON.stringify({ versions }), headers: { "content-type": "application/json" } } : {}),
    method: "POST"
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;

    throw new Error(body?.error ?? "Requirement acceptance failed");
  }

  return response.json() as Promise<AcceptRequirementResponse>;
}

export async function updateRequirement(
  id: string,
  input: UpdateRequirementRequest,
  baseUrl = ""
): Promise<Requirement> {
  const response = await fetch(apiUrl(baseUrl, `/requirements/${id}`), {
    body: JSON.stringify(input),
    headers: {
      "content-type": "application/json"
    },
    method: "PATCH"
  });

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Requirement update failed");
  }

  return response.json() as Promise<Requirement>;
}

export async function listDecompositionResults(
  baseUrl = ""
): Promise<DecompositionResult[]> {
  const response = await fetch(apiUrl(baseUrl, "/decomposition-results"));

  if (!response.ok) {
    throw new Error(
      `Decomposition result list failed with status ${response.status}`
    );
  }

  const body = (await response.json()) as {
    decompositionResults: DecompositionResult[];
  };

  return body.decompositionResults;
}

export async function updateDecompositionResult(
  id: string,
  input: UpdateDecompositionResultRequest,
  baseUrl = ""
): Promise<DecompositionResult> {
  const response = await fetch(apiUrl(baseUrl, `/decomposition-results/${id}`), {
    body: JSON.stringify(input),
    headers: {
      "content-type": "application/json"
    },
    method: "PATCH"
  });

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Decomposition result update failed");
  }

  const body = (await response.json()) as {
    decompositionResult: DecompositionResult;
  };

  return body.decompositionResult;
}

export async function generateTasksFromDecompositionResult(
  id: string,
  baseUrl = ""
): Promise<GenerateTasksResponse> {
  const response = await fetch(
    apiUrl(baseUrl, `/decomposition-results/${id}/generate-tasks`),
    {
      method: "POST"
    }
  );

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Task generation failed");
  }

  return response.json() as Promise<GenerateTasksResponse>;
}

export async function startRequirementAutoLoop(
  requirementId: string,
  baseUrl = ""
): Promise<Requirement> {
  const response = await fetch(
    apiUrl(baseUrl, `/requirements/${requirementId}/auto-loop/start`),
    { method: "POST" }
  );

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Auto-Loop start failed");
  }

  const body = (await response.json()) as { requirement: Requirement };
  return body.requirement;
}

export async function stopRequirementAutoLoop(
  requirementId: string,
  baseUrl = ""
): Promise<Requirement> {
  const response = await fetch(
    apiUrl(baseUrl, `/requirements/${requirementId}/auto-loop/stop`),
    { method: "POST" }
  );

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Auto-Loop stop failed");
  }

  const body = (await response.json()) as { requirement: Requirement };
  return body.requirement;
}

export type RequirementWorkspaceResult = {
  requirement: Requirement;
  tree?: string;
  revision?: string;
  diff?: string;
  summary?: string;
  truncated?: boolean;
  conflicts?: string[];
  results?: { command: string; passed: boolean; stdout: string; stderr: string }[];
};

export async function requirementWorkspaceAction(
  requirementId: string,
  action: "diff" | "apply" | "discard" | "verify" | "rebase",
  revision?: string,
  baseUrl = ""
): Promise<RequirementWorkspaceResult> {
  const response = await fetch(apiUrl(baseUrl, `/requirements/${encodeURIComponent(requirementId)}/workspace`), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, ...(revision ? { revision } : {}) })
  });
  const result = (await response.json().catch(() => ({}))) as RequirementWorkspaceResult & { error?: string };
  if (!response.ok) throw new Error(result.error ?? "Requirement workspace action failed");
  return result;
}
