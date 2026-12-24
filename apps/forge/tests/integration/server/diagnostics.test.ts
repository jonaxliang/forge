import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createApp } from "../../../src/app.js";
import { diagnostic, openDiagnostics, recordFailure } from "../../../src/shared/diagnostics.js";

it("correlates requests with task events without recording free text or credentials", async () => {
  const dir = await mkdtemp(join(tmpdir(), "forge-diagnostics-"));
  const logs = openDiagnostics(dir, 28666, "1234567890");
  try {
    const app = createApp();
    const response = await app.request("/api/tasks?secret=private", {
      method: "POST", headers: { authorization: "Bearer private" },
      body: JSON.stringify({ title: "private", body: "private", executorType: "local-cli", localCliPreset: "codex" })
    });
    const id = response.headers.get("X-Request-Id");
    expect(id).toBeTruthy();
    await app.request("/api/tasks/private/workspace", { method: "POST", body: JSON.stringify({ action: "apply" }) });
    recordFailure("operation.error", new Error("Conflicting local changes: private"));
    logs.flush();
    const text = await readFile(join(dir, "events.jsonl"), "utf8");
    expect(text).not.toContain("private");
    const events = text.trim().split("\n").map(line => JSON.parse(line));
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ event: "task.created", requestId: id }),
      expect.objectContaining({ event: "http.finish", requestId: id, status: 201, route: "/api/tasks" }),
      expect.objectContaining({ event: "http.finish", status: 404, route: "/api/tasks/:id/workspace" }),
      expect.objectContaining({ event: "operation.error", reason: "merge_conflict" })
    ]));
  } finally {
    logs.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("bounds retained log segments and keeps the newest records", async () => {
  const dir = await mkdtemp(join(tmpdir(), "forge-diagnostics-"));
  const logs = openDiagnostics(dir, 28666, undefined, 1);
  try {
    for (let count = 0; count < 8; count++) {
      diagnostic("test", { count });
      logs.flush();
    }
    expect(await readdir(dir)).toHaveLength(5);
    expect(JSON.parse(await readFile(join(dir, "events.jsonl.4"), "utf8")).count).toBe(3);
    expect(JSON.parse(await readFile(join(dir, "events.jsonl"), "utf8")).count).toBe(7);
  } finally {
    logs.close();
    await rm(dir, { recursive: true, force: true });
  }
});
