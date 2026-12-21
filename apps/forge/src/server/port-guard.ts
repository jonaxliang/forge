import { execFileSync } from "node:child_process";
import { createServer } from "node:net";
import { createInterface } from "node:readline/promises";

export type PortOccupant = {
  pid: number;
  command: string;
  args: string;
};

export type PortConflictMode = "auto" | "prompt" | "fail";

export type ResolvePortConflictOptions = {
  port: number;
  host?: string;
  mode?: PortConflictMode;
  env?: NodeJS.ProcessEnv;
  isInteractive?: boolean;
  findOccupants?: (port: number) => PortOccupant[];
  killProcess?: (pid: number, signal: NodeJS.Signals | 0) => void;
  promptConfirm?: (question: string) => Promise<boolean>;
  isPortFree?: (port: number, host: string) => Promise<boolean>;
  log?: (message: string) => void;
  errorLog?: (message: string) => void;
  sleep?: (ms: number) => Promise<void>;
};

export type ResolvePortConflictResult = {
  ready: boolean;
  killedPids: number[];
  reason?: string;
};

export function resolvePortConflictMode(
  env: NodeJS.ProcessEnv = process.env,
  argv: string[] = process.argv
): PortConflictMode {
  if (
    argv.includes("--kill-port") ||
    argv.includes("--force-port") ||
    isTruthyEnv(env.FORGE_AUTO_KILL_PORT)
  ) {
    return "auto";
  }

  const raw = env.FORGE_PORT_CONFLICT?.trim().toLowerCase();
  if (raw === "auto" || raw === "prompt" || raw === "fail") {
    return raw;
  }

  return "prompt";
}

export function isForgeServerProcess(occupant: PortOccupant): boolean {
  const combined = `${occupant.command} ${occupant.args}`.toLowerCase();
  return (
    combined.includes("node") &&
    (combined.includes("apps/forge/dist/index.js") ||
      combined.includes("apps/forge/src/index.ts") ||
      combined.includes("dist/index.js"))
  );
}

export function findListeningPortOccupants(
  port: number,
  currentPid = process.pid
): PortOccupant[] {
  if (!Number.isInteger(port) || port <= 0) {
    return [];
  }

  let pids: number[] = [];

  try {
    const output = execFileSync(
      "lsof",
      ["-nP", "-ti", `tcp:${port}`, "-sTCP:LISTEN"],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"]
      }
    );

    pids = [
      ...new Set(
        output
          .split(/\s+/)
          .filter(Boolean)
          .map((value) => Number(value))
          .filter(
            (pid) => Number.isInteger(pid) && pid > 0 && pid !== currentPid
          )
      )
    ];
  } catch {
    return [];
  }

  return pids.map((pid) => readProcessDetails(pid));
}

function readProcessDetails(pid: number): PortOccupant {
  try {
    const comm = execFileSync("ps", ["-p", String(pid), "-o", "comm="], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
    const args = execFileSync("ps", ["-ww", "-p", String(pid), "-o", "args="], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();

    return {
      args: args || comm || "unknown",
      command: comm || "unknown",
      pid
    };
  } catch {
    return {
      args: "unknown",
      command: "unknown",
      pid
    };
  }
}

export async function checkPortAvailable(
  port: number,
  host = "127.0.0.1"
): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.unref();
    server.once("error", () => resolve(false));
    server.once("listening", () => {
      server.close(() => resolve(true));
    });
    server.listen(port, host);
  });
}

export async function ensurePortAvailable(
  options: ResolvePortConflictOptions
): Promise<ResolvePortConflictResult> {
  const host = options.host ?? "127.0.0.1";
  const env = options.env ?? process.env;
  const mode = options.mode ?? resolvePortConflictMode(env);
  const isInteractive =
    options.isInteractive ?? Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const findOccupants = options.findOccupants ?? findListeningPortOccupants;
  const killProcess =
    options.killProcess ?? ((pid, signal) => process.kill(pid, signal));
  const promptConfirm = options.promptConfirm ?? defaultPromptConfirm;
  const isPortFree = options.isPortFree ?? checkPortAvailable;
  const log = options.log ?? ((msg) => console.log(msg));
  const errorLog = options.errorLog ?? ((msg) => console.error(msg));
  const sleep =
    options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));

  if (await isPortFree(options.port, host)) {
    return { killedPids: [], ready: true };
  }

  const occupants = findOccupants(options.port);
  if (occupants.some(({ args }) => /(?:^|\s)--forge-(bootstrap|daemon)(?:\s|$)/.test(args))) {
    errorLog(`Port ${options.port} belongs to a managed Forge instance. Use ./forge.sh stop --daemon.`);
    return { killedPids: [], ready: false, reason: "bootstrap_protected" };
  }
  const occupantSummary =
    occupants.length > 0
      ? occupants.map((item) => `  - PID ${item.pid}: ${item.args}`).join("\n")
      : `  - (unable to inspect PID for port ${options.port})`;

  if (mode === "fail") {
    errorLog(
      `Port ${options.port} is already in use:\n${occupantSummary}\nRun with FORGE_AUTO_KILL_PORT=1 pnpm start or PORT=${options.port + 1} pnpm start.`
    );
    return { killedPids: [], ready: false, reason: "port_in_use" };
  }

  let shouldKill = false;

  if (mode === "auto") {
    shouldKill = true;
  } else if (isInteractive) {
    log(`端口 ${options.port} 已被以下进程占用：\n${occupantSummary}`);
    shouldKill = await promptConfirm(
      `是否关闭占用进程并继续启动 Forge（端口 ${options.port}）？[Y/n] `
    );
  } else if (
    occupants.length > 0 &&
    occupants.every((occupant) => isForgeServerProcess(occupant))
  ) {
    log(
      `检测到旧的 Forge 进程占用端口 ${options.port}，自动重启中：\n${occupantSummary}`
    );
    shouldKill = true;
  } else {
    errorLog(
      `端口 ${options.port} 已被占用（当前为非交互终端，未自动关闭非 Forge 进程）：\n${occupantSummary}\n` +
        `如需自动关闭请运行：FORGE_AUTO_KILL_PORT=1 pnpm start\n` +
        `或改用其他端口：PORT=${options.port + 1} pnpm start`
    );
    return { killedPids: [], ready: false, reason: "port_in_use_non_interactive" };
  }

  if (!shouldKill) {
    log(
      `已取消启动。你可以改用其他端口：PORT=${options.port + 1} pnpm start，或设置 FORGE_AUTO_KILL_PORT=1 自动释放端口。`
    );
    return { killedPids: [], ready: false, reason: "user_declined" };
  }

  if (occupants.length === 0) {
    errorLog(
      `端口 ${options.port} 仍被占用，但未能识别对应 PID（可能属于其他系统用户）。请手动关闭或运行 PORT=${options.port + 1} pnpm start。`
    );
    return { killedPids: [], ready: false, reason: "unknown_occupant" };
  }

  const killedPids: number[] = [];

  for (const occupant of occupants) {
    try {
      killProcess(occupant.pid, "SIGTERM");
      killedPids.push(occupant.pid);
    } catch (error) {
      if (!isMissingProcessError(error)) {
        errorLog(
          `关闭 PID ${occupant.pid} 失败：${error instanceof Error ? error.message : String(error)}`
        );
        return { killedPids, ready: false, reason: "kill_failed" };
      }
    }
  }

  for (let attempt = 0; attempt < 10; attempt += 1) {
    await sleep(150);
    if (await isPortFree(options.port, host)) {
      log(`已释放端口 ${options.port}（关闭 PID: ${killedPids.join(", ")}）`);
      return { killedPids, ready: true };
    }
  }

  // Force kill survivors after grace period
  for (const occupant of occupants) {
    try {
      killProcess(occupant.pid, 0);
      killProcess(occupant.pid, "SIGKILL");
    } catch (error) {
      if (!isMissingProcessError(error)) {
        // ignore permission/race error here and verify port below
      }
    }
  }

  for (let attempt = 0; attempt < 10; attempt += 1) {
    await sleep(150);
    if (await isPortFree(options.port, host)) {
      log(`已强制释放端口 ${options.port}（关闭 PID: ${killedPids.join(", ")}）`);
      return { killedPids, ready: true };
    }
  }

  errorLog(
    `尝试关闭端口 ${options.port} 后仍被占用，请改用 PORT=${options.port + 1} pnpm start。`
  );
  return { killedPids, ready: false, reason: "still_in_use" };
}

async function defaultPromptConfirm(question: string): Promise<boolean> {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout
  });

  try {
    const answer = (await rl.question(question)).trim().toLowerCase();
    return answer === "" || answer === "y" || answer === "yes";
  } finally {
    rl.close();
  }
}

function isTruthyEnv(value: string | undefined): boolean {
  if (!value) {
    return false;
  }
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

function isMissingProcessError(error: unknown): boolean {
  return (
    Boolean(error) &&
    typeof error === "object" &&
    "code" in (error as Record<string, unknown>) &&
    (error as { code?: unknown }).code === "ESRCH"
  );
}
