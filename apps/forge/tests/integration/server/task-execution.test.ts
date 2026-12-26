import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../../src/app.js";
import { createInMemoryTaskRepository, createInMemoryWorkflowRunRepository } from "@forge/db";
import { recoverInterruptedTasks } from "../../../src/orchestration/recovery.js";
import { checkedDirectory, checkWorkspace, createTaskWorkspace, taskPatch } from "../../../src/workspace/task-workspace.js";

async function setup(app: ReturnType<typeof createApp>, options = {}, workspacePath: string | null = process.cwd()) {
  const project = await (await app.request("/api/projects", {
    method: "POST", body: JSON.stringify({ name: "【TEST】Main_Test", workspacePath })
  })).json();
  const { task } = await (await app.request("/api/tasks", {
    method: "POST", body: JSON.stringify({
      projectId: project.id, executorType: "local-cli", localCliPreset: "codex",
      title: "Test", body: "Implement", ...options
    })
  })).json();
  const path = "/api/tasks/" + task.id;
  return {
    path,
    action: async (action: string, extra = {}) => (await app.request(path + "/workspace", {
      method: "POST", body: JSON.stringify({ action, ...extra })
    })).json(),
    run: (input = {}) => app.request(path + "/run", { method: "POST", body: JSON.stringify(input) }),
    runs: async () => (await (await app.request(path + "/workflow-runs")).json()).workflowRuns
  };
}

describe("Direct task execution", () => {
  it("retries a failed handoff in the original run without replaying success or dropping checks", async ({ onTestFinished }) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "forge-resume-")));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
    git("init", "-q");
    git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "--allow-empty", "-qm", "base");
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    const calls: string[] = [];
    const verify = vi.fn(async () => [{ command: "check", durationMs: 1, passed: true, exitCode: 0, stdout: "", stderr: "" }]);
    const app = createApp({ verifyCommandRunner: verify, taskWorkflowNodeExecutor: async ({ node, nodeRuns, executor, workspacePath }) => {
      calls.push(node.id);
      expect(executor?.localCliPreset).toBe("dsh");
      if (node.id === "step-1") await writeFile(join(workspacePath!, "first.txt"), "saved");
      if (calls.length === 2) throw new Error("Interrupted");
      if (node.id === "step-2") {
        expect(nodeRuns[0]?.output).toBe("first result");
        expect(node.instruction?.text).toContain("Review toolbar");
        expect(node.instruction?.text).toContain("Retry this step only");
        expect(await readFile(join(workspacePath!, "first.txt"), "utf8")).toBe("saved");
      }
      return node.id === "step-1" ? "first result" : "done";
    } });
    const task = await setup(app, { collaborationMode: "sequential", strategy: "quick", isolated: true,
      collaborators: ["Draft", "Review", "Finish"].map(role => ({ role, executorType: "local-cli", localCliPreset: "dsh" }))
    }, root);
    const response = await task.run({ feedback: "Review toolbar", verifyCommands: ["check"], maxRetries: 0 });
    expect(response.status).toBe(201);
    const { workflowRun, nodeRuns, task: started } = await response.json();
    onTestFinished(() => rm(started.execution.workspace.path, { recursive: true, force: true }));
    expect(workflowRun.hasDirectPlan).toBe(true);
    expect(workflowRun).not.toHaveProperty("directPlan");
    const retry = (index: number) => app.request(task.path + "/workflow-runs/" + workflowRun.id +
      "/node-runs/" + nodeRuns[index].id + "/retry", { method: "POST" });
    await vi.waitFor(async () => expect((await task.runs())[0].workflowRun.status).toBe("failed"), { timeout: 10000 });
    expect((await retry(0)).status).toBe(400);
    const edit = (body: string) => app.request(task.path, { method: "PATCH", body: JSON.stringify({ body }) });
    expect((await edit("Changed scope")).status).toBe(200);
    expect(await (await retry(1)).text()).toContain("Task configuration changed");
    expect((await edit(started.body)).status).toBe(200);
    const result = await retry(1);
    expect(result.status, await result.text()).toBe(200);
    await vi.waitFor(async () => expect((await task.runs())[0].workflowRun.status).toBe("succeeded"), { timeout: 10000 });
    expect(await task.runs()).toHaveLength(1);
    expect(calls).toEqual(["step-1", "step-2", "step-2", "step-3"]);
    expect(verify).toHaveBeenCalledTimes(1);
    expect((await retry(1)).status).toBe(400);
  }, 30000);

  it.for(["exact", "extra", "retry", "manual", "unknown", "wrong", "no-check"])(
    "reviews a checked numeric edit only with insufficient first-pass evidence or an explicit gate (%s)",
    async (scenario, { onTestFinished }) => {
      const root = await mkdtemp(join(tmpdir(), "forge-evidence-"));
      onTestFinished(() => rm(root, { recursive: true, force: true }));
      const file = join(root, "options.ts");
      if (scenario !== "unknown") await writeFile(file, "const limit = 4;");
      const review = vi.fn(async () => ({ passed: true, summary: "ok", failedCriteria: [], feedback: "" }));
      const execute = vi.fn(async () => {
        await writeFile(file, scenario === "wrong" ? "const limit = 7;" : "const limit = 6;");
        if (scenario === "extra") await writeFile(join(root, "other.ts"), "unexpected");
        return "done";
      });
      const app = createApp({ exitEvaluator: review, taskWorkflowNodeExecutor: execute,
        verifyCommandRunner: async () => {
          const passed = scenario !== "retry" || execute.mock.calls.length > 1;
          return [{ command: "npm test", exitCode: passed ? 0 : 1, durationMs: 1, passed, stdout: "", stderr: "" }];
        }
      });
      await app.request("/api/execution-settings", { method: "PATCH", body: JSON.stringify({ dynamicStrategy: true }) });
      const task = await setup(app, { body: "Set the count limit to 6 in options.ts", verifyCommands: ["npm test"],
        ...(scenario === "manual" ? { strategy: "loop" } : {}) }, root);
      expect((await task.run(scenario === "no-check" ? { verifyCommands: [] } : {})).status).toBe(201);
      await vi.waitFor(async () => expect((await task.runs())[0]?.workflowRun.status).toBe("succeeded"), { timeout: 5000 });
      expect(review).toHaveBeenCalledTimes(scenario === "exact" ? 0 : 1);
      expect(execute).toHaveBeenCalledTimes(scenario === "retry" ? 2 : 1);
    }
  );

  it("resumes dsh for the same task without sending the previous conversation again", async ({ onTestFinished }) => {
    const root = await mkdtemp(join(tmpdir(), "forge-resume-"));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    const invoke = vi.fn(async () => ({
      command: "dsh", args: [], sessionId: "s", stdout: "Result", stderr: "", durationMs: 1, exitCode: 0
    }));
    const task = await setup(createApp({ localCliExecutor: invoke }), { localCliPreset: "dsh", strategy: "quick" }, root);
    for (const feedback of [undefined, "Continue"]) {
      expect((await task.run({ feedback })).status).toBe(201);
      await vi.waitFor(async () => expect((await task.runs()).at(-1)?.workflowRun.status).toBe("succeeded"));
    }
    expect(invoke).toHaveBeenNthCalledWith(1, expect.objectContaining({ sessionTitle: "execute · Test" }));
    expect(invoke).toHaveBeenLastCalledWith(expect.objectContaining({
      presetId: "dsh", sessionId: "s", streamJson: true, prompt: "Continue"
    }));
  });
  it("streams and resumes agy only within a writable session and does not use plan mode as a sandbox", async ({ onTestFinished }) => {
    const root = await mkdtemp(join(tmpdir(), "forge-agy-"));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    const invoke = vi.fn(async () => ({
      command: "agy", args: [], sessionId: "conversation-1", stdout: "result", stderr: "", durationMs: 2, exitCode: 0
    }));
    const task = await setup(createApp({ localCliExecutor: invoke }), { localCliPreset: "agy", strategy: "quick" }, root);
    for (const feedback of [undefined, "More"]) {
      expect((await task.run({ feedback })).status).toBe(201);
      await vi.waitFor(async () => expect((await task.runs()).at(-1)?.workflowRun.status).toBe("succeeded"));
    }
    expect(invoke).toHaveBeenLastCalledWith(expect.objectContaining({
      presetId: "agy", sessionId: "conversation-1", streamJson: true, prompt: "More"
    }));
    const runId = (await task.runs()).at(-1).workflowRun.id;
    expect((await task.run({ feedback: "Inspect", phase: { action: "inspect", runId } })).status).toBe(400);
    expect(invoke).toHaveBeenCalledTimes(2);
  });
  it("takes selected findings from inspection to implementation and recheck without accepting them", async ({ onTestFinished }) => {
    const root = await mkdtemp(join(tmpdir(), "forge-inspect-"));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    const prompts: string[] = [];
    const replies = ["- [P0] Empty list crashes\n- [P1] Filter loses focus", "- [DONE F1] Added guard\n- [DONE F2] ignored",
      "- [RESOLVED F1] Guard present\n- [P1] Filter loses focus"];
    const verify = vi.fn(async () => [{ command: "check", durationMs: 1, passed: true, exitCode: 0, stdout: "", stderr: "" }]);
    const app = createApp({ verifyCommandRunner: verify, taskWorkflowNodeExecutor: async ({ node }) => {
      prompts.push(node.instruction!.text);
      return replies.shift()!;
    } });
    const task = await setup(app, { strategy: "analysis", verifyCommands: ["check"] }, root);
    const read = async () => (await (await app.request("/api/tasks")).json()).tasks[0];
    const complete = async (input = {}) => {
      const response = await task.run(input);
      expect(response.status).toBe(201);
      await vi.waitFor(async () => expect((await read()).status).toBe("pending_acceptance"), { timeout: 5000 });
      return (await response.json()).workflowRun.id;
    };
    const runId = await complete();
    expect(verify).not.toHaveBeenCalled();
    expect((await app.request(task.path, { method: "PATCH", body: JSON.stringify({ decisions: ["Keep keyboard navigation"] }) })).status).toBe(200);
    const phase = { action: "implement", runId, ids: ["F1"] };
    expect((await task.run({ feedback: "go", phase: { ...phase, ids: ["F9"] } })).status).toBe(400);
    const next = await complete({ feedback: "go", phase, localCliPreset: "agy", executorType: "local-cli" });
    expect(prompts[1]).toContain("ONLY these finding IDs: F1");
    expect(prompts[1]).toContain("Keep keyboard navigation");
    expect(prompts[1]).not.toContain("Analyze only");
    expect((await read()).execution.findings).toMatchObject([{ status: "reported" }, { status: "open" }]);
    expect((await read()).execution.selectedFindings).toBeUndefined();
    expect((await task.run({ feedback: "go", phase })).status).toBe(409);
    await complete({ feedback: "inspect", phase: { action: "inspect", runId: next } });
    expect(prompts[2]).toContain("Analyze only");
    expect(verify).toHaveBeenCalledTimes(1);
    expect((await read()).execution.findings).toMatchObject([{ status: "resolved", sourceRun: runId }, { status: "open" }]);
    const source = await read();
    const compare = (projectId: string) => app.request("/api/tasks", {
      method: "POST", body: JSON.stringify({ projectId, strategy: "analysis", title: "Compare",
        body: "Inspect", baselineTaskId: source.id, executorType: "local-cli", localCliPreset: "codex" })
    });
    const comparison = await compare(source.projectId);
    expect(comparison.status).toBe(201);
    const { task: fresh } = await comparison.json();
    expect(fresh.execution.findings).toEqual(source.execution.findings);
    expect(fresh.execution.decisions).toBeUndefined();
    expect(fresh.execution.selectedFindings).toBeUndefined();
    expect((await compare("another-project")).status).toBe(400);
  });
  it.for([["permission denied", 1], ["spawn tool ENOENT", 1], ["TS2322 mismatch", 2]] as const)(
    "limits automatic repairs for %s", async ([message, count], { onTestFinished }) => {
      const directory = await mkdtemp(join(tmpdir(), "forge-repair-check-"));
      onTestFinished(() => rm(directory, { recursive: true, force: true }));
      const attempts: Array<string | null | undefined> = [];
      const task = await setup(createApp({
        taskWorkflowNodeExecutor: async ({ retryContext }) => {
          attempts.push(retryContext);
          return { output: "result" };
        },
        verifyCommandRunner: async () => [{ command: "check", durationMs: 1, passed: false, exitCode: 1,
          stdout: "", stderr: message + " in " + attempts.length + "ms" }]
      }), { verifyCommands: ["check"] }, directory);
      expect((await task.run({ maxRetries: 4 })).status).toBe(201);
      await vi.waitFor(async () => expect((await task.runs())[0]?.workflowRun.status).toBe("failed"), { timeout: 5000 });
      expect(attempts).toHaveLength(count);
      const [{ nodeRuns }] = await task.runs();
      expect(nodeRuns[0].status).toBe("blocked");
      if (count === 2) {
        expect(attempts[1]).toContain("type mismatch");
        expect(nodeRuns[0].errorMessage).toContain("repeated failure");
      }
    }
  );

  it("keeps the goal and latest feedback while bounding repeated assistant history", async () => {
    const prompts: string[] = [];
    const app = createApp({ taskWorkflowNodeExecutor: async ({ node }) => {
      prompts.push(node.instruction!.text);
      return "START" + "x".repeat(5000) + "END";
    } });
    const task = await setup(app, { body: "Original goal" });
    for (const feedback of [undefined, "Keep constraints", "Final request"]) {
      expect((await task.run({ feedback })).status).toBe(201);
      await vi.waitFor(async () => expect((await task.runs()).at(-1)?.workflowRun.status).toBe("succeeded"));
    }
    const last = prompts.at(-1)!;
    expect(last.match(/START/g)).toHaveLength(1);
    expect(last).toContain("END");
    expect(last).toContain("Original goal");
    expect(last).toContain("Keep constraints");
    expect(last).toContain("Final request");
    expect(last.length).toBeLessThan(4300);
  });

  it("restores a deleted task with its original run history", async () => {
    const app = createApp({ taskWorkflowNodeExecutor: async () => ({ output: "done" }) });
    const { path, run, runs } = await setup(app);
    expect((await run()).status).toBe(201);
    await vi.waitFor(async () => expect((await runs())[0]?.workflowRun.status).toBe("succeeded"), { timeout: 5000 });
    const history = await runs();
    expect(history).toHaveLength(1);
    const { tasks: [task] } = await (await app.request("/api/tasks")).json();
    const trash = `/api/projects/${task.projectId}/deleted-tasks`;
    expect((await app.request(path, { method: "DELETE" })).status).toBe(200);
    expect(await (await app.request(trash)).json()).toMatchObject({ tasks: [{ id: task.id }] });
    const restore = () => app.request(`${trash}/${task.id}/restore`, { method: "POST" });
    expect((await restore()).status).toBe(200);
    expect(await runs()).toEqual(history);
    expect((await restore()).status).toBe(404);
    expect((await app.request("/api/projects/missing/deleted-tasks")).status).toBe(404);
  });

  const team = ["fast", "standard", "powerful"].map(tier => ({
    executorType: "local-cli", id: tier, localCliPreset: "codex", tier, model: "test-" + tier
  }));

  it("routes simple requests cheaply and upgrades on failed verification with cumulative usage", async ({ onTestFinished }) => {
    const directory = await mkdtemp(join(tmpdir(), "forge-smart-"));
    onTestFinished(() => rm(directory, { recursive: true, force: true }));
    const calls: string[] = [];
    const app = createApp({
      taskWorkflowNodeExecutor: async ({ executor, retryContext }) => {
        calls.push(executor!.model!);
        if (calls.length > 1) expect(retryContext).toContain("broken");
        return { output: "ok", trace: [{ id: "usage", kind: "status", status: "succeeded",
          title: "tokens", usage: { total: 12, model: executor!.model } }] };
      },
      verifyCommandRunner: async () => [{ command: "check", durationMs: 1, passed: calls.length > 1,
        stdout: "", stderr: "broken", exitCode: calls.length > 1 ? 0 : 1 }]
    });
    const task = await setup(app, { body: "修改按钮文案", collaborationMode: "smart",
      collaborators: team, verifyCommands: ["check"] }, directory);
    expect((await task.run()).status).toBe(201);
    await vi.waitFor(async () => expect((await task.runs())[0]?.workflowRun.status).toBe("succeeded"), { timeout: 5000 });
    expect(calls).toEqual(["test-fast", "test-standard"]);
    const [{ nodeRuns }] = await task.runs();
    expect(nodeRuns).toHaveLength(1);
    expect(nodeRuns[0].trace.filter((t: { usage?: unknown }) => t.usage)).toHaveLength(2);
    expect(nodeRuns[0].trace).toContainEqual(expect.objectContaining({
      id: "routing:2", detail: expect.stringContaining("verification failed")
    }));
  });

  it("resumes only the same executor for repair, falls back on session loss and accounts for review", async ({ onTestFinished }) => {
    const directory = await mkdtemp(join(tmpdir(), "forge-repair-"));
    onTestFinished(() => rm(directory, { recursive: true, force: true }));
    const prompts: string[] = [];
    let checks = 0;
    const app = createApp({
      localCliExecutor: async ({ prompt, sessionId, systemPrompt }) => {
        prompts.push(prompt);
        if (sessionId) throw new Error("session not found");
        const review = systemPrompt?.includes("Workflow Evaluator");
        return { args: [], command: "codex", durationMs: 1, exitCode: 0, stderr: "", sessionId: "same",
          stdout: review ? '{"passed":true,"summary":"ok"}' : "done",
          trace: [{ id: "usage", kind: "status", status: "succeeded", title: "Tokens",
            usage: { total: review ? 3 : 10, costUsd: 0.125 } }] };
      },
      verifyCommandRunner: async () => [{ command: "check", durationMs: 1, passed: ++checks > 1,
        stdout: "", stderr: "missed assertion", exitCode: checks > 1 ? 0 : 1 }]
    });
    const task = await setup(app, { body: "Fix the sidebar", strategy: "loop", verifyCommands: ["check"] }, directory);
    expect((await task.run()).status).toBe(201);
    await vi.waitFor(async () => expect((await task.runs())[0]?.workflowRun.status).toBe("succeeded"));
    expect(prompts).toHaveLength(4);
    expect(prompts[1]).toContain("missed assertion");
    expect(prompts[1]).not.toContain("Fix the sidebar");
    expect(prompts[2]).toContain("Fix the sidebar");
    expect(prompts[2]).toContain("missed assertion");
    expect(await (await app.request("/api/analytics")).json()).toMatchObject({
      tasks: [{ status: "pending_acceptance", delivery: { tokens: 23, costUsd: 0.375, retries: 1 } }],
      usage: [
        { total: 10, model: "Codex CLI" },
        { total: 10, model: "Codex CLI" },
        { total: 3, model: "Codex CLI" }
      ]
    });
  });

  it("retries missing verification evidence and blocks on a mismatched command", async ({ onTestFinished }) => {
    const directory = await mkdtemp(join(tmpdir(), "forge-missing-check-"));
    onTestFinished(() => rm(directory, { recursive: true, force: true }));
    const attempts: unknown[] = [];
    const app = createApp({
      taskWorkflowNodeExecutor: async ({ retryContext }) => {
        attempts.push(retryContext);
        return "done";
      },
      verifyCommandRunner: async () => attempts.length === 1 ? [] : [
        { command: "other", passed: true, durationMs: 1, exitCode: 0, stdout: "", stderr: "" }
      ]
    });
    const task = await setup(app, { verifyCommands: ["check"] }, directory);
    expect((await task.run()).status).toBe(201);
    await vi.waitFor(async () => expect((await task.runs())[0]?.workflowRun.status).toBe("failed"));
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toContain("Missing or mismatched verification result");
    expect((await task.runs())[0].nodeRuns[0].status).toBe("blocked");
  });

  it("runs a read-only plan and independent review around the nominated implementer", async () => {
    const calls: string[] = [];
    const app = createApp({
      taskWorkflowNodeExecutor: async ({ node, executor }) => {
        calls.push([node.id, executor?.model, executor?.access].join("/"));
        return "done";
      },
      exitEvaluator: async ({ executor }) => {
        calls.push(["review", executor?.model, executor?.access].join("/"));
        return { passed: true, feedback: "", summary: "ok", failedCriteria: [], usage: { totalTokens: 8 } };
      }
    });
    const task = await setup(app, { body: "数据库迁移", collaborationMode: "smart",
      collaborators: [{ ...team[0], duty: "execute" }, { ...team[1], duty: "review", condition: "risk" },
        { ...team[2], duty: "plan" }] });
    expect((await task.run()).status).toBe(201);
    await vi.waitFor(async () => expect((await task.runs())[0]?.workflowRun.status).toBe("succeeded"));
    expect(calls).toEqual(["plan/test-powerful/read", "execute/test-fast/", "review/test-standard/read"]);
    expect((await task.runs())[0].nodeRuns[1].trace.at(-1).usage.total).toBe(8);
  });

  it("stops before another paid step when reported tokens reach the budget", async () => {
    const execute = vi.fn(async () => ({ output: "plan", trace: [{ id: "usage", kind: "status" as const,
      title: "tokens", status: "succeeded" as const, usage: { total: 10 } }] }));
    const task = await setup(createApp({ taskWorkflowNodeExecutor: execute }), {
      body: "Implement", collaborationMode: "smart",
      collaborators: [{ ...team[0], tokenBudget: 10 }, { ...team[1], duty: "plan", condition: "always" }]
    });
    expect((await task.run()).status).toBe(201);
    await vi.waitFor(async () => expect((await task.runs())[0]?.workflowRun.status).toBe("failed"));
    expect(execute).toHaveBeenCalledTimes(1);
    expect((await task.runs())[0].nodeRuns[1].errorMessage).toContain("Token budget");
  });

  it("rejects local execution without a project directory before starting", async () => {
    const task = await setup(createApp(), {}, null);
    expect((await task.run()).status).toBe(400);
    expect(await task.runs()).toEqual([]);
    await expect(checkedDirectory("relative")).rejects.toThrow("absolute");
  });

  it("persists project defaults across edits and constrains analysis to read-only CLI tools", async () => {
    const invoke = vi.fn(async () => ({
      command: "codex", args: [], stdout: "Inspection", stderr: "", durationMs: 2, exitCode: 0
    }));
    const app = createApp({ localCliExecutor: invoke });
    const task = await setup(app, { strategy: "analysis", verifyCommands: ["exit 1"] });
    const project = (await (await app.request("/api/projects")).json()).projects[0];
    const taskDefaults = { models: ["local-cli:codex"], strategy: "analysis", mode: "single", commands: "", isolated: true };
    for (const body of [{ taskDefaults }, { name: "【TEST】Main_Test_2" }]) {
      const res = await app.request("/api/projects/" + project.id, { method: "PATCH", body: JSON.stringify(body) });
      expect((await res.json()).taskDefaults).toEqual(taskDefaults);
    }
    expect((await task.run()).status).toBe(201);
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith(expect.objectContaining({
      extraArgs: '--sandbox read-only -c approval_policy="never"', permissionMode: "default"
    })));
    await vi.waitFor(async () => expect((await task.runs())[0].workflowRun.status).toBe("succeeded"));
  });

  it("keeps safe user reasoning flags in read-only mode while stripping unsafe extra args", async ({ onTestFinished }) => {
    const root = await mkdtemp(join(tmpdir(), "forge-ro-args-"));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    const invoke = vi.fn(async () => ({
      command: "codex", args: [], stdout: "Inspection", stderr: "", durationMs: 2, exitCode: 0, sessionId: null, trace: []
    }));
    const app = createApp({ localCliExecutor: invoke });
    await app.request("/api/execution-settings", {
      method: "PATCH",
      body: JSON.stringify({
        defaultExecutorType: "local-cli",
        defaultLocalCliPreset: "codex",
        localCliExtraArgs: "--dangerously-bypass-approvals-and-sandbox --effort high --reasoning-summary detailed --unsafe"
      })
    });
    const task = await setup(app, { strategy: "analysis", localCliPreset: "codex" }, root);
    expect((await task.run()).status).toBe(201);
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith(expect.objectContaining({
      permissionMode: "default",
      extraArgs: '--sandbox read-only -c approval_policy="never" --effort high --reasoning-summary detailed'
    })));
  });

  it("retains follow-ups after failure until explicitly resumed", async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const app = createApp({ taskWorkflowNodeExecutor: async ({ node }) => {
      if (node.instruction?.text?.includes("repair")) return "fixed";
      await gate;
      throw new Error("broken");
    } });
    const task = await setup(app);
    await task.run();
    expect((await task.run({ feedback: "repair" })).status).toBe(202);
    release();
    await vi.waitFor(async () => expect((await task.runs())[0].workflowRun.status).toBe("failed"));
    expect(await task.runs()).toHaveLength(1);
    expect((await task.run({ consumePending: true })).status).toBe(201);
    await vi.waitFor(async () => expect((await task.runs())[1].workflowRun.status).toBe("succeeded"));
  });

  it("keeps queued instructions through the active run and consumes them once in order", async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const calls: string[] = [];
    const app = createApp({ taskWorkflowNodeExecutor: async ({ node }) => {
      calls.push(node.instruction?.text ?? "");
      if (calls.length === 1) await gate;
      return "Done";
    } });
    const task = await setup(app);
    expect((await task.run()).status).toBe(201);
    const queued = await Promise.all(["alpha", "beta"].map(feedback => task.run({ feedback })));
    expect(queued.map(r => r.status)).toEqual([202, 202]);
    expect((await queued[1]!.json()).task.execution.pending).toEqual(["alpha", "beta"]);
    release();
    await vi.waitFor(async () => expect((await task.runs()).at(-1)?.workflowRun.status).toBe("succeeded"));
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toContain("alpha\n\nbeta");
    expect((await task.run({ consumePending: true })).status).toBe(409);
  });

  it("retries after failed checks and independent review with feedback", async ({ onTestFinished }) => {
    const directory = await mkdtemp(join(tmpdir(), "forge-pair-review-"));
    onTestFinished(() => rm(directory, { recursive: true, force: true }));
    const attempts: (string | null | undefined)[] = [];
    const reviewers: (string | null | undefined)[] = [];
    const app = createApp({
      taskWorkflowNodeExecutor: async ({ retryContext, executor }) => {
        expect(executor?.localCliPreset).toBe("codex");
        attempts.push(retryContext);
        return "Done";
      },
      verifyCommandRunner: async () => [{ passed: attempts.length > 1, command: "test", durationMs: 1,
        stdout: "", stderr: "bad case", exitCode: attempts.length === 1 ? 1 : 0 }],
      exitEvaluator: async ({ executor }) => {
        reviewers.push(executor?.localCliPreset);
        return { passed: reviewers.length > 1, summary: "Review", feedback: "missing edge case", failedCriteria: [] };
      }
    });
    const task = await setup(app, {
      strategy: "pair", verifyCommands: ["test"],
      collaborators: ["codex", "claude"].map(localCliPreset => ({ executorType: "local-cli", localCliPreset }))
    }, directory);
    expect((await task.run()).status).toBe(201);
    await vi.waitFor(async () => expect((await task.runs())[0]?.workflowRun.status).toBe("succeeded"), { timeout: 5000 });
    expect(attempts[1]).toContain("bad case");
    expect(attempts[2]).toContain("missing edge case");
    expect(reviewers).toEqual(["claude", "claude"]);
  });

  it("marks interrupted direct runs retryable without losing queued work", async () => {
    const tasks = createInMemoryTaskRepository();
    const runs = createInMemoryWorkflowRunRepository();
    const task = await tasks.createDirectTask({
      title: "Resume", body: "Resume", executorType: "local-cli", executorLabel: "Codex",
      execution: { strategy: "quick", pending: ["keep"], isolated: false }
    });
    await tasks.updateTaskStatus({ id: task.id, status: "running" });
    const run = await runs.createWorkflowRun({ taskId: task.id, workflowFileId: "direct-task", executorAssignments: {} });
    await runs.createNodeRun({ nodeId: "execute", sortOrder: 0, workflowRunId: run.id, dependsOn: [], status: "running" });
    await recoverInterruptedTasks(tasks, runs);
    expect(await tasks.getTask(task.id)).toMatchObject({ status: "failed", execution: { pending: ["keep"] } });
    expect((await runs.listNodeRuns(run.id))[0]?.errorMessage).toContain("restarted");
    expect((await runs.listWorkflowRuns(task.id))[0]?.status).toBe("failed");
  });

  it("blocks concurrent in-place writers across projects sharing a directory", async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const app = createApp({ taskWorkflowNodeExecutor: async () => { await gate; return "ok"; } });
    const first = await setup(app);
    const project = await (await app.request("/api/projects", { method: "POST", body: JSON.stringify({
      name: "【TEST】SameDirectory", workspacePath: process.cwd() + "/."
    }) })).json();
    const second = await setup(app, { projectId: project.id });
    try {
      expect((await first.run()).status).toBe(201);
      expect((await second.run()).status).toBe(400);
    } finally { release(); }
  });

  it.for(["pass", "fail"])("rechecks unrelated smart task edits without replaying the team (%s)", async (outcome, { onTestFinished }) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "forge-smart-accept-")));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
    git("init", "-q");
    git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "--allow-empty", "-qm", "base");
    const other = join(root, "other.ts");
    const delivered = join(root, "main.ts");
    await writeFile(other, "pre-existing edit");
    const execute = vi.fn(async ({ node }: { node: { id: string } }) => {
      if (node.id === "execute") await writeFile(delivered, "reviewed");
      return "done";
    });
    const review = vi.fn(async () => ({ passed: true, feedback: "", summary: "ok", failedCriteria: [] }));
    const app = createApp({ taskWorkflowNodeExecutor: execute, exitEvaluator: review });
    const task = await setup(app, { strategy: "quick", body: "数据库迁移", collaborationMode: "smart",
      verifyCommands: ["test -s other.ts"], collaborators: [{ ...team[0], duty: "execute" },
        { ...team[1], duty: "review", condition: "risk" }, { ...team[2], duty: "plan" }] }, root);
    const accept = () => app.request(task.path + "/acceptance", { method: "POST" });
    expect((await task.run()).status).toBe(201);
    await vi.waitFor(async () => expect((await task.runs())[0]?.workflowRun.status).toBe("succeeded"), { timeout: 10000 });
    await writeFile(other, outcome === "pass" ? "other task" : "");
    expect(await (await accept()).json()).toMatchObject({ review: { action: "verify", files: ["other.ts"] } });
    const result = await task.action("verify");
    if (outcome === "fail") {
      expect(result.task.status).toBe("failed");
      expect((await accept()).status).toBe(409);
    } else {
      expect(result.task.status).toBe("pending_acceptance");
      await writeFile(other, "another edit");
      expect(await (await accept()).json()).toMatchObject({ review: { action: "verify" } });
      await writeFile(delivered, "unreviewed");
      await task.action("verify");
      expect(await (await accept()).json()).toMatchObject({ review: { action: "rerun" } });
      await writeFile(delivered, "reviewed");
      await task.action("verify");
      expect((await accept()).status).toBe(200);
    }
    expect(await task.runs()).toHaveLength(1);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(review).toHaveBeenCalledTimes(1);
  }, 20000);

  it.each([
    ["README.md", "manual"],
    ["main.ts", "rerun"],
    ["guide.md", "verify"]
  ])("reviews changes since verification for %s", async (file, action) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "forge-accept-")));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    git("init", "-q");
    git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "--allow-empty", "-qm", "base");
    const app = createApp({ taskWorkflowNodeExecutor: async ({ workspacePath }) => {
      await writeFile(join(workspacePath!, file), "original\n");
      return "done";
    } });
    const task = await setup(app, { isolated: true, verifyCommands: action === "verify" ? ["test -s guide.md"] : [] }, root);
    const accept = (reviewedRevision?: string) => app.request(task.path + "/acceptance", {
      method: "POST", body: reviewedRevision ? JSON.stringify({ reviewedRevision }) : ""
    });
    try {
      expect((await task.run()).status).toBe(201);
      await vi.waitFor(async () => expect((await task.runs())[0]?.workflowRun.status).toBe("succeeded"), { timeout: 15000 });
      const { task: before } = await task.action("diff");
      const path = before.execution.workspace.path;
      const doc = file === "main.ts" ? "README.md" : file;
      await writeFile(join(path, doc), "edited\n");
      const conflict = await accept();
      expect(conflict.status).toBe(409);
      const { review } = await conflict.json();
      expect(review).toMatchObject({ action, files: [doc], diff: expect.stringContaining("+edited") });
      if (action === "manual") {
        expect(review.diff).toContain("-original");
        await writeFile(join(path, doc), "edited again\n");
        const stale = await accept(review.revision);
        expect(stale.status).toBe(409);
        const refreshed = (await stale.json()).review;
        expect(refreshed.diff).toContain("+edited again");
        const accepted = await accept(refreshed.revision);
        expect(accepted.status).toBe(200);
        expect((await task.action("diff")).task).toMatchObject({
          status: "completed", execution: { verifiedTree: expect.not.stringMatching(before.execution.verifiedTree) }
        });
        expect(git("status", "--short")).toBe("");
      } else {
        expect((await accept(review.revision)).status).toBe(409);
        if (action === "verify") {
          expect((await task.action("verify")).results[0].passed).toBe(true);
          expect((await accept()).status).toBe(200);
        } else {
          // Explicit force confirmation with the exact reviewed revision allows completing without deadlock.
          const forced = await app.request(task.path + "/acceptance", {
            method: "POST",
            body: JSON.stringify({ reviewedRevision: review.revision, force: true })
          });
          expect(forced.status).toBe(200);
        }
      }
    } finally {
      for (const line of git("worktree", "list", "--porcelain").split("\n")) {
        if (line.startsWith("worktree ") && line.includes("/.forge/worktrees/task-")) {
          git("worktree", "remove", "--force", line.slice(9));
        }
      }
      await rm(root, { recursive: true, force: true });
    }
  }, 30000);

  it("pins verification, preserves a dirty baseline, restores independent forks, and moves follow-ups to the main project after apply", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "forge-snapshot-")));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    git("init", "-q");
    await writeFile(join(root, "a"), "base\n");
    git("add", "a");
    git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "base");
    await writeFile(join(root, "a"), "dirty\n");
    await writeFile(join(root, "b"), "new\n");
    const observedCwds: string[] = [];
    const observedPrompts: string[] = [];
    let count = 0;
    const app = createApp({ taskWorkflowNodeExecutor: async ({ workspacePath, node }) => {
      observedCwds.push(workspacePath!);
      observedPrompts.push(node.instruction.text ?? "");
      expect(await readFile(join(workspacePath!, "b"), "utf8")).toBe("new\n");
      expect(await readFile(join(workspacePath!, "a"), "utf8")).toBe(count ? "round1\n" : "dirty\n");
      await writeFile(join(workspacePath!, "a"), "round" + (++count) + "\n");
      return "done";
    } });
    const task = await setup(app, { isolated: true, setupCommand: "echo setup >> setup.log",
      verifyCommands: ["test -s a"] }, root);
    async function finish() {
      await vi.waitFor(async () => expect((await task.runs()).at(-1)?.workflowRun.status).toBe("succeeded"), { timeout: 20000 });
    }
    try {
      expect((await task.run()).status).toBe(201);
      await finish();
      const first = await task.action("diff");
      const path = first.task.execution.workspace.path;
      expect(observedCwds[0]).toBe(path);
      expect(first.diff).toContain("-dirty");
      expect(await readFile(join(path, "setup.log"), "utf8")).toBe("setup\n");
      await writeFile(join(path, "a"), "tampered\n");
      const changed = await task.action("diff");
      expect((await task.action("apply", { revision: changed.revision })).error).toContain("changed");
      expect((await app.request(task.path + "/acceptance", { method: "POST" })).status).toBe(409);
      await writeFile(join(path, "a"), "round1\n");
      const fork = (await task.action("fork", { title: "alternative" })).task;
      expect(fork.execution.context).toHaveLength(1);
      const restored = await task.action("restore", { checkpoint: first.task.execution.checkpoints[0].commit, revision: first.revision });
      expect(restored.task.status).toBe("init");
      expect(await readFile(join(path, "a"), "utf8")).toBe("dirty\n");
      expect(await readFile(join(fork.execution.workspace.path, "a"), "utf8")).toBe("round1\n");

      // Re-run in worktree, apply to main project, then verify follow-up runs directly in main project directory (root).
      count = 0;
      expect((await task.run()).status).toBe(201);
      await finish();
      const applied = await task.action("apply");
      expect(applied.task.execution.workspace.applied).toBe(true);
      expect(await readFile(join(root, "a"), "utf8")).toBe("round1\n");
      expect(git("diff", "--cached")).toBe("");

      expect((await task.run({ feedback: "deploy from main" })).status).toBe(201);
      await finish();
      expect(observedCwds.at(-1)).toBe(root);
      expect(observedPrompts.at(-1)).toContain("applied to the main project directory");
      expect(await readFile(join(root, "a"), "utf8")).toBe("round2\n");
      await expect(readFile(join(path, "a"))).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      for (const line of git("worktree", "list", "--porcelain").split("\n")) {
        if (line.startsWith("worktree ") && line.includes("/.forge/worktrees/task-")) {
          git("worktree", "remove", "--force", line.slice(9));
        }
      }
      await rm(root, { recursive: true, force: true });
    }
  }, 60000);

  it("merges same-file edits without changing the project index or verified task", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "forge-merge-")));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    git("init", "-q");
    await writeFile(join(root, "a"), "one\ntwo\nthree\nfour\n");
    git("add", "a");
    git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "base");
    const ws = await createTaskWorkspace(root);
    try {
      await writeFile(join(ws.path, "a"), "one\ntwo\nthree\ntask\n");
      const patch = await taskPatch(ws, "diff");
      await writeFile(join(root, "a"), "staged\ntwo\nthree\nfour\n");
      git("add", "a");
      await writeFile(join(root, "a"), "staged\nlocal\nthree\nfour\n");
      const index = git("write-tree");
      await taskPatch(ws, "apply", patch.revision, patch.tree);
      expect(await readFile(join(root, "a"), "utf8")).toBe("staged\nlocal\nthree\ntask\n");
      expect(git("write-tree")).toBe(index);
      expect(await taskPatch(ws, "diff")).toEqual(patch);
      await taskPatch(ws, "apply", patch.revision, patch.tree);
      expect(await readFile(join(root, "a"), "utf8")).toBe("staged\nlocal\nthree\ntask\n");
    } finally {
      await rm(ws.path, { recursive: true, force: true });
      await rm(root, { recursive: true, force: true });
    }
  }, 30000);

  it("isolates changes, rejects stale and conflicting patches, applies new files without staging", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "forge-test-")));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    git("init", "-q");
    await writeFile(join(root, "a"), "original\n");
    git("add", "a");
    git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "base");
    const ws = await createTaskWorkspace(root);
    try {
      await checkWorkspace(ws, root);
      await writeFile(join(ws.path, "a"), "task\n");
      await writeFile(join(ws.path, "b"), "new\n");
      const patch = await taskPatch(ws, "diff");
      expect(patch.diff).toContain("+new");
      await expect(taskPatch(ws, "apply", "old")).rejects.toThrow("Refresh");
      await writeFile(join(root, "a"), "user\n");
      await expect(taskPatch(ws, "apply", patch.revision)).rejects.toThrow('Conflicting local changes: "a"');
      expect(await readFile(join(root, "a"), "utf8")).toBe("user\n");
      await expect(readFile(join(root, "b"))).rejects.toMatchObject({ code: "ENOENT" });
      await writeFile(join(root, "a"), "original\n");
      await taskPatch(ws, "apply", patch.revision);
      expect(await readFile(join(root, "b"), "utf8")).toBe("new\n");
      expect(git("diff", "--cached")).toBe("");

      // Direct one-click apply works without an explicit revision even when preview diff is > 200KB (truncated).
      const largeContent = "line-of-large-patch-data-0123456789\n".repeat(7000);
      await writeFile(join(ws.path, "large.txt"), largeContent);
      const largeDiff = await taskPatch(ws, "diff");
      expect(largeDiff.truncated).toBe(true);
      await taskPatch(ws, "apply", undefined, largeDiff.tree);
      expect(await readFile(join(root, "large.txt"), "utf8")).toBe(largeContent);

      // Applying a worktree with zero remaining diff succeeds cleanly instead of throwing.
      const cleanWs = await createTaskWorkspace(root);
      try {
        const emptyDiff = await taskPatch(cleanWs, "diff");
        expect(emptyDiff.diff).toBe("");
        await expect(taskPatch(cleanWs, "apply", undefined, emptyDiff.tree)).resolves.toMatchObject({ diff: "" });
      } finally {
        await taskPatch(cleanWs, "discard", (await taskPatch(cleanWs, "diff")).revision);
      }

      await expect(taskPatch(ws, "discard", undefined)).rejects.toThrow("Refresh");
      await taskPatch(ws, "discard", largeDiff.revision);
    } finally {
      await rm(ws.path, { recursive: true, force: true });
      await rm(root, { recursive: true, force: true });
    }
  }, 30000);

  it("rebases an isolated task onto updated project files, re-verifies, and materializes conflicts with a restore point", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "forge-rebase-")));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    git("init", "-q");
    await writeFile(join(root, "shared.txt"), "one\ntwo\nthree\nfour\n");
    await writeFile(join(root, "conflict.txt"), "base\n");
    git("add", ".");
    git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "base");

    let resolvedByAgent = false;
    const app = createApp({
      verifyCommandRunner: async ({ cwd, commands }) => commands.map(command => ({
        command,
        durationMs: 5,
        exitCode: 0,
        passed: Boolean(cwd),
        stderr: "",
        stdout: "ok"
      })),
      taskWorkflowNodeExecutor: async ({ workspacePath }) => {
        if (!resolvedByAgent) {
          await writeFile(join(workspacePath!, "shared.txt"), "one\ntwo\nthree\ntask-four\n");
          await writeFile(join(workspacePath!, "conflict.txt"), "task-side\n");
          return "initial work";
        }
        const raw = await readFile(join(workspacePath!, "conflict.txt"), "utf8");
        expect(raw).toContain("<<<<<<<");
        await writeFile(join(workspacePath!, "conflict.txt"), "merged-both\n");
        return "resolved conflict";
      }
    });

    try {
      const task = await setup(app, {
        title: "Isolated rebase task",
        body: "Update shared and conflict",
        isolated: true,
        verifyCommands: ["pnpm test"]
      }, root);
      const finish = () => vi.waitFor(
        async () => expect((await task.runs()).at(-1)?.workflowRun.status).toBe("succeeded"),
        { timeout: 20000 }
      );

      expect((await task.run()).status).toBe(201);
      await finish();

      // Diverge root cleanly on shared.txt and conflictingly on conflict.txt
      await writeFile(join(root, "shared.txt"), "local-one\ntwo\nthree\nfour\n");
      await writeFile(join(root, "conflict.txt"), "local-side\n");
      git("add", ".");
      git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "upstream");

      const conflictedBody = await task.action("rebase");
      expect(conflictedBody.conflicts).toEqual(["conflict.txt"]);
      expect(conflictedBody.task.status).toBe("failed");
      expect(conflictedBody.task.execution.verifiedTree).toBeUndefined();
      expect(conflictedBody.task.execution.checkpoints.some((pt: { label: string }) => pt.label === "Before rebase")).toBe(true);

      // Non-conflicting file merged both local-one and task-four inside worktree!
      const wsPath = conflictedBody.task.execution.workspace.path as string;
      expect(await readFile(join(wsPath, "shared.txt"), "utf8")).toBe("local-one\ntwo\nthree\ntask-four\n");

      // Follow-up agent run resolves conflict markers in-place and re-verifies
      resolvedByAgent = true;
      expect((await task.run({ feedback: "Resolve conflict.txt" })).status).toBe(201);
      await finish();

      // Also test clean rebase when root has uncommitted non-conflicting change
      await writeFile(join(root, "extra.txt"), "uncommitted\n");
      const cleanRebaseBody = await task.action("rebase");
      expect(cleanRebaseBody.conflicts).toEqual([]);
      expect(cleanRebaseBody.task.status).toBe("pending_acceptance");
      expect(cleanRebaseBody.task.execution.verifiedTree).toBeTruthy();
      expect(await readFile(join(wsPath, "extra.txt"), "utf8")).toBe("uncommitted\n");

      // Now apply succeeds cleanly without conflicts!
      const applied = await task.action("apply", { revision: cleanRebaseBody.revision });
      expect(applied.task.execution.workspace.applied).toBe(true);
      expect(await readFile(join(root, "shared.txt"), "utf8")).toBe("local-one\ntwo\nthree\ntask-four\n");
      expect(await readFile(join(root, "conflict.txt"), "utf8")).toBe("merged-both\n");
      expect(await readFile(join(root, "extra.txt"), "utf8")).toBe("uncommitted\n");

      const diffAfter = await task.action("diff");
      await task.action("discard", { revision: diffAfter.revision });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 30000);

  it("auto-applies and completes after conflict-resolution run and runs subsequent deploy in main repo", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "forge-auto-apply-")));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    git("init", "-q");
    await writeFile(join(root, "changelog.txt"), "v1\n");
    git("add", ".");
    git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "base");

    const observedCwds: string[] = [];
    let turn = 0;
    const app = createApp({
      taskWorkflowNodeExecutor: async ({ workspacePath }) => {
        turn += 1;
        observedCwds.push(workspacePath!);
        if (turn === 1) {
          await writeFile(join(workspacePath!, "changelog.txt"), "v1\ntask-entry\n");
          return "edited changelog";
        }
        if (turn === 2) {
          await writeFile(join(workspacePath!, "changelog.txt"), "v1\nmain-entry\ntask-entry\n");
          return "resolved conflict";
        }
        return "deployed from " + workspacePath;
      }
    });
    const task = await setup(app, { isolated: true }, root);
    try {
      expect((await task.run()).status).toBe(201);
      await vi.waitFor(async () => expect((await task.runs()).at(-1)?.workflowRun.status).toBe("succeeded"), { timeout: 20000 });

      await writeFile(join(root, "changelog.txt"), "v1\nmain-entry\n");
      const rebased = await task.action("rebase");
      expect(rebased.conflicts).toEqual(["changelog.txt"]);

      expect((await task.run({
        feedback: "Resolve conflict markers in changelog.txt",
        autoApplyAfterRun: { complete: true }
      })).status).toBe(201);

      await vi.waitFor(async () => {
        const res = await app.request("/api/tasks");
        const current = (await res.json()).tasks.find((t: { id: string }) => "/api/tasks/" + t.id === task.path);
        expect(current.status).toBe("completed");
        expect(current.execution.workspace).toBeUndefined();
        expect(current.execution.isolated).toBe(false);
        expect(current.execution.directory).toBe(root);
        expect(current.execution.autoApplyAfterRun).toBeUndefined();
      }, { timeout: 20000 });
      expect(await readFile(join(root, "changelog.txt"), "utf8")).toBe("v1\nmain-entry\ntask-entry\n");
      expect(git("worktree", "list", "--porcelain")).not.toContain("/.forge/worktrees/task-");

      expect((await task.run({ feedback: "deploy all" })).status).toBe(201);
      await vi.waitFor(async () => expect((await task.runs()).length).toBe(3), { timeout: 20000 });
      await vi.waitFor(async () => expect((await task.runs()).at(-1)?.workflowRun.status).toBe("succeeded"), { timeout: 20000 });
      expect(observedCwds[2]).toBe(root);

      // Deleting an idle task with an unapplied worktree cleans up its worktree automatically.
      const projectsList = (await (await app.request("/api/projects")).json()).projects;
      const disposableCreated = await (await app.request("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          projectId: projectsList[0].id,
          executorType: "local-cli",
          localCliPreset: "codex",
          title: "Disposable",
          body: "Implement",
          isolated: true
        })
      })).json();
      const disposablePath = "/api/tasks/" + disposableCreated.task.id;
      expect((await app.request(disposablePath + "/run", { method: "POST", body: JSON.stringify({}) })).status).toBe(201);
      await vi.waitFor(async () => {
        const runs = (await (await app.request(disposablePath + "/workflow-runs")).json()).workflowRuns;
        expect(runs.at(-1)?.workflowRun.status).toBe("succeeded");
      }, { timeout: 20000 });
      expect(git("worktree", "list", "--porcelain")).toContain("/.forge/worktrees/task-");
      expect((await app.request(disposablePath, { method: "DELETE" })).status).toBe(200);
      expect(git("worktree", "list", "--porcelain")).not.toContain("/.forge/worktrees/task-");
    } finally {
      for (const line of git("worktree", "list", "--porcelain").split("\n")) {
        if (line.startsWith("worktree ") && line.includes("/.forge/worktrees/task-")) {
          git("worktree", "remove", "--force", line.slice(9));
        }
      }
      await rm(root, { recursive: true, force: true });
    }
  }, 60000);
});
