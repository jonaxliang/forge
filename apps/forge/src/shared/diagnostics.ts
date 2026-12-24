import { AsyncLocalStorage } from "node:async_hooks";
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";

type Fields = Record<string, string | number | boolean | string[] | null | undefined>;
export const requestContext = new AsyncLocalStorage<{ requestId: string }>();
let sink: ((fields: Fields) => void) | undefined;

export function openDiagnostics(directory: string, port: number, revision?: string, limit = 5 * 1024 * 1024) {
  const file = join(directory, "events.jsonl");
  const version = revision?.match(/^[a-f0-9]{7,40}(?:-dirty)?$/)?.[0];
  let size: number | undefined;
  let pending = "";
  let scheduled: NodeJS.Immediate | undefined;
  let warned = false;
  function flush() {
    if (scheduled) clearImmediate(scheduled);
    scheduled = undefined;
    if (!pending) return;
    try {
      if (size === undefined) {
        mkdirSync(directory, { recursive: true, mode: 0o700 });
        size = existsSync(file) ? statSync(file).size : 0;
      }
      const bytes = Buffer.byteLength(pending);
      if (size && size + bytes > limit) {
        for (let i = 4; i > 0; i--) {
          const source = i === 1 ? file : file + "." + (i - 1);
          if (existsSync(source)) renameSync(source, file + "." + i);
        }
        size = 0;
      }
      appendFileSync(file, pending, { mode: 0o600 });
      size += bytes;
      warned = false;
    } catch {
      size = undefined;
      if (!warned) console.warn("Forge diagnostics unavailable. Check disk space and log permissions.");
      warned = true;
    } finally {
      pending = "";
    }
  }
  sink = fields => {
    pending += JSON.stringify({ ...fields, port, pid: process.pid, revision: version }) + "\n";
    if (pending.length >= 65536) flush();
    else scheduled ??= setImmediate(flush);
  };
  return { flush, close() { flush(); sink = undefined; } };
}

// Only pass controlled metadata. Never serialize requests, model output or Error objects.
export function diagnostic(event: string, fields: Fields = {}) {
  sink?.({ time: new Date().toISOString(), event, ...requestContext.getStore(), ...fields });
}

export function failureKind(message: string) {
  if (message.startsWith("Conflicting local changes:")) return "merge_conflict";
  if (/changed since verification|refresh .*diff/i.test(message)) return "stale_patch";
  if (/timeout|timed out/i.test(message)) return "timeout";
  if (/abort|cancel/i.test(message)) return "cancelled";
  if (/EACCES|permission denied/i.test(message)) return "permission";
  if (/ENOENT|not found/i.test(message)) return "not_found";
  if (/unauthorized|authentication|invalid api key/i.test(message)) return "authentication";
  if (/rate limit|quota/i.test(message)) return "rate_limit";
  if (/ECONN|fetch failed/i.test(message)) return "network";
  if (/verification|checks/i.test(message)) return "verification";
  if (/git /i.test(message)) return "git";
  return "unknown";
}

export function recordFailure(event: string, error: unknown) {
  if (!sink) return;
  const frames = error instanceof Error ? error.stack?.slice(-8192).split("\n").flatMap(line => {
    const frame = /^\s+at .*\/(?:dist|src)\/([\w/-]+\.[jt]s:\d+:\d+)\)?$/.exec(line);
    return frame ? [frame[1]] : [];
  }).slice(0, 6) : undefined;
  diagnostic(event, { reason: failureKind(error instanceof Error ? error.message : String(error)), frames });
}
