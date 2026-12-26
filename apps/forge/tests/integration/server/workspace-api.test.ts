import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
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

  it("browses, previews, and safely edits project workspace files", async () => {
    const repoDir = await mkdtemp(join(tmpdir(), "forge-files-workspace-"));
    const outsideDir = await mkdtemp(join(tmpdir(), "forge-files-outside-"));
    try {
      await mkdir(join(repoDir, "src"), { recursive: true });
      await mkdir(join(repoDir, ".git"), { recursive: true });
      await writeFile(join(repoDir, "README.md"), "# Demo\n\nHello Forge.\n", "utf8");
      await writeFile(join(repoDir, ".env.local"), "SECRET=1\n", "utf8");
      await writeFile(join(repoDir, ".git", "HEAD"), "ref: refs/heads/main\n", "utf8");
      await writeFile(join(repoDir, "src", "app.ts"), "export const version = 1;\n", "utf8");
      await writeFile(join(repoDir, "logo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      await writeFile(join(repoDir, "blob.bin"), Buffer.from([0x00, 0x01, 0x02, 0x03]));
      await writeFile(join(repoDir, "huge.txt"), "a".repeat(260 * 1024), "utf8");
      await writeFile(join(outsideDir, "secret.txt"), "outside\n", "utf8");
      await symlink(join(outsideDir, "secret.txt"), join(repoDir, "escape-link.txt"));

      const app = createApp();
      const project = await (
        await app.request("/api/projects", {
          body: JSON.stringify({ name: "Files Project", workspacePath: repoDir }),
          headers: { "content-type": "application/json" },
          method: "POST"
        })
      ).json();

      // Default listing hides dotfiles and symlink escaping workspace root
      const rootRes = await app.request(`/api/projects/${project.id}/files`);
      expect(rootRes.status).toBe(200);
      const rootBody = await rootRes.json();
      expect(rootBody.exists).toBe(true);
      expect(rootBody.entries.map((entry: { name: string }) => entry.name)).toEqual([
        "src",
        "blob.bin",
        "huge.txt",
        "logo.png",
        "README.md"
      ]);

      // Hidden listing includes dotfiles
      const hiddenRes = await app.request(`/api/projects/${project.id}/files?includeHidden=true`);
      expect(hiddenRes.status).toBe(200);
      const hiddenNames = (await hiddenRes.json()).entries.map((entry: { name: string }) => entry.name);
      expect(hiddenNames).toContain(".env.local");
      expect(hiddenNames).toContain(".git");

      // Nested directory listing
      const srcRes = await app.request(`/api/projects/${project.id}/files?path=src`);
      expect(srcRes.status).toBe(200);
      expect((await srcRes.json()).entries.map((entry: { path: string }) => entry.path)).toEqual([
        "src/app.ts"
      ]);

      // Preview text, image, binary, and truncated large file
      const readRes = await app.request(
        `/api/projects/${project.id}/files/content?path=${encodeURIComponent("src/app.ts")}`
      );
      expect(readRes.status).toBe(200);
      const readBody = await readRes.json();
      expect(readBody).toMatchObject({
        path: "src/app.ts",
        kind: "text",
        content: "export const version = 1;\n",
        editable: true,
        truncated: false
      });

      const imageBody = await (
        await app.request(`/api/projects/${project.id}/files/content?path=logo.png`)
      ).json();
      expect(imageBody).toMatchObject({ kind: "image", encoding: "base64", editable: false });

      const binaryBody = await (
        await app.request(`/api/projects/${project.id}/files/content?path=blob.bin`)
      ).json();
      expect(binaryBody).toMatchObject({ kind: "binary", editable: false, readOnlyReason: "binary" });

      const hugeBody = await (
        await app.request(`/api/projects/${project.id}/files/content?path=huge.txt`)
      ).json();
      expect(hugeBody).toMatchObject({ kind: "text", truncated: true, editable: false, readOnlyReason: "too_large" });

      // Save edits with matching mtimeMs
      const saveRes = await app.request(`/api/projects/${project.id}/files/content`, {
        body: JSON.stringify({
          path: "src/app.ts",
          content: "export const version = 2;\n",
          expectedMtimeMs: readBody.mtimeMs
        }),
        headers: { "content-type": "application/json" },
        method: "PUT"
      });
      expect(saveRes.status).toBe(200);
      const savedBody = await saveRes.json();
      expect(savedBody.content).toBe("export const version = 2;\n");

      // Reject stale mtimeMs with 409 conflict
      const conflictRes = await app.request(`/api/projects/${project.id}/files/content`, {
        body: JSON.stringify({
          path: "src/app.ts",
          content: "export const version = 3;\n",
          expectedMtimeMs: readBody.mtimeMs - 5000
        }),
        headers: { "content-type": "application/json" },
        method: "PUT"
      });
      expect(conflictRes.status).toBe(409);

      // Block path traversal, symlink escape, and .git writes
      const traversalRes = await app.request(
        `/api/projects/${project.id}/files/content?path=${encodeURIComponent("../secret.txt")}`
      );
      expect(traversalRes.status).toBe(400);

      const symlinkRes = await app.request(
        `/api/projects/${project.id}/files/content?path=escape-link.txt`
      );
      expect(symlinkRes.status).toBe(400);

      const gitWriteRes = await app.request(`/api/projects/${project.id}/files/content`, {
        body: JSON.stringify({
          path: ".git/HEAD",
          content: "ref: refs/heads/evil\n"
        }),
        headers: { "content-type": "application/json" },
        method: "PUT"
      });
      expect(gitWriteRes.status).toBe(403);
    } finally {
      await rm(repoDir, { force: true, recursive: true });
      await rm(outsideDir, { force: true, recursive: true });
    }
  });
});
