import { execFileSync, spawn } from "node:child_process";
import { closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { background } from "./background.mjs";
import { checkIdle, withPnpm } from "./instance.mjs";
import { assertWorkspaceReady, databaseHolders, prepareWorkspace } from "./share-workspace.mjs";
import { pathsFor, repo } from "./instance-config.mjs";
import { consolePath, instanceLogs, readNewLogTail } from "./logs.mjs";

function buildManagedPath() {
  const home = homedir();
  const entries = [
    dirname(process.execPath),
    ...(process.env.PATH ?? "").split(":"),
    join(home, ".local/bin"),
    join(home, ".local/npm-global/bin"),
    join(home, ".pnpm"),
    join(home, ".bun/bin"),
    join(home, ".opencode/bin"),
    join(home, ".gemini/antigravity-cli/bin"),
    ...(process.platform === "darwin" ? ["/opt/homebrew/bin"] : []),
    "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"
  ];
  const seen = new Set();
  const result = [];
  for (const entry of entries) {
    const trimmed = entry.trim();
    if (!trimmed || /[\r\n\0]/.test(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result.join(":");
}

const escapeSystemdSpecifier = value => value.replaceAll("%", "%%");
const escapeSystemdQuoted = value => value.replaceAll("\\", "\\\\").replaceAll("\"", "\\\"").replaceAll("%", "%%");
const escapeSystemdArg = value => /[\s"'\\]/.test(value) ? "\"" + escapeSystemdQuoted(value) + "\"" : escapeSystemdSpecifier(value);

function buildSystemdUnit({ description, current, log, env }) {
  const execStart = [process.execPath, join(current, "dist/index.js"), "--forge-daemon"].map(escapeSystemdArg).join(" ");
  const envLines = Object.entries(env).map(([key, value]) =>
    "Environment=\"" + escapeSystemdQuoted(key + "=" + value) + "\""
  );
  return [
    "[Unit]",
    "Description=" + escapeSystemdSpecifier(description),
    "After=network.target",
    "",
    "[Service]",
    "Type=simple",
    "WorkingDirectory=" + escapeSystemdSpecifier(current),
    "ExecStart=" + execStart,
    "Restart=always",
    "RestartSec=10",
    "StandardOutput=append:" + escapeSystemdSpecifier(log),
    "StandardError=append:" + escapeSystemdSpecifier(log),
    ...envLines,
    "",
    "[Install]",
    "WantedBy=default.target",
    ""
  ].join("\n");
}

function createDriver({ item, root, label, run }) {
  if (process.platform === "darwin") {
    const domain = "gui/" + process.getuid?.();
    const service = domain + "/" + label;
    const plist = join(homedir(), "Library/LaunchAgents", label + ".plist");
    const job = () => {
      try {
        const output = run("launchctl", ["print", service]);
        return { pid: output.match(/\bpid = (\d+)/)?.[1] ?? null };
      } catch (error) {
        if (error.status === 113) return null;
        throw error;
      }
    };
    const cleanup = () => rmSync(plist, { force: true });
    return {
      name: "launchd",
      job,
      cleanup,
      start({ current, log, env }) {
        mkdirSync(join(homedir(), "Library/LaunchAgents"), { recursive: true });
        const definition = {
          Label: label,
          ProgramArguments: [process.execPath, join(current, "dist/index.js"), "--forge-daemon"],
          WorkingDirectory: current,
          RunAtLoad: true, KeepAlive: true, ThrottleInterval: 10,
          StandardOutPath: log, StandardErrorPath: log,
          EnvironmentVariables: env
        };
        run("plutil", ["-convert", "xml1", "-o", plist + ".tmp", "-"], {
          input: JSON.stringify(definition), stdio: ["pipe", "pipe", "pipe"]
        });
        renameSync(plist + ".tmp", plist);
        run("launchctl", ["bootstrap", domain, plist]);
      },
      async stop() {
        run("launchctl", ["bootout", service]);
        for (let i = 0; i < 50 && job(); i++) await delay(100);
        if (job()) throw new Error("Still stopping. Retry later.");
        cleanup();
      }
    };
  }

  if (process.platform === "linux") {
    let systemdAvailable = false;
    try {
      run("systemctl", ["--user", "show", "--property=Version"]);
      systemdAvailable = true;
    } catch {
      systemdAvailable = false;
    }

    if (systemdAvailable) {
      const unitDir = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "systemd/user");
      const unit = label + ".service";
      const unitFile = join(unitDir, unit);
      const job = () => {
        const output = run("systemctl", ["--user", "show", unit, "--property=LoadState,ActiveState,SubState,MainPID,Result"]);
        const props = Object.fromEntries(
          output.split("\n").map(line => {
            const idx = line.indexOf("=");
            return idx === -1 ? [] : [line.slice(0, idx), line.slice(idx + 1)];
          }).filter(pair => pair.length === 2)
        );
        if (!props.LoadState || props.LoadState === "not-found") return null;
        const pid = props.MainPID && /^[1-9]\d*$/.test(props.MainPID) ? props.MainPID : null;
        if (props.ActiveState === "inactive" && props.SubState === "dead" && !pid) return null;
        return { pid, activeState: props.ActiveState, subState: props.SubState, result: props.Result };
      };
      const cleanup = (reload = false) => {
        const hadUnit = existsSync(unitFile);
        rmSync(unitFile, { force: true });
        if (reload || hadUnit) {
          try { run("systemctl", ["--user", "daemon-reload"]); } catch { /* ignore */ }
          try { run("systemctl", ["--user", "reset-failed", unit]); } catch { /* ignore */ }
        }
      };
      return {
        name: "systemd",
        job,
        cleanup,
        start({ current, log, env }) {
          mkdirSync(unitDir, { recursive: true });
          const content = buildSystemdUnit({
            description: "Forge Managed Service (" + item.id + ")",
            current, log, env
          });
          writeFileSync(unitFile + ".tmp", content, { mode: 0o600 });
          renameSync(unitFile + ".tmp", unitFile);
          run("systemctl", ["--user", "daemon-reload"]);
          run("systemctl", ["--user", "enable", unit]);
          run("systemctl", ["--user", "restart", unit]);
        },
        async stop() {
          try {
            run("systemctl", ["--user", "disable", "--now", unit]);
          } catch {
            try { run("systemctl", ["--user", "stop", unit]); } catch { /* already stopped */ }
          }
          for (let i = 0; i < 50 && job(); i++) await delay(100);
          if (job()) throw new Error("Still stopping. Retry later.");
          cleanup(true);
        }
      };
    }

    const pidFile = join(root, "daemon.pid");
    const job = () => {
      if (!existsSync(pidFile)) return null;
      const pid = readFileSync(pidFile, "utf8").trim();
      if (!/^[1-9]\d*$/.test(pid)) return null;
      try {
        process.kill(Number(pid), 0);
        const args = run("ps", ["-ww", "-p", pid, "-o", "args="]);
        if (!args.includes("--forge-daemon")) return null;
        return { pid };
      } catch {
        return null;
      }
    };
    const cleanup = () => rmSync(pidFile, { force: true });
    return {
      name: "detached",
      job,
      cleanup,
      start({ current, log, env }) {
        mkdirSync(root, { recursive: true, mode: 0o700 });
        const fd = openSync(log, "a", 0o600);
        let child;
        try {
          child = spawn(process.execPath, [join(current, "dist/index.js"), "--forge-daemon"], {
            cwd: current, env: { ...process.env, ...env }, detached: true, stdio: ["ignore", fd, fd]
          });
        } finally {
          closeSync(fd);
        }
        child.unref();
        writeFileSync(pidFile + ".tmp", String(child.pid) + "\n", { mode: 0o600 });
        renameSync(pidFile + ".tmp", pidFile);
      },
      async stop(info) {
        if (info?.pid) {
          try {
            process.kill(Number(info.pid), "SIGTERM");
          } catch (error) {
            if (error.code !== "ESRCH") throw error;
          }
          for (let i = 0; i < 50 && job(); i++) await delay(100);
          if (job()) throw new Error("Still stopping. Retry later.");
        }
        cleanup();
      }
    };
  }

  return null;
}

export function managed(item, action, { peers = [] } = {}) {
  const { root, label, database } = pathsFor(item);
  const legacy = item.id === "dev";
  const state = join(root, "install.json");
  const config = join(root, "config.json");
  const workspace = join(homedir(), ".forge/workspace.sqlite");
  const original = join(repo, "apps/forge/.forge/forge.sqlite");
  const sharedDatabase = legacy ? join(root, "data/workspace.sqlite") :
    database ?? (existsSync(workspace) ? realpathSync(workspace) : original);
  const run = (command, args, options = {}) => execFileSync(command, args, {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options
  })?.trim();
  const driver = createDriver({ item, root, label, run });

  function portListeners(port) {
    try {
      const output = run("lsof", ["-nP", "-t", "-iTCP:" + port, "-sTCP:LISTEN"]);
      if (!output) return [];
      const pids = new Set(output.split(/\s+/));
      if ([...pids].some(pid => !/^[1-9]\d*$/.test(pid))) return [];
      return [...pids].map(Number);
    } catch {
      return [];
    }
  }

  async function findAdoptionPeers() {
    const holders = databaseHolders(original);
    if (!holders.length) return [];
    const candidates = peers.filter(peer => peer.runtime === "background" && peer.workspace === "default");
    const inspected = await Promise.all(candidates.map(async peer => ({
      peer, info: await background(peer, "inspect").catch(() => null)
    })));
    const matched = [];
    for (const pid of holders) {
      const found = inspected.find(entry => entry.info?.pid === pid);
      if (!found) continue;
      if (found.info.watch) {
        throw new Error("正式服务 " + found.peer.id + " 正在前台监听模式运行，请先在原终端按 Ctrl+C 停止后再启动开发服务。");
      }
      if (found.info.status !== "healthy") {
        throw new Error("实例 " + found.peer.id + " 状态异常（" + found.info.status + "），请先停止该实例后再启动开发服务。");
      }
      await checkIdle(found.peer.port);
      matched.push({ peer: found.peer, pid, revision: found.info.revision });
    }
    return matched;
  }

  function pruneOldReleases(keepPaths) {
    const releasesDir = join(root, "releases");
    if (!existsSync(releasesDir)) return;
    const keep = new Set(keepPaths.filter(Boolean).map(entry => basename(entry)));
    try {
      for (const name of readdirSync(releasesDir)) {
        if (!keep.has(name)) rmSync(join(releasesDir, name), { recursive: true, force: true });
      }
    } catch {
      /* Best-effort cleanup of unreferenced releases. */
    }
  }

  async function healthIssue(port) {
    const pid = driver.job()?.pid;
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
    const info = driver.job();
    if (info) {
      if (!failedStart && info.pid) {
        const issue = await healthIssue(port);
        if (issue) throw new Error("停止服务前" + issue);
        await checkIdle(port);
      }
      await driver.stop(info);
    } else {
      driver.cleanup();
    }
  }

  async function start({ current, port, shared }) {
    const log = consolePath(port);
    mkdirSync(resolve(log, ".."), { recursive: true, mode: 0o700 });
    writeFileSync(log, "", { flag: "a", mode: 0o600 });
    const logOffset = statSync(log).size;
    const env = {
      PATH: buildManagedPath(),
      PORT: String(port), FORGE_HOST: "127.0.0.1",
      FORGE_PORT_CONFLICT: "fail", FORGE_AUTO_KILL_PORT: "0",
      ...(shared ? { FORGE_SQLITE_PATH: sharedDatabase }
        : { FORGE_CONFIG_PATH: config, FORGE_SQLITE_PATH: join(root, "data/forge.sqlite") }),
      FORGE_WEB_ASSETS_ROOT: join(current, "dist/web")
    };
    driver.start({ current, log, env });
    try {
      let issue;
      for (let i = 0; i < 60; i++) {
        await delay(250);
        const info = driver.job();
        if (info && (info.activeState === "failed" || info.subState === "auto-restart")) {
          issue = "托管进程启动后异常退出（" + (info.result && info.result !== "success" ? info.result : info.subState) + "）";
          break;
        }
        issue = await healthIssue(port);
        if (!issue) return;
      }
      const tail = readNewLogTail(log, logOffset);
      throw new Error("启动超时，" + issue + (tail ? "\n" + tail : ""));
    } catch (error) {
      await stop(port, true);
      throw error;
    }
  }

  async function main() {
    if (!driver) {
      if (action === "isStopped") return true;
      if (action === "inspect") return { status: "unsupported" };
      if (action === "status") {
        console.log(item.id, item.name, item.port, "当前平台暂不支持托管服务");
        return;
      }
      throw new Error("Managed service requires macOS launchd or Linux.");
    }
    const saved = existsSync(state) ? JSON.parse(readFileSync(state, "utf8")) : {};
    const port = saved.port ?? item.port;
    if (item.explicitPort && item.port !== port && ["stop", "restart", "status", "logs", "export-logs"].includes(action)) {
      throw new Error("托管实例实际端口 " + port);
    }
    const url = "http://localhost:" + port;
    if (action === "isStopped") return !driver.job();
    if (action === "logs" || action === "export-logs") return instanceLogs(port, action);
    if (action === "status" || action === "inspect") {
      const info = driver.job();
      const status = !info ? "stopped" : await healthIssue(port) ? "unhealthy" : "healthy";
      const pid = info?.pid ?? "-";
      const revision = saved.current?.split("/").pop() ?? "-";
      const workspace = saved.workspace ?? (saved.current && !saved.shared ? "独立工作区" : item.workspace);
      if (action === "inspect") return { status, pid, revision, workspace, port: info ? port : item.port, driver: driver.name };
      console.log(item.id, item.name, url, status, "PID", pid, "版本", revision, workspace, port === item.port ? "" : "配置端口 " + item.port);
      return status !== "unhealthy";
    }
    if (action === "stop") return stop(port);
    if (!["start", "restart", "upgrade", "rollback", "share"].includes(action)) throw new Error("Unknown command");
    if (action === "share" && saved.shared && saved.independent) return console.log("Already sharing this workspace.");
    if (action === "share" && !legacy) throw new Error("只有 dev 支持旧库迁移");
    const adopting = legacy && !saved.shared && (action === "share" || !saved.current);
    const shared = Boolean(!legacy || saved.shared || adopting);
    const workspaceEntry = lstatSync(workspace, { throwIfNoEntry: false });
    if (legacy && shared && workspaceEntry) {
      if (!existsSync(workspace)) {
        throw new Error("共享工作区链接已损坏（" + workspace + "），请先修复或删除失效链接后重试。");
      }
      if (!existsSync(sharedDatabase) || realpathSync(workspace) !== realpathSync(sharedDatabase)) {
        throw new Error("A different user workspace is configured. Refusing to replace it.");
      }
    }
    const target = item.legacyCommand && !item.explicitPort ? port : item.port;
    if (driver.job() && (port !== target || (saved.workspace ?? "default") !== item.workspace)) {
      throw new Error("配置已变化，请先停止 " + item.id + " 再启动");
    }
    if (action === "start" && driver.job()) {
      if (port !== target || await healthIssue(port)) throw new Error("Check service status and stop before restarting.");
      return console.log("Already running", url);
    }
    if (!driver.job()) {
      const listeners = portListeners(target);
      if (listeners.length) {
        throw new Error("端口 " + target + " 已被其他进程占用（PID " + listeners.join(", ") + "），请先释放端口或修改实例端口。");
      }
    }
    if (adopting) {
      const handoffPeers = await findAdoptionPeers();
      assertWorkspaceReady(original, join(root, "data/forge.sqlite"), sharedDatabase, {
        allowedPids: handoffPeers.map(entry => entry.pid)
      });
    }
    for (const dir of ["data", "releases", "skills"]) mkdirSync(join(root, dir), { recursive: true, mode: 0o700 });
    if (shared) mkdirSync(resolve(sharedDatabase, ".."), { recursive: true });
    if (!existsSync(config)) writeFileSync(config, JSON.stringify({ skillsRoot: join(root, "skills") }));
    let current = saved.current;
    let builtRelease;
    if (action === "rollback") {
      if (!saved.previous) throw new Error("No previous release.");
      current = saved.previous;
    } else {
      const forceBuild = !current || adopting || action === "upgrade" || action === "share";
      const followHead = action === "restart" && item.restartPolicy !== "installed";
      if (forceBuild || followHead) {
        const revision = run("git", ["rev-parse", "--verify", "HEAD"], { cwd: repo });
        if (forceBuild || !matchesHead(current, revision)) {
          if (followHead && driver.job()) {
            const issue = await healthIssue(port);
            if (issue) throw new Error("构建前" + issue);
            await checkIdle(port);
          }
          current = build(revision, action === "share");
          builtRelease = current;
        }
      }
      if (action === "restart" && current === saved.current) console.log("复用已安装版本", basename(current));
    }
    const stoppedPeers = [];
    let next;
    try {
      if (shared && !existsSync(join(current, "dist/server/instances.js"))) {
        throw new Error("Release lacks multi-instance support. Run ./forge.sh bootstrap share to migrate.");
      }
      const previous = !saved.independent ? undefined : current === saved.current ? saved.previous : saved.current;
      next = { current, workspace: item.workspace, port: target, previous, shared, independent: true };
      const running = Boolean(driver.job());
      if (running && action === "start") throw new Error("Service already started.");
      if (running) await stop(port);
      try {
        if (adopting) {
          const activePeers = await findAdoptionPeers();
          for (const entry of activePeers) {
            console.log("正在暂停空闲实例", entry.peer.id, "以完成共享工作区切换…");
            await background(entry.peer, "stop");
            stoppedPeers.push(entry);
          }
          prepareWorkspace(original, join(root, "data/forge.sqlite"), sharedDatabase);
        }
        await start(next);
        if (legacy && shared && !lstatSync(workspace, { throwIfNoEntry: false })) {
          symlinkSync(sharedDatabase, workspace);
        }
      } catch (error) {
        if (running && saved.current) await start(saved);
        throw error;
      }
      writeFileSync(state + ".tmp", JSON.stringify(next));
      renameSync(state + ".tmp", state);
      pruneOldReleases([next.current, next.previous]);
    } catch (error) {
      if (builtRelease && builtRelease !== saved.current) {
        rmSync(builtRelease, { recursive: true, force: true });
      }
      for (const entry of stoppedPeers) {
        try {
          console.log("正在恢复实例", entry.peer.id, "…");
          await background(entry.peer, "relaunch", { revision: entry.revision });
        } catch (restoreError) {
          console.error("恢复实例 " + entry.peer.id + " 失败：", restoreError.message);
        }
      }
      throw error;
    }
    for (const entry of stoppedPeers) {
      console.log("正在重新拉起实例", entry.peer.id, "（切换至共享工作区）…");
      await background(entry.peer, "relaunch", { revision: entry.revision });
    }
    console.log("Forge " + item.id + " ready at http://localhost:" + target);
  }
  return main();
}
