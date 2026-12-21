import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { createTaskWorkspace, workspaceTree } from "../workspace/task-workspace.js";

type WorkerScope = { nodeId: string; paths: string[] };
const exec = promisify(execFile);

async function git(cwd: string, ...args: string[]) {
  const { stdout } = await exec("git", args, { cwd, timeout: 60_000, maxBuffer: 32 * 1024 * 1024 });
  return stdout;
}

function scopePath(path: string) {
  return path.trim().replace(/\/$/, "");
}

function contains(scope: string, path: string) {
  return path === scope || path.startsWith(scope + "/");
}

export function validateParallelScopes(workers: WorkerScope[]) {
  if (workers.length < 2 || new Set(workers.map(worker => worker.nodeId)).size !== workers.length) {
    throw new Error("Parallel development requires at least two distinct workers.");
  }
  const scopes: string[] = [];
  for (const { nodeId, paths } of workers) {
    if (!nodeId.trim() || !paths.length) throw new Error("Assign paths to each parallel worker.");
    for (const raw of paths) {
      const path = scopePath(raw).normalize().toLowerCase();
      if (/[\\:*?[\]]/.test(path) || path.includes("\0") ||
          path.split("/").some(part => ["", ".", "..", ".git"].includes(part))) {
        throw new Error("Use repository-relative files or directories without globs.");
      }
      if (scopes.some(other => contains(path, other) || contains(other, path))) {
        throw new Error("Parallel worker paths must not overlap.");
      }
      scopes.push(path);
    }
  }
}

export async function createParallelWorkspaces(workspacePath: string, workers: WorkerScope[]) {
  validateParallelScopes(workers);
  const branches = new Map<string, { path: string; scopes: string[] }>();
  let base = "snapshot";

  async function cleanup() {
    const failures: unknown[] = [];
    for (const [nodeId, { path }] of branches) {
      try {
        await git(workspacePath, "worktree", "remove", "--force", path);
        branches.delete(nodeId);
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length) throw new AggregateError(failures, "Failed to clean up parallel worktrees.");
  }

  try {
    for (const { nodeId, paths } of workers) {
      const workspace = await createTaskWorkspace(workspacePath, base);
      base = workspace.base;
      branches.set(nodeId, { path: workspace.path, scopes: paths.map(scopePath) });
    }
  } catch (error) {
    await cleanup();
    throw error;
  }

  function pathFor(nodeId: string) {
    const branch = branches.get(nodeId);
    if (!branch) throw new Error("Parallel worker workspace is unavailable.");
    return branch.path;
  }

  async function merge(signal?: AbortSignal) {
    if (branches.size !== workers.length) throw new Error("Parallel workspaces are incomplete.");
    const temp = await mkdtemp(join(tmpdir(), "forge-merge-"));
    try {
      const patches: string[] = [];
      for (const [nodeId, { path, scopes }] of branches) {
        signal?.throwIfAborted();
        const tree = await workspaceTree(path);
        const diff = ["diff", "--no-renames", "--no-ext-diff", "--no-textconv", base, tree];
        const files = (await git(path, ...diff, "--name-only", "-z")).split("\0").filter(Boolean);
        if (!files.length) continue;
        if (files.some(file => !scopes.some(scope => contains(scope, file)))) {
          throw new Error(`Parallel worker ${nodeId} modified files outside its assigned paths.`);
        }
        const patch = join(temp, patches.length + ".patch");
        await git(path, ...diff, "--binary", "--output=" + patch);
        patches.push(patch);
      }
      if (!patches.length) return;
      const baseline = (await git(workspacePath, "rev-parse", base + "^{tree}")).trim();
      if (await workspaceTree(workspacePath) !== baseline) {
        throw new Error("Task workspace changed during parallel development. Merge cancelled.");
      }
      // Check all workers together before applying any change to the isolated task.
      await git(workspacePath, "apply", "--check", ...patches);
      signal?.throwIfAborted();
      await git(workspacePath, "apply", ...patches);
    } finally {
      await rm(temp, { force: true, recursive: true });
    }
  }

  return { pathFor, merge, cleanup };
}
