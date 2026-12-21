import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function checkIdle(port) {
  async function get(path) {
    const response = await fetch("http://127.0.0.1:" + port + "/api/" + path, {
      signal: AbortSignal.timeout(5000), redirect: "error", headers: { connection: "close" }
    });
    if (path === "instance" && response.status === 404) return null;
    if (!response.ok) throw new Error("Cannot check running tasks on port " + port);
    return response.json();
  }
  const instance = await get("instance");
  if (instance?.port === port && typeof instance.busy === "boolean") {
    if (instance.busy) throw new Error("Wait for work on port " + port + " to finish.");
    return;
  }
  // Older releases only expose workspace-wide status.
  const [{ tasks }, { workflowRunsByTaskId }] = await Promise.all([
    get("tasks"), get("workflow-runs/latest")
  ]);
  if (!Array.isArray(tasks) || !workflowRunsByTaskId ||
      typeof workflowRunsByTaskId !== "object" || Array.isArray(workflowRunsByTaskId)) {
    throw new Error("Cannot verify Forge activity.");
  }
  if (tasks.some(t => t.status === "running") ||
      Object.values(workflowRunsByTaskId).flat().some(r => r.workflowRun.status === "running")) {
    throw new Error("Wait for running tasks and workflows to finish.");
  }
}

// Nested package scripts also invoke pnpm. Keep the pinned version on PATH.
export function withPnpm(callback) {
  const bin = mkdtempSync(join(tmpdir(), "forge-pnpm-"));
  try {
    const env = { ...process.env };
    try {
      execFileSync("corepack", ["enable", "--install-directory", bin, "pnpm"]);
      env.PATH = bin + ":" + env.PATH;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    return callback((args, options = {}) => execFileSync("pnpm", args, {
      stdio: "inherit", ...options, env: { ...env, ...options.env, PATH: env.PATH }
    }));
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
}
