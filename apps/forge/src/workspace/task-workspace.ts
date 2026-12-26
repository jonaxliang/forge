import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import type { Task, TaskExecution } from "@forge/db";
import { diagnostic } from "../shared/diagnostics.js";

type Workspace = NonNullable<TaskExecution["workspace"]>;
const exec = promisify(execFile);

async function git(cwd: string, args: string[], index?: string) {
  const start = performance.now();
  let command = args[0] === "--literal-pathspecs" ? 1 : 0;
  while (args[command] === "-c") command += 2;
  const operation = args[command];
  try {
    const { stdout } = await exec("git", args, {
      cwd, timeout: 60000, maxBuffer: 32 * 1024 * 1024,
      env: index ? { ...process.env, GIT_INDEX_FILE: index } : process.env
    });
    const durationMs = Math.round(performance.now() - start);
    if (durationMs >= 500) diagnostic("git.slow", { operation, durationMs });
    return stdout;
  } catch (error) {
    const code = error instanceof Error && "code" in error && typeof error.code === "number" ? error.code : undefined;
    diagnostic("git.failed", { operation, code, durationMs: Math.round(performance.now() - start) });
    throw error;
  }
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

async function singleFile(path: string, name: string) {
  const entries = await readdir(path);
  if (entries.length !== 1 || entries[0] !== name) return;
  const file = join(path, name);
  const info = await lstat(file);
  if (!info.isFile() || info.size > 200_000) return;
  return { text: await readFile(file, "utf8"), mode: info.mode };
}

function onlyRequestedNumber(before: string, after: string, goal: string) {
  if (before === after || /[\0\uFFFD]/.test(before + after)) return false;
  const values = after.match(/\d+/g) ?? [];
  const old = before.match(/\d+/g) ?? [];
  const changed = values.filter((value, i) => value !== old[i]);
  return changed.length === 1 && old.length === values.length &&
    before.replace(/\d+/g, "\0") === after.replace(/\d+/g, "\0") &&
    goal.match(/\d+/g)?.at(-1) === changed[0];
}

export async function adjustmentEvidence(path: string, name: string, goal: string) {
  const tree = await gitTreeIfAvailable(path);
  const file = tree ? undefined : await singleFile(path, name);
  return async (current?: string) => {
    if (tree && current) {
      const { files, diff, truncated } = await acceptanceChanges(path, tree, current);
      if (truncated || files.length !== 1 || files[0] !== name || /^(old mode|new mode|Binary files)/m.test(diff)) return false;
      const lines = diff.split("\n");
      const old = lines.filter(line => /^-(?!-- )/.test(line));
      const next = lines.filter(line => /^\+(?!\+\+ )/.test(line));
      return old.length === 1 && next.length === 1 && onlyRequestedNumber(old[0]!.slice(1), next[0]!.slice(1), goal);
    }
    if (!file || current) return false;
    const next = await singleFile(path, name);
    return Boolean(next && file.mode === next.mode && onlyRequestedNumber(file.text, next.text, goal));
  };
}

async function resolveGitIndexPath(repoPath: string): Promise<string | null> {
  const dotGit = join(repoPath, ".git");
  const info = await lstat(dotGit).catch(() => null);
  if (!info) return null;
  if (info.isDirectory()) return join(dotGit, "index");
  if (!info.isFile()) return null;
  const content = await readFile(dotGit, "utf8").catch(() => "");
  const match = /^gitdir:\s*(.+)$/m.exec(content);
  if (!match?.[1]) return null;
  const gitDir = resolve(repoPath, match[1].trim());
  return join(gitDir, "index");
}

async function stageWorkingTree(repoPath: string, index: string): Promise<string> {
  const sourceIndex = await resolveGitIndexPath(repoPath);
  if (sourceIndex) {
    try {
      await copyFile(sourceIndex, index);
      await git(repoPath, ["add", "-A", "--", "."], index);
      return (await git(repoPath, ["write-tree"], index)).trim();
    } catch {
      // Fallback when source index is missing, locked, or contains unmerged entries.
      await rm(index, { force: true }).catch(() => undefined);
    }
  }
  await git(repoPath, ["read-tree", "HEAD"], index);
  await git(repoPath, ["add", "-A", "--", "."], index);
  return (await git(repoPath, ["write-tree"], index)).trim();
}

export async function workspaceTree(path: string) {
  const temp = await mkdtemp(join(tmpdir(), "forge-tree-"));
  try {
    const index = join(temp, "index");
    return await stageWorkingTree(path, index);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export async function canRecheckTask(task: Task, path: string, current: string) {
  const execution = task.execution;
  if (execution?.strategy !== "quick" || execution.previewSelector || execution.previewUrl ||
      task.collaborationMode === "development") return false;
  const scope = execution.smartReview;
  if (!scope) return task.collaborationMode !== "smart";
  if (execution.workspace || !execution.verifiedTree || !scope.commands.length ||
      scope.commands.length !== task.verifyCommands?.length ||
      scope.commands.some((command, index) => command !== task.verifyCommands?.[index])) return false;
  // Rechecks advance verifiedTree, but must never expand the original review's scope.
  const reviewed = scope.reviewed ?? execution.verifiedTree;
  const files = async (from: string, to: string) =>
    (await git(path, ["diff", "--no-renames", "--name-only", "-z", from, to])).split("\0").slice(0, -1);
  try {
    const delivered = new Set(await files(scope.base, reviewed));
    return delivered.size > 0 && (await files(reviewed, current)).every(file => !delivered.has(file));
  } catch {
    return false;
  }
}

export async function acceptanceChanges(path: string, verified: string, current: string, base?: string) {
  const args = ["diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-color"];
  const raw = (from: string, to: string) => git(path, [...args, "--raw", "-z", from, to]);
  const records = (await raw(verified, current)).split("\0").slice(0, -1);
  const files = records.filter((_, index) => index % 2 === 1);
  const diff = await git(path, [...args, verified, current]);
  const truncated = Buffer.byteLength(diff) > 200_000;
  // Check the original deliverable too, so a later README edit cannot bypass code verification.
  const docsOnly = (entries: string[]) => entries.every((entry, index) => index % 2 === 0
    ? /^:(?:100644|000000) (?:100644|000000) /.test(entry)
    : /^(?:docs\/.+|[^/]+)\.(?:md|txt)$/i.test(entry));
  const manual = Boolean(base && files.length && !truncated && !diff.includes("\uFFFD") && !/^Binary files /m.test(diff)
    && docsOnly(records) && docsOnly((await raw(base, verified)).split("\0").slice(0, -1)));
  return { files, diff: Buffer.from(diff).subarray(0, 200_000).toString(), truncated, manual };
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
    await git(ws.path, ["apply", "--whitespace=nowarn", "--check", file]);
    await git(ws.path, ["apply", "--whitespace=nowarn", file]);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

const worktreesRoot = join(homedir(), ".forge", "worktrees");

export async function createTaskWorkspace(root: string, source?: "snapshot" | string, prefix: "task-" | "req-" = "task-") {
  if ((await git(root, ["rev-parse", "--show-prefix"])).trim()) {
    throw new Error("Select the repository root for isolated execution.");
  }
  const base = source === "snapshot" ? await snapshotCommit(root, await workspaceTree(root))
    : source ?? (await git(root, ["rev-parse", "--verify", "HEAD"])).trim();
  await mkdir(worktreesRoot, { recursive: true, mode: 0o700 });
  const path = await mkdtemp(join(worktreesRoot, prefix));
  try {
    await git(root, ["worktree", "add", "--detach", path, base]);
  } catch (error) {
    await rm(path, { recursive: true, force: true });
    throw error;
  }
  diagnostic("worktree.created", { base: base.slice(0, 12), prefix, snapshot: source === "snapshot" });
  return { root, path, base };
}

export async function removeWorkspace(ws: Pick<Workspace, "root" | "path">) {
  if (!ws.path.startsWith(join(worktreesRoot, "task-")) && !ws.path.startsWith(join(worktreesRoot, "req-"))) {
    return;
  }
  await git(ws.root, ["worktree", "remove", "--force", ws.path]).catch(async () => {
    await rm(ws.path, { recursive: true, force: true });
    await git(ws.root, ["worktree", "prune"]).catch(() => undefined);
  });
  diagnostic("worktree.discarded");
}

export async function checkWorkspace(ws: Workspace, directory?: string | null) {
  if (!ws.path.startsWith(join(worktreesRoot, "task-")) && !ws.path.startsWith(join(worktreesRoot, "req-"))) {
    throw new Error("Task workspace no longer matches this project.");
  }
  const [resolvedDir, resolvedWsPath, toplevel, rootCommonDir, wsCommonDir] = await Promise.all([
    checkedDirectory(directory),
    realpath(ws.path),
    git(ws.path, ["rev-parse", "--show-toplevel"]).then((value) => realpath(value.trim())),
    git(ws.root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
    git(ws.path, ["rev-parse", "--path-format=absolute", "--git-common-dir"])
  ]);
  if (ws.root !== resolvedDir || resolvedWsPath !== toplevel || rootCommonDir.trim() !== wsCommonDir.trim()) {
    throw new Error("Task workspace no longer matches this project.");
  }
}

export async function rebaseWorkspace(ws: Workspace) {
  const currentTree = await workspaceTree(ws.path);
  const baseTree = (await git(ws.path, ["rev-parse", `${ws.base}^{tree}`])).trim();
  const headCommit = (await git(ws.root, ["rev-parse", "--verify", "HEAD"])).trim();
  const headTree = (await git(ws.root, ["rev-parse", `${headCommit}^{tree}`])).trim();
  const rootTree = await workspaceTree(ws.root);
  const nextBase = rootTree === headTree ? headCommit : await snapshotCommit(ws.root, rootTree);

  if (rootTree === baseTree) {
    if (nextBase !== ws.base) {
      await git(ws.path, ["update-ref", "--no-deref", "HEAD", nextBase]);
      await git(ws.path, ["read-tree", nextBase]);
      await git(ws.path, ["update-ref", "refs/worktree/forge/" + nextBase, nextBase]);
    }
    return {
      workspace: { ...ws, base: nextBase, applied: false },
      preRebaseTree: currentTree,
      tree: currentTree,
      conflicts: [] as string[],
      backup: undefined,
      changedBase: false
    };
  }

  const backup = await checkpoint(ws, "Before rebase", currentTree);
  let mergedTree = rootTree;
  let conflicts: string[] = [];

  if (currentTree !== baseTree) {
    try {
      const result = await git(ws.root, [
        "-c", "merge.renames=false", "merge-tree", "--write-tree",
        "--name-only", "--no-messages", "-z", "--merge-base=" + ws.base, nextBase, backup.commit
      ]);
      mergedTree = result.split("\0")[0]!.trim();
    } catch (error) {
      if (!(error instanceof Error) || !("code" in error) || error.code !== 1 ||
          !("stdout" in error) || typeof error.stdout !== "string") {
        throw error;
      }
      const parts = error.stdout.split("\0").filter(Boolean);
      const treeCandidate = parts[0]?.trim() ?? "";
      if (!/^[0-9a-f]{40,64}$/i.test(treeCandidate) || parts.length < 2) {
        throw error;
      }
      mergedTree = treeCandidate;
      conflicts = [...new Set(parts.slice(1))];
    }
  }

  await restoreCheckpoint(ws, mergedTree, currentTree);
  await git(ws.path, ["update-ref", "--no-deref", "HEAD", nextBase]);
  await git(ws.path, ["read-tree", nextBase]);
  await git(ws.path, ["update-ref", "refs/worktree/forge/" + nextBase, nextBase]);

  const materializedTree = await workspaceTree(ws.path);
  if (materializedTree !== mergedTree) {
    await restoreCheckpoint(ws, currentTree, materializedTree).catch(() => undefined);
    await git(ws.path, ["update-ref", "--no-deref", "HEAD", ws.base]).catch(() => undefined);
    await git(ws.path, ["read-tree", ws.base]).catch(() => undefined);
    throw new Error("Failed to materialize rebased worktree cleanly.");
  }

  diagnostic("git.rebase", {
    base: nextBase.slice(0, 12),
    conflicts: conflicts.length,
    tree: mergedTree.slice(0, 12)
  });

  return {
    workspace: { ...ws, base: nextBase, applied: false },
    preRebaseTree: currentTree,
    tree: mergedTree,
    conflicts,
    backup,
    changedBase: true
  };
}

async function mergeTaskTree(ws: Workspace, target: string, tree: string) {
  const [targetCommit, treeCommit] = await Promise.all([
    snapshotCommit(ws.root, target),
    snapshotCommit(ws.root, tree)
  ]);
  try {
    const result = await git(ws.root, ["-c", "merge.renames=false", "merge-tree", "--write-tree",
      "--name-only", "--no-messages", "-z", "--merge-base=" + ws.base, targetCommit, treeCommit]);
    return result.split("\0")[0]!;
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== 1 ||
        !("stdout" in error) || typeof error.stdout !== "string") throw error;
    const files = error.stdout.split("\0").slice(1).filter(Boolean);
    if (!files.length) throw error;
    diagnostic("git.merge.conflict", { count: files.length, localFiles: files.slice(0, 20).map(name => name.slice(0, 300)) });
    const names = files.slice(0, 5).map(name => JSON.stringify(name)).join(", ");
    throw new Error(`Conflicting local changes: ${names}${files.length > 5 ? " …" : ""}`);
  }
}

// Use a disposable index to include new files and agent commits without staging user files.
export async function taskPatch(ws: Workspace, action: "diff" | "apply" | "discard", revision?: string, verifiedTree?: string) {
  const temp = await mkdtemp(join(tmpdir(), "forge-index-"));
  try {
    const index = join(temp, "index");
    const run = (...args: string[]) => git(ws.path, args, index);
    const tree = await stageWorkingTree(ws.path, index);
    const args = ["diff", "--cached", "--no-ext-diff", "--no-textconv", ws.base];
    const file = join(temp, "changes.patch");
    await run(...args, "--binary", "--output=" + file);
    const patch = await readFile(file);
    const summary = await run(...args, "--stat");
    const digest = createHash("sha256").update(patch).digest("hex");
    diagnostic("git.patch", { action, digest: digest.slice(0, 12), bytes: patch.length, tree: tree.slice(0, 12) });
    if (action !== "diff") {
      if (action === "discard" ? revision !== digest : revision !== undefined && revision !== digest) {
        throw new Error("Changes updated. Refresh the diff first.");
      }
      if (action === "discard") {
        await git(ws.root, ["worktree", "remove", "--force", ws.path]);
        diagnostic("worktree.discarded");
      } else {
        if (ws.applied) throw new Error("No unapplied changes.");
        if (verifiedTree && tree !== verifiedTree) throw new Error("Code changed since verification. Run again.");
        if (patch.length) {
          const paths = (await run(...args, "--no-renames", "--name-only", "-z")).split("\0").filter(Boolean);
          const target = await workspaceTree(ws.root);
          const overlap = await git(ws.root, ["--literal-pathspecs", "diff", "--name-only", "-z", ws.base, target, "--", ...paths]);
          if (overlap) {
            diagnostic("git.merge.start", { count: overlap.split("\0").length - 1, targetTree: target.slice(0, 12) });
            const merged = await mergeTaskTree(ws, target, tree);
            diagnostic("git.merge.clean", { mergedTree: merged.slice(0, 12) });
            await git(ws.root, ["diff", "--binary", "--no-ext-diff", "--no-textconv", "--output=" + file, target, merged]);
          }
          const bytes = (await stat(file)).size;
          if (bytes) {
            await git(ws.root, ["apply", "--check", file]);
            await git(ws.root, ["apply", file]);
          }
          diagnostic("git.applied", { count: paths.length, bytes, merged: !!overlap });
        } else {
          diagnostic("git.applied", { count: 0, bytes: 0, merged: false });
        }
      }
    }
    return { tree, revision: digest, summary, diff: patch.subarray(0, 200000).toString("utf8"), truncated: patch.length > 200000 };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
