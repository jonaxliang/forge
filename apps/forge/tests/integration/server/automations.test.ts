import { createSqliteAutomationRepository, createInMemoryWorkflowFileRepository } from "@forge/db";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../../src/app.js";
import { readSseEvent } from "./sse-fixtures.js";

const config = {
  name: "Check", goal: "Check open issues", intervalMinutes: 360,
  mode: "review", notify: "changes", modelConfigId: null
} as const;

async function setup(enableCronScheduler = false) {
  const repo = createSqliteAutomationRepository();
  const workflowFileRepository = createInMemoryWorkflowFileRepository();
  const prompts: string[] = [];
  const app = createApp({
    enableCronScheduler,
    workflowFileRepository,
    automationRepository: repo,
    localCliExecutor: async input => {
      prompts.push(input.prompt);
      expect(input.permissionMode).toBe("default");
      expect(input.extraArgs).toContain("read-only");
      return {
        stdout: prompts.length === 3 ? "invalid" : JSON.stringify({
          summary: "Report", findings: [{ key: "issue-1", title: "Fix", action: "Add tests", decision: "task" }]
        }),
        stderr: "", exitCode: 0, durationMs: 0, command: "", args: [], trace: [], sessionId: null
      };
    }
  });
  const post = (path: string, data: unknown) => app.request(path, { method: "POST", body: JSON.stringify(data) });
  const project = await (await post("/api/projects", {
    name: "TEST-测试项目", defaultExecutorType: "local-cli", defaultLocalCliPreset: "codex", workspacePath: "/tmp"
  })).json();
  const path = "/api/projects/" + project.id + "/automations";
  const send = (data: unknown) => post(path, data);
  const { id } = await (await send({ op: "save", config })).json();
  return { app, id, repo, prompts, send, path, project, workflowFileRepository };
}

describe("project automations", () => {
  it("collapses missed intervals into one run and continues on the saved cadence", async () => {
    vi.useFakeTimers();
    try {
      const { app, repo, id, prompts } = await setup(true);
      vi.setSystemTime(Date.now() + 24 * 3600000);
      await Promise.all([app.recoverWorkflows(), app.recoverWorkflows()]);
      await vi.advanceTimersByTimeAsync(30000);
      expect(prompts).toHaveLength(1);
      const [item] = repo.due("9999");
      vi.setSystemTime(new Date(item!.nextAt));
      await vi.advanceTimersByTimeAsync(30000);
      expect(prompts).toHaveLength(2);
      expect(repo.history(id)).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("requires explicit authorization for the exact workspace and blocks changes of directory", async () => {
    const { app, id, project, repo, prompts, send } = await setup();
    const save = { op: "save", id, config: { ...config, mode: "execute", executorType: "local-cli", localCliPreset: "codex" } };
    expect((await send({ ...save, authorize: "/another" })).status).toBe(400);
    expect((await send({ ...save, authorize: project.workspacePath })).status).toBe(200);
    const response = await app.request("/api/projects/" + project.id, {
      method: "PATCH", body: JSON.stringify({ workspacePath: null })
    });
    expect(response.ok).toBe(true);
    await send({ op: "run", id });
    await vi.waitFor(() => expect(repo.history(id)[0]?.status).toBe("failed"));
    expect(prompts).toEqual([]);
  });

  it("converts a proposal into a requirement only with a valid template", async () => {
    const { id, repo, send, workflowFileRepository } = await setup();
    const template = await workflowFileRepository.createWorkflowFileMetadata({ name: "test", nodeCount: 1 });
    await send({ op: "run", id });
    await vi.waitFor(() => expect(repo.isRunning(id)).toBe(false));
    const action = { op: "decide", id, runId: repo.history(id)[0]!.id, key: "issue-1", decision: "requirement" };
    expect((await send(action)).status).toBe(400);
    expect((await send({ ...action, workflowFileId: template.id })).status).toBe(200);
    expect(repo.history(id)[0]?.result.findings[0]?.targetId).toBeTruthy();
  });

  it("isolates history, publishes updates, remembers decisions and suppresses duplicates", async () => {
    const { app, id, repo, prompts, send, path, project } = await setup();
    const reader = (await app.request("/api/events")).body!.getReader();
    expect((await send({ op: "run", id })).status).toBe(202);
    expect(await readSseEvent(reader, "automation.updated")).toMatchObject({ projectId: project.id });
    await reader.cancel();
    await vi.waitFor(() => expect(repo.history(id)[0]?.status).toBe("succeeded"));
    const run = repo.history(id)[0]!;
    expect(run.unread).toBe(true);
    expect(run.result.findings[0]?.decision).toBeUndefined();
    expect((await (await app.request(path)).json())[0].runs).toEqual([]);
    expect((await (await app.request(path + "?history=1")).json())[0].runs).toHaveLength(1);
    expect((await (await app.request("/api/projects/other/automations?history=1")).json())).toEqual([]);
    const action = { op: "decide", id, runId: run.id, key: "issue-1", decision: "task" };
    expect((await send(action)).status).toBe(200);
    expect((await send(action)).status).toBe(409);
    expect(repo.history(id)[0]?.result.findings[0]?.targetId).toBeTruthy();
    await send({ op: "run", id });
    await vi.waitFor(() => expect(repo.isRunning(id)).toBe(false));
    expect(prompts[1]).toContain('["issue-1","task"]');
    expect(repo.history(id)[0]).toMatchObject({ unread: false, result: { findings: [] } });
    await send({ op: "run", id });
    await vi.waitFor(() => expect(repo.history(id)[0]?.status).toBe("failed"));
    expect(repo.unread(id)).toBe(1);
    await send({ op: "read", id });
    expect(repo.unread(id)).toBe(0);
    await send({ op: "delete", id });
    expect(repo.history(id)).toEqual([]);
  });

  it("rejects invalid schedules and unauthorized execution, respects pause and resume", async () => {
    const { send, repo, id } = await setup();
    for (const patch of [{ intervalMinutes: 0 }, { mode: "execute" }, { goal: " " }]) {
      expect((await send({ op: "save", id, config: { ...config, ...patch } })).status).toBe(400);
    }
    await send({ op: "enable", id, enabled: false });
    expect(repo.due("9999")).toHaveLength(0);
    await send({ op: "enable", id, enabled: true });
    expect(repo.due("9999")).toHaveLength(1);
  });

  it("supports any read-only capable Local CLI and rejects presets without read-only support", async () => {
    const repo = createSqliteAutomationRepository();
    const calls: Array<{ presetId: string; permissionMode?: string; extraArgs?: string }> = [];
    const app = createApp({
      enableCronScheduler: false,
      automationRepository: repo,
      localCliExecutor: async input => {
        calls.push({ presetId: input.presetId, permissionMode: input.permissionMode, extraArgs: input.extraArgs });
        return {
          stdout: JSON.stringify({ summary: "OK", findings: [] }),
          stderr: "", exitCode: 0, durationMs: 0, command: "", args: [], trace: [], sessionId: null
        };
      }
    });
    const post = (path: string, data: unknown) => app.request(path, { method: "POST", body: JSON.stringify(data) });
    const project = await (await post("/api/projects", {
      name: "TEST-测试项目", defaultExecutorType: "local-cli", defaultLocalCliPreset: "trae", workspacePath: "/tmp"
    })).json();
    const path = "/api/projects/" + project.id + "/automations";

    const unsupported = await post(path, {
      op: "save",
      config: { ...config, executorType: "local-cli", localCliPreset: "agy" }
    });
    expect(unsupported.status).toBe(400);
    expect(await unsupported.json()).toEqual({ error: "Choose a Local CLI with read-only support and a project workspace" });

    const created = await post(path, {
      op: "save",
      config: { ...config, executorType: "local-cli", localCliPreset: "trae" }
    });
    expect(created.status).toBe(200);
    const { id } = await created.json();
    await post(path, { op: "run", id });
    await vi.waitFor(() => expect(repo.history(id)[0]?.status).toBe("succeeded"));
    expect(calls[0]).toEqual({ presetId: "trae", permissionMode: "default", extraArgs: "--sandbox read-only" });

    const updated = await post(path, {
      op: "save", id, authorize: "/tmp",
      config: { ...config, mode: "execute", executorType: "local-cli", localCliPreset: "trae" }
    });
    expect(updated.status).toBe(200);
    await post(path, { op: "run", id });
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toEqual({ presetId: "trae", permissionMode: "auto-approve", extraArgs: undefined });
  });

  it("supports daily and weekly schedules, preserves nextAt on non-schedule edits, and rejects invalid schedules", async () => {
    vi.useFakeTimers();
    try {
      // 2026-04-06 is Monday. 00:30 UTC = 08:30 Asia/Shanghai
      vi.setSystemTime(Date.parse("2026-04-06T00:30:00.000Z"));
      const { app, send, path, id } = await setup();

      const savedDaily = await send({
        op: "save",
        id,
        config: {
          name: "Morning check",
          goal: "Review daily diff",
          schedule: { kind: "daily", hour: 9, minute: 0, timeZone: "Asia/Shanghai" },
          mode: "review",
          notify: "changes",
          modelConfigId: null
        }
      });
      expect(savedDaily.status).toBe(200);
      let [item] = await (await app.request(path)).json();
      expect(item.nextAt).toBe("2026-04-06T01:00:00.000Z");
      expect(item.config.schedule).toEqual({
        kind: "daily", hour: 9, minute: 0, timeZone: "Asia/Shanghai"
      });

      // Editing only the name preserves nextAt
      vi.setSystemTime(Date.parse("2026-04-06T00:45:00.000Z"));
      await send({
        op: "save",
        id,
        config: {
          name: "Renamed morning check",
          goal: "Review daily diff",
          schedule: { kind: "daily", hour: 9, minute: 0, timeZone: "Asia/Shanghai" },
          mode: "review",
          notify: "changes",
          modelConfigId: null
        }
      });
      [item] = await (await app.request(path)).json();
      expect(item.nextAt).toBe("2026-04-06T01:00:00.000Z");

      // Switching to weekly Wed/Fri 09:30 recomputes nextAt to Wed 2026-04-08 01:30 UTC
      await send({
        op: "save",
        id,
        config: {
          name: "Weekly check",
          goal: "Review weekly diff",
          schedule: { kind: "weekly", days: [5, 3], hour: 9, minute: 30, timeZone: "Asia/Shanghai" },
          mode: "report",
          notify: "always",
          modelConfigId: null
        }
      });
      [item] = await (await app.request(path)).json();
      expect(item.nextAt).toBe("2026-04-08T01:30:00.000Z");
      expect(item.config.schedule.days).toEqual([3, 5]);

      for (const badSchedule of [
        { kind: "interval", every: 2, unit: "minute" },
        { kind: "weekly", days: [], hour: 9, minute: 0 },
        { kind: "daily", hour: 25, minute: 0 },
        { kind: "daily", hour: 9, minute: 0, timeZone: "Mars/Olympus" }
      ]) {
        const res = await send({
          op: "save",
          id,
          config: {
            name: "Bad",
            goal: "Check",
            schedule: badSchedule,
            mode: "review",
            notify: "changes",
            modelConfigId: null
          }
        });
        expect(res.status).toBe(400);
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
