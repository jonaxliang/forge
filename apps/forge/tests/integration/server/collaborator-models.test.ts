import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../../src/app.js";
import { createInMemoryWorkflowRunRepository } from "@forge/db";

describe("Collaborator model selection", () => {
  it("runs a TRAE handoff with read-only planning, project checks, repair and read-only review", async ({ onTestFinished }) => {
    const workspacePath = await mkdtemp(join(tmpdir(), "forge-handoff-"));
    onTestFinished(() => rm(workspacePath, { recursive: true, force: true }));
    const calls: string[] = [];
    let checks = 0;
    const app = createApp({
      localCliExecutor: async input => {
        calls.push(input.model + " " + input.extraArgs);
        return { command: "traecli", args: [], stderr: "", durationMs: 1, exitCode: 0, sessionId: null, trace: [],
          stdout: input.model === "review" ? JSON.stringify({ passed: true, summary: "OK", failedCriteria: [], feedback: "" })
            : input.model === "plan" ? "Use shared tokens" : input.prompt.includes("Use shared tokens") ? "Done" : "Missing plan" };
      },
      verifyCommandRunner: async ({ commands }) => commands.map(command => {
        calls.push(command);
        const passed = ++checks > 1;
        return { command, passed, durationMs: 1, exitCode: passed ? 0 : 1, stdout: "", stderr: passed ? "" : "Test failed" };
      })
    });
    const project = await (await app.request("/api/projects", {
      method: "POST", body: JSON.stringify({ name: "TEST-测试项目", workspacePath })
    })).json();
    await app.request("/api/projects/" + project.id, { method: "PATCH", body: JSON.stringify({
      taskDefaults: { commands: " check \n", strategy: "quick", mode: "smart", models: [], isolated: false }
    }) });
    const collaborators = ["plan", "execute", "review"].map(duty => ({
      executorType: "local-cli", localCliPreset: "trae", model: duty, duty, effort: duty === "execute" ? "medium" : "high"
    }));
    const create = (options = {}) => app.request("/api/tasks", { method: "POST", body: JSON.stringify({
      title: "Motion", body: "Add site-wide motion", projectId: project.id, collaborationMode: "sequential", collaborators, ...options
    }) });
    expect((await create({ collaborators: collaborators.slice().reverse() })).status).toBe(400);
    expect((await create({ strategy: "plan" })).status).toBe(400);
    expect((await (await create({ verifyCommands: [] })).json()).task.verifyCommands).toEqual([]);
    const { task } = await (await create()).json();
    expect(task.verifyCommands).toEqual(["check"]);
    const path = "/api/tasks/" + task.id;
    expect((await app.request(path + "/run", { method: "POST", body: "{}" })).status).toBe(201);
    await vi.waitFor(async () => {
      const { workflowRuns: [run] } = await (await app.request(path + "/workflow-runs")).json();
      expect(run.workflowRun.status).toBe("succeeded");
      expect(run.nodeRuns[1].output).toContain("Done");
      expect(run.nodeRuns[1].trace).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: "checks:1", status: "failed", detail: "check" }),
        expect.objectContaining({ id: "checks:2", status: "succeeded" })
      ]));
      expect(run.nodeRuns[1].trace).toContainEqual(expect.objectContaining({ title: "Review · review · high" }));
    }, { timeout: 5000 });
    expect(calls).toEqual(["plan --sandbox read-only -c model_reasoning_effort=high",
      "execute -c model_reasoning_effort=medium", "check", "execute -c model_reasoning_effort=medium",
      "check", "review --sandbox read-only -c model_reasoning_effort=high"]);
  });

  const agent = { executorType: "local-cli", localCliPreset: "codex" };
  const members = [
    { ...agent, label: "Draft", model: "mini", effort: "low", access: "read" },
    { ...agent, label: "Revise", model: "large", effort: "high", access: "write" }
  ];

  it("uses project verification history to reduce tokens and avoids unreliable models", async ({ onTestFinished }) => {
    const workspacePath = await mkdtemp(join(tmpdir(), "forge-routing-"));
    onTestFinished(() => rm(workspacePath, { recursive: true, force: true }));
    const calls: string[] = [];
    const workflowRunRepository = createInMemoryWorkflowRunRepository();
    const list = workflowRunRepository.listLatestWorkflowRuns.bind(workflowRunRepository);
    workflowRunRepository.listLatestWorkflowRuns = async ids => (await list(ids)).map(entry => {
      const run = entry.workflowRun;
      const duration = (run.executorAssignments.execute as { model?: string })?.model === "standard" ? 9000 : 3000;
      return { ...entry, workflowRun: { ...run, updatedAt: new Date(Date.parse(run.createdAt) + duration).toISOString() } };
    });
    const app = createApp({
      workflowRunRepository,
      taskWorkflowNodeExecutor: async ({ executor }) => {
        const model = executor!.model!;
        calls.push(model);
        const total = model === "standard" ? 100 : model === "efficient" ? 40 : 5;
        return { output: "done", trace: [{ id: "usage", kind: "status", title: "Tokens",
          status: "succeeded", usage: { model, total } }] };
      },
      verifyCommandRunner: async ({ commands }) => {
        const passed = calls.at(-1) !== "unreliable" &&
          (calls.at(-1) !== "repair" || calls.filter(model => model === "repair").length % 2 === 0);
        return commands.map(command => ({ command, passed, durationMs: 1, exitCode: passed ? 0 : 1,
          stdout: "", stderr: passed ? "" : "broken" }));
      }
    });
    const project = await (await app.request("/api/projects", {
      method: "POST", body: JSON.stringify({ name: "TEST-测试项目", workspacePath })
    })).json();
    const run = async (models: string[], command = "check", body = "Improve search", objective = "cost") => {
      const { task } = await (await app.request("/api/tasks", {
        method: "POST", body: JSON.stringify({
          projectId: project.id, title: "Search", body, strategy: "quick", verifyCommands: [command],
          collaborationMode: "smart", collaborators: models.map(model => ({
            ...agent, model, tier: "standard", objective
          }))
        })
      })).json();
      const path = "/api/tasks/" + task.id;
      const response = await app.request(path + "/run", {
        method: "POST", body: JSON.stringify({ maxRetries: models[0] === "repair" ? 1 : 0 })
      });
      expect(response.status).toBe(201);
      return vi.waitFor(async () => {
        const { workflowRuns } = await (await app.request(path + "/workflow-runs")).json();
        expect(workflowRuns[0].workflowRun.status).toBe(models[0] === "unreliable" && models.length === 1 ? "failed" : "succeeded");
        return workflowRuns[0].nodeRuns[0].trace;
      }, { interval: 10, timeout: 5000 });
    };
    for (const model of ["standard", "efficient", "unreliable", "repair"]) {
      for (let i = 0; i < 3; i++) await run([model]);
    }
    const choices = ["standard", "unreliable", "repair", "efficient"];
    await run(choices);
    expect(calls.at(-1)).toBe("standard");
    expect((await app.request("/api/execution-settings", {
      method: "PATCH", body: JSON.stringify({ dynamicStrategy: true })
    })).ok).toBe(true);
    const trace = await run(choices);
    expect(calls.at(-1)).toBe("efficient");
    expect(trace).toContainEqual(expect.objectContaining({
      id: "routing:1", title: expect.stringContaining("first pass 3/3, 40 tokens/verified run")
    }));
    const repairTrace = await run(["repair", "efficient"]);
    expect(repairTrace).toContainEqual(expect.objectContaining({
      id: "routing:1", title: expect.stringContaining("baseline: first pass 0/3, 10 tokens/verified run")
    }));
    const speedTrace = await run(choices, "check", "Improve search", "speed");
    expect(calls.at(-1)).toBe("efficient");
    expect(speedTrace).toContainEqual(expect.objectContaining({
      id: "routing:1", title: expect.stringContaining("3000 ms/verified run")
    }));
    await run(choices, "different check");
    expect(calls.at(-1)).toBe("standard");
    await run(choices, "check", "Fix typo");
    expect(calls.at(-1)).toBe("standard");
  });

  it("persists two roles using the same CLI and delivers their separate model arguments and handoff", async ({ onTestFinished }) => {
    const workspacePath = await mkdtemp(join(tmpdir(), "forge-team-"));
    onTestFinished(() => rm(workspacePath, { recursive: true, force: true }));
    const invoke = vi.fn(async () => ({
      command: "codex", args: [], stdout: "First draft", stderr: "", durationMs: 1, exitCode: 0,
      sessionId: null, trace: []
    }));
    const app = createApp({ localCliExecutor: invoke });
    const project = await (await app.request("/api/projects", {
      method: "POST", body: JSON.stringify({ name: "TEST-测试项目", workspacePath })
    })).json();
    const response = await app.request("/api/tasks", {
      method: "POST", body: JSON.stringify({
        title: "Task", body: "Write a summary", projectId: project.id,
        collaborationMode: "sequential", collaborators: members
      })
    });
    expect(response.status).toBe(201);
    const { task } = await response.json();
    expect(task.collaborators).toMatchObject(members);
    const taskDefaults = {
      strategy: "quick", isolated: false, commands: "", models: ["local-cli:codex"],
      mode: "sequential", collaborators: task.collaborators
    };
    const saved = await app.request("/api/projects/" + project.id, {
      method: "PATCH", body: JSON.stringify({ taskDefaults })
    });
    expect((await saved.json()).taskDefaults).toEqual(taskDefaults);
    const run = await app.request("/api/tasks/" + task.id + "/run", { method: "POST", body: "{}" });
    expect(run.status).toBe(201);
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
    expect(invoke).toHaveBeenNthCalledWith(1, expect.objectContaining({
      model: "mini", extraArgs: '--sandbox read-only -c approval_policy="never" -c model_reasoning_effort=low', permissionMode: "default"
    }));
    expect(invoke).toHaveBeenNthCalledWith(2, expect.objectContaining({
      model: "large", extraArgs: "-c model_reasoning_effort=high", prompt: expect.stringContaining("First draft")
    }));
  });

  it("uses a separate read-only reviewer and reports its token count and resolved model", async ({ onTestFinished }) => {
    const workspacePath = await mkdtemp(join(tmpdir(), "forge-review-"));
    onTestFinished(() => rm(workspacePath, { recursive: true, force: true }));
    const invoke = vi.fn(async ({ model }: { model?: string }) => ({
      command: "cli", args: [], stderr: "", durationMs: 1, exitCode: 0, sessionId: null,
      stdout: model === "reviewer" ? JSON.stringify({ passed: true, summary: "OK", failedCriteria: [], feedback: "" }) : "Draft",
      trace: model === "reviewer" ? [{
        id: "usage", kind: "status" as const, status: "succeeded" as const,
        title: "Tokens", usage: { total: 50, model: "resolved-reviewer" }
      }] : []
    }));
    const app = createApp({ localCliExecutor: invoke });
    const project = await (await app.request("/api/projects", {
      method: "POST", body: JSON.stringify({ name: "TEST-测试项目", workspacePath })
    })).json();
    const { task } = await (await app.request("/api/tasks", {
      method: "POST", body: JSON.stringify({
        title: "Task", body: "Summarize", strategy: "pair", projectId: project.id,
        collaborators: [members[1], { ...agent, localCliPreset: "claude", role: "Check facts", model: "reviewer", effort: "medium" }]
      })
    })).json();
    const path = "/api/tasks/" + task.id;
    expect((await app.request(path + "/run", { method: "POST", body: "{}" })).status).toBe(201);
    await vi.waitFor(async () => {
      const { workflowRuns } = await (await app.request(path + "/workflow-runs")).json();
      expect(workflowRuns[0].workflowRun.status).toBe("succeeded");
      expect(workflowRuns[0].nodeRuns[0].trace).toContainEqual(expect.objectContaining({
        usage: { total: 50, model: "resolved-reviewer" }
      }));
    });
    expect(invoke).toHaveBeenNthCalledWith(2, expect.objectContaining({
      model: "reviewer", extraArgs: "--tools Read,Grep,Glob --effort medium",
      permissionMode: "default", streamJson: true, prompt: expect.stringContaining("Check facts")
    }));
  });

  it("does not silently substitute a discovered CLI for an unknown preset", async () => {
    const detect = vi.fn(async () => []);
    const result = await createApp({ localCliDetector: detect }).request("/api/tasks", {
      method: "POST", body: JSON.stringify({ title: "Task", body: "Inspect", ...agent, localCliPreset: "typo" })
    });
    expect(result.status).toBe(400);
    expect((await result.json()).error).toContain("Unknown Local CLI preset");
    expect(detect).not.toHaveBeenCalled();
  });

  it.each([
    { modelConfigId: "deleted" }, { model: "--invalid" }, { effort: "invalid" },
    { localCliPreset: "custom", model: "unsupported" }, { localCliPreset: "cursor", access: "read" },
    { tokenBudget: -1 }, { maxUpgrades: 3 }
  ])("rejects stale or unsupported options %o", async options => {
    const result = await createApp().request("/api/tasks", {
      method: "POST", body: JSON.stringify({
        title: "Task", body: "Summary", collaborators: [{ ...agent, ...options }]
      })
    });
    expect(result.status).toBe(400);
  });
});
