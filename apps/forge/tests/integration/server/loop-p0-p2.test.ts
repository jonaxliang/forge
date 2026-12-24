import { describe, expect, it } from "vitest";
import { createInMemoryExecutionSettingsRepository } from "@forge/db";
import { resolveSettingsForExecutor } from "../../../src/execution/providers.js";
import { readOnlyArgs } from "../../../src/execution/workflow-executor.js";
import { createApp } from "../../../src/app.js";

async function waitFor<T>(
  check: () => Promise<T | null | false | undefined>,
  timeoutMs = 2000
): Promise<T> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const result = await check();
    if (result) {
      return result;
    }
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error("Timed out waiting for condition");
}

describe("P0 & P2 end-to-end API flows", () => {
  it("only adapts new tasks when enabled and retains explicit strategies", async () => {
    const app = createApp();
    const set = (dynamicStrategy: unknown) => app.request("/api/execution-settings", {
      method: "PATCH", body: JSON.stringify({ dynamicStrategy })
    });
    const create = async (strategy?: string) => {
      const result = await app.request("/api/tasks", {
        method: "POST", body: JSON.stringify({
          title: "Inspect", body: "Read-only. Inspect target.ts", strategy, executorType: "local-cli",
          localCliPreset: "dsh", verifyCommands: ["check"]
        })
      });
      expect(result.status).toBe(201);
      return (await result.json()).task;
    };
    expect((await create()).execution.strategy).toBe("quick");
    expect((await set("true")).status).toBe(400);
    expect(await (await set(true)).json()).toMatchObject({ executionSettings: { dynamicStrategy: true } });
    const task = await create();
    expect(task).toMatchObject({ execution: { strategy: "analysis" }, verifyCommands: [] });
    expect((await create("plan")).execution.strategy).toBe("plan");
    await set(false);
    expect((await create()).execution.strategy).toBe("quick");
    const tasks = (await (await app.request("/api/tasks")).json()).tasks;
    expect(tasks).toContainEqual(expect.objectContaining({ id: task.id, execution: expect.objectContaining({ strategy: "analysis" }) }));
  });

  it("keeps the default CLI's overrides out of other presets", async () => {
    const settings = await createInMemoryExecutionSettingsRepository().getExecutionSettings();
    const effective = resolveSettingsForExecutor({
      ...settings, defaultLocalCliPreset: "codex", localCliCommandOverride: "/bin/codex",
      localCliModel: "other", localCliExtraArgs: "--other", localCliPermissionMode: "auto-approve"
    }, { executorLabel: "Pi", executorType: "local-cli", localCliPreset: "pi" });
    expect(effective).toMatchObject({
      localCliCommandOverride: "", localCliModel: "", localCliExtraArgs: "", localCliPermissionMode: "default"
    });
    expect(readOnlyArgs("pi")).toContain("--no-extensions");
    expect(() => readOnlyArgs("custom")).toThrow(/read-only/);
  });

  it.each(["", "Please sign in", "OK\n"])("checks CLI replies for both test routes (%j)", async stdout => {
    const app = createApp({
      localCliExecutor: async () => ({
        args: [], command: "pi", durationMs: 1, exitCode: 0, stderr: "", stdout, trace: [], sessionId: null
      })
    });
    const post = (path: string, data = {}) => app.request("/api/" + path, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data)
    });
    const created = await post("execution-settings/models", { name: "Pi", kind: "local-cli", localCliPreset: "pi" });
    const { modelConfig } = await created.json() as { modelConfig: { id: string } };
    const status = stdout === "OK\n" ? 200 : 400;
    expect((await post("local-clis/test", { presetId: "pi" })).status).toBe(status);
    expect((await post(`execution-settings/models/${modelConfig.id}/test`)).status).toBe(status);
    expect((await app.request("/api/local-clis?presetId=unknown")).status).toBe(400);
  });

  it.each([false, true])("guards Auto-Loop publication and acceptance (stop during notification: %s)", async (stop) => {
    const stopLoop = (): Promise<Response> => Promise.resolve(
      app.request(`/api/requirements/${requirement.id}/auto-loop/stop`, { method: "POST" })
    );
    let stopped: number | undefined;
    const publishCalls: Array<{ url: string; body: string }> = [];
    const app = createApp({
      localCliDetector: async () => [
        {
          binary: "claude",
          description: "Claude Code CLI",
          docsHint: "claude -p --output-format text",
          id: "claude",
          installed: true,
          name: "Claude Code",
          resolvedPath: "/mock/bin/claude",
          supportsAutoApprove: true,
          supportsModelFlag: true,
          version: "claude 2.0.0"
        }
      ],
      localCliExecutor: async ({ prompt }) => {
        if (prompt.includes('"requirement"')) {
          return {
            args: [],
            command: "/mock/bin/claude",
            durationMs: 12,
            exitCode: 0,
            stderr: "",
            stdout: JSON.stringify({
              kind: "tasks",
              summary: "2 dependent tasks",
              tasks: [
                {
                  body: "Step 1 work",
                  dependsOn: [],
                  id: "item_1",
                  title: "Task 1"
                },
                {
                  body: "Step 2 work",
                  dependsOn: ["item_1"],
                  id: "item_2",
                  title: "Task 2"
                }
              ]
            })
          };
        }
        if (prompt.includes('"exitCriteria"')) {
          return {
            args: [],
            command: "/mock/bin/claude",
            durationMs: 8,
            exitCode: 0,
            stderr: "",
            stdout: JSON.stringify({
              failedCriteria: [],
              feedback: "",
              passed: true,
              summary: "All criteria satisfied"
            })
          };
        }
        return {
          args: [],
          command: "/mock/bin/claude",
          durationMs: 10,
          exitCode: 0,
          stderr: "",
          stdout: prompt === "Reply with exactly: ok" ? "ok" : "Delivered via Local CLI"
        };
      },
      publishFetcher: (async (url: string | URL | Request, init?: RequestInit) => {
        publishCalls.push({
          body: String(init?.body ?? ""),
          url: String(url)
        });
        if (stop) stopped = (await stopLoop()).status;
        return new Response("ok", { status: 200 });
      }) as typeof fetch
    });

    // 1. Detect and test local CLI
    const clisRes = await app.request("/api/local-clis");
    expect(clisRes.status).toBe(200);
    const clisBody = (await clisRes.json()) as { localClis: Array<{ id: string; installed: boolean }> };
    expect(clisBody.localClis[0]).toMatchObject({ id: "claude", installed: true });

    const testCliRes = await app.request("/api/local-clis/test", {
      body: JSON.stringify({ presetId: "claude" }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    expect(testCliRes.status).toBe(200);

    // 2. Configure Local CLI as default (zero API key!)
    const settingsRes = await app.request("/api/execution-settings", {
      body: JSON.stringify({
        defaultExecutorType: "local-cli",
        defaultLocalCliPreset: "claude"
      }),
      headers: { "content-type": "application/json" },
      method: "PATCH"
    });
    expect(settingsRes.status).toBe(200);

    // 3. Create project with local-cli default + workspacePath
    const projRes = await app.request("/api/projects", {
      body: JSON.stringify({
        autonomyMode: "auto",
        defaultExecutorType: "local-cli",
        defaultLocalCliPreset: "claude",
        name: "【TEST】AutoLoop",
        workspacePath: "/tmp/demo"
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    expect(projRes.status).toBe(201);
    const project = (await projRes.json()) as { id: string };

    // 4. Add a Feishu Publisher on requirement.completed
    const pubRes = await app.request(`/api/projects/${project.id}/publishers`, {
      body: JSON.stringify({
        config: { webhookUrl: "https://open.feishu.cn/hook/demo" },
        events: [stop ? "task.completed" : "requirement.completed"],
        kind: "feishu-webhook",
        name: "Feishu Bot"
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    expect(pubRes.status).toBe(201);

    // 5. Import a simple workflow file
    const wfRes = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: "Fast Auto Loop"
scope: task
version: "1.1"
nodes:
  - id: execute
    type: code
    exit:
      maxRetries: 1
      review: model
      criteria:
        - Output is non-empty
`
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    expect(wfRes.status).toBe(201);
    const { workflowFile } = (await wfRes.json()) as { workflowFile: { id: string } };

    // 6. Create Requirement and start Auto-Loop
    const reqRes = await app.request("/api/requirements", {
      body: JSON.stringify({
        autoLoop: true,
        body: "Build feature end to end",
        projectId: project.id,
        title: "End-to-End Loop Feature",
        workflowFileId: workflowFile.id
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    expect(reqRes.status).toBe(201);
    const { requirement } = (await reqRes.json()) as { requirement: { id: string } };

    const startRes = await app.request(
      `/api/requirements/${requirement.id}/auto-loop/start`,
      { method: "POST" }
    );
    expect(startRes.status).toBe(200);

    if (stop) {
      await waitFor(async () => stopped);
      expect(stopped).toBe(200);
      const body = await (await app.request("/api/tasks")).json() as { tasks: { status: string }[] };
      expect(body.tasks.map(task => task.status)).toEqual(["pending_acceptance", "init"]);
      return;
    }
    const completedReq = await waitFor(async () => {
      const listRes = await app.request("/api/requirements");
      const body = (await listRes.json()) as {
        requirements: Array<{ id: string; status: string; loopStatus: string }>;
      };
      const found = body.requirements.find((r) => r.id === requirement.id);
      return found?.status === "completed" ? found : null;
    });

    expect(completedReq.loopStatus).toBe("completed");
    const replay = await app.request(`/api/requirements/${requirement.id}/auto-loop/start`, { method: "POST" });
    expect(replay.status).toBe(200);
    expect(publishCalls).toHaveLength(1);
    expect(publishCalls[0].url).toBe("https://open.feishu.cn/hook/demo");
    expect(publishCalls[0].body).toContain("End-to-End Loop Feature");
    expect(publishCalls[0].body).toContain("Task 1: verification records for 1/1 nodes");
    expect(publishCalls[0].body).toContain("Task 2: verification records for 1/1 nodes");
    expect(publishCalls[0].body).not.toContain("Delivered via Local CLI");
  });

  it("handles GitHub webhook trigger, Attention Inbox for humanReview, and review approval", async () => {
    const app = createApp({
      localCliDetector: async () => [
        {
          binary: "codex",
          description: "Codex CLI",
          docsHint: "codex exec",
          id: "codex",
          installed: true,
          name: "Codex CLI",
          resolvedPath: "/mock/bin/codex",
          supportsAutoApprove: true,
          supportsModelFlag: true,
          version: "codex 1.0"
        }
      ],
      localCliExecutor: async ({ prompt }) => {
        if (prompt.includes('"requirement"')) {
          return {
            args: [],
            command: "/mock/bin/codex",
            durationMs: 5,
            exitCode: 0,
            stderr: "",
            stdout: JSON.stringify({
              kind: "tasks",
              summary: "Single review task",
              tasks: [
                {
                  body: "Fix issue",
                  dependsOn: [],
                  id: "item_1",
                  title: "Fix Issue Task"
                }
              ]
            })
          };
        }
        return {
          args: [],
          command: "/mock/bin/codex",
          durationMs: 5,
          exitCode: 0,
          stderr: "",
          stdout: "Draft PR ready"
        };
      }
    });

    await app.request("/api/execution-settings", {
      body: JSON.stringify({
        defaultExecutorType: "local-cli",
        defaultLocalCliPreset: "codex"
      }),
      headers: { "content-type": "application/json" },
      method: "PATCH"
    });

    const projRes = await app.request("/api/projects", {
      body: JSON.stringify({
        defaultExecutorType: "local-cli",
        defaultLocalCliPreset: "codex",
        name: "【TEST】WebhookInbox"
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    const project = (await projRes.json()) as { id: string };

    const wfRes = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: "Human Gate Workflow"
scope: task
version: "1.1"
nodes:
  - id: draft
    type: code
    humanReview:
      required: true
      reason: Approve before completion
    exit:
      maxRetries: 1
      review: human
`
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    const { workflowFile } = (await wfRes.json()) as { workflowFile: { id: string } };

    // Create GitHub webhook trigger
    const trgRes = await app.request(`/api/projects/${project.id}/triggers`, {
      body: JSON.stringify({
        autoLoop: true,
        kind: "github",
        name: "GH Bug Intake",
        secret: "my-webhook-secret",
        workflowFileId: workflowFile.id
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    expect(trgRes.status).toBe(201);
    const { trigger } = (await trgRes.json()) as { trigger: { id: string; secret: string } };

    // Reject unauthorized webhook
    const unauthRes = await app.request(`/api/triggers/${trigger.id}/webhook`, {
      body: JSON.stringify({ issue: { body: "bug", number: 7, title: "Fix crash" } }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    expect(unauthRes.status).toBe(401);

    // Fire authorized webhook
    const hookRes = await app.request(`/api/triggers/${trigger.id}/webhook`, {
      body: JSON.stringify({
        issue: {
          body: "App crashes on empty input",
          html_url: "https://github.com/org/repo/issues/7",
          number: 7,
          title: "Fix crash"
        }
      }),
      headers: {
        "content-type": "application/json",
        "x-forge-trigger-secret": "my-webhook-secret"
      },
      method: "POST"
    });
    expect(hookRes.status).toBe(201);

    // Wait for node_review item to appear in Attention Inbox
    const reviewItem = await waitFor(async () => {
      const inboxRes = await app.request(`/api/attention-inbox?projectId=${project.id}`);
      const inbox = (await inboxRes.json()) as {
        items: Array<{
          kind: string;
          taskId?: string;
          workflowRunId?: string;
          nodeRunId?: string;
        }>;
      };
      return inbox.items.find((item) => item.kind === "node_review") ?? null;
    });

    // Approve from Inbox
    const approveRes = await app.request(
      `/api/tasks/${reviewItem.taskId}/workflow-runs/${reviewItem.workflowRunId}/node-runs/${reviewItem.nodeRunId}/review`,
      {
        body: JSON.stringify({ decision: "approve", feedback: "LGTM" }),
        headers: { "content-type": "application/json" },
        method: "POST"
      }
    );
    expect(approveRes.status).toBe(200);

    // Requirement completes automatically after human approval!
    const completed = await waitFor(async () => {
      const reqsRes = await app.request("/api/requirements");
      const body = (await reqsRes.json()) as {
        requirements: Array<{ title: string; status: string }>;
      };
      return body.requirements.find(
        (r) => r.title === "Fix crash" && r.status === "completed"
      );
    });
    expect(completed.status).toBe("completed");
  });

  it("supports Orca-style Direct Task Mode: create, reassign agent, run directly with feedback", async () => {
    const usedPresets: string[] = [];
    const app = createApp({
      localCliDetector: async () => [
        {
          binary: "claude",
          description: "Claude Code",
          docsHint: "claude -p",
          id: "claude",
          installed: true,
          name: "Claude Code",
          resolvedPath: "/mock/claude",
          supportsAutoApprove: true,
          supportsModelFlag: true,
          version: "2.1"
        },
        {
          binary: "codex",
          description: "Codex CLI",
          docsHint: "codex exec",
          id: "codex",
          installed: true,
          name: "Codex CLI",
          resolvedPath: "/mock/codex",
          supportsAutoApprove: true,
          supportsModelFlag: true,
          version: "0.17"
        }
      ],
      localCliExecutor: async ({ presetId, prompt }) => {
        usedPresets.push(presetId);
        return {
          args: [],
          command: `/mock/${presetId}`,
          durationMs: 10,
          exitCode: 0,
          stderr: "",
          stdout: `[${presetId}] Done: ${prompt.includes("Add edge case") ? "with edge case" : "initial"}`
        };
      }
    });

    const projRes = await app.request("/api/projects", {
      body: JSON.stringify({
        defaultExecutorType: "local-cli",
        defaultLocalCliPreset: "claude",
        name: "【TEST】DirectTaskMode", workspacePath: process.cwd()
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    const project = (await projRes.json()) as { id: string };

    // 1. Create direct task assigned to Claude Code
    const createRes = await app.request("/api/tasks", {
      body: JSON.stringify({
        body: "Refactor parser for speed",
        executorType: "local-cli",
        localCliPreset: "claude",
        projectId: project.id,
        title: "Speed up parser"
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    expect(createRes.status).toBe(201);
    const { task } = (await createRes.json()) as {
      task: { id: string; mode: string; localCliPreset: string };
    };
    expect(task.mode).toBe("direct");
    expect(task.localCliPreset).toBe("claude");

    // 2. Reassign to Codex CLI
    const patchRes = await app.request(`/api/tasks/${task.id}`, {
      body: JSON.stringify({
        executorType: "local-cli",
        localCliPreset: "codex"
      }),
      headers: { "content-type": "application/json" },
      method: "PATCH"
    });
    expect(patchRes.status).toBe(200);

    // 3. Run directly with feedback
    const runRes = await app.request(`/api/tasks/${task.id}/run`, {
      body: JSON.stringify({ feedback: "Add edge case test" }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    expect(runRes.status).toBe(201);

    const finished = await waitFor(async () => {
      const runsRes = await app.request(`/api/tasks/${task.id}/workflow-runs`);
      const body = (await runsRes.json()) as {
        workflowRuns: Array<{
          workflowRun: { status: string };
          nodeRuns: Array<{ output: string | null }>;
        }>;
      };
      const latest = body.workflowRuns.at(-1);
      return latest?.workflowRun.status === "succeeded" ? latest : null;
    });

    expect(usedPresets).toEqual(["codex"]);
    expect(finished.nodeRuns[0].output).toContain("[codex] Done: with edge case");

    // 4. Send a second chat turn and verify prior conversation history is included
    const promptsSeen: string[] = [];
    const secondRunApp = createApp({
      localCliDetector: async () => [
        {
          binary: "codex",
          description: "Codex CLI",
          docsHint: "codex exec",
          id: "codex",
          installed: true,
          name: "Codex CLI",
          resolvedPath: "/mock/codex",
          supportsAutoApprove: true,
          supportsModelFlag: true,
          version: "0.178.0"
        }
      ],
      localCliExecutor: async ({ prompt }) => {
        promptsSeen.push(prompt);
        return {
          args: [],
          command: "/mock/codex",
          durationMs: 10,
          exitCode: 0,
          stderr: "",
          stdout: promptsSeen.length === 1 ? "Hello from turn 1" : "Follow-up reply"
        };
      }
    });

    const chatProjRes = await secondRunApp.request("/api/projects", {
      body: JSON.stringify({
        defaultExecutorType: "local-cli",
        defaultLocalCliPreset: "codex",
        name: "【TEST】DirectChatHistory", workspacePath: process.cwd()
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    const chatProject = (await chatProjRes.json()) as { id: string };
    const chatTaskRes = await secondRunApp.request("/api/tasks", {
      body: JSON.stringify({
        body: "hi",
        executorType: "local-cli",
        localCliPreset: "codex",
        projectId: chatProject.id,
        title: "hi"
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    const { task: chatTask } = (await chatTaskRes.json()) as { task: { id: string } };

    await secondRunApp.request(`/api/tasks/${chatTask.id}/run`, {
      body: JSON.stringify({}),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    await waitFor(async () => {
      const runsRes = await secondRunApp.request(`/api/tasks/${chatTask.id}/workflow-runs`);
      const body = (await runsRes.json()) as {
        workflowRuns: Array<{ workflowRun: { status: string } }>;
      };
      return body.workflowRuns[0]?.workflowRun.status === "succeeded" ? body : null;
    });

    await secondRunApp.request(`/api/tasks/${chatTask.id}/run`, {
      body: JSON.stringify({ feedback: "Tell me more" }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    await waitFor(async () => {
      const runsRes = await secondRunApp.request(`/api/tasks/${chatTask.id}/workflow-runs`);
      const body = (await runsRes.json()) as {
        workflowRuns: Array<{ workflowRun: { status: string } }>;
      };
      return body.workflowRuns[1]?.workflowRun.status === "succeeded" ? body : null;
    });

    expect(promptsSeen).toHaveLength(2);
    expect(promptsSeen[0]).toBe("hi");
    expect(promptsSeen[1]).toContain("[Conversation History]");
    expect(promptsSeen[1]).toContain("Hello from turn 1");
    expect(promptsSeen[1]).toContain("Tell me more");
  });

  it("executes multi-model sequential handoff and parallel comparison collaboration", async () => {
    const executions: Array<{ presetId: string; prompt: string }> = [];
    const app = createApp({
      localCliDetector: async () => [
        {
          binary: "claude",
          description: "Claude Code",
          docsHint: "claude -p",
          id: "claude",
          installed: true,
          name: "Claude Code",
          resolvedPath: "/mock/claude",
          supportsAutoApprove: true,
          supportsModelFlag: true,
          version: "2.1"
        },
        {
          binary: "codex",
          description: "Codex CLI",
          docsHint: "codex exec",
          id: "codex",
          installed: true,
          name: "Codex CLI",
          resolvedPath: "/mock/codex",
          supportsAutoApprove: true,
          supportsModelFlag: true,
          version: "0.17"
        }
      ],
      localCliExecutor: async ({ presetId, prompt }) => {
        executions.push({ presetId, prompt });
        return {
          args: [],
          command: `/mock/${presetId}`,
          durationMs: 10,
          exitCode: 0,
          stderr: "",
          stdout: `[${presetId}] output`
        };
      }
    });

    const projRes = await app.request("/api/projects", {
      body: JSON.stringify({
        defaultExecutorType: "local-cli",
        defaultLocalCliPreset: "claude",
        name: "【TEST】MultiModelCollab", workspacePath: process.cwd()
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    const project = (await projRes.json()) as { id: string };

    // Sequential handoff: Claude -> Codex
    const seqCreate = await app.request("/api/tasks", {
      body: JSON.stringify({
        body: "Design caching layer",
        collaborationMode: "sequential",
        collaborators: [
          { executorType: "local-cli", id: "local-cli:claude", label: "Claude Code", localCliPreset: "claude", role: "Cache invalidation" },
          { executorType: "local-cli", id: "local-cli:codex", label: "Codex CLI", localCliPreset: "codex" }
        ],
        projectId: project.id,
        title: "Caching layer handoff"
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    expect(seqCreate.status).toBe(201);
    const { task: seqTask } = (await seqCreate.json()) as {
      task: { id: string; collaborationMode: string; collaborators: unknown[] };
    };
    expect(seqTask.collaborationMode).toBe("sequential");
    expect(seqTask.collaborators).toHaveLength(2);

    const seqRunRes = await app.request(`/api/tasks/${seqTask.id}/run`, {
      body: JSON.stringify({}),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    expect(seqRunRes.status).toBe(201);

    const seqDone = await waitFor(async () => {
      const res = await app.request(`/api/tasks/${seqTask.id}/workflow-runs`);
      const body = (await res.json()) as {
        workflowRuns: Array<{
          workflowRun: { status: string };
          nodeRuns: Array<{ nodeId: string; output: string | null; status: string }>;
        }>;
      };
      const latest = body.workflowRuns.at(-1);
      return latest?.workflowRun.status === "succeeded" ? latest : null;
    });

    expect(seqDone.nodeRuns.map((n) => n.nodeId)).toEqual(["step-1", "step-2"]);
    expect(executions[0]?.prompt).toContain("Cache invalidation");
    expect(executions.map((e) => e.presetId)).toEqual(["claude", "codex"]);

    // Parallel comparison + synthesize: Claude || Codex -> Claude
    executions.length = 0;
    const parCreate = await app.request("/api/tasks", {
      body: JSON.stringify({
        body: "Compare SQLite vs Postgres for edge deploy",
        collaborationMode: "parallel",
        collaborators: [
          { executorType: "local-cli", id: "local-cli:claude", label: "Claude Code", localCliPreset: "claude", role: "Storage costs" },
          { executorType: "local-cli", id: "local-cli:codex", label: "Codex CLI", localCliPreset: "codex", role: "Write latency" }
        ],
        projectId: project.id,
        title: "DB architecture parallel compare"
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    expect(parCreate.status).toBe(201);
    const { task: parTask } = (await parCreate.json()) as { task: { id: string } };

    const parRunRes = await app.request(`/api/tasks/${parTask.id}/run`, {
      body: JSON.stringify({}),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    expect(parRunRes.status).toBe(201);

    const parDone = await waitFor(async () => {
      const res = await app.request(`/api/tasks/${parTask.id}/workflow-runs`);
      const body = (await res.json()) as {
        workflowRuns: Array<{
          workflowRun: { status: string };
          nodeRuns: Array<{ nodeId: string; output: string | null; status: string }>;
        }>;
      };
      const latest = body.workflowRuns.at(-1);
      return latest?.workflowRun.status === "succeeded" ? latest : null;
    });

    expect(parDone.nodeRuns.map((n) => n.nodeId)).toEqual([
      "parallel-1",
      "parallel-2",
      "synthesize"
    ]);
    expect(executions.slice(0, 2).map((e) => e.presetId).sort()).toEqual([
      "claude",
      "codex"
    ]);
    expect(executions[2]?.presetId).toBe("claude");
    const proposal = executions.find(entry => entry.presetId === "codex");
    expect(proposal?.prompt).toContain("Write latency");
    expect(proposal?.prompt).not.toContain("Storage costs");
    expect(executions.find(entry => entry.presetId === "claude")?.prompt).toContain("Storage costs");
  });

  it("supports unified Model Config CRUD, testing, default switching, and secret redaction", async () => {
    const testedApis: Array<{ modelName: string; modelProvider: string; hasKey: boolean }> = [];
    const testedClis: string[] = [];

    const app = createApp({
      localCliExecutor: async ({ presetId }) => {
        testedClis.push(presetId);
        return {
          args: [],
          command: presetId,
          durationMs: 12,
          exitCode: 0,
          stderr: "",
          stdout: "ok"
        };
      },
      modelApiTester: async (settings) => {
        testedApis.push({
          hasKey: Boolean(settings.modelApiKey),
          modelName: settings.modelName,
          modelProvider: settings.modelProvider
        });
      }
    });

    // Create a Model API config
    const createApiRes = await app.request("/api/execution-settings/models", {
      body: JSON.stringify({
        kind: "model-api",
        modelApiKey: "sk-super-secret-123",
        modelBaseUrl: "https://api.deepseek.com",
        modelName: "deepseek-chat",
        modelProvider: "deepseek",
        name: "DeepSeek Chat",
        setAsDefault: true
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    expect(createApiRes.status).toBe(201);
    const createdApiBody = (await createApiRes.json()) as {
      executionSettings: {
        defaultModelConfigId: string;
        modelConfigs: Array<{
          apiKeyConfigured: boolean;
          configured: boolean;
          id: string;
          kind: string;
          modelApiKey?: string;
          name: string;
        }>;
      };
      modelConfig: { id: string; apiKeyConfigured: boolean; modelApiKey?: string };
    };
    expect(createdApiBody.modelConfig.apiKeyConfigured).toBe(true);
    expect(createdApiBody.modelConfig.modelApiKey).toBeUndefined();
    expect(JSON.stringify(createdApiBody)).not.toContain("sk-super-secret-123");
    expect(createdApiBody.executionSettings.modelConfigs).toHaveLength(1);
    expect(createdApiBody.executionSettings.defaultModelConfigId).toBe(
      createdApiBody.modelConfig.id
    );

    // Create a Local CLI config
    const createCliRes = await app.request("/api/execution-settings/models", {
      body: JSON.stringify({
        kind: "local-cli",
        localCliModel: "claude-sonnet-4",
        localCliPermissionMode: "auto-approve",
        localCliPreset: "claude",
        name: "Claude Code"
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    expect(createCliRes.status).toBe(201);
    const createdCliBody = (await createCliRes.json()) as {
      executionSettings: {
        defaultModelConfigId: string;
        modelConfigs: Array<{ id: string; kind: string; name: string }>;
      };
      modelConfig: { id: string };
    };
    expect(createdCliBody.executionSettings.modelConfigs).toHaveLength(2);
    expect(createdCliBody.executionSettings.defaultModelConfigId).toBe(
      createdApiBody.modelConfig.id
    );

    // Test both saved configs by ID
    const testApiRes = await app.request(
      `/api/execution-settings/models/${createdApiBody.modelConfig.id}/test`,
      { method: "POST" }
    );
    expect(testApiRes.status).toBe(200);
    expect(testedApis).toEqual([
      { hasKey: true, modelName: "deepseek-chat", modelProvider: "deepseek" }
    ]);

    const testCliRes = await app.request(
      `/api/execution-settings/models/${createdCliBody.modelConfig.id}/test`,
      { method: "POST" }
    );
    expect(testCliRes.status).toBe(200);
    expect(testedClis).toEqual(["claude"]);

    // Switch default to CLI config
    const defaultRes = await app.request(
      `/api/execution-settings/models/${createdCliBody.modelConfig.id}/default`,
      {
        body: JSON.stringify({}),
        headers: { "content-type": "application/json" },
        method: "POST"
      }
    );
    expect(defaultRes.status).toBe(200);
    const defaultBody = (await defaultRes.json()) as {
      executionSettings: {
        defaultExecutorType: string;
        defaultLocalCliPreset: string;
        defaultModelConfigId: string;
      };
    };
    expect(defaultBody.executionSettings.defaultExecutorType).toBe("local-cli");
    expect(defaultBody.executionSettings.defaultLocalCliPreset).toBe("claude");
    expect(defaultBody.executionSettings.defaultModelConfigId).toBe(
      createdCliBody.modelConfig.id
    );

    // Delete CLI config -> falls back to API config
    const deleteRes = await app.request(
      `/api/execution-settings/models/${createdCliBody.modelConfig.id}`,
      { method: "DELETE" }
    );
    expect(deleteRes.status).toBe(200);
    const deleteBody = (await deleteRes.json()) as {
      executionSettings: {
        defaultExecutorType: string;
        defaultModelConfigId: string;
        modelConfigs: Array<{ id: string }>;
      };
    };
    expect(deleteBody.executionSettings.modelConfigs).toHaveLength(1);
    expect(deleteBody.executionSettings.defaultModelConfigId).toBe(
      createdApiBody.modelConfig.id
    );
    expect(deleteBody.executionSettings.defaultExecutorType).toBe("model-api");
  });
});
