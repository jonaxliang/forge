import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import type { TaskExecution } from "@forge/db";

type Workspace = NonNullable<TaskExecution["workspace"]>;
const exec = promisify(execFile);

async function git(cwd: string, args: string[], index?: string) {
  const { stdout } = await exec("git", args, {
    cwd, timeout: 60000, maxBuffer: 32 * 1024 * 1024,
    env: index ? { ...process.env, GIT_INDEX_FILE: index } : process.env
  });
  return stdout;
}

export async function checkedDirectory(path?: string | null) {
  const trimmed = path?.trim();
  const expanded =
    trimmed === "~"
      ? homedir()
      : trimmed && (trimmed.startsWith("~/") || trimmed.startsWith("~\\"))
        ? join(homedir(), trimmed.slice(2))
        : trimmed;
  if (!expanded || !isAbsolute(expanded) || !(await stat(expanded).catch(() => null))?.isDirectory()) {
    throw new Error("Configure an existing absolute project workspace directory before running.");
  }
  return realpath(expanded);
}

export async function gitTreeIfAvailable(path: string) {
  try {
    await git(path, ["rev-parse", "--verify", "HEAD"]);
  } catch { return undefined; }
  return workspaceTree(path);
}

export async function workspaceTree(path: string) {
  const temp = await mkdtemp(join(tmpdir(), "forge-tree-"));
  try {
    const index = join(temp, "index");
    await git(path, ["read-tree", "HEAD"], index);
    await git(path, ["add", "-A", "--", "."], index);
    return (await git(path, ["write-tree"], index)).trim();
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function snapshotCommit(path: string, tree: string) {
  return (await git(path, ["-c", "user.name=Forge", "-c", "user.email=forge@localhost",
    "commit-tree", tree, "-p", "HEAD", "-m", "Forge task snapshot"])).trim();
}

export async function checkpoint(ws: Workspace, label: string, tree?: string) {
  const commit = await snapshotCommit(ws.path, tree ?? await workspaceTree(ws.path));
  await git(ws.path, ["update-ref", "refs/worktree/forge/" + commit, commit]);
  return { commit, createdAt: new Date().toISOString(), label };
}

export async function restoreCheckpoint(ws: Workspace, target: string, current: string) {
  const temp = await mkdtemp(join(tmpdir(), "forge-restore-"));
  try {
    const file = join(temp, "restore.patch");
    await git(ws.path, ["diff", "--binary", "--no-ext-diff", "--no-textconv", "--output=" + file, current, target]);
    if (!(await stat(file)).size) return;
    await git(ws.path, ["apply", "--check", file]);
    await git(ws.path, ["apply", file]);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export async function createTaskWorkspace(root: string, source?: "snapshot" | string) {
  if ((await git(root, ["rev-parse", "--show-prefix"])).trim()) {
    throw new Error("Select the repository root for isolated execution.");
  }
  const base = source === "snapshot" ? await snapshotCommit(root, await workspaceTree(root))
    : source ?? (await git(root, ["rev-parse", "--verify", "HEAD"])).trim();
  const parent = join(homedir(), ".forge", "worktrees");
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const path = await mkdtemp(join(parent, "task-"));
  try {
    await git(root, ["worktree", "add", "--detach", path, base]);
  } catch (error) {
    await rm(path, { recursive: true, force: true });
    throw error;
  }
  return { root, path, base };
}

export async function checkWorkspace(ws: Workspace, directory?: string | null) {
  if (!ws.path.startsWith(join(homedir(), ".forge", "worktrees", "task-")) ||
      ws.root !== await checkedDirectory(directory) ||
      await realpath(ws.path) !== await realpath((await git(ws.path, ["rev-parse", "--show-toplevel"])).trim()) ||
      (await git(ws.root, ["rev-parse", "--path-format=absolute", "--git-common-dir"])).trim() !==
      (await git(ws.path, ["rev-parse", "--path-format=absolute", "--git-common-dir"])).trim()) {
    throw new Error("Task workspace no longer matches this project.");
  }
}

// Use a disposable index to include new files and agent commits without staging user files.
export async function taskPatch(ws: Workspace, action: "diff" | "apply" | "discard", revision?: string, verifiedTree?: string) {
  const temp = await mkdtemp(join(tmpdir(), "forge-index-"));
  try {
    const index = join(temp, "index");
    const run = (...args: string[]) => git(ws.path, args, index);
    await run("read-tree", "HEAD");
    await run("add", "-A", "--", ".");
    const tree = (await run("write-tree")).trim();
    const args = ["diff", "--cached", "--no-ext-diff", "--no-textconv", ws.base];
    const file = join(temp, "changes.patch");
    await run(...args, "--binary", "--output=" + file);
    const patch = await readFile(file);
    const summary = await run(...args, "--stat");
    const digest = createHash("sha256").update(patch).digest("hex");
    if (action !== "diff") {
      if (revision !== digest) throw new Error("Changes updated. Refresh the diff first.");
      if (action === "discard") {
        await git(ws.root, ["worktree", "remove", "--force", ws.path]);
      } else {
        if (!patch.length || ws.applied) throw new Error("No unapplied changes.");
        const paths = (await run(...args, "--no-renames", "--name-only", "-z")).split("\0").filter(Boolean);
        if (verifiedTree && tree !== verifiedTree) throw new Error("Code changed since verification. Run again.");
        const target = await workspaceTree(ws.root);
        if (await git(ws.root, ["--literal-pathspecs", "diff", "--name-only", ws.base, target, "--", ...paths])) {
          throw new Error("Conflicting local changes. Resolve them before applying.");
        }
        await git(ws.root, ["apply", "--check", file]);
        await git(ws.root, ["apply", file]);
      }
    }
    return { tree, revision: digest, summary, diff: patch.subarray(0, 200000).toString("utf8"), truncated: patch.length > 200000 };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
