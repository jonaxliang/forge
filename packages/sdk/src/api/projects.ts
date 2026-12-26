import { apiUrl } from "./http.js";
import type {
  Project,
  CreateProjectRequest,
  UpdateProjectRequest,
  ProjectGitStatus,
  ProjectGitDiff,
  ProjectGitCommitResult,
  ProjectWorkspaceFilesListing,
  ProjectWorkspaceFileContent,
  SaveProjectWorkspaceFileRequest,
  WorkspaceDiscoveryResult
} from "../types/index.js";

export class WorkspaceFileConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkspaceFileConflictError";
  }
}

export async function listProjects(baseUrl = ""): Promise<Project[]> {
  const response = await fetch(apiUrl(baseUrl, "/projects"));

  if (!response.ok) {
    throw new Error(`Project list failed with status ${response.status}`);
  }

  const body = (await response.json()) as { projects: Project[] };

  return body.projects;
}

export async function createProject(
  input: CreateProjectRequest,
  baseUrl = ""
): Promise<Project> {
  const response = await fetch(apiUrl(baseUrl, "/projects"), {
    body: JSON.stringify(input),
    headers: {
      "content-type": "application/json"
    },
    method: "POST"
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;

    throw new Error(body?.error ?? `Project creation failed with status ${response.status}`);
  }

  return response.json() as Promise<Project>;
}

export async function updateProject(
  projectId: string,
  input: UpdateProjectRequest,
  baseUrl = ""
): Promise<Project> {
  const response = await fetch(apiUrl(baseUrl, `/projects/${projectId}`), {
    body: JSON.stringify(input),
    headers: {
      "content-type": "application/json"
    },
    method: "PATCH"
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;

    throw new Error(body?.error ?? `Project update failed with status ${response.status}`);
  }

  return response.json() as Promise<Project>;
}

export async function deleteProject(
  projectId: string,
  baseUrl = ""
): Promise<void> {
  const response = await fetch(apiUrl(baseUrl, `/projects/${projectId}`), {
    method: "DELETE"
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;

    throw new Error(
      body?.error ?? `Project deletion failed with status ${response.status}`
    );
  }
}

export async function getProjectGitStatus(
  projectId: string,
  baseUrl = ""
): Promise<ProjectGitStatus> {
  const response = await fetch(
    apiUrl(baseUrl, `/projects/${encodeURIComponent(projectId)}/git/status`)
  );

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;

    throw new Error(
      body?.error ?? `Git status failed with status ${response.status}`
    );
  }

  return response.json() as Promise<ProjectGitStatus>;
}

export async function getProjectGitDiff(
  projectId: string,
  filePath?: string,
  baseUrl = ""
): Promise<ProjectGitDiff> {
  const query = filePath ? `?path=${encodeURIComponent(filePath)}` : "";
  const response = await fetch(
    apiUrl(baseUrl, `/projects/${encodeURIComponent(projectId)}/git/diff${query}`)
  );

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;

    throw new Error(
      body?.error ?? `Git diff failed with status ${response.status}`
    );
  }

  return response.json() as Promise<ProjectGitDiff>;
}

export async function revertProjectGitChanges(
  projectId: string,
  filePath?: string,
  baseUrl = ""
): Promise<ProjectGitStatus> {
  const response = await fetch(
    apiUrl(baseUrl, `/projects/${encodeURIComponent(projectId)}/git/revert`),
    {
      body: JSON.stringify(filePath ? { path: filePath } : {}),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    }
  );

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;

    throw new Error(
      body?.error ?? `Git revert failed with status ${response.status}`
    );
  }

  return response.json() as Promise<ProjectGitStatus>;
}

export async function checkoutProjectGitBranch(
  projectId: string,
  input: { branch: string; create?: boolean },
  baseUrl = ""
): Promise<ProjectGitStatus> {
  const response = await fetch(
    apiUrl(baseUrl, `/projects/${encodeURIComponent(projectId)}/git/branch`),
    {
      body: JSON.stringify(input),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    }
  );

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;

    throw new Error(
      body?.error ?? `Git branch switch failed with status ${response.status}`
    );
  }

  return response.json() as Promise<ProjectGitStatus>;
}

export async function commitProjectGitChanges(
  projectId: string,
  input: { message: string; paths?: string[] },
  baseUrl = ""
): Promise<ProjectGitCommitResult> {
  const response = await fetch(
    apiUrl(baseUrl, `/projects/${encodeURIComponent(projectId)}/git/commit`),
    {
      body: JSON.stringify(input),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    }
  );

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;

    throw new Error(
      body?.error ?? `Git commit failed with status ${response.status}`
    );
  }

  return response.json() as Promise<ProjectGitCommitResult>;
}

export async function listProjectWorkspaceFiles(
  projectId: string,
  dirPath?: string,
  options?: { includeHidden?: boolean },
  baseUrl = ""
): Promise<ProjectWorkspaceFilesListing> {
  const params = new URLSearchParams();
  if (dirPath) params.set("path", dirPath);
  if (options?.includeHidden) params.set("includeHidden", "true");
  const query = params.toString() ? `?${params.toString()}` : "";
  const response = await fetch(
    apiUrl(baseUrl, `/projects/${encodeURIComponent(projectId)}/files${query}`)
  );

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;

    throw new Error(
      body?.error ?? `Workspace file list failed with status ${response.status}`
    );
  }

  return response.json() as Promise<ProjectWorkspaceFilesListing>;
}

export async function readProjectWorkspaceFile(
  projectId: string,
  filePath: string,
  baseUrl = ""
): Promise<ProjectWorkspaceFileContent> {
  const query = `?path=${encodeURIComponent(filePath)}`;
  const response = await fetch(
    apiUrl(baseUrl, `/projects/${encodeURIComponent(projectId)}/files/content${query}`)
  );

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;

    throw new Error(
      body?.error ?? `Workspace file read failed with status ${response.status}`
    );
  }

  return response.json() as Promise<ProjectWorkspaceFileContent>;
}

export async function saveProjectWorkspaceFile(
  projectId: string,
  input: SaveProjectWorkspaceFileRequest,
  baseUrl = ""
): Promise<ProjectWorkspaceFileContent> {
  const response = await fetch(
    apiUrl(baseUrl, `/projects/${encodeURIComponent(projectId)}/files/content`),
    {
      body: JSON.stringify(input),
      headers: {
        "content-type": "application/json"
      },
      method: "PUT"
    }
  );

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      code?: string;
      error?: string;
    } | null;
    const message =
      body?.error ?? `Workspace file save failed with status ${response.status}`;
    if (response.status === 409 || body?.code === "mtime_conflict") {
      throw new WorkspaceFileConflictError(message);
    }
    throw new Error(message);
  }

  return response.json() as Promise<ProjectWorkspaceFileContent>;
}

export async function createWorkspaceDirectory(parent: string, name: string, baseUrl = ""): Promise<string> {
  const response = await fetch(apiUrl(baseUrl, "/workspaces/directories"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ parent, name })
  });
  if (!response.ok) {
    throw new Error(response.status === 409 ? "Directory already exists" : "Cannot create directory");
  }
  return ((await response.json()) as { path: string }).path;
}

export async function discoverWorkspaces(
  browsePath?: string,
  baseUrl = ""
): Promise<WorkspaceDiscoveryResult> {
  const query = browsePath?.trim()
    ? `?path=${encodeURIComponent(browsePath.trim())}`
    : "";
  const response = await fetch(apiUrl(baseUrl, `/workspaces${query}`));

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;

    throw new Error(
      body?.error ?? `Workspace discovery failed with status ${response.status}`
    );
  }

  return response.json() as Promise<WorkspaceDiscoveryResult>;
}
