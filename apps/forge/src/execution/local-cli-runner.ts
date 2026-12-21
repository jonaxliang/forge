import {
  buildLocalCliInvocation,
  createCliStreamAccumulator,
  getLocalCliPreset,
  localCliPresets,
  type ExecutionTraceItem,
  type LocalCliPermissionMode,
  type LocalCliPresetId
} from "@forge/core";
import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

export type DetectedLocalCli = {
  id: LocalCliPresetId;
  name: string;
  description: string;
  binary: string;
  installed: boolean;
  resolvedPath: string | null;
  version: string | null;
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
  return text.replace(ansiEscapePattern, "");
}

export function resolveExecutablePath(
  binary: string,
  candidatePaths: string[] = [],
  env: NodeJS.ProcessEnv = process.env
): string | null {
  if (!binary.trim()) {
    return null;
  }

  const home = env.HOME?.trim() || homedir();
  const pathDirs = (env.PATH ?? "")
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);

  const candidates = [
    ...candidatePaths.map((candidate) => expandHome(candidate, home)),
    ...pathDirs.map((dir) => join(dir, binary))
  ];
  const seen = new Set<string>();

  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) {
      continue;
    }

    seen.add(candidate);

    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      continue;
    }
  }

  return null;
}

export async function detectInstalledLocalClis(
  options: {
    env?: NodeJS.ProcessEnv;
    includeVersion?: boolean;
  } = {}
): Promise<DetectedLocalCli[]> {
  const env = options.env ?? process.env;
  const includeVersion = options.includeVersion ?? true;

  return Promise.all(
    localCliPresets.map(async (preset) => {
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
        env
      );
      const version =
        resolvedPath && includeVersion && preset.versionArgs.length > 0
          ? await readBinaryVersion(resolvedPath, preset.versionArgs, env)
          : null;

      return {
        id: preset.id,
        name: preset.name,
        description: preset.description,
        binary: preset.binary,
        installed: Boolean(resolvedPath),
        resolvedPath,
        version,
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
  const env = input.env ?? process.env;
  const preset = getLocalCliPreset(input.presetId);

  if (!preset) {
    throw new Error(`Unknown Local CLI preset: ${input.presetId}`);
  }

  const resolvedBinaryPath =
    input.binaryPath?.trim() ||
    (preset.id === "custom"
      ? undefined
      : resolveExecutablePath(preset.binary, preset.candidatePaths, env) ??
        undefined);

  const combinedPrompt = input.systemPrompt?.trim()
    ? `${input.systemPrompt.trim()}\n\n${input.prompt}`
    : input.prompt;

  const useStreamJson =
    Boolean(input.streamJson) &&
    Boolean(preset.supportsStreamJson);
  const effectiveSessionId =
    preset.supportsSessionResume && input.sessionId?.trim()
      ? input.sessionId.trim()
      : undefined;

  const invocation = buildLocalCliInvocation({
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

  const startedAt = Date.now();
  const timeoutMs = input.timeoutMs ?? 600_000;
  const accumulator = createCliStreamAccumulator(input.presetId, useStreamJson);

  return new Promise((resolve, reject) => {
    const child = spawn(invocation.command, invocation.args, {
      ...(invocation.cwd ? { cwd: invocation.cwd } : {}),
      env,
      stdio: ["pipe", "pipe", "pipe"]
    });
    const stdoutChunks: string[] = [];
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
      stdoutChunks.push(chunk);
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

      const rawStdout = stripAnsi(stdoutChunks.join("")).trim();
      const stderr = stripAnsi(stderrChunks.join("")).trim();
      const finalSnapshot = accumulator.flush();
      const stdout = (useStreamJson ? finalSnapshot.output : rawStdout).trim() || rawStdout;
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

      if ((code ?? 1) !== 0) {
        const detail = stderr || stdout || rawStdout || `exit code ${code ?? 1}`;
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
  env: NodeJS.ProcessEnv
): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn(binaryPath, args, {
      env,
      stdio: ["ignore", "pipe", "pipe"]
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
        resolve(null);
      }
    }, 2000);
    timer.unref();

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => stdoutChunks.push(chunk));

    child.on("error", () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    });

    child.on("close", (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        if (code !== 0) {
          resolve(null);
          return;
        }
        const firstLine = stripAnsi(stdoutChunks.join(""))
          .split(/\r?\n/)
          .map((line) => line.trim())
          .find(Boolean);
        resolve(firstLine ? firstLine.slice(0, 120) : null);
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
