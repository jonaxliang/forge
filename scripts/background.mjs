import { execFileSync, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, statSync } from "node:fs";
import { instanceLogs, readNewLogTail } from "./logs.mjs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { checkIdle, withPnpm } from "./instance.mjs";
import { pathsFor, repo } from "./instance-config.mjs";

const app = resolve(repo, "apps/forge");

export async function background(item, action, options = {}) {
  const { port } = item;
  const { log, database } = pathsFor(item);
  const url = "http://127.0.0.1:" + port;
  const env = { ...process.env, PORT: String(port), FORGE_PORT_CONFLICT: "fail", FORGE_AUTO_KILL_PORT: "0" };
  if (database && !env.FORGE_SQLITE_PATH) env.FORGE_SQLITE_PATH = database;

  function read(file, ...args) {
    return execFileSync(file, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  }

  function pidsFor(...args) {
    try {
      const pids = new Set(read("lsof", "-nP", "-t", ...args).split(/\s+/));
      if ([...pids].some(pid => !/^[1-9]\d*$/.test(pid))) throw new Error("无法识别进程。");
      return [...pids].map(Number);
    } catch (error) {
      if (error.status === 1 && !error.stderr) return [];
      throw error;
    }
  }

  function listener() {
    const pids = pidsFor("-iTCP:" + port, "-sTCP:LISTEN");
    if (pids.length > 1) throw new Error("端口有多个监听进程，拒绝操作。");
    return pids[0];
  }

  async function inspect() {
    const pid = listener();
    if (!pid) return { status: "stopped" };
    const cwd = read("lsof", "-a", "-p", String(pid), "-d", "cwd", "-Fn").split("\n");
    const args = read("ps", "-ww", "-p", String(pid), "-o", "args=");
    const match = args.match(/^(?:.*\/)?node\s+dist\/index\.js(?: --forge-revision=([a-f0-9]+(?:-dirty)?))?(?: --forge-instance=([a-z0-9-]+))?$/);
    if (match?.[2] && match[2] !== item.id) return { pid, status: "occupied" };
    const watch = args.includes("tsx/dist/loader.mjs") && args.endsWith("--conditions development src/index.ts");
    if (!cwd.includes("n" + app) || (!match && !watch)) return { pid, status: "occupied" };
    let status = "unhealthy";
    try {
      const res = await fetch(url + "/api/health", {
        signal: AbortSignal.timeout(1500), redirect: "error", headers: { connection: "close" }
      });
      const data = await res.json();
      if (res.ok && data.ok && data.service === "forge") status = "healthy";
    } catch { /* A process may still be starting. */ }
    return { pid, status, watch, revision: watch ? "dev" : match[1] ?? "unknown" };
  }

  function printServer(info) {
    console.log(item.id, item.name, url, info.status, "PID", info.pid ?? "-", "版本", info.revision ?? "-");
  }

  async function requireIdle(pid) {
    const current = await inspect();
    if (current.watch || current.pid !== pid || current.status !== "healthy") {
      throw new Error("无法确认当前仓库的实例，拒绝操作。");
    }
    await checkIdle(port);
    if (listener() !== pid) throw new Error("端口监听进程已变化。");
  }

  function isAlive(pid) {
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      return error.code !== "ESRCH";
    }
  }

  async function stop(pid) {
    await requireIdle(pid);
    process.kill(pid, "SIGTERM");
    for (let i = 0; i < 50; i++) {
      await delay(100);
      if (!listener() && !isAlive(pid)) return console.log("实例已停止");
    }
    throw new Error("实例尚未停止，请稍后重试。");
  }

  async function serve(action) {
    if (process.env.FORGE_HOST && process.env.FORGE_HOST !== "127.0.0.1") {
      throw new Error("管理脚本仅支持 127.0.0.1，请使用 pnpm 管理其他绑定地址。");
    }
    const current = await inspect();
    if (current.watch) throw new Error("开发监听模式请在原终端按 Ctrl+C 退出。");
    if (current.status === "occupied" || current.status === "unhealthy") {
      printServer(current);
      throw new Error("端口被占用或实例不健康，拒绝操作。");
    }
    if (action === "stop") return current.pid ? stop(current.pid) : printServer(current);
    if ((action === "start" || action === "relaunch") && current.pid) return printServer(current);
    if (env.FORGE_SQLITE_PATH) mkdirSync(resolve(env.FORGE_SQLITE_PATH, ".."), { recursive: true });
    if (action === "dev") {
      if (current.pid) await stop(current.pid);
      return withPnpm(pnpm => pnpm(["--filter", "@forge/forge", "dev"], { env }));
    }
    if (current.pid) await requireIdle(current.pid);
    let revision = options.revision;
    if (action === "relaunch") {
      if (!existsSync(join(app, "dist/index.js"))) {
        throw new Error("缺少已构建产物 dist/index.js，无法免重建恢复实例。");
      }
      if (revision && !/^[a-f0-9]+(?:-dirty)?$/.test(revision)) revision = undefined;
    } else {
      revision = read("git", "rev-parse", "--short=10", "HEAD") +
        (read("git", "status", "--porcelain") ? "-dirty" : "");
      withPnpm(pnpm => pnpm(["--filter", "@forge/forge...", "build"]));
    }
    if (current.pid) await stop(current.pid);
    if (listener()) throw new Error("端口已被占用。");
    mkdirSync(resolve(log, ".."), { recursive: true, mode: 0o700 });
    const logOffset = existsSync(log) ? statSync(log).size : 0;
    const fd = openSync(log, "a", 0o600);
    const args = ["dist/index.js", ...(revision ? ["--forge-revision=" + revision] : []), "--forge-instance=" + item.id];
    const child = spawn(process.execPath, args, {
      cwd: app, env, detached: true, stdio: ["ignore", fd, fd]
    });
    closeSync(fd);
    child.unref();
    for (let i = 0; i < 60 && child.exitCode === null && !child.signalCode; i++) {
      await delay(250);
      const info = await inspect();
      if (info.pid === child.pid && info.status === "healthy") return printServer(info);
    }
    const tail = readNewLogTail(log, logOffset);
    const detail = child.exitCode !== null
      ? "进程启动后异常退出（exit " + child.exitCode + "）"
      : child.signalCode
        ? "进程启动后收到信号退出（" + child.signalCode + "）"
        : "启动未确认，请查看 ./forge.sh logs " + item.id + " 和 ./forge.sh status。";
    throw new Error(tail ? detail + "\n" + tail : detail);
  }

  if (action === "isStopped") return !listener();
  if (action === "inspect") return inspect();
  if (action === "status") {
    const info = await inspect();
    printServer(info);
    return ["healthy", "stopped"].includes(info.status);
  }
  if (action === "logs" || action === "export-logs") return instanceLogs(port, action);
  return serve(action);
}
