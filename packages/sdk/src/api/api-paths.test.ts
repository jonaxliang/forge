import { afterEach, describe, expect, it, vi } from "vitest";
import {
  deleteProject,
  deleteSkill,
  acceptRequirement,
  getServerHealth,
  getInstanceStatus,
  listProjects,
  listProjectWorkspaceFiles,
  readProjectWorkspaceFile,
  saveProjectWorkspaceFile,
  WorkspaceFileConflictError,
  listLocalCliQuotas,
  listLatestTaskWorkflowRuns,
  listSkills,
  retryTaskWorkflowNodeRun,
  acceptTask,
  uploadSkill,
  updateSkillFromSource,
  updateProject
} from "../index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubJsonResponse(body: unknown) {
  const fetchMock = vi.fn(async () => ({
    json: async () => body,
    ok: true,
    status: 200
  }));

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
}

describe("Forge SDK API paths", () => {
  it("loads local CLI plan quotas through the API namespace", async () => {
    const fetchMock = stubJsonResponse({
      quotas: {
        codex: {
          presetId: "codex",
          planType: "pro",
          windows: [],
          credits: null,
          fetchedAt: "2026-12-26T00:00:00.000Z"
        }
      }
    });

    const quotas = await listLocalCliQuotas("http://localhost:8666", {
      presetId: "codex",
      refresh: true
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8666/api/local-clis/quota?presetId=codex&refresh=true"
    );
    expect(quotas.codex?.planType).toBe("pro");
  });

  it("checks only the selected process for active work", async () => {
    const fetchMock = stubJsonResponse({ port: 18666, busy: false });
    expect(await getInstanceStatus("http://localhost:18666")).toEqual({ port: 18666, busy: false });
    expect(fetchMock).toHaveBeenCalledWith("http://localhost:18666/api/instance");
  });

  it("loads the project run summary in one request", async () => {
    const fetchMock = stubJsonResponse({ workflowRunsByTaskId: { t1: [] } });
    expect(await listLatestTaskWorkflowRuns("p/1")).toEqual({ t1: [] });
    expect(fetchMock).toHaveBeenCalledWith("/api/workflow-runs/latest?projectId=p%2F1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("requests the server health endpoint under the API namespace", async () => {
    const fetchMock = stubJsonResponse({
      ok: true,
      service: "forge",
      status: "healthy"
    });

    await getServerHealth();

    expect(fetchMock).toHaveBeenCalledWith("/api/health");
  });

  it("keeps a provided base URL outside the API namespace", async () => {
    const fetchMock = stubJsonResponse({ projects: [] });

    await listProjects("http://localhost:8666");

    expect(fetchMock).toHaveBeenCalledWith("http://localhost:8666/api/projects");
  });

  it("lists Skills through the API namespace", async () => {
    const fetchMock = stubJsonResponse({ skills: [] });

    await listSkills("proj_test", "http://localhost:8666");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8666/api/skills?projectId=proj_test"
    );
  });

  it("uploads Skills through the API namespace", async () => {
    const fetchMock = stubJsonResponse({
      skill: {
        id: "skl_code_review",
        name: "Code Review",
        projectId: "proj_test",
        ref: "skill:code-review"
      }
    });

    await uploadSkill(
      {
        archive: {
          contentBase64: "UEsDBAoAAAAAA",
          name: "code-review.zip"
        },
        projectId: "proj_test",
      },
      "http://localhost:8666"
    );

    expect(fetchMock).toHaveBeenCalledWith("http://localhost:8666/api/skills", {
      body: JSON.stringify({
        archive: {
          contentBase64: "UEsDBAoAAAAAA",
          name: "code-review.zip"
        },
        projectId: "proj_test",
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
  });

  it("imports Skills from source URLs through the API namespace", async () => {
    const fetchMock = stubJsonResponse({
      skill: {
        id: "skl_code_review",
        name: "Code Review",
        projectId: "proj_test",
        ref: "skill:code-review"
      }
    });

    await uploadSkill(
      {
        projectId: "proj_test",
        sourceUrl: "https://github.com/acme/forge-skills/tree/main/code-review"
      },
      "http://localhost:8666"
    );

    expect(fetchMock).toHaveBeenCalledWith("http://localhost:8666/api/skills", {
      body: JSON.stringify({
        projectId: "proj_test",
        sourceUrl: "https://github.com/acme/forge-skills/tree/main/code-review"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
  });

  it("updates Skills from their source URL through the API namespace", async () => {
    const fetchMock = stubJsonResponse({
      skill: {
        id: "skl_code_review",
        name: "Code Review",
        projectId: "proj_test",
        ref: "skill:code-review",
        sourceConfigured: true
      }
    });

    await updateSkillFromSource("skl_code_review", "http://localhost:8666");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8666/api/skills/skl_code_review/update-from-source",
      {
        method: "POST"
      }
    );
  });

  it("deletes Skills through the API namespace", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 204
    }));
    vi.stubGlobal("fetch", fetchMock);

    await deleteSkill("skl_code_review", "http://localhost:8666");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8666/api/skills/skl_code_review",
      {
        method: "DELETE"
      }
    );
  });

  it("updates Projects through the API namespace", async () => {
    const fetchMock = stubJsonResponse({
      id: "proj_test",
      name: "Forge Ops"
    });

    await updateProject("proj_test", { name: "Forge Ops" }, "http://localhost:8666");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8666/api/projects/proj_test",
      {
        body: JSON.stringify({ name: "Forge Ops" }),
        headers: {
          "content-type": "application/json"
        },
        method: "PATCH"
      }
    );
  });

  it("deletes Projects through the API namespace", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 204
    }));
    vi.stubGlobal("fetch", fetchMock);

    await deleteProject("proj_test", "http://localhost:8666");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8666/api/projects/proj_test",
      {
        method: "DELETE"
      }
    );
  });

  it("retries a failed Workflow Node Run through the API namespace", async () => {
    const fetchMock = stubJsonResponse({
      nodeRuns: [],
      task: { id: "tsk_test" },
      workflowRun: { id: "wfr_test" }
    });

    await retryTaskWorkflowNodeRun(
      "tsk_test",
      "wfr_test",
      "ndr_failed",
      "http://localhost:8666"
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8666/api/tasks/tsk_test/workflow-runs/wfr_test/node-runs/ndr_failed/retry",
      {
        method: "POST"
      }
    );
  });

  it("accepts a pending Task through the API namespace", async () => {
    const fetchMock = stubJsonResponse({
      task: { id: "tsk_test", status: "completed" }
    });

    await acceptTask("tsk_test", "http://localhost:8666");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8666/api/tasks/tsk_test/acceptance",
      {
        method: "POST"
      }
    );
  });

  it("accepts a Requirement through the API namespace", async () => {
    const fetchMock = stubJsonResponse({
      requirement: { id: "req_test", status: "completed" },
      tasks: [
        { id: "tsk_first", status: "completed" },
        { id: "tsk_final", status: "completed" }
      ]
    });

    const result = await acceptRequirement("req_test", "http://localhost:8666");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8666/api/requirements/req_test/acceptance",
      {
        method: "POST"
      }
    );
    expect(result.tasks).toEqual([
      { id: "tsk_first", status: "completed" },
      { id: "tsk_final", status: "completed" }
    ]);
  });

  it("lists, reads, and saves project workspace files through the API namespace", async () => {
    const listFetch = stubJsonResponse({
      workspacePath: "/tmp/demo",
      exists: true,
      path: "src",
      parentPath: "",
      entries: [],
      truncated: false
    });
    await listProjectWorkspaceFiles("proj_1", "src", { includeHidden: true }, "http://localhost:8666");
    expect(listFetch).toHaveBeenCalledWith(
      "http://localhost:8666/api/projects/proj_1/files?path=src&includeHidden=true"
    );

    const readFetch = stubJsonResponse({
      path: "src/index.ts",
      name: "index.ts",
      size: 12,
      mtimeMs: 1000,
      kind: "text",
      mimeType: "text/plain",
      content: "export {};\n",
      encoding: "utf8",
      truncated: false,
      editable: true
    });
    await readProjectWorkspaceFile("proj_1", "src/index.ts", "http://localhost:8666");
    expect(readFetch).toHaveBeenCalledWith(
      "http://localhost:8666/api/projects/proj_1/files/content?path=src%2Findex.ts"
    );

    const saveFetch = stubJsonResponse({
      path: "src/index.ts",
      name: "index.ts",
      size: 16,
      mtimeMs: 2000,
      kind: "text",
      mimeType: "text/plain",
      content: "export const a=1;",
      encoding: "utf8",
      truncated: false,
      editable: true
    });
    await saveProjectWorkspaceFile(
      "proj_1",
      { path: "src/index.ts", content: "export const a=1;", expectedMtimeMs: 1000 },
      "http://localhost:8666"
    );
    expect(saveFetch).toHaveBeenCalledWith(
      "http://localhost:8666/api/projects/proj_1/files/content",
      {
        body: JSON.stringify({
          path: "src/index.ts",
          content: "export const a=1;",
          expectedMtimeMs: 1000
        }),
        headers: {
          "content-type": "application/json"
        },
        method: "PUT"
      }
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        json: async () => ({ code: "mtime_conflict", error: "File changed on disk" }),
        ok: false,
        status: 409
      }))
    );
    await expect(
      saveProjectWorkspaceFile(
        "proj_1",
        { path: "src/index.ts", content: "stale", expectedMtimeMs: 1000 },
        "http://localhost:8666"
      )
    ).rejects.toBeInstanceOf(WorkspaceFileConflictError);
  });
});
