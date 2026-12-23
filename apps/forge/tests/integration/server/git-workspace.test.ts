import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../../src/app.js";
import {
  checkoutProjectGitBranch,
  commitProjectGitChanges,
  detectWorkspaceVerifyCommands,
  discoverLocalWorkspaces,
  inspectProjectGitStatus,
  normalizeWorkspacePathInput
} from "../../../src/workspace/git-workspace.js";
import { buildVerifyCommandEnv } from "../../../src/execution/verify-runner.js";

function runGitSync(cwd: string, ...args: string[]) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

describe("Single-repo coding loop helpers and endpoints", () => {
  it("creates only one new child and rejects collisions and path traversal", async () => {
    const parent = await mkdtemp(join(tmpdir(), "forge-folder-"));
    try {
      const app = createApp();
      const create = (name: string) => app.request("/api/workspaces/directories", {
        method: "POST", body: JSON.stringify({ parent, name })
      });
      for (const bad of ["", ".", "..", "../escape", "a/b", "a\\b"]) {
        expect((await create(bad)).status).toBe(400);
      }
      const created = await create("测试 项目");
      expect(created.status).toBe(201);
      expect(await created.json()).toEqual({ path: join(parent, "测试 项目") });
      expect((await create("测试 项目")).status).toBe(409);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  });

  it("allocates separate project folders only on request and preserves earlier files", async () => {
    const home = await mkdtemp(join(tmpdir(), "forge-workspace-home-"));
    vi.stubEnv("HOME", home);
    try {
      expect(homedir()).toBe(home);
      const app = createApp();
      const response = await app.request("/api/projects", {
        method: "POST", body: JSON.stringify({ name: "TEST-测试项目", shortId: "demo-1", createWorkspace: true })
      });
      expect(response.status).toBe(201);
      const project = await response.json();
      expect(dirname(project.workspacePath)).toBe(join(home, ".forge", "workspaces"));
      expect(project.shortId).toBe("demo-1");
      expect(basename(project.workspacePath)).toBe("TEST-测试项目");
      await writeFile(join(project.workspacePath, "keep"), "data");
      const update = await app.request("/api/projects/" + project.id, {
        method: "PATCH", body: JSON.stringify({ createWorkspace: true })
      });
      expect(update.status).toBe(200);
      const next = await update.json();
      expect(next.workspacePath).not.toBe(project.workspacePath);
      expect(basename(next.workspacePath)).toBe("TEST-测试项目-2");
      for (const [shortId, status] of [["demo-1", 409], ["../invalid", 400]] as const) {
        const failed = await app.request("/api/projects", {
          method: "POST", body: JSON.stringify({ name: "TEST-other", shortId, createWorkspace: true })
        });
        expect(failed.status).toBe(status);
        await expect(realpath(join(dirname(project.workspacePath), "TEST-other"))).rejects.toMatchObject({ code: "ENOENT" });
      }
      await realpath(join(project.workspacePath, "keep"));
      await realpath(next.workspacePath);
    } finally {
      vi.unstubAllEnvs();
      await rm(home, { recursive: true, force: true });
    }
  });

  it("detects pnpm/npm/go/make verification commands and enriches verify PATH", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "forge-verify-detect-")));
    try {
      await writeFile(join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
      await writeFile(
        join(root, "package.json"),
        JSON.stringify({
          name: "sample",
          scripts: {
            build: "tsc -b",
            dev: "vite",
            lint: "eslint .",
            test: "vitest run",
            typecheck: "tsc --noEmit"
          }
        })
      );
      await writeFile(join(root, "Makefile"), "check:\n\t@echo ok\n");

      const commands = detectWorkspaceVerifyCommands(root);
      expect(commands).toEqual([
        "pnpm typecheck",
        "pnpm test",
        "pnpm lint",
        "pnpm build",
        "make check"
      ]);

      const env = buildVerifyCommandEnv({ HOME: "/Users/tester", PATH: "/usr/bin" });
      expect(env.PATH?.split(":")).toContain(dirname(process.execPath));
      expect(env.PATH?.split(":")).toContain("/Users/tester/.local/bin");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("discovers nested Git repositories under ~/Codes and browses folders", async () => {
    const fakeHome = await realpath(await mkdtemp(join(tmpdir(), "forge-home-")));
    try {
      const repoA = join(fakeHome, "Codes", "team", "alpha");
      const repoB = join(fakeHome, "Projects", "beta");
      const ignoredModule = join(fakeHome, "Codes", "node_modules", "ignored-pkg");
      await mkdir(join(repoA, ".git"), { recursive: true });
      await mkdir(join(repoB, ".git"), { recursive: true });
      await mkdir(join(ignoredModule, ".git"), { recursive: true });

      const discovered = discoverLocalWorkspaces({
        browsePath: join(fakeHome, "Codes"),
        homeDir: fakeHome
      });

      const repoPaths = discovered.repos.map((r) => r.path);
      expect(repoPaths).toContain(repoA);
      expect(repoPaths).toContain(repoB);
      expect(repoPaths).not.toContain(ignoredModule);
      expect(discovered.currentPath).toBe(join(fakeHome, "Codes"));
      expect(discovered.pathExists).toBe(true);
      expect(discovered.directories.map((d) => d.name)).toEqual(["team"]);

      // Partial path prefix matching (e.g. "~/Co" -> Codes, "~/Codes/te" -> team)
      const homePrefixMatch = discoverLocalWorkspaces({
        browsePath: "~/Co",
        homeDir: fakeHome
      });
      expect(homePrefixMatch.pathExists).toBe(false);
      expect(homePrefixMatch.currentPath).toBe(fakeHome);
      expect(homePrefixMatch.matchQuery).toBe("Co");
      expect(homePrefixMatch.directories.map((d) => d.name)).toEqual(["Codes"]);

      const nestedPrefixMatch = discoverLocalWorkspaces({
        browsePath: "~/Codes/te",
        homeDir: fakeHome
      });
      expect(nestedPrefixMatch.pathExists).toBe(false);
      expect(nestedPrefixMatch.currentPath).toBe(join(fakeHome, "Codes"));
      expect(nestedPrefixMatch.matchQuery).toBe("te");
      expect(nestedPrefixMatch.directories.map((d) => d.name)).toEqual(["team"]);

      // Symlinked directory discovery and custom path repo scan
      const externalRoot = await realpath(await mkdtemp(join(tmpdir(), "forge-ext-")));
      try {
        const externalRepo = join(externalRoot, "sandbox-repo");
        await mkdir(join(externalRepo, ".git"), { recursive: true });
        await symlink(externalRoot, join(fakeHome, "tmp-link"));

        const symlinkPrefix = discoverLocalWorkspaces({
          browsePath: "~/tmp-l",
          homeDir: fakeHome
        });
        expect(symlinkPrefix.directories.map((d) => d.name)).toEqual(["tmp-link"]);

        const customDir = discoverLocalWorkspaces({
          browsePath: "~/tmp-link",
          homeDir: fakeHome
        });
        expect(customDir.pathExists).toBe(true);
        expect(customDir.currentPath).toBe(join(fakeHome, "tmp-link"));
        expect(customDir.directories.map((d) => d.name)).toEqual(["sandbox-repo"]);
        expect(customDir.repos.map((r) => r.path)).toContain(
          join(fakeHome, "tmp-link", "sandbox-repo")
        );
      } finally {
        await rm(externalRoot, { force: true, recursive: true });
      }

      // Non-existent ~/tmp suggests system /tmp when available and normalizes ~ paths
      const missingHomeTmp = discoverLocalWorkspaces({
        browsePath: "~/tmp",
        homeDir: fakeHome
      });
      expect(missingHomeTmp.pathExists).toBe(false);
      expect(missingHomeTmp.directories).toEqual([]);
      expect(missingHomeTmp.suggestedDirectories?.map((d) => d.path)).toContain("/tmp");
      expect(discoverLocalWorkspaces({
        browsePath: join(fakeHome, "tmp"), homeDir: fakeHome
      }).suggestedDirectories?.map(d => d.path)).toContain("/tmp");

      expect(normalizeWorkspacePathInput("~/Codes/team/alpha", fakeHome)).toBe(repoA);
      expect(normalizeWorkspacePathInput("~", homedir())).toBe(homedir());
    } finally {
      await rm(fakeHome, { force: true, recursive: true });
    }
  });

  it("creates/switches Git branches and commits selective or full file changes via API", async () => {
    const repo = await realpath(await mkdtemp(join(tmpdir(), "forge-git-loop-")));
    const webAssetsRoot = await realpath(await mkdtemp(join(tmpdir(), "forge-web-")));
    try {
      await writeFile(join(webAssetsRoot, "index.html"), "<html>Forge</html>");
      runGitSync(repo, "init", "-q");
      runGitSync(repo, "config", "user.name", "Forge Tester");
      runGitSync(repo, "config", "user.email", "tester@forge.local");
      await writeFile(join(repo, "a.ts"), "export const a = 1;\n");
      await writeFile(
        join(repo, "package.json"),
        JSON.stringify({ packageManager: "pnpm@9.15.4", scripts: { test: "vitest" } })
      );
      runGitSync(repo, "add", ".");
      runGitSync(repo, "commit", "-qm", "chore: init");

      const app = createApp({ webAssetsRoot });

      // Landing route defaults to /main, and honors forge_last_mode=tasks cookie
      const defaultRoot = await app.request("/");
      expect(defaultRoot.status).toBe(302);
      expect(defaultRoot.headers.get("location")).toBe("/main");

      const rememberedTasksRoot = await app.request("/", {
        headers: { cookie: "forge_last_mode=tasks" }
      });
      expect(rememberedTasksRoot.status).toBe(302);
      expect(rememberedTasksRoot.headers.get("location")).toBe("/tasks");

      const project = await (
        await app.request("/api/projects", {
          body: JSON.stringify({
            name: "【TEST】Git_Loop",
            workspacePath: repo
          }),
          headers: { "content-type": "application/json" },
          method: "POST"
        })
      ).json();

      // Status includes branches & suggestedVerifyCommands
      const initialStatus = await inspectProjectGitStatus(repo);
      expect(initialStatus.suggestedVerifyCommands).toEqual(["pnpm test"]);
      expect(initialStatus.branches?.length).toBeGreaterThanOrEqual(1);

      // Create & checkout a feature branch via API
      const branchRes = await app.request(`/api/projects/${project.id}/git/branch`, {
        body: JSON.stringify({ branch: "feat/coding-loop", create: true }),
        headers: { "content-type": "application/json" },
        method: "POST"
      });
      expect(branchRes.status).toBe(200);
      const afterBranch = await branchRes.json();
      expect(afterBranch.branch).toBe("feat/coding-loop");
      expect(afterBranch.branches).toContain("feat/coding-loop");

      // Reject invalid branch flag injection
      await expect(
        checkoutProjectGitBranch(repo, { branch: "--orphan", create: true })
      ).rejects.toThrow("Valid branch name");

      // Modify two files, selectively commit only one file first
      await writeFile(join(repo, "a.ts"), "export const a = 2;\n");
      await writeFile(join(repo, "b.ts"), "export const b = 1;\n");

      const partialRes = await app.request(`/api/projects/${project.id}/git/commit`, {
        body: JSON.stringify({
          message: "feat: update a only",
          paths: ["a.ts"]
        }),
        headers: { "content-type": "application/json" },
        method: "POST"
      });
      expect(partialRes.status).toBe(200);
      const partialBody = await partialRes.json();
      expect(partialBody.commitSha).toMatch(/^[0-9a-f]+$/);
      expect(partialBody.status.changedFiles.map((f: { path: string }) => f.path)).toEqual([
        "b.ts"
      ]);

      // Commit the remaining file
      const remaining = await commitProjectGitChanges(repo, {
        message: "feat: add b"
      });
      expect(remaining.status.changedFiles).toEqual([]);
      expect(runGitSync(repo, "log", "-n", "2", "--pretty=%s").trim().split("\n")).toEqual([
        "feat: add b",
        "feat: update a only"
      ]);
    } finally {
      await rm(repo, { force: true, recursive: true });
      await rm(webAssetsRoot, { force: true, recursive: true });
    }
  }, 30000);
});
