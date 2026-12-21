import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createApp } from "../../../src/app.js";

it.each(["succeeded", "failed", "cancelled", "worker failure"])("isolates development workers until %s", async status => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "forge-development-")));
  vi.stubEnv("HOME", home);
  const root = join(home, "repo");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: home, encoding: "utf8" }).trim();
  const paths = new Set<string>();
  const verified: string[] = [];
  try {
    git("init", "-q", root);
    const tree = git("-C", root, "write-tree");
    const base = git("-C", root, "-c", "user.name=Test", "-c", "user.email=test@example.org",
      "commit-tree", tree, "-m", "base");
    git("-C", root, "update-ref", "HEAD", base);
    const app = createApp({
      taskWorkflowNodeExecutor: async ({ node, workspacePath, executor, signal }) => {
        paths.add(workspacePath!);
        if (status === "worker failure" && node.id === "worker-1") {
          await vi.waitFor(() => expect(paths.size).toBe(2));
          throw new Error("Worker crashed");
        }
        if (status === "cancelled" || status === "worker failure") {
          await new Promise<void>(resolve => signal!.addEventListener("abort", () => resolve()));
        } else {
          const file = status === "failed" ? "outside" : executor!.scope![0]!;
          await writeFile(join(workspacePath!, file), node.id);
        }
        return node.id + " finished";
      },
      verifyCommandRunner: async ({ cwd }) => {
        for (const file of ["web", "api"]) verified.push(await readFile(join(cwd!, file), "utf8"));
        return [{ command: "verify", durationMs: 1, exitCode: 0, passed: true, stderr: "", stdout: "" }];
      }
    });
    const post = (path: string, body = {}) => app.request(path, { method: "POST", body: JSON.stringify(body) });
    const project = await (await post("/api/projects", { name: "TEST-测试项目", workspacePath: root })).json();
    const { task } = await (await post("/api/tasks", {
      title: "Development", body: "Implement", projectId: project.id, collaborationMode: "development",
      verifyCommands: ["verify"], executorType: "local-cli", localCliPreset: "codex",
      collaborators: ["web", "api"].map(id => ({ id, executorType: "local-cli", localCliPreset: "codex", scope: [id] }))
    })).json();
    const path = "/api/tasks/" + task.id;
    const run = await post(path + "/run");
    expect(run.status).toBe(201);
    const { workflowRun, task: started } = await run.json();
    const target = started.execution.workspace.path;
    const runs = path + "/workflow-runs";
    await vi.waitFor(() => expect(paths.size).toBe(2), { timeout: 10_000 });
    expect(paths.has(root) || paths.has(target)).toBe(false);
    if (status === "cancelled") {
      expect((await post(runs + "/" + workflowRun.id + "/cancel")).status).toBe(200);
    }
    await vi.waitFor(async () => {
      const [result] = (await (await app.request(runs)).json()).workflowRuns;
      expect(result.workflowRun.status).toBe(status === "worker failure" ? "failed" : status);
      if (status === "worker failure") {
        expect(result.nodeRuns.map((run: { status: string }) => run.status)).toEqual(["failed", "skipped", "skipped"]);
      }
      expect([...paths].some(path => existsSync(path))).toBe(false);
      if (status === "succeeded") {
        expect(result.nodeRuns.at(-1).output).toContain("worker-1 finished");
        expect(result.nodeRuns.at(-1).output).toContain("worker-2 finished");
      }
    }, { timeout: 10_000 });
    expect(verified).toEqual(status === "succeeded" ? ["worker-1", "worker-2"] : []);
    expect(git("-C", root, "status", "--porcelain")).toBe("");
    expect(existsSync(join(target, "outside"))).toBe(false);
  } finally {
    vi.unstubAllEnvs();
    await rm(home, { recursive: true, force: true });
  }
}, 30_000);
