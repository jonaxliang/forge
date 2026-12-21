import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.js";

describe("Workspace and CLI session API", () => {
  it("inspects Git status, reads unified diff, and reverts workspace file changes", async () => {
    const { execFileSync } = await import("node:child_process");
    const repoDir = await mkdtemp(join(tmpdir(), "forge-git-workspace-"));
    try {
      execFileSync("git", ["init", "-b", "main"], { cwd: repoDir });
      execFileSync("git", ["config", "user.email", "test@forge.local"], { cwd: repoDir });
      execFileSync("git", ["config", "user.name", "Forge Test"], { cwd: repoDir });
      await writeFile(join(repoDir, "hello.ts"), "export const a = 1;\n", "utf8");
      execFileSync("git", ["add", "hello.ts"], { cwd: repoDir });
      execFileSync("git", ["commit", "-m", "initial"], { cwd: repoDir });

      // Modify tracked file and create untracked file
      await writeFile(join(repoDir, "hello.ts"), "export const a = 2;\nexport const b = 3;\n", "utf8");
      await writeFile(join(repoDir, "notes.txt"), "new file line\n", "utf8");

      const app = createApp();
      const project = await (
        await app.request("/api/projects", {
          body: JSON.stringify({ name: "Git Repo Project", workspacePath: repoDir }),
          headers: { "content-type": "application/json" },
          method: "POST"
        })
      ).json();

      const statusRes = await app.request(`/api/projects/${project.id}/git/status`);
      expect(statusRes.status).toBe(200);
      const statusBody = await statusRes.json();
      expect(statusBody).toMatchObject({
        branch: "main",
        exists: true,
        isGitRepo: true
      });
      expect(statusBody.changedFiles.map((f: { path: string }) => f.path).sort()).toEqual([
        "hello.ts",
        "notes.txt"
      ]);

      const diffRes = await app.request(
        `/api/projects/${project.id}/git/diff?path=${encodeURIComponent("hello.ts")}`
      );
      expect(diffRes.status).toBe(200);
      const diffBody = await diffRes.json();
      expect(diffBody.diff).toContain("-export const a = 1;");
      expect(diffBody.diff).toContain("+export const a = 2;");

      const untrackedDiffRes = await app.request(
        `/api/projects/${project.id}/git/diff?path=${encodeURIComponent("notes.txt")}`
      );
      expect(untrackedDiffRes.status).toBe(200);
      expect((await untrackedDiffRes.json()).diff).toContain("+new file line");

      const revertRes = await app.request(`/api/projects/${project.id}/git/revert`, {
        body: JSON.stringify({ path: "hello.ts" }),
        headers: { "content-type": "application/json" },
        method: "POST"
      });
      expect(revertRes.status).toBe(200);
      const afterSingle = await revertRes.json();
      expect(afterSingle.changedFiles.map((f: { path: string }) => f.path)).toEqual([
        "notes.txt"
      ]);

      const revertAllRes = await app.request(`/api/projects/${project.id}/git/revert`, {
        body: JSON.stringify({}),
        headers: { "content-type": "application/json" },
        method: "POST"
      });
      expect(revertAllRes.status).toBe(200);
      expect((await revertAllRes.json()).changedFiles).toEqual([]);
    } finally {
      await rm(repoDir, { force: true, recursive: true });
    }
  }, 30000);

  it("captures CLI sessionId and trace on first run and resumes natively on follow-up", async () => {
    const cliCalls: Array<{ prompt: string; sessionId?: string | null; streamJson?: boolean }> = [];
    const app = createApp({
      localCliExecutor: async (input) => {
        cliCalls.push({
          prompt: input.prompt,
          sessionId: input.sessionId,
          streamJson: input.streamJson
        });
        input.onProgress?.({
          output: "Partial...",
          sessionId: "sess_native_42",
          trace: [
            {
              id: "step_1",
              kind: "command",
              status: "succeeded",
              title: "Bash: pnpm test"
            }
          ]
        });
        return {
          args: [],
          command: "claude",
          durationMs: 25,
          exitCode: 0,
          sessionId: "sess_native_42",
          stderr: "",
          stdout: cliCalls.length === 1 ? "First answer" : "Follow-up answer",
          trace: [
            {
              id: "step_1",
              kind: "command",
              status: "succeeded",
              title: "Bash: pnpm test"
            }
          ]
        };
      }
    });

    const project = await (
      await app.request("/api/projects", {
        body: JSON.stringify({ name: "Resume Project", workspacePath: process.cwd() }),
        headers: { "content-type": "application/json" },
        method: "POST"
      })
    ).json();

    const task = (
      await (
        await app.request("/api/tasks", {
          body: JSON.stringify({
            body: "Initial goal",
            executorLabel: "Claude Code",
            executorType: "local-cli",
            localCliPreset: "claude",
            projectId: project.id,
            title: "Initial goal"
          }),
          headers: { "content-type": "application/json" },
          method: "POST"
        })
      ).json()
    ).task;

    await app.request(`/api/tasks/${task.id}/run`, {
      body: JSON.stringify({ executorType: "local-cli", localCliPreset: "claude" }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    await new Promise((r) => setTimeout(r, 60));

    const runsAfterFirst = (
      await (await app.request(`/api/tasks/${task.id}/workflow-runs`)).json()
    ).workflowRuns;
    expect(runsAfterFirst[0].nodeRuns[0].sessionId).toBe("sess_native_42");
    expect(runsAfterFirst[0].nodeRuns[0].trace).toHaveLength(1);

    await app.request(`/api/tasks/${task.id}/run`, {
      body: JSON.stringify({
        executorType: "local-cli",
        feedback: "Now add edge case tests",
        localCliPreset: "claude"
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    await new Promise((r) => setTimeout(r, 60));

    expect(cliCalls).toHaveLength(2);
    expect(cliCalls[0].streamJson).toBe(true);
    expect(cliCalls[0].sessionId).toBeNull();
    expect(cliCalls[1].sessionId).toBe("sess_native_42");
    expect(cliCalls[1].prompt).toBe("Now add edge case tests");
  });
});
