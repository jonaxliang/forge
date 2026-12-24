import type { Hono } from "hono";
import { diagnostic, recordFailure } from "../shared/diagnostics.js";
import type { Services } from "./services.js";
import { recoverInterruptedTasks } from "../orchestration/recovery.js";
import type { TriggerScheduler } from "../integrations/triggers.js";
import type { createAutomations } from "../orchestration/automations.js";

export function registerInstanceRoutes(api: Hono, { coordinator, tasks }: Services) {
  if (coordinator) {
    api.get("/instance", c => c.json({ port: coordinator.port, busy: coordinator.busy() }));
    api.use("/tasks/:instanceTask/*", async (c, next) => {
      if (c.req.method === "GET" || c.req.path.endsWith("/workflow-runs")) return next();
      const id = c.req.param("instanceTask");
      const key = "task:" + id;
      if (!coordinator.enter(key)) {
        return c.json({ error: "Task in use on port " + (coordinator.owner(key)?.port ?? coordinator.port) }, 409);
      }
      try {
        await next();
      } finally {
        coordinator.leave(key, (await tasks.getTask(id))?.status === "running");
      }
    });
    api.use("/requirements/:instanceRequirement/*", async (c, next) => {
      if (c.req.method === "GET") return next();
      const id = c.req.param("instanceRequirement");
      const key = "requirement:" + id;
      if (coordinator.owner("planning:" + id) || !coordinator.enter(key)) {
        return c.json({ error: "Requirement is already in use" }, 409);
      }
      try { await next(); } finally { coordinator.leave(key); }
    });
  }
}

export function instanceLifecycle(
  services: Services, recoverWorkflows: () => Promise<void>,
  scheduler: TriggerScheduler, automations: ReturnType<typeof createAutomations>, scheduled: boolean
) {
  const { coordinator, tasks, workflowRuns, realtimeEvents } = services;
  const timers: NodeJS.Timeout[] = [];
  async function recover() {
    diagnostic("recovery.start");
    if (coordinator) await recoverInterruptedTasks(tasks, workflowRuns, coordinator);
    await recoverWorkflows();
    if (scheduled) {
      const claimed: string[] = [];
      try {
        services.automations.recover(id => {
          if (!coordinator) return true;
          const key = "automation:" + id;
          if (!coordinator.claim(key)) return false;
          claimed.push(key);
          return true;
        });
      } finally {
        for (const key of claimed) coordinator?.release(key);
      }
      automations.tick();
    }
    diagnostic("recovery.finish");
  }
  async function initialize() {
    coordinator?.heartbeat();
    let leader = !coordinator || coordinator.claim("scheduler");
    if (leader) await recover();
    if (coordinator) {
      let recovering = false;
      let pending = false;
      timers.push(setInterval(() => {
        try {
          const { changed, departed } = coordinator.heartbeat();
          if (changed) realtimeEvents.publish({ type: "instance.changed" });
          pending ||= departed;
          if (recovering || (leader && !pending)) return;
          if (!leader && !coordinator.claim("scheduler")) return;
          leader = true;
          pending = false;
          recovering = true;
          void recover().catch(error => {
            pending = true;
            recordFailure("recovery.failed", error);
            console.error("Instance recovery failed", error);
          })
            .finally(() => { recovering = false; });
        } catch (error) {
          recordFailure("heartbeat.failed", error);
          console.error("Instance heartbeat failed", error);
        }
      }, 1000).unref());
    }
    if (scheduled) {
      timers.push(setInterval(() => {
        if (!leader) return;
        void scheduler.runDueCronTriggers();
        automations.tick();
      }, 30000).unref());
    }
  }
  let recovery: Promise<void> | undefined;
  return {
    recoverWorkflows: () => recovery ??= initialize(),
    closeInstances() {
      for (const timer of timers) clearInterval(timer);
      coordinator?.close();
    }
  };
}
