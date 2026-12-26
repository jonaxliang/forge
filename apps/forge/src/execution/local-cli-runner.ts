import {
  buildLocalCliInvocation,
  createCliStreamAccumulator,
  getLocalCliPreset,
  localCliPresets,
  nvmCliDirectories,
  type ExecutionTraceItem,
  type LocalCliPermissionMode,
  type LocalCliPresetId
} from "@forge/core";
import { spawn } from "node:child_process";
import { accessSync, constants, readdirSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type DetectedLocalCli = {
  id: LocalCliPresetId;
  name: string;
  description: string;
  binary: string;
  installed: boolean;
  resolvedPath: string | null;
  version: string | null;
  versionIssue?: "timeout" | "start" | "exit" | "empty";
  docsHint: string;
  supportsModelFlag: boolean;
  supportsAutoApprove: boolean;
};

export type LocalCliProgressSnapshot = {
  output: string;
  trace: ExecutionTraceItem[];
  sessionId: string | null;
};

export type ExecuteLocalCliPromptInput = {
  images?: { mediaType: string; data: string }[];
  presetId: LocalCliPresetId;
  prompt: string;
  systemPrompt?: string;
  binaryPath?: string;
  commandOverride?: string;
  cwd?: string;
  extraArgs?: string;
  model?: string;
  permissionMode?: LocalCliPermissionMode;
  streamJson?: boolean;
  sessionId?: string | null;
  sessionTitle?: string;
  onProgress?: (snapshot: LocalCliProgressSnapshot) => void;
  timeoutMs?: number;
  signal?: AbortSignal;
  env?: NodeJS.ProcessEnv;
};

export type LocalCliExecutionResult = {
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
  command: string;
  args: string[];
  trace: ExecutionTraceItem[];
  sessionId: string | null;
};

const ansiEscapePattern =
  // eslint-disable-next-line no-control-regex
  /\u001B\[[0-?]*[ -/]*[@-~]/g;

export function stripAnsi(text: string): string {
  return text.includes("\u001B") ? text.replace(ansiEscapePattern, "") : text;
}

const resolvedBinaryCache = new Map<string, string>();
const MAX_STREAM_RAW_FALLBACK_CHARS = 256 * 1024;

function nvmBins(env: NodeJS.ProcessEnv, home: string) {
  const root = join(env.NVM_DIR || join(home, ".nvm"), "versions", "node");
  let versions: string[] = [];
  try {
    versions = readdirSync(root);
  } catch {
    // NVM is optional.
  }
  return nvmCliDirectories(root, versions, env.NVM_BIN);
}

export function cliEnvironment(command: string, env: NodeJS.ProcessEnv) {
  const bin = dirname(command);
  return /\/versions\/node\/v\d+\.\d+\.\d+\/bin$/.test(bin) || bin === env.NVM_BIN
    ? { ...env, PATH: [bin, env.PATH].filter(Boolean).join(delimiter) }
    : env;
}

export function resolveExecutablePath(
  binary: string,
  candidatePaths: string[] = [],
  env: NodeJS.ProcessEnv = process.env,
  aliases: string[] = [],
  fallbackDirs?: string[]
): string | null {
  if (!binary.trim()) {
    return null;
  }

  const home = env.HOME?.trim() || homedir();
  const cacheKey = fallbackDirs
    ? null
    : `${binary}\0${aliases.join(",")}\0${candidatePaths.join(",")}\0${home}\0${env.PATH ?? ""}\0${env.NVM_DIR ?? ""}\0${env.NVM_BIN ?? ""}`;
  if (cacheKey) {
    const cached = resolvedBinaryCache.get(cacheKey);
    if (cached) {
      try {
        accessSync(cached, constants.X_OK);
        if (statSync(cached).isFile()) return cached;
      } catch {
        resolvedBinaryCache.delete(cacheKey);
      }
    }
  }

  const effectiveFallbacks = fallbackDirs ?? nvmBins(env, home);
  const pathDirs = (env.PATH ?? "")
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);

  const candidates = [
    ...candidatePaths.map((candidate) => expandHome(candidate, home)),
    ...[...pathDirs, ...effectiveFallbacks].flatMap((dir) => [binary, ...aliases].map((name) => join(dir, name)))
  ];
  const seen = new Set<string>();

  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) {
      continue;
    }

    seen.add(candidate);

    try {
      accessSync(candidate, constants.X_OK);
      if (!statSync(candidate).isFile()) continue;
      if (cacheKey) {
        if (resolvedBinaryCache.size >= 64) resolvedBinaryCache.clear();
        resolvedBinaryCache.set(cacheKey, candidate);
      }
      return candidate;
    } catch {
      continue;
    }
  }

  return null;
}

type VersionResult = Pick<DetectedLocalCli, "version" | "versionIssue">;
type ScanOptions = { includeVersion?: boolean; presetId?: LocalCliPresetId; refresh?: boolean };
type VersionCache = Map<string, { path: string; expires: number; result: Promise<VersionResult> }>;

const POSITIVE_VERSION_CACHE_TTL_MS = 10 * 60_000;
const TIMEOUT_VERSION_CACHE_TTL_MS = 30_000;

export function createLocalCliDetector(env = process.env) {
  const cache: VersionCache = new Map();
  return (options: ScanOptions = {}) => detectInstalledLocalClis({ ...options, env }, cache);
}

export async function detectInstalledLocalClis(
  options: ScanOptions & { env?: NodeJS.ProcessEnv } = {},
  cache?: VersionCache
): Promise<DetectedLocalCli[]> {
  const env = options.env ?? process.env;
  const includeVersion = options.includeVersion ?? true;
  const fallbackDirs = nvmBins(env, env.HOME?.trim() || homedir());

  return Promise.all(
    localCliPresets.filter(preset => !options.presetId || options.presetId === preset.id).map(async (preset) => {
      if (preset.id === "custom") {
        return {
          id: preset.id,
          name: preset.name,
          description: preset.description,
          binary: "",
          installed: true,
          resolvedPath: null,
          version: null,
          docsHint: preset.docsHint,
          supportsModelFlag: preset.supportsModelFlag,
          supportsAutoApprove: preset.supportsAutoApprove
        };
      }

      const resolvedPath = resolveExecutablePath(
        preset.binary,
        preset.candidatePaths,
        env,
        preset.aliases,
        fallbackDirs
      );
      let version: VersionResult = { version: null };
      if (!resolvedPath) cache?.delete(preset.id);
      if (resolvedPath && includeVersion && preset.versionArgs.length) {
        let entry = cache?.get(preset.id);
        if (options.refresh || entry?.path !== resolvedPath || entry.expires <= Date.now()) {
          const result = readBinaryVersion(resolvedPath, preset.versionArgs, env, preset.id === "pi" ? 5000 : 2000);
          entry = { path: resolvedPath, expires: Date.now() + POSITIVE_VERSION_CACHE_TTL_MS, result };
          cache?.set(preset.id, entry);
        }
        version = await entry.result;
        if (version.versionIssue && cache?.get(preset.id) === entry) {
          if (version.versionIssue === "timeout") {
            entry.expires = Date.now() + TIMEOUT_VERSION_CACHE_TTL_MS;
          } else {
            cache.delete(preset.id);
          }
        }
      }

      return {
        id: preset.id,
        name: preset.name,
        description: preset.description,
        binary: preset.binary,
        installed: Boolean(resolvedPath),
        resolvedPath,
        ...version,
        docsHint: preset.docsHint,
        supportsModelFlag: preset.supportsModelFlag,
        supportsAutoApprove: preset.supportsAutoApprove
      };
    })
  );
}

export async function executeLocalCliPrompt(
  input: ExecuteLocalCliPromptInput
): Promise<LocalCliExecutionResult> {
  if (!input.images?.length || getLocalCliPreset(input.presetId)?.imageTransport === "content-blocks") {
    return runPrompt(input, []);
  }
  const dir = await mkdtemp(join(tmpdir(), "forge-images-"));
  try {
    const paths = [];
    for (const [index, image] of input.images.entries()) {
      const path = join(dir, index + "." + image.mediaType.split("/")[1]);
      await writeFile(path, image.data, { encoding: "base64", mode: 0o600 });
      paths.push(path);
    }
    return await runPrompt(input, paths);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function runPrompt(input: ExecuteLocalCliPromptInput, paths: string[]): Promise<LocalCliExecutionResult> {
  const env = input.env ?? process.env;
  const preset = getLocalCliPreset(input.presetId);

  if (!preset) {
    throw new Error(`Unknown Local CLI preset: ${input.presetId}`);
  }

  const resolvedBinaryPath =
    input.binaryPath?.trim() ||
    (preset.id === "custom"
      ? undefined
      : resolveExecutablePath(preset.binary, preset.candidatePaths, env, preset.aliases) ??
        undefined);

  const combinedPrompt = input.systemPrompt?.trim()
    ? `${input.systemPrompt.trim()}\n\n${input.prompt}`
    : input.prompt;

  const useStreamJson =
    Boolean(input.streamJson) &&
    Boolean(preset.streamProtocol);
  const effectiveSessionId =
    preset.supportsSessionResume && input.sessionId?.trim()
      ? input.sessionId.trim()
      : undefined;

  const invocation = buildLocalCliInvocation({
    imagePaths: paths,
    binaryPath: resolvedBinaryPath,
    commandOverride: input.commandOverride,
    cwd: input.cwd,
    extraArgs: input.extraArgs,
    model: input.model,
    permissionMode: input.permissionMode ?? "auto-approve",
    presetId: input.presetId,
    prompt: combinedPrompt,
    sessionId: effectiveSessionId,
    streamJson: useStreamJson
  });

  if (preset.imageTransport === "content-blocks" && input.images?.length) {
    invocation.args.push("--input-format", "stream-json");
    invocation.stdin = JSON.stringify({
      type: "user", message: { role: "user", content: [
        ...input.images.map(image => ({
          type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data }
        })),
        { type: "text", text: combinedPrompt }
      ] }
    }) + "\n";
  }

  let childEnv = cliEnvironment(invocation.command, env);
  if (preset.id === "dsh") {
    const patch = fileURLToPath(new URL("../../scripts/dsh/forge.yml", import.meta.url));
    invocation.args.splice(1, 0, "--patch", patch);
    const title = input.sessionTitle?.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 120);
    childEnv = { ...childEnv, FORGE_DSH_SESSION_TITLE: effectiveSessionId ? "" : "Forge · " + (title || "CLI") };
  }

  const startedAt = Date.now();
  const timeoutMs = input.timeoutMs ?? 600_000;
  const accumulator = createCliStreamAccumulator(input.presetId, useStreamJson);

  return new Promise((resolve, reject) => {
    const child = spawn(invocation.command, invocation.args, {
      ...(invocation.cwd ? { cwd: invocation.cwd } : {}),
      env: childEnv,
      stdio: ["pipe", "pipe", "pipe"]
    });
    const stdoutChunks: string[] = [];
    let stdoutChars = 0;
    const stderrChunks: string[] = [];
    let settled = false;
    let timedOut = false;
    let aborted = false;

    const killChild = () => {
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore
      }
      const hardKillTimer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
      }, 3000);
      hardKillTimer.unref();
    };

    const timeoutHandle =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            killChild();
          }, timeoutMs)
        : null;

    const onAbort = () => {
      aborted = true;
      killChild();
    };

    if (input.signal) {
      if (input.signal.aborted) {
        onAbort();
      } else {
        input.signal.addEventListener("abort", onAbort, { once: true });
      }
    }

    const cleanup = () => {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
      if (input.signal) {
        input.signal.removeEventListener("abort", onAbort);
      }
    };

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      if (!useStreamJson || stdoutChars < MAX_STREAM_RAW_FALLBACK_CHARS) {
        stdoutChunks.push(chunk);
        stdoutChars += chunk.length;
      }
      const snapshot = accumulator.pushChunk(stripAnsi(chunk));
      if (input.onProgress && (snapshot.outputChanged || snapshot.traceChanged)) {
        input.onProgress({
          output: snapshot.output,
          sessionId: snapshot.sessionId,
          trace: snapshot.trace
        });
      }
    });
    child.stderr.on("data", (chunk: string) => stderrChunks.push(chunk));

    child.on("error", (error) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(
        new Error(
          `Failed to start Local CLI "${invocation.command}": ${error.message}`
        )
      );
    });

    child.on("close", (code) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();

      const stderr = stripAnsi(stderrChunks.join("")).trim();
      const finalSnapshot = accumulator.flush();
      const dshStream = useStreamJson && preset.id === "dsh";
      const parsedStdout = useStreamJson ? finalSnapshot.output.trim() : "";
      const readRawStdout = () => stripAnsi(stdoutChunks.join("")).trim();
      const stdout = useStreamJson
        ? parsedStdout || (dshStream ? "" : readRawStdout())
        : readRawStdout();
      const durationMs = Date.now() - startedAt;

      if (aborted) {
        reject(new Error("Local CLI execution was cancelled"));
        return;
      }

      if (timedOut) {
        reject(
          new Error(
            `Local CLI "${preset.name}" timed out after ${Math.round(timeoutMs / 1000)}s`
          )
        );
        return;
      }

      if (preset.id === "dsh" && code !== 0) {
        const missingSession = effectiveSessionId && !accumulator.dshStarted &&
          (/session.+not found|unknown session/i.test(stderr) ||
            stderr.includes(`session "${effectiveSessionId}" does not exist; omit --session-id`));
        const cause = stderr.match(/\b(?:MISSING_CREDENTIAL|EACCES|EPERM|ECONNRESET|EAI_AGAIN)\b/i)?.[0];
        reject(new Error(missingSession ? "Session not found" : "dsh execution failed (exit " + code + "). " + (cause ?? "")));
        return;
      }
      if (dshStream && (!accumulator.dshFinished || !stdout)) {
        reject(new Error("dsh did not return a final response."));
        return;
      }
      if (useStreamJson && preset.id === "agy" && !accumulator.agySucceeded) {
        const missing = effectiveSessionId && accumulator.missingConversation === effectiveSessionId;
        reject(new Error(missing ? "Conversation not found" : "Antigravity did not return a successful result."));
        return;
      }
      if ((code ?? 1) !== 0) {
        const detail = stderr || stdout || readRawStdout() || `exit code ${code ?? 1}`;
        reject(
          new Error(
            `Local CLI "${preset.name}" failed (exit ${code ?? 1}): ${detail.slice(0, 800)}`
          )
        );
        return;
      }

      resolve({
        args: invocation.args,
        command: invocation.command,
        durationMs,
        exitCode: code ?? 0,
        sessionId: finalSnapshot.sessionId ?? effectiveSessionId ?? null,
        stderr,
        stdout,
        trace: finalSnapshot.trace
      });
    });

    child.stdin.on("error", error => {
      if ((error as NodeJS.ErrnoException).code !== "EPIPE") reject(error);
    });
    if (invocation.stdin !== null) {
      child.stdin.end(invocation.stdin);
    } else {
      child.stdin.end();
    }
  });
}

async function readBinaryVersion(
  binaryPath: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs: number
): Promise<VersionResult> {
  return new Promise((resolve) => {
    const child = spawn(binaryPath, args, {
      env: cliEnvironment(binaryPath, env),
      stdio: ["ignore", "pipe", "ignore"]
    });
    const stdoutChunks: string[] = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
        resolve({ version: null, versionIssue: "timeout" });
      }
    }, timeoutMs);
    timer.unref();

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => stdoutChunks.push(chunk));

    child.on("error", () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ version: null, versionIssue: "start" });
      }
    });

    child.on("close", (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        if (code !== 0) {
          resolve({ version: null, versionIssue: "exit" });
          return;
        }
        const firstLine = stripAnsi(stdoutChunks.join(""))
          .split(/\r?\n/)
          .map((line) => line.trim())
          .find(Boolean);
        resolve(firstLine ? { version: firstLine.slice(0, 120) } : { version: null, versionIssue: "empty" });
      }
    });
  });
}

function expandHome(pathValue: string, home: string): string {
  if (pathValue.startsWith("~/")) {
    return join(home, pathValue.slice(2));
  }
  return pathValue;
}
