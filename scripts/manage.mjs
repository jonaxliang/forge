import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs, styleText } from "node:util";
import { background } from "./background.mjs";
import { managed } from "./managed.mjs";
import { renderActions, renderFailure, renderInstances } from "./instance-menu.mjs";
import { getInstance, loadConfig, localFile, portNumber, restartPolicy, saveConfig, validate } from "./instance-config.mjs";
import { withPnpm } from "./instance.mjs";

const usage = `./forge.sh [status|start|stop|restart|logs|export-logs|upgrade|rollback] [ID] [--port N] [--watch]
./forge.sh doctor
./forge.sh instance list|default ID|remove ID
./forge.sh instance add|edit ID [--name NAME] [--port N] [--runtime background|managed] [--source local|release] [--workspace ID] [--restart-policy head|installed]
./forge.sh restart ID [--restart-policy head|installed]
./forge.sh config validate|edit
./forge.sh dev | bootstrap start|stop|restart|status|logs|export-logs|upgrade|rollback|share`;

async function execute(item, action, config) {
  const peers = config
    ? Object.keys(config.instances).filter(id => id !== item.id).map(id => getInstance(config, id))
    : [];
  const runAction = item.runtime === "managed"
    ? (target, act) => managed(target, act, { peers })
    : background;
  try {
    if (item.runtime === "managed" && process.env.FORGE_SQLITE_PATH && ["start", "restart", "upgrade", "rollback", "share"].includes(action)) {
      throw new Error("托管实例请通过 workspace 配置数据库，无法使用临时 FORGE_SQLITE_PATH");
    }
    return await runAction(item, action);
  } catch (error) {
    if (!["start", "stop", "share", "restart", "upgrade", "rollback"].includes(action)) throw error;
    const info = await runAction(item, "inspect").catch(() => ({ status: "error" }));
    throw new Error(renderFailure(item, action, info, error.message), { cause: error });
  }
}

async function status(config) {
  let ok = true;
  for (const key of Object.keys(config.instances)) {
    try {
      if (await execute(getInstance(config, key), "status", config) === false) ok = false;
    } catch (error) {
      console.error(key, error.message);
      ok = false;
    }
  }
  return ok;
}

async function doctor(config) {
  let ok = true;
  for (const [name, check] of [
    ["Node.js", () => Number(process.versions.node.split(".")[0]) >= 22 && process.version],
    ["pnpm", () => withPnpm(pnpm => {
      const version = pnpm(["--version"], { encoding: "utf8", stdio: "pipe" }).trim();
      return Number(version.split(".")[0]) >= 9 && version;
    })],
    ["Git", () => execFileSync("git", ["--version"], { encoding: "utf8" }).trim()],
    ["lsof", () => execFileSync("which", ["lsof"], { encoding: "utf8" }).trim()],
    ["项目依赖", () => existsSync("node_modules/.bin/tsc") && existsSync("apps/forge/node_modules/hono")],
    ...(process.platform === "darwin"
      ? [["launchctl", () => execFileSync("which", ["launchctl"], { encoding: "utf8" }).trim()]]
      : process.platform === "linux"
        ? [["systemd (user)", () => {
            try {
              const version = execFileSync("systemctl", ["--user", "show", "--property=Version", "--value"], {
                encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]
              }).trim();
              return version ? "systemd " + version : "OK";
            } catch {
              return "未启用（托管实例将回退为独立后台进程）";
            }
          }]]
        : [])
  ]) {
    let result;
    try { result = check(); } catch { result = false; }
    console.log(name, result === true ? "OK" : result || "检查失败");
    if (!result) ok = false;
  }
  return await status(config) && ok;
}

async function update(config, proposed) {
  const next = validate(proposed);
  for (const [key, old] of Object.entries(config.instances)) {
    const value = next.instances[key];
    if (value && old.port === value.port && old.runtime === value.runtime && old.workspace === value.workspace) continue;
    if (!await execute(getInstance(config, key), "isStopped", config)) throw new Error("请先停止 " + key);
  }
  saveConfig(next);
  console.log("已保存", localFile);
}

async function editConfig(config) {
  const dir = mkdtempSync(join(tmpdir(), "forge-config-"));
  try {
    const file = join(dir, "forge.instances.local.json");
    writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
    const [editor, ...args] = (process.env.VISUAL || process.env.EDITOR || "vi").split(/\s+/);
    execFileSync(editor, [...args, file], { stdio: "inherit" });
    await update(config, loadConfig(file));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function instanceCommand(config, args) {
  const { positionals, values } = parseArgs({ args, allowPositionals: true,
    options: Object.fromEntries(["name", "port", "workspace", "runtime", "source", "restart-policy"].map(k => [k, { type: "string" }])) });
  const [action, key] = positionals;
  if (action === "list" && positionals.length === 1 && !Object.keys(values).length) {
    for (const [id, item] of Object.entries(config.instances)) {
      console.log(config.defaultInstance === id ? "*" : " ", id, item.name, item.port, item.source, item.runtime, item.workspace, item.restartPolicy ?? "workspace");
    }
    return;
  }
  if (positionals.length !== 2 || !["add", "edit", "default", "remove"].includes(action)) throw new Error(usage);
  const next = structuredClone(config);
  if (action === "add") {
    if (Object.hasOwn(next.instances, key)) throw new Error("实例已存在 " + key);
    if (!values.port) throw new Error("请指定 --port");
  } else getInstance(config, key);
  if (["add", "edit"].includes(action)) {
    if (values.port !== undefined) values.port = Number(values.port);
    const isManagedRuntime = v => ["managed", "launchd", "systemd"].includes(v);
    if (values.runtime && !values.source) values.source = isManagedRuntime(values.runtime) ? "release" : "local";
    if (values.source && !values.runtime) values.runtime = values.source === "release" ? "managed" : "background";
    if (values["restart-policy"] !== undefined) {
      values.restartPolicy = values["restart-policy"];
      delete values["restart-policy"];
    } else if (values.runtime === "background") delete next.instances[key]?.restartPolicy;
    next.instances = { ...next.instances, [key]: {
      name: key, workspace: "default", source: "local", runtime: "background",
      ...(action === "edit" ? next.instances[key] : {}), ...values
    } };
  } else {
    if (Object.keys(values).length) throw new Error(usage);
    if (action === "default") next.defaultInstance = key;
    else if (key === config.defaultInstance) throw new Error("请先设置其他默认实例");
    else delete next.instances[key];
  }
  await update(config, next);
}

async function run(config, args) {
  if (args[0] === "instance") return instanceCommand(config, args.slice(1));
  if (args.join(" ") === "config validate") return console.log("配置有效");
  if (args.join(" ") === "config edit") return editConfig(config);
  if (args.join(" ") === "doctor") return doctor(config);
  const { positionals, values } = parseArgs({ args, allowPositionals: true, options: {
    port: { type: "string" }, daemon: { type: "boolean" }, watch: { type: "boolean" }, "restart-policy": { type: "string" }
  } });
  const legacy = positionals[0] === "bootstrap";
  if (legacy) positionals.shift();
  let [action, key] = positionals;
  if (positionals.length > 2 || ((legacy || values.daemon) && key)) throw new Error(usage);
  if (action === "dev" && !key) {
    action = "start";
    key = "main";
    values.watch = true;
  }
  if (legacy || values.daemon) key = "dev";
  if (values.watch && action !== "start") throw new Error(usage);
  if (action === "status" && !key && values.port === undefined && !process.env.PORT) return status(config);
  const item = getInstance(config, key ?? config.defaultInstance);
  const daemon = item.runtime === "managed";
  if (values["restart-policy"] !== undefined) {
    if (!daemon || action !== "restart") throw new Error("--restart-policy 仅适用于托管实例的 restart");
    item.restartPolicy = restartPolicy.parse(values["restart-policy"]);
  }
  item.legacyCommand = legacy || values.daemon;
  const override = values.port ?? (values.daemon ? process.env.PORT : undefined) ??
    (item.id === "dev" ? process.env.FORGE_BOOTSTRAP_PORT : !daemon && (!key || values.watch) ? process.env.PORT : undefined);
  if (override !== undefined) {
    item.explicitPort = true;
    item.port = portNumber.parse(Number(override));
    if (Object.entries(config.instances).some(([id, other]) => id !== item.id && other.port === item.port)) {
      throw new Error("端口已配置给其他实例");
    }
  }
  if (values.watch) action = "dev";
  else if (action === "dev") throw new Error(usage);
  const allowed = ["start", "stop", "restart", "status", "logs", "export-logs",
    ...(daemon ? ["upgrade", "rollback"] : ["dev"])];
  if (item.id === "dev") allowed.push("share");
  if (!allowed.includes(action)) throw new Error(usage);
  return execute(item, action, config);
}

async function showInstances(config, keys) {
  const rows = await Promise.all(keys.map(async key => {
    const item = getInstance(config, key);
    try {
      return { item, info: await execute(item, "inspect", config) };
    } catch (error) {
      return { item, info: { status: "error", error: error.message } };
    }
  }));
  console.log(renderInstances(rows, config.defaultInstance, process.stdout.columns));
}

async function menu() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const ask = async prompt => (await rl.question(prompt)).trim();
  let failure;
  try {
    for (;;) {
      const config = loadConfig();
      const keys = Object.keys(config.instances);
      await showInstances(config, keys);
      if (failure) {
        console.error("\n" + failure);
        failure = undefined;
      }
      const choice = await ask("\n输入服务编号或快捷键 " + styleText("cyan", "❯ "));
      try {
        if (choice === "q") return;
        if (choice === "d") await doctor(config);
        else if (choice === "c") { rl.pause(); await editConfig(config); rl.resume(); }
        else if (choice === "a") {
          const key = await ask("实例 ID > ");
          const port = await ask("端口 > ");
          const runtime = await ask("运行方式 background / managed [background] > ") || "background";
          const workspace = await ask("工作区 [default] > ") || "default";
          await instanceCommand(config, ["add", key, "--port", port, "--runtime", runtime, "--workspace", workspace]);
        } else {
          if (!choice) continue;
          const selection = /^(r?)\s*([1-9]\d*)$/i.exec(choice);
          const key = selection && keys[Number(selection[2]) - 1];
          if (!key) {
            console.error("无效选择，请输入列表中的编号或快捷键。");
            continue;
          }
          const item = getInstance(config, key);
          const daemon = item.runtime === "managed";
          let index = "3";
          if (!selection[1]) {
            console.log(renderActions(item, process.stdout.columns));
            index = await ask("\n选择操作 " + styleText("cyan", "❯ "));
          }
          if (index === "c") { rl.pause(); await editConfig(config); rl.resume(); }
          const action = index === "e" ? "export-logs" :
            ["", "start", "stop", "restart", "logs", ...(daemon ? ["upgrade", "rollback"] : ["dev"])][Number(index)];
          if (action) {
            if (action === "restart") console.log(styleText("cyan", item.name), daemon ? "正在准备重启…" : "正在重新构建并重启…");
            rl.pause();
            await execute(item, action, config);
            rl.resume();
          }
        }
      } catch (error) { rl.resume(); failure = error.message; }
    }
  } finally { rl.close(); }
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.length && process.stdin.isTTY) return menu();
  if (!args.length || ["help", "-h", "--help"].includes(args[0])) return console.log(usage);
  return run(loadConfig(), args);
}

main().then(result => {
  if (result === false) process.exitCode = 1;
}).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
