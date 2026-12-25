import type { VerifyCommandResult } from "@forge/core";
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";

export function buildVerifyCommandEnv(
  baseEnv: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
  const home = baseEnv.HOME?.trim() || homedir();
  const currentEntries = (baseEnv.PATH ?? "")
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);
  const extraPaths = [
    dirname(process.execPath),
    join(home, ".local", "bin"),
    join(home, ".local", "npm-global", "bin"),
    join(home, ".pnpm"),
    join(home, ".bun", "bin"),
    join(home, ".opencode", "bin"),
    join(home, ".gemini", "antigravity-cli", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    join(home, ".cargo", "bin"),
    join(home, "go", "bin")
  ];
  const merged: string[] = [];
  const seen = new Set<string>();

  for (const entry of [...extraPaths, ...currentEntries]) {
    if (!entry || seen.has(entry)) {
      continue;
    }
    seen.add(entry);
    merged.push(entry);
  }

  return {
    ...baseEnv,
    PATH: merged.join(delimiter)
  };
}

export type VerifyCommandRunner = (input: {
  commands: string[];
  cwd?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}) => Promise<VerifyCommandResult[]>;

export async function runVerifyCommands(input: {
  commands: string[];
  cwd?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<VerifyCommandResult[]> {
  const results: VerifyCommandResult[] = [];

  for (const command of input.commands) {
    const trimmed = command.trim();
    if (!trimmed) {
      continue;
    }

    const result = await runSingleVerifyCommand({
      command: trimmed,
      cwd: input.cwd,
      signal: input.signal,
      timeoutMs: input.timeoutMs ?? 180_000
    });
    results.push(result);
  }

  return results;
}

function runSingleVerifyCommand(input: {
  command: string;
  cwd?: string;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<VerifyCommandResult> {
  const startedAt = Date.now();
  const shell = process.platform === "win32" ? "cmd" : "/bin/sh";
  const shellArgs =
    process.platform === "win32"
      ? ["/c", input.command]
      : ["-c", input.command];

  return new Promise((resolve) => {
    const child = spawn(shell, shellArgs, {
      ...(input.cwd ? { cwd: input.cwd } : {}),
      env: buildVerifyCommandEnv(),
      stdio: ["ignore", "pipe", "pipe"]
    });
    const stdout: string[] = [];
    const stderr: string[] = [];
    let settled = false;
    let timedOut = false;

    const killChild = () => {
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore
      }
      const hardTimer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
      }, 2000);
      hardTimer.unref();
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killChild();
    }, input.timeoutMs);

    const onAbort = () => killChild();
    if (input.signal) {
      if (input.signal.aborted) {
        onAbort();
      } else {
        input.signal.addEventListener("abort", onAbort, { once: true });
      }
    }

    const cleanup = () => {
      clearTimeout(timer);
      if (input.signal) {
        input.signal.removeEventListener("abort", onAbort);
      }
    };

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => stdout.push(chunk));
    child.stderr.on("data", (chunk: string) => stderr.push(chunk));

    child.on("error", (error) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve({
        command: input.command,
        durationMs: Date.now() - startedAt,
        exitCode: 1,
        passed: false,
        stderr: error.message,
        stdout: stdout.join("")
      });
    });

    child.on("close", (code) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      const exitCode = timedOut ? 124 : (code ?? 1);
      const stderrText = timedOut
        ? `${stderr.join("")}\nCommand timed out after ${Math.round(input.timeoutMs / 1000)}s`.trim()
        : stderr.join("");
      resolve({
        command: input.command,
        durationMs: Date.now() - startedAt,
        exitCode,
        passed: !timedOut && exitCode === 0,
        stderr: stderrText,
        stdout: stdout.join("")
      });
    });
  });
}
