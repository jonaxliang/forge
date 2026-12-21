import { execFile } from "node:child_process";
import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { normalizeWorkspacePathInput } from "./workspace-discovery.js";
import { detectWorkspaceVerifyCommands } from "./verify-commands.js";

export * from "./workspace-discovery.js";
export { detectWorkspaceVerifyCommands };

const execFileAsync = promisify(execFile);
const MAX_DIFF_BYTES = 200_000;

export type GitChangedFileStatus =
  | "modified"
  | "added"
  | "deleted"
  | "renamed"
  | "untracked";

export type GitChangedFile = {
  path: string;
  status: GitChangedFileStatus;
  staged: boolean;
  additions: number;
  deletions: number;
};

export type ProjectGitStatus = {
  workspacePath: string | null;
  exists: boolean;
  isGitRepo: boolean;
  branch: string | null;
  branches?: string[];
  headSha: string | null;
  changedFiles: GitChangedFile[];
  totalAdditions: number;
  totalDeletions: number;
  suggestedVerifyCommands?: string[];
};

export type ProjectGitDiff = {
  path: string | null;
  diff: string;
  truncated: boolean;
};

export type ProjectGitCommitResult = {
  commitSha: string;
  message: string;
  status: ProjectGitStatus;
};

async function runGit(
  cwd: string,
  args: string[]
): Promise<{ stdout: string; stderr: string; ok: boolean }> {
  try {
    const result = await execFileAsync("git", args, {
      cwd,
      maxBuffer: 8 * 1024 * 1024,
      timeout: 15_000
    });
    return {
      ok: true,
      stderr: result.stderr ?? "",
      stdout: result.stdout ?? ""
    };
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stderr: err.stderr ?? err.message ?? "",
      stdout: err.stdout ?? ""
    };
  }
}

function assertSafeRelativePath(workspacePath: string, filePath: string): string {
  const normalized = filePath.trim();
  if (!normalized) {
    throw new Error("File path is required");
  }
  if (isAbsolute(normalized) || normalized.includes("\0")) {
    throw new Error("Invalid file path");
  }
  const root = resolve(workspacePath);
  const full = resolve(root, normalized);
  const rel = relative(root, full);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error("File path escapes project workspace");
  }
  return rel.replaceAll("\\", "/");
}

function parsePorcelainStatus(code: string): {
  status: GitChangedFileStatus;
  staged: boolean;
} {
  const indexCode = code[0] ?? " ";
  const worktreeCode = code[1] ?? " ";
  if (code === "??") {
    return { staged: false, status: "untracked" };
  }
  const staged = indexCode !== " " && indexCode !== "?";
  const primary = worktreeCode !== " " ? worktreeCode : indexCode;
  if (primary === "A") return { staged, status: "added" };
  if (primary === "D") return { staged, status: "deleted" };
  if (primary === "R" || primary === "C") return { staged, status: "renamed" };
  return { staged, status: "modified" };
}

function parseNumstat(output: string): Map<string, { additions: number; deletions: number }> {
  const map = new Map<string, { additions: number; deletions: number }>();
  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split("\t");
    if (parts.length < 3) continue;
    const additions = parts[0] === "-" ? 0 : Number.parseInt(parts[0]!, 10) || 0;
    const deletions = parts[1] === "-" ? 0 : Number.parseInt(parts[1]!, 10) || 0;
    const filePath = parts.slice(2).join("\t").trim();
    if (!filePath) continue;
    const prev = map.get(filePath);
    map.set(filePath, {
      additions: (prev?.additions ?? 0) + additions,
      deletions: (prev?.deletions ?? 0) + deletions
    });
  }
  return map;
}

function countLinesSafe(fullPath: string): number {
  try {
    const stat = statSync(fullPath);
    if (!stat.isFile() || stat.size > MAX_DIFF_BYTES) {
      return 0;
    }
    const content = readFileSync(fullPath, "utf8");
    if (!content) return 0;
    return content.split(/\r?\n/).length;
  } catch {
    return 0;
  }
}

export async function inspectProjectGitStatus(
  workspacePath: string | null | undefined
): Promise<ProjectGitStatus> {
  const trimmed = normalizeWorkspacePathInput(workspacePath);
  if (!trimmed) {
    return {
      branch: null,
      branches: [],
      changedFiles: [],
      exists: false,
      headSha: null,
      isGitRepo: false,
      suggestedVerifyCommands: [],
      totalAdditions: 0,
      totalDeletions: 0,
      workspacePath: null
    };
  }

  const root = resolve(trimmed);
  let isDir = false;
  try {
    isDir = existsSync(root) && statSync(root).isDirectory();
  } catch {
    isDir = false;
  }
  if (!isDir) {
    return {
      branch: null,
      branches: [],
      changedFiles: [],
      exists: false,
      headSha: null,
      isGitRepo: false,
      suggestedVerifyCommands: [],
      totalAdditions: 0,
      totalDeletions: 0,
      workspacePath: trimmed
    };
  }

  const suggestedVerifyCommands = detectWorkspaceVerifyCommands(root);
  const inside = await runGit(root, ["rev-parse", "--is-inside-work-tree"]);
  if (!inside.ok || inside.stdout.trim() !== "true") {
    return {
      branch: null,
      branches: [],
      changedFiles: [],
      exists: true,
      headSha: null,
      isGitRepo: false,
      suggestedVerifyCommands,
      totalAdditions: 0,
      totalDeletions: 0,
      workspacePath: trimmed
    };
  }

  const [
    branchRes,
    branchesRes,
    headRes,
    porcelainRes,
    unstagedNumstat,
    stagedNumstat
  ] = await Promise.all([
    runGit(root, ["rev-parse", "--abbrev-ref", "HEAD"]),
    runGit(root, ["for-each-ref", "--format=%(refname:short)", "refs/heads/"]),
    runGit(root, ["rev-parse", "--short", "HEAD"]),
    runGit(root, ["status", "--porcelain=v1", "-uall"]),
    runGit(root, ["diff", "--numstat"]),
    runGit(root, ["diff", "--cached", "--numstat"])
  ]);

  const unstagedMap = parseNumstat(unstagedNumstat.stdout);
  const stagedMap = parseNumstat(stagedNumstat.stdout);

  const changedFiles: GitChangedFile[] = [];
  for (const rawLine of porcelainRes.stdout.split(/\r?\n/)) {
    if (rawLine.length < 4) continue;
    const statusCode = rawLine.slice(0, 2);
    let filePath = rawLine.slice(3).trim();
    if (filePath.includes(" -> ")) {
      filePath = filePath.split(" -> ").at(-1)!.trim();
    }
    if (filePath.startsWith('"') && filePath.endsWith('"')) {
      filePath = filePath.slice(1, -1);
    }
    if (!filePath) continue;

    const { status, staged } = parsePorcelainStatus(statusCode);
    const unstagedStats = unstagedMap.get(filePath);
    const stagedStats = stagedMap.get(filePath);
    let additions = (unstagedStats?.additions ?? 0) + (stagedStats?.additions ?? 0);
    const deletions = (unstagedStats?.deletions ?? 0) + (stagedStats?.deletions ?? 0);

    if (status === "untracked") {
      additions = countLinesSafe(resolve(root, filePath));
    }

    changedFiles.push({
      additions,
      deletions,
      path: filePath,
      staged,
      status
    });
  }

  let totalAdditions = 0;
  let totalDeletions = 0;
  for (const file of changedFiles) {
    totalAdditions += file.additions;
    totalDeletions += file.deletions;
  }

  const currentBranch = branchRes.ok ? branchRes.stdout.trim() || null : null;
  const branches = branchesRes.ok
    ? branchesRes.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
    : [];
  if (currentBranch && currentBranch !== "HEAD" && !branches.includes(currentBranch)) {
    branches.unshift(currentBranch);
  }

  return {
    branch: currentBranch,
    branches,
    changedFiles,
    exists: true,
    headSha: headRes.ok ? headRes.stdout.trim() || null : null,
    isGitRepo: true,
    suggestedVerifyCommands,
    totalAdditions,
    totalDeletions,
    workspacePath: trimmed
  };
}

export async function readProjectGitDiff(
  workspacePath: string | null | undefined,
  filePath?: string
): Promise<ProjectGitDiff> {
  const trimmed = normalizeWorkspacePathInput(workspacePath);
  if (!trimmed) {
    throw new Error("Project workspace directory is not configured");
  }

  const root = resolve(trimmed);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new Error("Project workspace directory does not exist");
  }

  const safePath = filePath ? assertSafeRelativePath(root, filePath) : null;

  if (safePath) {
    const statusCheck = await runGit(root, ["status", "--porcelain=v1", "--", safePath]);
    if (statusCheck.stdout.trim().startsWith("??")) {
      const fullPath = resolve(root, safePath);
      if (!existsSync(fullPath) || !statSync(fullPath).isFile()) {
        return { diff: "", path: safePath, truncated: false };
      }
      const stat = statSync(fullPath);
      const truncated = stat.size > MAX_DIFF_BYTES;
      const content = readFileSync(fullPath, "utf8").slice(0, MAX_DIFF_BYTES);
      const lines = content.split(/\r?\n/);
      const syntheticDiff = [
        `diff --git a/${safePath} b/${safePath}`,
        "new file mode 100644",
        "--- /dev/null",
        `+++ b/${safePath}`,
        `@@ -0,0 +1,${lines.length} @@`,
        ...lines.map((line) => `+${line}`)
      ].join("\n");
      return { diff: syntheticDiff, path: safePath, truncated };
    }
  }

  const hasHead = (await runGit(root, ["rev-parse", "--verify", "HEAD"])).ok;
  const diffArgs = hasHead
    ? safePath
      ? ["diff", "HEAD", "--", safePath]
      : ["diff", "HEAD"]
    : safePath
      ? ["diff", "--", safePath]
      : ["diff"];
  const diffRes = await runGit(root, diffArgs);
  const raw = diffRes.stdout;
  const truncated = raw.length > MAX_DIFF_BYTES;

  return {
    diff: truncated ? `${raw.slice(0, MAX_DIFF_BYTES)}\n... [diff truncated]` : raw,
    path: safePath,
    truncated
  };
}

export async function revertProjectGitChanges(
  workspacePath: string | null | undefined,
  filePath?: string
): Promise<ProjectGitStatus> {
  const trimmed = normalizeWorkspacePathInput(workspacePath);
  if (!trimmed) {
    throw new Error("Project workspace directory is not configured");
  }

  const root = resolve(trimmed);
  const statusBefore = await inspectProjectGitStatus(root);
  if (!statusBefore.isGitRepo) {
    throw new Error("Project workspace directory is not a Git repository");
  }

  if (filePath) {
    const safePath = assertSafeRelativePath(root, filePath);
    const matching = statusBefore.changedFiles.find((file) => file.path === safePath);
    if (!matching) {
      return statusBefore;
    }

    if (matching.status === "untracked") {
      rmSync(resolve(root, safePath), { force: true, recursive: true });
    } else {
      const hasHead = (await runGit(root, ["rev-parse", "--verify", "HEAD"])).ok;
      if (hasHead) {
        const res = await runGit(root, ["checkout", "HEAD", "--", safePath]);
        if (!res.ok) {
          await runGit(root, ["restore", "--staged", "--worktree", "--", safePath]);
        }
      } else {
        await runGit(root, ["rm", "--cached", "-f", "--", safePath]);
        rmSync(resolve(root, safePath), { force: true, recursive: true });
      }
    }
  } else {
    const hasHead = (await runGit(root, ["rev-parse", "--verify", "HEAD"])).ok;
    if (hasHead) {
      await runGit(root, ["checkout", "HEAD", "--", "."]);
    }
    await runGit(root, ["clean", "-fd"]);
  }

  return inspectProjectGitStatus(root);
}

export async function checkoutProjectGitBranch(
  workspacePath: string | null | undefined,
  input: { branch: string; create?: boolean }
): Promise<ProjectGitStatus> {
  const trimmedWorkspace = normalizeWorkspacePathInput(workspacePath);
  if (!trimmedWorkspace) {
    throw new Error("Project workspace directory is not configured");
  }
  const branchName = input.branch.trim();
  if (!branchName || branchName.startsWith("-")) {
    throw new Error("Valid branch name is required");
  }

  const root = resolve(trimmedWorkspace);
  const statusBefore = await inspectProjectGitStatus(root);
  if (!statusBefore.isGitRepo) {
    throw new Error("Project workspace directory is not a Git repository");
  }

  const refCheck = await runGit(root, ["check-ref-format", "--branch", branchName]);
  if (!refCheck.ok) {
    throw new Error(`Invalid Git branch name: ${branchName}`);
  }

  const checkoutArgs = input.create
    ? ["checkout", "-b", branchName]
    : ["checkout", branchName];
  const res = await runGit(root, checkoutArgs);
  if (!res.ok) {
    const detail = (res.stderr || res.stdout).trim();
    throw new Error(detail || `Failed to switch to branch "${branchName}"`);
  }

  return inspectProjectGitStatus(root);
}

export async function commitProjectGitChanges(
  workspacePath: string | null | undefined,
  input: { message: string; paths?: string[] }
): Promise<ProjectGitCommitResult> {
  const trimmedWorkspace = normalizeWorkspacePathInput(workspacePath);
  if (!trimmedWorkspace) {
    throw new Error("Project workspace directory is not configured");
  }
  const commitMessage = input.message.trim();
  if (!commitMessage) {
    throw new Error("Commit message is required");
  }

  const root = resolve(trimmedWorkspace);
  const statusBefore = await inspectProjectGitStatus(root);
  if (!statusBefore.isGitRepo) {
    throw new Error("Project workspace directory is not a Git repository");
  }
  if (statusBefore.changedFiles.length === 0) {
    throw new Error("Working tree has no changes to commit");
  }

  const requestedPaths = (input.paths ?? [])
    .map((entry) => entry.trim())
    .filter(Boolean);
  const safePaths = requestedPaths.map((entry) =>
    assertSafeRelativePath(root, entry)
  );
  const changedPathSet = new Set(statusBefore.changedFiles.map((file) => file.path));
  const targetPaths = safePaths.filter((entry) => changedPathSet.has(entry));

  if (requestedPaths.length > 0 && targetPaths.length === 0) {
    throw new Error("None of the selected files have uncommitted changes");
  }

  const committingSubset =
    targetPaths.length > 0 && targetPaths.length < statusBefore.changedFiles.length;
  const hasHead = (await runGit(root, ["rev-parse", "--verify", "HEAD"])).ok;

  if (committingSubset) {
    if (!hasHead) {
      await runGit(root, ["rm", "-r", "--cached", "--ignore-unmatch", "--", "."]);
    }
    const addRes = await runGit(root, ["add", "-A", "--", ...targetPaths]);
    if (!addRes.ok) {
      throw new Error((addRes.stderr || addRes.stdout).trim() || "Failed to stage selected files");
    }
    const commitArgs = hasHead
      ? ["commit", "-m", commitMessage, "--", ...targetPaths]
      : ["commit", "-m", commitMessage];
    const commitRes = await runGit(root, commitArgs);
    if (!commitRes.ok) {
      throw new Error((commitRes.stderr || commitRes.stdout).trim() || "Git commit failed");
    }
  } else {
    const addRes = await runGit(root, ["add", "-A"]);
    if (!addRes.ok) {
      throw new Error((addRes.stderr || addRes.stdout).trim() || "Failed to stage workspace changes");
    }
    const commitRes = await runGit(root, ["commit", "-m", commitMessage]);
    if (!commitRes.ok) {
      throw new Error((commitRes.stderr || commitRes.stdout).trim() || "Git commit failed");
    }
  }

  const shaRes = await runGit(root, ["rev-parse", "--short", "HEAD"]);
  const commitSha = shaRes.ok ? shaRes.stdout.trim() : "";

  return {
    commitSha,
    message: commitMessage,
    status: await inspectProjectGitStatus(root)
  };
}
