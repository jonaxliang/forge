import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { checkIdle, withPnpm } from "./instance.mjs";
import { prepareWorkspace } from "./share-workspace.mjs";

const action = process.argv[2];
const root = join(homedir(), ".forge/bootstrap");
const label = "local.forge.bootstrap";
const domain = "gui/" + process.getuid?.();
const service = domain + "/" + label;
const plist = join(homedir(), "Library/LaunchAgents", label + ".plist");
const state = join(root, "install.json");
const log = join(root, "logs/server.log");
const config = join(root, "config.json");
const repo = resolve(import.meta.dirname, "..");
const sharedDatabase = join(root, "data/workspace.sqlite");
const workspace = join(homedir(), ".forge/workspace.sqlite");
const run = (command, args, options = {}) => execFileSync(command, args, {
  encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options
})?.trim();

function job() {
  try {
    return run("launchctl", ["print", service]);
  } catch (error) {
    if (error.status === 113) return null;
    throw error;
  }
}

async function healthy(port) {
  const pid = job()?.match(/\bpid = (\d+)/)?.[1];
  if (!pid) return false;
  try {
    run("lsof", ["-nP", "-a", "-p", pid, "-iTCP:" + port, "-sTCP:LISTEN"]);
    const response = await fetch("http://127.0.0.1:" + port + "/api/health", {
      signal: AbortSignal.timeout(1000)
    });
    const data = await response.json();
    return data.service === "forge" && data.ok;
  } catch {
    return false;
  }
}

function build(local = false) {
  const revision = run("git", ["rev-parse", "HEAD"], { cwd: repo });
  const temp = mkdtempSync(join(root, "build-"));
  const release = mkdtempSync(join(root, "releases", revision.slice(0, 10) + (local ? "-local-" : "-")));
  try {
    const archive = join(temp, "source.tar");
    run("git", ["archive", "-o", archive, revision], { cwd: repo });
    run("tar", ["-xf", archive], { cwd: temp });
    if (local) {
      const sources = ["apps/forge/src", "apps/forge/web/src", "packages"];
      const files = run("git", ["ls-files", "-co", "--exclude-standard", "-z", "--", ...sources], { cwd: repo });
      for (const file of files.split("\0")) {
        if (!/\.(?:ts|tsx|css|json|svg)$/.test(file) || file.includes("/.forge/")) continue;
        const dest = join(temp, file);
        if (!existsSync(join(repo, file))) rmSync(dest, { force: true });
        else {
          mkdirSync(resolve(dest, ".."), { recursive: true });
          copyFileSync(join(repo, file), dest);
        }
      }
    }
    withPnpm(pnpm => {
      pnpm(["install", "--frozen-lockfile"], { cwd: temp });
      pnpm(["--filter", "@forge/forge...", "build"], { cwd: temp });
      pnpm(["--filter", "@forge/forge", "deploy", "--prod", "deployment"], { cwd: temp });
    });
    renameSync(join(temp, "deployment"), release);
    for (const file of ["dist/index.js", "dist/web/index.html"]) {
      if (!existsSync(join(release, file))) throw new Error("Missing " + file);
    }
    return release;
  } catch (error) {
    rmSync(release, { recursive: true, force: true });
    throw error;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

async function stop(port, failedStart = false) {
  const info = job();
  if (info) {
    if (!failedStart && /\bpid = \d+/.test(info)) {
      if (!await healthy(port)) throw new Error("Cannot verify bootstrap health.");
      await checkIdle(port);
    }
    run("launchctl", ["bootout", service]);
    for (let i = 0; i < 50 && job(); i++) await delay(100);
    if (job()) throw new Error("Still stopping. Retry later.");
  }
  rmSync(plist, { force: true });
}

async function start({ current, port, shared }) {
  const definition = {
    Label: label,
    ProgramArguments: [process.execPath, join(current, "dist/index.js"), "--forge-daemon"],
    WorkingDirectory: current,
    RunAtLoad: true, KeepAlive: true, ThrottleInterval: 10,
    StandardOutPath: log, StandardErrorPath: log,
    EnvironmentVariables: {
      PATH: [join(homedir(), ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":"),
      PORT: String(port), FORGE_HOST: "127.0.0.1",
      FORGE_PORT_CONFLICT: "fail", FORGE_AUTO_KILL_PORT: "0",
      ...(shared ? { FORGE_SQLITE_PATH: sharedDatabase }
        : { FORGE_CONFIG_PATH: config, FORGE_SQLITE_PATH: join(root, "data/forge.sqlite") }),
      FORGE_WEB_ASSETS_ROOT: join(current, "dist/web")
    }
  };
  run("plutil", ["-convert", "xml1", "-o", plist + ".tmp", "-"], {
    input: JSON.stringify(definition), stdio: ["pipe", "pipe", "pipe"]
  });
  renameSync(plist + ".tmp", plist);
  run("launchctl", ["bootstrap", domain, plist]);
  try {
    for (let i = 0; i < 60; i++) {
      await delay(250);
      if (await healthy(port)) return;
    }
    throw new Error("Bootstrap did not become healthy. Check " + log);
  } catch (error) {
    await stop(port, true);
    throw error;
  }
}

async function main() {
  if (process.platform !== "darwin") throw new Error("Forge bootstrap requires macOS launchd.");
  const saved = existsSync(state) ? JSON.parse(readFileSync(state, "utf8")) : {};
  const port = saved.port ?? 18666;
  if (["stop", "restart", "status", "logs"].includes(action) && process.env.FORGE_BOOTSTRAP_PORT &&
      Number(process.env.FORGE_BOOTSTRAP_PORT) !== port) throw new Error("Managed instance is on port " + port);
  const url = "http://localhost:" + port;
  if (action === "logs") {
    if (!existsSync(log)) return console.log("No bootstrap logs yet.");
    return run("tail", ["-n", "100", log], { stdio: "inherit" });
  }
  if (action === "status") {
    const info = job();
    const status = !info ? "stopped" : await healthy(port) ? "healthy" : "unhealthy";
    const pid = info?.match(/\bpid = (\d+)/)?.[1] ?? "-";
    console.log("自举实例", url, status, "PID", pid, "版本", saved.current?.split("/").pop() ?? "-", saved.shared ? "共享工作区" : "独立工作区");
    if (status === "unhealthy") process.exitCode = 1;
    return;
  }
  if (action === "stop") return stop(port);
  if (!["start", "restart", "upgrade", "rollback", "share"].includes(action)) throw new Error("Unknown command");
  if (action === "share" && saved.shared && saved.independent) return console.log("Already sharing this workspace.");
  const adopting = !saved.shared && (action === "share" || !saved.current);
  const shared = Boolean(saved.shared || adopting);
  if (shared && existsSync(workspace) && (!existsSync(sharedDatabase) ||
      realpathSync(workspace) !== realpathSync(sharedDatabase))) {
    throw new Error("A different user workspace is configured. Refusing to replace it.");
  }
  const target = Number(process.env.FORGE_BOOTSTRAP_PORT ?? port);
  if (!Number.isInteger(target) || target < 1024 || target > 65535 || target === 8666) {
    throw new Error("Invalid bootstrap port. Use 1024–65535 excluding 8666.");
  }
  if (action === "start" && job()) {
    if (port !== target || !await healthy(port)) throw new Error("Check bootstrap:status and stop before restarting.");
    return console.log("Already running", url);
  }
  for (const dir of ["data", "logs", "releases", "skills"]) mkdirSync(join(root, dir), { recursive: true });
  mkdirSync(join(homedir(), "Library/LaunchAgents"), { recursive: true });
  if (!existsSync(config)) writeFileSync(config, JSON.stringify({ skillsRoot: join(root, "skills") }));
  let current = saved.current;
  if (action === "rollback") {
    if (!saved.previous) throw new Error("No previous release.");
    current = saved.previous;
  } else if (adopting || action === "upgrade" || action === "share") current = build(action === "share");
  if (shared && !existsSync(join(current, "dist/server/instances.js"))) {
    throw new Error("Release lacks multi-instance support. Run ./forge.sh bootstrap share to migrate.");
  }
  const previous = !saved.independent ? undefined : current === saved.current ? saved.previous : saved.current;
  const next = { current, port: target, previous, shared, independent: true };
  const running = Boolean(job());
  if (running && action === "start") throw new Error("Bootstrap already started.");
  if (running) await stop(port);
  try {
    if (adopting) {
      prepareWorkspace(join(repo, "apps/forge/.forge/forge.sqlite"), join(root, "data/forge.sqlite"), sharedDatabase);
    }
    await start(next);
    if (shared && !existsSync(workspace)) symlinkSync(sharedDatabase, workspace);
  } catch (error) {
    if (running && saved.current) await start(saved);
    throw error;
  }
  writeFileSync(state + ".tmp", JSON.stringify(next));
  renameSync(state + ".tmp", state);
  console.log("Forge bootstrap ready at http://localhost:" + target);
}

process.umask(0o077);
main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
