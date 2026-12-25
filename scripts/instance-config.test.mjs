import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { promisify, stripVTControlCharacters } from "node:util";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { getInstance, loadConfig, pathsFor, repo, validate } from "./instance-config.mjs";
import { renderActions, renderInstances } from "./instance-menu.mjs";

const defaults = loadConfig(join(repo, "forge.instances.json"));

test("menu shows which code restarts use in wide and compact terminals", () => {
  const rows = ["main", "dev"].map(key => ({
    item: getInstance(defaults, key),
    info: { status: "healthy", revision: "1234567890-FnXNvT", pid: 12345 }
  }));
  for (const columns of [42, 80, 100]) {
    const text = stripVTControlCharacters(renderInstances(rows, "main", columns));
    assert.equal(text.includes("访问地址"), columns >= 80);
    assert.match(text, /\[r1\] 重启\n.*重建.*源码/);
    assert.match(text, /\[r2\] 重启\n.*最新提交/);
    assert.match(text, /2 \/ 2 运行中/);
  }
  assert.match(renderActions(rows[1].item, 80), /升级到本地 HEAD/);
  for (const row of rows) assert.match(renderActions(row.item, 42), /导出诊断日志/);
  rows[1].item.restartPolicy = "installed";
  assert.match(renderActions(rows[1].item, 80), /重启当前版本/);
  rows[1].info.status = "stopped";
  assert.doesNotMatch(renderInstances(rows, "main"), /\[r2\]/);
});

test("rejects conflicting ports, unsafe paths and unsupported runtime pairs", () => {
  for (const change of [
    { port: defaults.instances.dev.port }, { port: 65536 }, { port: 1.5 },
    { workspace: "../other" }, { runtime: "managed" }, { runtime: "launchd" }, { unknown: true }
  ]) {
    const config = structuredClone(defaults);
    Object.assign(config.instances.main, change);
    assert.throws(() => validate(config));
  }
  const legacy = structuredClone(defaults);
  legacy.instances.dev.runtime = "launchd";
  assert.equal(validate(legacy).instances.dev.runtime, "managed");
  assert.throws(() => validate({ ...defaults, defaultInstance: "missing" }));
  assert.throws(() => getInstance(defaults, "constructor"));
  assert.throws(() => validate({ ...defaults, instances: { ...defaults.instances, "../x": defaults.instances.main } }));
});

test("keeps the installed dev service and separates managed releases, labels and logs", () => {
  const dev = getInstance(defaults, "dev");
  const old = pathsFor(dev, "/home/test");
  assert.equal(old.label, "local.forge.bootstrap");
  assert.equal(old.root, join("/home/test", ".forge/bootstrap"));
  assert.equal(old.log, join("/home/test", ".forge/logs/18666/server.log"));
  const a = pathsFor({ ...dev, id: "one", workspace: "test" });
  const b = pathsFor({ ...dev, id: "two", port: 26666, workspace: "test" });
  assert.notEqual(a.label, b.label);
  assert.notEqual(a.root, b.root);
  assert.notEqual(a.log, b.log);
  assert.equal(a.database, b.database);
  assert.notEqual(a.database, old.database);
});

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "forge-instances-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "scripts"));
  symlinkSync(join(repo, "node_modules"), join(cwd, "node_modules"), "dir");
  for (const name of ["manage", "instance", "instance-config", "instance-menu", "background", "managed", "bootstrap", "share-workspace", "logs"]) {
    const path = "scripts/" + name + ".mjs";
    copyFileSync(join(repo, path), join(cwd, path));
  }
  copyFileSync(join(repo, "forge.instances.json"), join(cwd, "forge.instances.json"));
  for (const [tool, code] of [["lsof", 1], ["launchctl", 113]]) {
    writeFileSync(join(cwd, tool), "#!/bin/sh\nexit " + code + "\n", { mode: 0o755 });
  }
  writeFileSync(join(cwd, "systemctl"), `#!/bin/sh
if [ "$2" = "show" ] && [ "$3" = "--property=Version" ]; then
  echo "Version=255"
  exit 0
fi
if [ "$2" = "show" ]; then
  printf 'LoadState=not-found\\nActiveState=inactive\\nSubState=dead\\nMainPID=0\\n'
  exit 0
fi
exit 0
`, { mode: 0o755 });
  const env = { HOME: cwd, XDG_CONFIG_HOME: join(cwd, ".config"), TMPDIR: cwd, PATH: cwd + ":" + process.env.PATH };
  const run = (...args) => execFileSync(process.execPath, ["scripts/manage.mjs", ...args], {
    cwd, env, encoding: "utf8", stdio: "pipe"
  });
  const asyncRun = (...args) => promisify(execFile)(process.execPath, ["scripts/manage.mjs", ...args], { cwd, env });
  return { cwd, run, asyncRun, local: join(cwd, "forge.instances.local.json") };
}

test("exports only diagnostic metadata from the selected port, oldest first", t => {
  const { cwd, run } = fixture(t);
  const dir = join(cwd, ".forge/logs/28666");
  mkdirSync(dir, { recursive: true });
  const record = { time: new Date().toISOString(), pid: 1, port: 28666, event: "git.merge.conflict",
    count: 2, localFiles: ["private.ts"], token: "secret" };
  writeFileSync(join(dir, "server.log"), "private console");
  writeFileSync(join(dir, "events.jsonl.1"), JSON.stringify(record) + "\n");
  writeFileSync(join(dir, "events.jsonl"), [JSON.stringify({ ...record, port: 8666 }),
    JSON.stringify({ ...record, event: "http.finish", status: 409 }), "incomplete"].join("\n"));
  const output = run("export-logs", "main", "--port", "28666").trim().split("\n").at(-1);
  const text = gunzipSync(readFileSync(output)).toString();
  assert.doesNotMatch(text, /private|secret/);
  assert.deepEqual(text.trim().split("\n").map(line => JSON.parse(line).event), ["git.merge.conflict", "http.finish"]);
  assert.match(run("logs", "main", "--port", "28666"), /git.merge.conflict/);
});

test("CLI writes only the local file, validates edits and retains removed instance data", t => {
  const { cwd, run, local } = fixture(t);
  assert.match(run("instance", "list"), /\* main/);
  assert.equal(existsSync(local), false);
  run("instance", "add", "preview", "--port", "29301", "--name", "Preview", "--workspace", "sandbox");
  run("instance", "default", "preview");
  assert.match(run("status", "preview"), /Preview.*29301.*stopped/);
  assert.throws(() => run("instance", "remove", "preview"), /默认实例/);
  assert.throws(() => run("instance", "edit", "preview", "--port", "8666"), /端口重复/);
  assert.throws(() => run("stop", "preview", "--port", "18666"), /其他实例/);
  assert.equal(loadConfig(local).instances.preview.port, 29301);
  run("instance", "edit", "preview", "--port", "29302", "--runtime", "launchd");
  assert.equal(loadConfig(local).instances.preview.runtime, "managed");
  assert.equal(loadConfig(local).instances.preview.source, "release");
  assert.equal(loadConfig(local).instances.preview.restartPolicy, "head");
  run("instance", "edit", "preview", "--restart-policy", "installed");
  assert.equal(loadConfig(local).instances.preview.restartPolicy, "installed");
  assert.throws(() => run("instance", "edit", "preview", "--restart-policy", "invalid"));
  run("instance", "edit", "preview", "--runtime", "background");
  assert.equal(loadConfig(local).instances.preview.restartPolicy, undefined);
  run("instance", "default", "main");
  const dir = join(cwd, ".forge/instances/preview");
  mkdirSync(dir, { recursive: true });
  run("instance", "remove", "preview");
  assert.ok(existsSync(dir));
  assert.deepEqual(loadConfig(local), defaults);
  assert.deepEqual(loadConfig(join(cwd, "forge.instances.json")), defaults);
});

test("legacy aliases select dev and a running listener blocks reconfiguration", t => {
  const { cwd, run, local } = fixture(t);
  assert.match(run("bootstrap", "status"), /dev.*18666/);
  assert.match(run("status", "--daemon"), /dev.*18666/);
  writeFileSync(join(cwd, "lsof"), "#!/bin/sh\necho 123\n");
  assert.throws(() => run("instance", "edit", "main", "--port", "29301"), /请先停止/);
  assert.equal(existsSync(local), false);
  run("instance", "edit", "main", "--name", "Local");
  assert.match(readFileSync(local, "utf8"), /Local/);
  writeFileSync(local, "{");
  assert.throws(() => run("config", "validate"));
});

test("managed service uses its own unit definition, refuses busy rollback and switches idle releases",
  { skip: !["darwin", "linux"].includes(process.platform) }, async t => {
    const { cwd, run, asyncRun } = fixture(t);
    let busy = true;
    let healthStatus = 200;
    const healthConnections = [];
    const server = createServer((req, res) => {
      if (req.url === "/api/health") {
        healthConnections.push(req.headers.connection);
        res.statusCode = healthStatus;
      }
      res.end(JSON.stringify(req.url === "/api/health"
        ? { service: "forge", ok: true } : { port: server.address().port, busy }));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    const { port } = server.address();
    run("instance", "add", "stable", "--runtime", "managed", "--port", String(port), "--workspace", "sandbox");
    const root = join(cwd, ".forge/instances/stable");
    const current = join(root, "releases/a");
    const previous = join(root, "releases/0123456789-ABC123");
    for (const release of [current, previous]) {
      mkdirSync(join(release, "dist/server"), { recursive: true });
      writeFileSync(join(release, "dist/server/instances.js"), "");
    }
    const state = join(root, "install.json");
    writeFileSync(state, JSON.stringify({ current, previous, port, shared: true, independent: true, workspace: "sandbox" }));
    writeFileSync(join(cwd, "lsof"), "#!/bin/sh\nexit 0\n");
    if (process.platform === "darwin") {
      writeFileSync(join(cwd, "launchctl"), `#!/bin/sh
case "$1" in
  print) test -f "$HOME/job" || exit 113; echo 'pid = 123' ;;
  bootstrap) echo "$3" > "$HOME/job" ;;
  bootout) rm "$HOME/job" ;;
  *) exit 2 ;;
esac
`);
    } else {
      writeFileSync(join(cwd, "systemctl"), `#!/bin/sh
shift
case "$1" in
  show)
    if [ "$2" = "--property=Version" ]; then
      echo "Version=255"
      exit 0
    fi
    if [ -f "$HOME/job" ]; then
      printf 'LoadState=loaded\\nActiveState=active\\nSubState=running\\nMainPID=123\\n'
    else
      printf 'LoadState=not-found\\nActiveState=inactive\\nSubState=dead\\nMainPID=0\\n'
    fi
    ;;
  daemon-reload|enable|reset-failed) exit 0 ;;
  restart) echo "$XDG_CONFIG_HOME/systemd/user/$2" > "$HOME/job" ;;
  disable) rm -f "$HOME/job" ;;
  stop) rm -f "$HOME/job" ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 });
    }
    await asyncRun("start", "stable");
    const unitFile = readFileSync(join(cwd, "job"), "utf8").trim();
    const unitContent = readFileSync(unitFile, "utf8");
    assert.match(unitFile, /local\.forge\.[a-f0-9]+\.stable\.(plist|service)$/);
    assert.match(unitContent, /workspaces\/sandbox\/workspace\.sqlite/);
    assert.match(unitContent, /--forge-daemon/);
    await assert.rejects(asyncRun("rollback", "stable"), /【回退失败】.*Wait for work.*请等待任务和工作流结束后重试/s);
    assert.equal(JSON.parse(readFileSync(state)).current, current);
    busy = false;
    await asyncRun("rollback", "stable");
    assert.equal(JSON.parse(readFileSync(state)).current, previous);
    const mock = (name, body) => writeFileSync(join(cwd, name), "#!/bin/sh\n" + body + "\n", { mode: 0o755 });
    const head = join(cwd, "head");
    const archived = join(cwd, "archived");
    mock("git", 'case "$1" in rev-parse) cat "$HOME/head" ;; archive) echo "$4" > "$HOME/archived" ;; *) exit 2 ;; esac');
    mock("tar", "exit 0");
    mock("corepack", "exit 0");
    mock("pnpm", "exit 1");
    writeFileSync(head, "0123456789".repeat(4));
    await asyncRun("restart", "stable");
    assert.equal(existsSync(archived), false);
    const revision = "abcdef1234".repeat(4);
    writeFileSync(head, revision);
    await asyncRun("restart", "stable", "--restart-policy", "installed");
    assert.equal(existsSync(archived), false);
    busy = true;
    await assert.rejects(asyncRun("restart", "stable"), /Wait for work/);
    assert.equal(existsSync(archived), false);
    busy = false;
    healthStatus = 503;
    await assert.rejects(asyncRun("restart", "stable"), error => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /【重启失败】.*stable.*构建前健康检查返回 HTTP 503.*无法确认运行版本/s);
      assert.doesNotMatch(error.stderr, /当前运行版本/);
      return true;
    });
    assert.equal(existsSync(archived), false);
    healthStatus = 200;
    await assert.rejects(asyncRun("restart", "stable"), error => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /【重启失败】.*stable.*pnpm.*当前运行版本 0123456789-ABC123 · PID 123.*forge.sh logs stable/s);
      return true;
    });
    assert.equal(JSON.parse(readFileSync(state)).current, previous);
    assert.ok(existsSync(join(cwd, "job")));
    mock("pnpm", `if test "$3" = deploy; then
  mkdir -p deployment/dist/server deployment/dist/web
  touch deployment/dist/index.js deployment/dist/server/instances.js deployment/dist/web/index.html
fi`);
    await asyncRun("restart", "stable");
    assert.equal(readFileSync(archived, "utf8").trim(), revision);
    assert.deepEqual(new Set(healthConnections), new Set(["close"]));
    const updated = JSON.parse(readFileSync(state));
    assert.equal(updated.previous, previous);
    assert.equal(readFileSync(join(updated.current, ".forge-revision"), "utf8"), revision);
    mock("pnpm", "exit 1");
    await asyncRun("restart", "stable");
    assert.equal(JSON.parse(readFileSync(state)).current, updated.current);
    await asyncRun("stop", "stable");
    assert.equal(existsSync(unitFile), false);
  });

test("managed service falls back to detached daemon on Linux when systemd user is unavailable",
  { skip: process.platform !== "linux" }, async t => {
    const { cwd, run, asyncRun } = fixture(t);
    const probe = createServer();
    probe.listen(0, "127.0.0.1");
    await once(probe, "listening");
    const { port } = probe.address();
    await new Promise(resolve => probe.close(resolve));
    run("instance", "add", "fallback", "--runtime", "managed", "--port", String(port), "--workspace", "sandbox");
    const root = join(cwd, ".forge/instances/fallback");
    const release = join(root, "releases/0123456789-FALLBK");
    mkdirSync(join(release, "dist/server"), { recursive: true });
    writeFileSync(join(release, "dist/server/instances.js"), "");
    writeFileSync(join(release, "dist/index.js"), `
      import { createServer } from "node:http";
      const port = Number(process.env.PORT);
      const server = createServer((req, res) => {
        res.end(JSON.stringify(req.url === "/api/health" ? { service: "forge", ok: true } : { port, busy: false }));
      });
      server.listen(port, "127.0.0.1");
      process.on("SIGTERM", () => server.close(() => process.exit(0)));
    `);
    writeFileSync(join(root, "install.json"), JSON.stringify({
      current: release, port, shared: true, independent: true, workspace: "sandbox"
    }));
    writeFileSync(join(cwd, "systemctl"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    rmSync(join(cwd, "lsof"));
    t.after(async () => {
      await asyncRun("stop", "fallback").catch(() => undefined);
    });
    await asyncRun("start", "fallback");
    const pidFile = join(root, "daemon.pid");
    assert.ok(existsSync(pidFile));
    assert.match(run("status", "fallback"), /healthy/);
    await asyncRun("stop", "fallback");
    assert.equal(existsSync(pidFile), false);
    assert.match(run("status", "fallback"), /stopped/);
  });

test("dev start fails fast on external DB lock, port conflict, broken symlink, and cleans up failed releases",
  { skip: !["darwin", "linux"].includes(process.platform) }, async t => {
    const { cwd, asyncRun } = fixture(t);
    const dbDir = join(cwd, "apps/forge/.forge");
    mkdirSync(dbDir, { recursive: true });
    writeFileSync(join(dbDir, "forge.sqlite"), "");
    const built = join(cwd, "built");
    const mock = (name, body) => writeFileSync(join(cwd, name), "#!/bin/sh\n" + body + "\n", { mode: 0o755 });
    mock("lsof", 'if [ "$1" = "-t" ]; then echo 4242; exit 0; fi\nexit 1');
    mock("git", 'case "$1" in rev-parse) echo "0123456789012345678901234567890123456789" ;; archive) echo 1 > "$HOME/built" ;; *) exit 2 ;; esac');
    mock("tar", "exit 0");
    mock("corepack", "exit 0");
    mock("pnpm", "exit 1");

    await assert.rejects(asyncRun("start", "dev"), error => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /【启动失败】.*dev.*PID 4242/s);
      return true;
    });
    assert.equal(existsSync(built), false);
    assert.equal(existsSync(join(cwd, ".forge/bootstrap/releases")), false);

    // Port conflict fails fast before building.
    mock("lsof", 'case "$*" in *-iTCP:18666*) echo 5150; exit 0 ;; *) exit 1 ;; esac');
    await assert.rejects(asyncRun("start", "dev"), error => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /【启动失败】.*18666.*PID 5150/s);
      return true;
    });
    assert.equal(existsSync(built), false);

    // Broken workspace symlink fails fast before building.
    mock("lsof", "exit 1");
    mkdirSync(join(cwd, ".forge"), { recursive: true });
    symlinkSync(join(cwd, "missing.sqlite"), join(cwd, ".forge/workspace.sqlite"));
    await assert.rejects(asyncRun("start", "dev"), error => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /【启动失败】.*链接已损坏/s);
      return true;
    });
    assert.equal(existsSync(built), false);
    rmSync(join(cwd, ".forge/workspace.sqlite"));

    // Failed post-build validation cleans up the newly built release directory.
    mock("pnpm", `if test "$3" = deploy; then
  mkdir -p deployment/dist/web
  touch deployment/dist/index.js deployment/dist/web/index.html
fi`);
    await assert.rejects(asyncRun("start", "dev"), error => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /【启动失败】.*Release lacks multi-instance support/s);
      return true;
    });
    assert.equal(existsSync(built), true);
    assert.deepEqual(
      execFileSync("ls", ["-A", join(cwd, ".forge/bootstrap/releases")], { encoding: "utf8" }).trim(),
      ""
    );
  });

test("dev start surfaces server.log crash tail immediately when systemd service fails",
  { skip: process.platform !== "linux" }, async t => {
    const { cwd, run, asyncRun } = fixture(t);
    run("instance", "add", "broken", "--runtime", "managed", "--port", "29401", "--workspace", "sandbox");
    const root = join(cwd, ".forge/instances/broken");
    const release = join(root, "releases/0123456789-BROKEN");
    mkdirSync(join(release, "dist/server"), { recursive: true });
    writeFileSync(join(release, "dist/server/instances.js"), "");
    writeFileSync(join(root, "install.json"), JSON.stringify({
      current: release, port: 29401, shared: true, independent: true, workspace: "sandbox"
    }));
    writeFileSync(join(cwd, "systemctl"), `#!/bin/sh
shift
case "$1" in
  show)
    if [ "$2" = "--property=Version" ]; then echo "Version=255"; exit 0; fi
    if [ -f "$HOME/failed" ]; then
      printf 'LoadState=loaded\\nActiveState=failed\\nSubState=failed\\nMainPID=0\\nResult=exit-code\\n'
    else
      printf 'LoadState=not-found\\nActiveState=inactive\\nSubState=dead\\nMainPID=0\\nResult=success\\n'
    fi
    ;;
  daemon-reload|enable|reset-failed) exit 0 ;;
  restart)
    echo "Fatal: simulated crash on boot" >> "$HOME/.forge/logs/29401/server.log"
    touch "$HOME/failed"
    ;;
  disable|stop) rm -f "$HOME/failed" ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 });
    await assert.rejects(asyncRun("start", "broken"), error => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /【启动失败】.*异常退出.*Fatal: simulated crash on boot/s);
      return true;
    });
  });

test("dev start seamlessly pauses idle main, migrates shared workspace, prunes stale releases, and relaunches main without rebuild",
  { skip: process.platform !== "linux" }, async t => {
    const { cwd, run, asyncRun } = fixture(t);
    const getFreePort = async () => {
      const s = createServer();
      s.listen(0, "127.0.0.1");
      await once(s, "listening");
      const { port } = s.address();
      await new Promise(resolve => s.close(resolve));
      return port;
    };
    const mainPort = await getFreePort();
    const devPort = await getFreePort();
    run("instance", "edit", "main", "--port", String(mainPort));
    run("instance", "edit", "dev", "--port", String(devPort));

    const appDir = join(cwd, "apps/forge");
    const dbDir = join(appDir, ".forge");
    mkdirSync(join(appDir, "dist"), { recursive: true });
    mkdirSync(dbDir, { recursive: true });
    const sqliteFile = join(dbDir, "forge.sqlite");
    const { createRequire } = await import("node:module");
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
    const db = new DatabaseSync(sqliteFile);
    db.exec("CREATE TABLE marker(v); INSERT INTO marker VALUES('ok');");
    db.close();

    // Stub main server that holds forge.sqlite open when workspace.sqlite is absent, and records which DB it opened.
    writeFileSync(join(appDir, "dist/index.js"), `
      import { createServer } from "node:http";
      import { existsSync, openSync, closeSync, realpathSync, writeFileSync } from "node:fs";
      import { join } from "node:path";
      const port = Number(process.env.PORT);
      const shared = join(process.env.HOME, ".forge/workspace.sqlite");
      const dbPath = existsSync(shared) ? realpathSync(shared) : join(process.cwd(), ".forge/forge.sqlite");
      const fd = openSync(dbPath, "r");
      writeFileSync(join(process.env.HOME, "main-db.txt"), dbPath);
      const server = createServer((req, res) => {
        const busy = existsSync(join(process.env.HOME, "main-busy"));
        res.end(JSON.stringify(req.url === "/api/health" ? { service: "forge", ok: true } : { port, busy }));
      });
      server.listen(port, "127.0.0.1");
      process.on("SIGTERM", () => { closeSync(fd); server.close(() => process.exit(0)); });
    `);

    // Use real lsof and detached Linux daemon mode (no systemd) so real processes & sockets are exercised end-to-end.
    rmSync(join(cwd, "lsof"));
    writeFileSync(join(cwd, "systemctl"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const mock = (name, body) => writeFileSync(join(cwd, name), "#!/bin/sh\n" + body + "\n", { mode: 0o755 });
    mock("git", `case "$1" in
      rev-parse) echo "abcdef1234abcdef1234abcdef1234abcdef1234" ;;
      status) echo "" ;;
      archive) echo 1 > "$HOME/archived" ;;
      *) exit 2 ;;
    esac`);
    mock("tar", "exit 0");
    mock("corepack", "exit 0");
    mock("pnpm", `echo "$*" >> "$HOME/pnpm.log"
if test "$3" = deploy; then
  mkdir -p deployment/dist/server deployment/dist/web
  touch deployment/dist/server/instances.js deployment/dist/web/index.html
  cat <<'EOF' > deployment/dist/index.js
import { createServer } from "node:http";
const port = Number(process.env.PORT);
const server = createServer((req, res) => {
  res.end(JSON.stringify(req.url === "/api/health" ? { service: "forge", ok: true } : { port, busy: false }));
});
server.listen(port, "127.0.0.1");
process.on("SIGTERM", () => server.close(() => process.exit(0)));
EOF
fi`);

    // Start main first (opens legacy forge.sqlite).
    await asyncRun("start", "main");
    t.after(async () => {
      await asyncRun("stop", "dev").catch(() => undefined);
      await asyncRun("stop", "main").catch(() => undefined);
    });
    assert.equal(readFileSync(join(cwd, "main-db.txt"), "utf8"), sqliteFile);

    // Plant an orphaned stale release in bootstrap/releases to verify pruning.
    const staleRelease = join(cwd, ".forge/bootstrap/releases/0000000000-STALE1");
    mkdirSync(staleRelease, { recursive: true });

    // If main is busy, dev start must fail fast BEFORE building.
    writeFileSync(join(cwd, "main-busy"), "1");
    await assert.rejects(asyncRun("start", "dev"), /【启动失败】.*Wait for work/s);
    assert.equal(existsSync(join(cwd, "archived")), false);
    rmSync(join(cwd, "main-busy"));

    // Clear pnpm log so we can verify main relaunch does NOT run pnpm build.
    writeFileSync(join(cwd, "pnpm.log"), "");

    // Now start dev while main is idle: should seamlessly migrate and relaunch main onto shared workspace!
    await asyncRun("start", "dev");

    const sharedDb = join(cwd, ".forge/bootstrap/data/workspace.sqlite");
    assert.equal(existsSync(sharedDb), true);
    assert.equal(readFileSync(join(cwd, "main-db.txt"), "utf8"), sharedDb);
    assert.match(run("status", "dev"), /healthy/);
    assert.match(run("status", "main"), /healthy/);
    assert.equal(existsSync(staleRelease), false);
    // Verify pnpm was only called for dev build (install, build, deploy), never a second build for main relaunch.
    const pnpmCalls = readFileSync(join(cwd, "pnpm.log"), "utf8").trim().split("\n");
    assert.equal(pnpmCalls.filter(line => line.includes("build")).length, 1);
  });
