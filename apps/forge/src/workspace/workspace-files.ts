import { existsSync, lstatSync, openSync, readSync, closeSync, readdirSync, realpathSync, statSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { basename, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { normalizeWorkspacePathInput } from "./workspace-discovery.js";

const MAX_DIRECTORY_ENTRIES = 1000;
const MAX_TEXT_PREVIEW_BYTES = 256 * 1024;
const MAX_TEXT_WRITE_BYTES = 512 * 1024;
const MAX_IMAGE_PREVIEW_BYTES = 5 * 1024 * 1024;
const BINARY_SAMPLE_BYTES = 8 * 1024;

const IGNORED_DIRECTORY_NAMES = new Set([
  ".git",
  "node_modules",
  ".next",
  ".nuxt",
  ".turbo",
  "dist",
  "build",
  "coverage",
  ".cache",
  "__pycache__",
  ".venv",
  "venv",
  "target"
]);

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon"
};

export type WorkspaceFileEntry = {
  name: string;
  path: string;
  kind: "directory" | "file";
  size: number | null;
  hidden: boolean;
  ignored: boolean;
};

export type ProjectWorkspaceFilesListing = {
  workspacePath: string | null;
  exists: boolean;
  path: string;
  parentPath: string | null;
  entries: WorkspaceFileEntry[];
  truncated: boolean;
};

export type WorkspaceFileReadOnlyReason =
  | "binary"
  | "image"
  | "too_large"
  | "git_internal";

export type ProjectWorkspaceFileContent = {
  path: string;
  name: string;
  size: number;
  mtimeMs: number;
  kind: "text" | "image" | "binary";
  mimeType: string;
  content: string | null;
  encoding: "utf8" | "base64" | null;
  truncated: boolean;
  editable: boolean;
  readOnlyReason?: WorkspaceFileReadOnlyReason;
};

export class WorkspaceFileError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 400, code = "workspace_file_error") {
    super(message);
    this.name = "WorkspaceFileError";
    this.status = status;
    this.code = code;
  }
}

function toPosixPath(value: string): string {
  return value.split(sep).join("/");
}

function isInsideRoot(rootReal: string, candidateReal: string): boolean {
  const rel = relative(rootReal, candidateReal);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function isGitInternalPath(relativePosixPath: string): boolean {
  return relativePosixPath === ".git" || relativePosixPath.startsWith(".git/");
}

function resolveWorkspaceRoot(workspacePath: string | null | undefined): {
  trimmed: string;
  root: string;
  rootReal: string;
} {
  const trimmed = normalizeWorkspacePathInput(workspacePath);
  if (!trimmed) {
    throw new WorkspaceFileError("Project workspace directory is not configured", 400, "workspace_unset");
  }
  const root = resolve(trimmed);
  let isDir = false;
  try {
    isDir = existsSync(root) && statSync(root).isDirectory();
  } catch {
    isDir = false;
  }
  if (!isDir) {
    throw new WorkspaceFileError("Project workspace directory does not exist", 404, "workspace_missing");
  }
  return {
    trimmed,
    root,
    rootReal: realpathSync(root)
  };
}

function resolveSafeTarget(
  root: string,
  rootReal: string,
  requestedPath: string | undefined,
  allowEmpty: boolean
): { fullPath: string; relPosix: string } {
  const raw = (requestedPath ?? "").trim().replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
  if (!raw) {
    if (!allowEmpty) {
      throw new WorkspaceFileError("File path is required", 400, "invalid_path");
    }
    return { fullPath: root, relPosix: "" };
  }
  if (raw.includes("\0") || isAbsolute(raw)) {
    throw new WorkspaceFileError("Invalid file path", 400, "invalid_path");
  }
  const fullPath = resolve(root, raw);
  const rel = relative(root, fullPath);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new WorkspaceFileError("Path escapes project workspace", 400, "path_escape");
  }
  if (!existsSync(fullPath)) {
    throw new WorkspaceFileError(`Path not found: ${raw}`, 404, "not_found");
  }
  const targetReal = realpathSync(fullPath);
  if (!isInsideRoot(rootReal, targetReal)) {
    throw new WorkspaceFileError("Path escapes project workspace", 400, "path_escape");
  }
  return {
    fullPath: targetReal,
    relPosix: toPosixPath(rel)
  };
}

function isLikelyBinaryBuffer(buf: Buffer): boolean {
  if (buf.length === 0) return false;
  let suspicious = 0;
  for (let i = 0; i < buf.length; i += 1) {
    const byte = buf[i]!;
    if (byte === 0) return true;
    if (byte < 7 || (byte > 14 && byte < 32 && byte !== 27)) {
      suspicious += 1;
    }
  }
  return suspicious / buf.length > 0.15;
}

function readPrefixBytes(fullPath: string, maxBytes: number): Buffer {
  const fd = openSync(fullPath, "r");
  try {
    const buf = Buffer.allocUnsafe(maxBytes);
    const bytesRead = readSync(fd, buf, 0, maxBytes, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    closeSync(fd);
  }
}

export function listProjectWorkspaceFiles(
  workspacePath: string | null | undefined,
  dirPath?: string,
  options?: { includeHidden?: boolean }
): ProjectWorkspaceFilesListing {
  const trimmed = normalizeWorkspacePathInput(workspacePath);
  if (!trimmed) {
    return {
      workspacePath: null,
      exists: false,
      path: "",
      parentPath: null,
      entries: [],
      truncated: false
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
      workspacePath: trimmed,
      exists: false,
      path: "",
      parentPath: null,
      entries: [],
      truncated: false
    };
  }

  const rootReal = realpathSync(root);
  const { fullPath, relPosix } = resolveSafeTarget(root, rootReal, dirPath, true);
  const stat = statSync(fullPath);
  if (!stat.isDirectory()) {
    throw new WorkspaceFileError("Target path is not a directory", 400, "not_directory");
  }

  const includeHidden = Boolean(options?.includeHidden);
  const rawEntries = readdirSync(fullPath, { withFileTypes: true });
  const collected: WorkspaceFileEntry[] = [];

  for (const dirent of rawEntries) {
    const name = dirent.name;
    if (name === ".git" && !includeHidden) continue;
    const hidden = name.startsWith(".");
    if (hidden && !includeHidden) continue;

    const entryFull = resolve(fullPath, name);
    let kind: "directory" | "file" | null = null;
    let size: number | null = null;

    try {
      const lstat = lstatSync(entryFull);
      if (lstat.isSymbolicLink()) {
        const realEntry = realpathSync(entryFull);
        if (!isInsideRoot(rootReal, realEntry)) {
          continue;
        }
        const targetStat = statSync(realEntry);
        if (targetStat.isDirectory()) {
          kind = "directory";
        } else if (targetStat.isFile()) {
          kind = "file";
          size = targetStat.size;
        }
      } else if (lstat.isDirectory()) {
        kind = "directory";
      } else if (lstat.isFile()) {
        kind = "file";
        size = lstat.size;
      }
    } catch {
      continue;
    }

    if (!kind) continue;

    const entryRel = relPosix ? `${relPosix}/${name}` : name;
    collected.push({
      name,
      path: entryRel,
      kind,
      size,
      hidden,
      ignored: kind === "directory" && IGNORED_DIRECTORY_NAMES.has(name)
    });
  }

  collected.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  });

  const truncated = collected.length > MAX_DIRECTORY_ENTRIES;
  const entries = truncated ? collected.slice(0, MAX_DIRECTORY_ENTRIES) : collected;
  const parentPath = relPosix
    ? relPosix.includes("/")
      ? relPosix.slice(0, relPosix.lastIndexOf("/"))
      : ""
    : null;

  return {
    workspacePath: trimmed,
    exists: true,
    path: relPosix,
    parentPath,
    entries,
    truncated
  };
}

export function readProjectWorkspaceFile(
  workspacePath: string | null | undefined,
  filePath: string
): ProjectWorkspaceFileContent {
  const { root, rootReal } = resolveWorkspaceRoot(workspacePath);
  const { fullPath, relPosix } = resolveSafeTarget(root, rootReal, filePath, false);
  const stat = statSync(fullPath);
  if (!stat.isFile()) {
    throw new WorkspaceFileError("Target path is not a file", 400, "not_file");
  }

  const name = basename(relPosix);
  const ext = extname(name).toLowerCase();
  const imageMime = IMAGE_MIME_BY_EXT[ext];
  const mtimeMs = Math.round(stat.mtimeMs);

  if (imageMime) {
    if (stat.size > MAX_IMAGE_PREVIEW_BYTES) {
      return {
        path: relPosix,
        name,
        size: stat.size,
        mtimeMs,
        kind: "image",
        mimeType: imageMime,
        content: null,
        encoding: null,
        truncated: true,
        editable: false,
        readOnlyReason: "too_large"
      };
    }
    const rawBytes = readPrefixBytes(fullPath, stat.size);
    return {
      path: relPosix,
      name,
      size: stat.size,
      mtimeMs,
      kind: "image",
      mimeType: imageMime,
      content: rawBytes.toString("base64"),
      encoding: "base64",
      truncated: false,
      editable: false,
      readOnlyReason: "image"
    };
  }

  const sampleBytes = readPrefixBytes(fullPath, Math.min(stat.size, BINARY_SAMPLE_BYTES));
  if (isLikelyBinaryBuffer(sampleBytes)) {
    return {
      path: relPosix,
      name,
      size: stat.size,
      mtimeMs,
      kind: "binary",
      mimeType: "application/octet-stream",
      content: null,
      encoding: null,
      truncated: false,
      editable: false,
      readOnlyReason: "binary"
    };
  }

  const truncated = stat.size > MAX_TEXT_PREVIEW_BYTES;
  const readLength = Math.min(stat.size, MAX_TEXT_PREVIEW_BYTES);
  const buffer = readLength <= sampleBytes.length
    ? sampleBytes.subarray(0, readLength)
    : readPrefixBytes(fullPath, readLength);
  const content = buffer.toString("utf8");
  const gitInternal = isGitInternalPath(relPosix);

  const readOnlyReason: WorkspaceFileReadOnlyReason | undefined = gitInternal
    ? "git_internal"
    : truncated
      ? "too_large"
      : undefined;

  return {
    path: relPosix,
    name,
    size: stat.size,
    mtimeMs,
    kind: "text",
    mimeType: ext === ".md" || ext === ".markdown" ? "text/markdown" : "text/plain",
    content,
    encoding: "utf8",
    truncated,
    editable: !readOnlyReason,
    ...(readOnlyReason ? { readOnlyReason } : {})
  };
}

export async function writeProjectWorkspaceFile(
  workspacePath: string | null | undefined,
  filePath: string,
  input: { content: string; expectedMtimeMs?: number }
): Promise<ProjectWorkspaceFileContent> {
  const { root, rootReal } = resolveWorkspaceRoot(workspacePath);
  const { fullPath, relPosix } = resolveSafeTarget(root, rootReal, filePath, false);

  if (isGitInternalPath(relPosix)) {
    throw new WorkspaceFileError("Cannot edit files inside .git", 403, "git_internal");
  }

  const stat = statSync(fullPath);
  if (!stat.isFile()) {
    throw new WorkspaceFileError("Target path is not a file", 400, "not_file");
  }

  const ext = extname(basename(relPosix)).toLowerCase();
  if (IMAGE_MIME_BY_EXT[ext]) {
    throw new WorkspaceFileError("Image files cannot be edited as text", 400, "not_editable");
  }

  const sampleBytes = readPrefixBytes(fullPath, Math.min(stat.size, BINARY_SAMPLE_BYTES));
  if (isLikelyBinaryBuffer(sampleBytes)) {
    throw new WorkspaceFileError("Binary files cannot be edited as text", 400, "binary_file");
  }

  const byteLength = Buffer.byteLength(input.content, "utf8");
  if (byteLength > MAX_TEXT_WRITE_BYTES) {
    throw new WorkspaceFileError("File content exceeds maximum editable size (512 KB)", 413, "too_large");
  }

  if (typeof input.expectedMtimeMs === "number") {
    const currentMtime = Math.round(stat.mtimeMs);
    if (Math.abs(currentMtime - Math.round(input.expectedMtimeMs)) > 1) {
      throw new WorkspaceFileError(
        "File was modified on disk since it was loaded. Reload before saving.",
        409,
        "mtime_conflict"
      );
    }
  }

  await writeFile(fullPath, input.content, "utf8");
  return readProjectWorkspaceFile(workspacePath, relPosix);
}
