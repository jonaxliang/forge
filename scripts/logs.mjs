import { execFileSync } from "node:child_process";
import { closeSync, createReadStream, createWriteStream, existsSync, mkdtempSync, openSync, readSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import { z } from "zod";

export function consolePath(port, home = homedir()) {
  return join(home, ".forge", "logs", String(port), "server.log");
}

export function readNewLogTail(file, startOffset = 0, maxLines = 12) {
  if (!existsSync(file)) return "";
  try {
    const size = statSync(file).size;
    if (size <= startOffset) return "";
    const maxBytes = 16 * 1024;
    const readStart = Math.max(startOffset, size - maxBytes);
    const length = size - readStart;
    const buffer = Buffer.alloc(length);
    const fd = openSync(file, "r");
    try {
      readSync(fd, buffer, 0, length, readStart);
    } finally {
      closeSync(fd);
    }
    const lines = buffer.toString("utf8").split(/\r?\n/).map(line => line.trimEnd()).filter(Boolean);
    return lines.slice(-maxLines).join("\n");
  } catch {
    return "";
  }
}

const id = z.string().regex(/^(?:(?:tsk|req|proj|ndr|wfr)_)?[a-f0-9-]{36}$/);
const label = z.string().regex(/^[a-zA-Z0-9_.-]{1,64}$/);
const hash = z.string().regex(/^[a-f0-9]{7,40}(?:-dirty)?$/);
// Share only known metadata, never raw console lines, local filenames or arbitrary future fields.
const shared = z.object({
  time: z.iso.datetime(), event: label, port: z.number().int(), pid: z.number().int(),
  ...Object.fromEntries(["requestId", "taskId", "projectId", "requirementId", "workflowRunId", "nodeRunId", "target"]
    .map(key => [key, id.optional().catch(undefined)])),
  ...Object.fromEntries(["method", "node", "platform", "reason", "executorType", "strategy", "action", "loopStatus", "operation"]
    .map(key => [key, label.optional()])),
  ...Object.fromEntries(["revision", "base", "tree", "targetTree", "mergedTree", "digest"].map(key => [key, hash.optional()])),
  ...Object.fromEntries(["durationMs", "code", "count", "failed", "pending", "attempt", "order", "traceCount", "tokens", "timeoutMs", "bytes"]
    .map(key => [key, z.number().optional()])),
  ...Object.fromEntries(["authentication", "web", "isolated", "autoLoop", "resume", "readOnly", "snapshot", "merged"]
    .map(key => [key, z.boolean().optional()])),
  status: z.union([label, z.number()]).optional(),
  route: z.string().regex(/^[\w/:.*-]+$/).optional(),
  frames: z.array(z.string().regex(/^[\w/-]+\.[jt]s:\d+:\d+$/)).optional()
});

export async function instanceLogs(port, action) {
  const log = consolePath(port);
  const events = join(dirname(log), "events.jsonl");
  if (action === "logs") {
    const files = [log, events].filter(file => existsSync(file));
    if (!files.length) return console.log("暂无实例日志", dirname(log));
    return execFileSync("tail", ["-n", "100", ...files], { stdio: "inherit" });
  }
  const files = [".4", ".3", ".2", ".1", ""].map(suffix => events + suffix).filter(file => existsSync(file));
  if (!files.length) throw new Error("暂无诊断日志 " + events);
  let count = 0;
  let skipped = 0;
  async function* records() {
    for (const file of files) {
      for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
        let entry;
        try { entry = shared.safeParse(JSON.parse(line)); } catch { /* incomplete line */ }
        if (!entry?.success || entry.data.port !== port) {
          skipped++;
          continue;
        }
        count++;
        yield JSON.stringify(entry.data) + "\n";
      }
    }
  }
  const output = join(mkdtempSync(join(tmpdir(), "forge-logs-")), "forge-" + port + ".jsonl.gz");
  await pipeline(records(), createGzip(), createWriteStream(output, { flags: "wx", mode: 0o600 }));
  console.log("已导出", count, "条诊断记录，跳过", skipped, "条。分享前请检查文件内容。");
  console.log(output);
}
