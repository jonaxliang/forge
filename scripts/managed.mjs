import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { checkIdle, withPnpm } from "./instance.mjs";
import { prepareWorkspace } from "./share-workspace.mjs";
import { pathsFor, repo } from "./instance-config.mjs";
import { consolePath, instanceLogs } from "./logs.mjs";

export function managed(item, action) {
  const { root, label, database } = pathsFor(item);
  const legacy = item.id === "dev";
  const domain = "gui/" + process.getuid?.();
  const service = domain + "/" + label;
  const plist = join(homedir(), "Library/LaunchAgents", label + ".plist");
  const state = join(root, "install.json");
  const config = join(root, "config.json");
  const workspace = join(homedir(), ".forge/workspace.sqlite");
  const original = join(repo, "apps/forge/.forge/forge.sqlite");
  const sharedDatabase = legacy ? join(root, "data/workspace.sqlite") :
    database ?? (existsSync(workspace) ? realpathSync(workspace) : original);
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

  async function healthIssue(port) {
    const pid = job()?.match(/\bpid = (\d+)/)?.[1];
    if (!pid) return "未找到托管进程";
    try {
      run("lsof", ["-nP", "-a", "-p", pid, "-iTCP:" + port, "-sTCP:LISTEN"]);
    } catch {
      return "无法确认 PID " + pid + " 正在监听端口 " + port;
    }
    try {
      // A synchronous build can outlast the server's keep-alive timeout between probes.
      const response = await fetch("http://127.0.0.1:" + port + "/api/health", {
        signal: AbortSignal.timeout(1000), redirect: "error", headers: { connection: "close" }
      });
      if (!response.ok) return "健康检查返回 HTTP " + response.status;
      const data = await response.json();
      if (data.service !== "forge" || data.ok !== true) return "健康检查未确认 Forge 服务正常";
    } catch (error) {
      return "健康检查失败（" + (error.cause?.code ?? error.name) + "）";
    }
  }

  function matchesHead(current, revision) {
    const marker = join(current, ".forge-revision");
    if (existsSync(marker)) return readFileSync(marker, "utf8").trim() === revision;
    // Older releases only recorded the commit prefix and a six-character suffix.
    return basename(current).match(/^([a-f0-9]{10})-[A-Za-z0-9]{6}$/)?.[1] === revision.slice(0, 10);
  }

  function build(revision, local = false) {
    console.log("正在构建", item.id, revision.slice(0, 10));
    const temp = mkdtempSync(join(root, "build-"));
    const release = mkdtempSync(join(root, "releases", revision.slice(0, 10) + (local ? "-local-" : "-")));
    try {
      const archive = join(temp, "source.tar");
      run("git", ["archive", "-o", archive, revision], { cwd: repo });
      run("tar", ["-xf", archive], { cwd: temp });
      if (local) {
        const sources = ["apps/forge/src", "apps/forge/web/src", "apps/forge/scripts/dsh", "packages"];
        const files = run("git", ["ls-files", "-co", "--exclude-standard", "-z", "--", ...sources], { cwd: repo });
        for (const file of files.split("\0")) {
          if (file.includes("/.forge/") || !(/\.(?:ts|tsx|css|json|svg)$/.test(file) ||
            /^apps\/forge\/scripts\/dsh\/[^/]+\.(?:yml|mjs)$/.test(file))) continue;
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
      writeFileSync(join(release, ".forge-revision"), local ? "local" : revision);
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
        const issue = await healthIssue(port);
        if (issue) throw new Error("停止服务前" + issue);
        await checkIdle(port);
      }
      run("launchctl", ["bootout", service]);
      for (let i = 0; i < 50 && job(); i++) await delay(100);
      if (job()) throw new Error("Still stopping. Retry later.");
    }
    rmSync(plist, { force: true });
  }

  async function start({ current, port, shared }) {
    const log = consolePath(port);
    mkdirSync(resolve(log, ".."), { recursive: true, mode: 0o700 });
    writeFileSync(log, "", { flag: "a", mode: 0o600 });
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
      let issue;
      for (let i = 0; i < 60; i++) {
        await delay(250);
        issue = await healthIssue(port);
        if (!issue) return;
      }
      throw new Error("启动超时，" + issue);
    } catch (error) {
      await stop(port, true);
      throw error;
    }
  }

  async function main() {
    if (action === "isStopped" && process.platform !== "darwin") return true;
    if (action === "inspect" && process.platform !== "darwin") return { status: "unsupported" };
    if (action === "status" && process.platform !== "darwin") {
      console.log(item.id, item.name, item.port, "仅支持 macOS launchd");
      return;
    }
    if (process.platform !== "darwin") throw new Error("Managed service requires macOS launchd.");
    const saved = existsSync(state) ? JSON.parse(readFileSync(state, "utf8")) : {};
    const port = saved.port ?? item.port;
    if (item.explicitPort && item.port !== port && ["stop", "restart", "status", "logs", "export-logs"].includes(action)) {
      throw new Error("托管实例实际端口 " + port);
    }
    const url = "http://localhost:" + port;
    if (action === "isStopped") return !job();
    if (action === "logs" || action === "export-logs") return instanceLogs(port, action);
    if (action === "status" || action === "inspect") {
      const info = job();
      const status = !info ? "stopped" : await healthIssue(port) ? "unhealthy" : "healthy";
      const pid = info?.match(/\bpid = (\d+)/)?.[1] ?? "-";
      const revision = saved.current?.split("/").pop() ?? "-";
      const workspace = saved.workspace ?? (saved.current && !saved.shared ? "独立工作区" : item.workspace);
      if (action === "inspect") return { status, pid, revision, workspace, port: info ? port : item.port };
      console.log(item.id, item.name, url, status, "PID", pid, "版本", revision, workspace, port === item.port ? "" : "配置端口 " + item.port);
      return status !== "unhealthy";
    }
    if (action === "stop") return stop(port);
    if (!["start", "restart", "upgrade", "rollback", "share"].includes(action)) throw new Error("Unknown command");
    if (action === "share" && saved.shared && saved.independent) return console.log("Already sharing this workspace.");
    if (action === "share" && !legacy) throw new Error("只有 dev 支持旧库迁移");
    const adopting = legacy && !saved.shared && (action === "share" || !saved.current);
    const shared = Boolean(!legacy || saved.shared || adopting);
    if (legacy && shared && existsSync(workspace) && (!existsSync(sharedDatabase) ||
        realpathSync(workspace) !== realpathSync(sharedDatabase))) {
      throw new Error("A different user workspace is configured. Refusing to replace it.");
    }
    const target = item.legacyCommand && !item.explicitPort ? port : item.port;
    if (job() && (port !== target || (saved.workspace ?? "default") !== item.workspace)) {
      throw new Error("配置已变化，请先停止 " + item.id + " 再启动");
    }
    if (action === "start" && job()) {
      if (port !== target || await healthIssue(port)) throw new Error("Check service status and stop before restarting.");
      return console.log("Already running", url);
    }
    for (const dir of ["data", "releases", "skills"]) mkdirSync(join(root, dir), { recursive: true, mode: 0o700 });
    mkdirSync(join(homedir(), "Library/LaunchAgents"), { recursive: true });
    if (shared) mkdirSync(resolve(sharedDatabase, ".."), { recursive: true });
    if (!existsSync(config)) writeFileSync(config, JSON.stringify({ skillsRoot: join(root, "skills") }));
    let current = saved.current;
    if (action === "rollback") {
      if (!saved.previous) throw new Error("No previous release.");
      current = saved.previous;
    } else {
      const forceBuild = !current || adopting || action === "upgrade" || action === "share";
      const followHead = action === "restart" && item.restartPolicy !== "installed";
      if (forceBuild || followHead) {
        const revision = run("git", ["rev-parse", "--verify", "HEAD"], { cwd: repo });
        if (forceBuild || !matchesHead(current, revision)) {
          if (followHead && job()) {
            const issue = await healthIssue(port);
            if (issue) throw new Error("构建前" + issue);
            await checkIdle(port);
          }
          current = build(revision, action === "share");
        }
      }
      if (action === "restart" && current === saved.current) console.log("复用已安装版本", basename(current));
    }
    if (shared && !existsSync(join(current, "dist/server/instances.js"))) {
      throw new Error("Release lacks multi-instance support. Run ./forge.sh bootstrap share to migrate.");
    }
    const previous = !saved.independent ? undefined : current === saved.current ? saved.previous : saved.current;
    const next = { current, workspace: item.workspace, port: target, previous, shared, independent: true };
    const running = Boolean(job());
    if (running && action === "start") throw new Error("Service already started.");
    if (running) await stop(port);
    try {
      if (adopting) {
        prepareWorkspace(original, join(root, "data/forge.sqlite"), sharedDatabase);
      }
      await start(next);
      if (legacy && shared && !existsSync(workspace)) symlinkSync(sharedDatabase, workspace);
    } catch (error) {
      if (running && saved.current) await start(saved);
      throw error;
    }
    writeFileSync(state + ".tmp", JSON.stringify(next));
    renameSync(state + ".tmp", state);
    console.log("Forge " + item.id + " ready at http://localhost:" + target);
  }
  return main();
}
