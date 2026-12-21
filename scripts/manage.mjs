import { execFileSync, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { setTimeout as delay } from "node:timers/promises";
import { checkIdle, withPnpm } from "./instance.mjs";

const app = resolve("apps/forge");
const args = process.argv.slice(2);
const portFlag = args.indexOf("--port");
const selectedPort = portFlag < 0 ? process.env.PORT : args.splice(portFlag, 2)[1] ?? "";
const port = Number(selectedPort ?? 8666);
const url = "http://127.0.0.1:" + port;
const log = resolve(app, ".forge/server.log");
const env = { ...process.env, PORT: String(port), FORGE_PORT_CONFLICT: "fail", FORGE_AUTO_KILL_PORT: "0" };
const usage = [
  "./forge.sh [status|doctor|start|stop|restart|dev|logs] [--port N] [--daemon]",
  "./forge.sh bootstrap start|stop|status|logs|upgrade|rollback|share"
].join("\n");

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
  const match = args.match(/^(?:.*\/)?node\s+dist\/index\.js(?: --forge-revision=([a-f0-9]+(?:-dirty)?))?$/);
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
  console.log("正式实例", url, info.status, "PID", info.pid ?? "-", "版本", info.revision ?? "-");
}

function bootstrap(action) {
  execFileSync(process.execPath, ["scripts/bootstrap.mjs", action], { stdio: "inherit" });
}

async function status() {
  const info = await inspect();
  printServer(info);
  if (process.platform === "darwin") bootstrap("status");
  else console.log("自举实例仅支持 macOS");
  return ["healthy", "stopped"].includes(info.status);
}

async function requireIdle(pid) {
  const current = await inspect();
  if (current.watch || current.pid !== pid || current.status !== "healthy") {
    throw new Error("无法确认当前仓库的正式实例，拒绝操作。");
  }
  await checkIdle(port);
  if (listener() !== pid) throw new Error("端口监听进程已变化。");
}

async function stop(pid) {
  await requireIdle(pid);
  process.kill(pid, "SIGTERM");
  for (let i = 0; i < 50; i++) {
    await delay(100);
    if (!listener()) return console.log("正式实例已停止");
  }
  throw new Error("正式实例尚未停止，请稍后重试。");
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
  if (action === "start" && current.pid) return printServer(current);
  if (action === "dev") {
    if (current.pid) await stop(current.pid);
    return withPnpm(pnpm => pnpm(["--filter", "@forge/forge", "dev"], { env }));
  }
  if (current.pid) await requireIdle(current.pid);
  const revision = read("git", "rev-parse", "--short=10", "HEAD") +
    (read("git", "status", "--porcelain") ? "-dirty" : "");
  withPnpm(pnpm => pnpm(["--filter", "@forge/forge...", "build"]));
  if (current.pid) await stop(current.pid);
  if (listener()) throw new Error("端口已被占用。");
  mkdirSync(resolve(app, ".forge"), { recursive: true });
  const fd = openSync(log, "a", 0o600);
  const child = spawn(process.execPath, ["dist/index.js", "--forge-revision=" + revision], {
    cwd: app, env, detached: true, stdio: ["ignore", fd, fd]
  });
  closeSync(fd);
  child.unref();
  for (let i = 0; i < 60 && child.exitCode === null && !child.signalCode; i++) {
    await delay(250);
    const info = await inspect();
    if (info.pid === child.pid && info.status === "healthy") return printServer(info);
  }
  throw new Error("启动未确认，请查看 ./forge.sh logs 和 ./forge.sh status。");
}

async function doctor() {
  let ok = true;
  for (const [name, check] of [
    ["Node.js", () => Number(process.versions.node.split(".")[0]) >= 22 && process.version],
    ["pnpm", () => withPnpm(pnpm => {
      const version = pnpm(["--version"], { encoding: "utf8", stdio: "pipe" }).trim();
      return Number(version.split(".")[0]) >= 9 && version;
    })],
    ["Git", () => read("git", "--version")],
    ["lsof", () => read("which", "lsof")],
    ["项目依赖", () => existsSync("node_modules/.bin/tsc") && existsSync("apps/forge/node_modules/hono")],
    ...(process.platform === "darwin" ? [["launchctl", () => read("which", "launchctl")]] : [])
  ]) {
    let result;
    try { result = check(); } catch { result = false; }
    console.log(name, result === true ? "OK" : result || "检查失败");
    if (!result) ok = false;
  }
  return await status() && ok;
}

async function run(args) {
  const [command, sub] = args;
  if (command === "bootstrap" && args.length === 2 &&
      ["start", "stop", "status", "logs", "upgrade", "rollback", "share"].includes(sub)) return bootstrap(sub);
  if (args.length !== 1) throw new Error(usage);
  if (["start", "stop", "restart", "dev"].includes(command)) return serve(command);
  if (command === "status") return status();
  if (command === "doctor") return doctor();
  if (command === "logs") {
    if (!existsSync(log)) return console.log("暂无正式实例日志");
    return execFileSync("tail", ["-n", "100", log], { stdio: "inherit" });
  }
  if (["help", "-h", "--help"].includes(command)) return console.log(usage);
  throw new Error(usage);
}

async function main() {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT 无效");
  if (args.includes("--daemon")) {
    args.splice(args.indexOf("--daemon"), 1);
    if (args.length !== 1 || !["start", "stop", "restart", "status", "logs"].includes(args[0])) throw new Error(usage);
    if (selectedPort !== undefined) process.env.FORGE_BOOTSTRAP_PORT = String(port);
    return bootstrap(args[0]);
  }
  if (args.length) return run(args);
  if (!process.stdin.isTTY) return console.log(usage);
  const choices = ["", "start", "stop", "restart", "dev", "bootstrap start", "bootstrap stop",
    "bootstrap upgrade", "bootstrap rollback", "bootstrap logs"];
  for (;;) {
    console.log("\nForge 管理");
    try { await status(); } catch (error) { console.error(error.message); }
    console.log("\n正式实例   1 启动   2 停止   3 重启   4 开发模式   l 日志");
    console.log("自举实例   5 启动   6 停止   7 升级   8 回退       9 日志");
    console.log("系统       d 环境诊断   q 退出");
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const key = (await rl.question("请选择 > ")).trim();
    rl.close();
    if (key === "q") return;
    const choice = key === "d" ? "doctor" : key === "l" ? "logs" : /^\d$/.test(key) && choices[key];
    if (choice) {
      try { await run(choice.split(" ")); } catch (error) { console.error(error.message); }
    }
  }
}

main().then(result => {
  if (result === false) process.exitCode = 1;
}).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
