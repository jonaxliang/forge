import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";
import { consolePath } from "./logs.mjs";

export const repo = resolve(import.meta.dirname, "..");
export const localFile = join(repo, "forge.instances.local.json");
const id = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
export const portNumber = z.number().int().min(1024).max(65535);
export const restartPolicy = z.enum(["head", "installed"]);
export const runtime = z.enum(["background", "managed", "launchd", "systemd"])
  .transform(value => value === "background" ? "background" : "managed");
const instance = z.strictObject({
  name: z.string().trim().min(1).regex(/^[^\p{Cc}]+$/u),
  port: portNumber,
  source: z.enum(["local", "release"]),
  runtime,
  restartPolicy: restartPolicy.optional(),
  workspace: id
});
const schema = z.strictObject({
  version: z.literal(1),
  defaultInstance: id,
  instances: z.record(id, instance)
});

export function validate(input) {
  const config = schema.parse(input);
  getInstance(config, config.defaultInstance);
  const ports = new Set();
  for (const [key, value] of Object.entries(config.instances)) {
    if (ports.has(value.port)) throw new Error("端口重复 " + value.port);
    ports.add(value.port);
    if ((value.runtime === "managed") !== (value.source === "release")) {
      throw new Error(key + " 仅支持 local/background 或 release/managed");
    }
    if (value.runtime === "managed") value.restartPolicy ??= "head";
    else if (value.restartPolicy) throw new Error("restartPolicy 仅适用于托管实例");
    if (key === "dev" && (value.runtime !== "managed" || value.workspace !== "default")) {
      throw new Error("dev 兼容已有托管服务，须使用 managed 和 default 工作区");
    }
  }
  return config;
}

export function getInstance(config, key) {
  if (!Object.hasOwn(config.instances, key)) throw new Error("未知实例 " + key);
  return { id: key, ...config.instances[key] };
}

export function loadConfig(file = existsSync(localFile) ? localFile : join(repo, "forge.instances.json")) {
  return validate(JSON.parse(readFileSync(file, "utf8")));
}

export function saveConfig(config) {
  const temp = localFile + "." + process.pid + ".tmp";
  writeFileSync(temp, JSON.stringify(validate(config), null, 2) + "\n", { flag: "wx", mode: 0o600 });
  renameSync(temp, localFile);
}

export function pathsFor(item, home = homedir()) {
  const legacy = item.id === "dev";
  const root = legacy ? join(home, ".forge/bootstrap") : join(repo, ".forge/instances", item.id);
  const scope = createHash("sha256").update(repo).digest("hex").slice(0, 12);
  const label = legacy ? "local.forge.bootstrap" : "local.forge." + scope + "." + item.id;
  const database = item.workspace === "default" ? undefined :
    join(repo, ".forge/workspaces", item.workspace, "workspace.sqlite");
  return { root, label, database, log: consolePath(item.port, home) };
}
