import { apiUrl } from "./http.js";
import type {
  WorkflowFileMetadata,
  Skill,
  UploadSkillRequest,
  UpdateWorkflowFileRequest,
  ImportWorkflowFileResponse,
  UpdateWorkflowFileResponse,
  UploadSkillResponse,
  UpdateSkillFromSourceResponse
} from "../types/index.js";

export async function listWorkflowFiles(
  baseUrl = "", projectId?: string
): Promise<WorkflowFileMetadata[]> {
  const response = await fetch(apiUrl(baseUrl, "/workflow-files" + (projectId ? "?projectId=" + encodeURIComponent(projectId) : "")));

  if (!response.ok) {
    throw new Error(`Workflow file list failed with status ${response.status}`);
  }

  const body = (await response.json()) as {
    workflowFiles: WorkflowFileMetadata[];
  };

  return body.workflowFiles;
}

export async function importWorkflowFile(
  source: string,
  baseUrl = "",
  options: { templateType?: "builtin" | "custom"; projectId?: string | null } = {}
): Promise<ImportWorkflowFileResponse> {
  const response = await fetch(apiUrl(baseUrl, "/workflow-files/import"), {
    body: JSON.stringify({ source, ...options }),
    headers: {
      "content-type": "application/json"
    },
    method: "POST"
  });

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Workflow import failed");
  }

  return response.json() as Promise<ImportWorkflowFileResponse>;
}

export async function updateWorkflowFile(
  id: string,
  input: UpdateWorkflowFileRequest,
  baseUrl = "", projectId?: string
): Promise<WorkflowFileMetadata> {
  const response = await fetch(apiUrl(baseUrl, `/workflow-files/${id}` + (projectId ? "?projectId=" + encodeURIComponent(projectId) : "")), {
    body: JSON.stringify(input),
    headers: {
      "content-type": "application/json"
    },
    method: "PATCH"
  });

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Workflow update failed");
  }

  const body = (await response.json()) as UpdateWorkflowFileResponse;

  return body.workflowFile;
}

export async function listSkills(
  projectId = "",
  baseUrl = ""
): Promise<Skill[]> {
  const query = projectId.trim()
    ? `?projectId=${encodeURIComponent(projectId.trim())}`
    : "";
  const response = await fetch(apiUrl(baseUrl, `/skills${query}`));

  if (!response.ok) {
    throw new Error(`Skill list failed with status ${response.status}`);
  }

  const body = (await response.json()) as { skills: Skill[] };

  return body.skills;
}

export async function uploadSkill(
  input: UploadSkillRequest,
  baseUrl = ""
): Promise<Skill> {
  const response = await fetch(apiUrl(baseUrl, "/skills"), {
    body: JSON.stringify(input),
    headers: {
      "content-type": "application/json"
    },
    method: "POST"
  });

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Skill upload failed");
  }

  const body = (await response.json()) as UploadSkillResponse;

  return body.skill;
}

export async function updateSkillFromSource(
  id: string,
  baseUrl = ""
): Promise<Skill> {
  const response = await fetch(
    apiUrl(baseUrl, `/skills/${id}/update-from-source`),
    {
      method: "POST"
    }
  );

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Skill source update failed");
  }

  const body = (await response.json()) as UpdateSkillFromSourceResponse;

  return body.skill;
}

export async function deleteSkill(
  id: string,
  baseUrl = ""
): Promise<void> {
  const response = await fetch(apiUrl(baseUrl, `/skills/${id}`), {
    method: "DELETE"
  });

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Skill deletion failed");
  }
}
