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
      extraArgs: "--sandbox read-only", permissionMode: "default"
    })));
    await vi.waitFor(async () => expect((await task.runs())[0].workflowRun.status).toBe("succeeded"));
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

  it("retries after failed checks and independent review with feedback", async () => {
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
    });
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

  it("pins verification, preserves a dirty baseline, continues after apply and restores independent forks", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "forge-snapshot-")));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    git("init", "-q");
    await writeFile(join(root, "a"), "base\n");
    git("add", "a");
    git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "base");
    await writeFile(join(root, "a"), "dirty\n");
    await writeFile(join(root, "b"), "new\n");
    let count = 0;
    const app = createApp({ taskWorkflowNodeExecutor: async ({ workspacePath }) => {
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
      expect(first.diff).toContain("-dirty");
      await writeFile(join(path, "a"), "tampered\n");
      const changed = await task.action("diff");
      expect((await task.action("apply", { revision: changed.revision })).error).toContain("changed");
      expect((await app.request(task.path + "/acceptance", { method: "POST" })).status).toBe(409);
      await writeFile(join(path, "a"), "round1\n");
      const applied = await task.action("apply", { revision: first.revision });
      expect(applied.task.execution.workspace.applied).toBe(true);
      expect((await task.run({ feedback: "second" })).status).toBe(201);
      await finish();
      const second = await task.action("diff");
      expect(second.diff).toContain("-round1");
      expect(await readFile(join(path, "setup.log"), "utf8")).toBe("setup\n");
      const fork = (await task.action("fork", { title: "alternative" })).task;
      expect(fork.execution.context).toHaveLength(2);
      const restored = await task.action("restore", { checkpoint: first.task.execution.checkpoints.at(-1).commit, revision: second.revision });
      expect(restored.task.status).toBe("init");
      expect(await readFile(join(path, "a"), "utf8")).toBe("round1\n");
      expect(await readFile(join(fork.execution.workspace.path, "a"), "utf8")).toBe("round2\n");
      expect(await readFile(join(root, "a"), "utf8")).toBe("round1\n");
      expect(git("diff", "--cached")).toBe("");
    } finally {
      for (const line of git("worktree", "list", "--porcelain").split("\n")) {
        if (line.startsWith("worktree ") && line.includes("/.forge/worktrees/task-")) {
          git("worktree", "remove", "--force", line.slice(9));
        }
      }
      await rm(root, { recursive: true, force: true });
    }
  }, 60000);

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
      await expect(taskPatch(ws, "apply", patch.revision)).rejects.toThrow("Conflicting");
      expect(await readFile(join(root, "a"), "utf8")).toBe("user\n");
      await writeFile(join(root, "a"), "original\n");
      await taskPatch(ws, "apply", patch.revision);
      expect(await readFile(join(root, "b"), "utf8")).toBe("new\n");
      expect(git("diff", "--cached")).toBe("");
      await taskPatch(ws, "discard", patch.revision);
    } finally {
      await rm(ws.path, { recursive: true, force: true });
      await rm(root, { recursive: true, force: true });
    }
  }, 30000);
});
