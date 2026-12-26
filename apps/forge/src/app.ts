import { createAutomations } from "./orchestration/automations.js";
import { registerAutomationRoutes } from "./routes/automations.js";
import { createHealthPayload } from "@forge/core";
import { Hono } from "hono";
import { matchedRoutes } from "hono/route";
import { randomUUID } from "node:crypto";
import { diagnostic, recordFailure, requestContext } from "./shared/diagnostics.js";
import { registerTaskReadRoutes } from "./routes/task-reads.js";
import { registerWorkflowFileRoutes } from "./routes/workflow-files.js";
import { registerWorkspaceRoutes } from "./routes/workspaces.js";
import { createExecutorResolver } from "./orchestration/executors.js";
import { registerApiAccess, registerWebRoutes } from "./server/http.js";
import { type AppDependencies, createServices } from "./server/services.js";
import { createWorkflowStarter } from "./orchestration/workflow-start.js";
import { createRecovery } from "./orchestration/recovery.js";
import { instanceLifecycle, registerInstanceRoutes } from "./server/instances.js";
import { createRequirementLoop } from "./orchestration/requirements.js";
import { createWorkflowEvents } from "./orchestration/events.js";
import { createTriggerScheduler } from "./integrations/triggers.js";
import { registerSettingsRoutes } from "./routes/settings.js";
import { registerIntegrationRoutes } from "./routes/integrations.js";
import { registerProjectRoutes } from "./routes/projects.js";
import { registerSkillRoutes } from "./routes/skills.js";
import { registerExtensionRoutes } from "./routes/extensions.js";
import { registerRequirementRoutes } from "./routes/requirements.js";
import { registerTaskRoutes } from "./routes/tasks.js";
import { registerDirectTaskRoutes } from "./routes/direct-task.js";
import { registerWorkflowRunRoutes } from "./routes/workflow-runs.js";

export { buildRequirementPlanningRequest } from "./execution/planning.js";
export { buildTaskWorkflowNodeExecutionRequest } from "./execution/workflow-executor.js";

export function createApp(options: AppDependencies = {}) {
  const { apiToken, requireApiToken = false, webAssetsRoot, releaseAssetsRoot } = options;
  const app = new Hono();
  const api = new Hono();
  const normalizedApiToken = apiToken?.trim() ?? "";

  if (requireApiToken && !normalizedApiToken) {
    throw new Error("An API token is required when remote API authentication is enabled");
  }

  const services = createServices(options, event => events.handleWorkflowRunnerEvent(event));
  const { tasks, workflowRuns, requirements, workflowFiles, projects, realtimeEvents } = services;
  const resolved = { ...services, ...createExecutorResolver(services) };
  const workflows = { ...resolved, ...createWorkflowStarter(resolved) };
  const loop = { ...workflows, ...createRequirementLoop(workflows) };
  const events = createWorkflowEvents(
    loop,
    async taskId =>
      api.request(`/tasks/${taskId}/run`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ consumePending: true })
      }),
    async (taskId, complete) => {
      const applied = await api.request(`/tasks/${taskId}/workspace`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "apply" })
      });
      if (applied.ok && complete) {
        await api.request(`/tasks/${taskId}/acceptance`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({})
        });
      }
      return applied;
    }
  );
  const scheduler = createTriggerScheduler(loop);
  const { recoverWorkflows } = createRecovery(loop);

  const automations = createAutomations(resolved);

  app.use("*", async (c, next) => {
    const requestId = randomUUID();
    const start = performance.now();
    return requestContext.run({ requestId }, async () => {
      c.header("X-Request-Id", requestId);
      const route = matchedRoutes(c).find(r => r.method === c.req.method)?.path ?? "*";
      const method = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(c.req.method)
        ? c.req.method : "OTHER";
      const target = /^\/api\/(?:tasks|projects|requirements|workflow-runs)\/((?:tsk|proj|req|wfr)_[a-f0-9-]{36})(?:\/|$)/.exec(c.req.path)?.[1];
      const fields = { method, route, target };
      if (method !== "GET") diagnostic("http.start", fields);
      await next();
      if (c.error) recordFailure("http.error", c.error);
      diagnostic("http.finish", { ...fields, status: c.res.status, durationMs: Math.round(performance.now() - start) });
    });
  });
  registerApiAccess(app, requireApiToken, normalizedApiToken);
  registerInstanceRoutes(api, services);
  api.use("*", async (c, next) => {
    await next();
    if (c.res.ok && ["POST", "PATCH", "PUT", "DELETE"].includes(c.req.method) &&
        /^\/(?:api\/)?(?:projects|execution-settings|skills|extensions|workflow-files|requirements|decomposition-results)(?:\/|$)/.test(c.req.path)) {
      realtimeEvents.publish({ type: "workspace.updated" });
    }
  });
  api.get("/events", (c) => {
    return new Response(realtimeEvents.createStream(c.req.raw.signal), {
      headers: {
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "content-type": "text/event-stream; charset=utf-8",
        "x-accel-buffering": "no"
      }
    });
  });

  api.get("/health", (c) => c.json(createHealthPayload()));

  registerAutomationRoutes(api, resolved, automations);
  registerSettingsRoutes(api, services);
  registerIntegrationRoutes(api, { ...services, ...scheduler });
  registerProjectRoutes(api, services);
  registerWorkspaceRoutes(api, projects);
  registerWorkflowFileRoutes(api, workflowFiles);
  registerSkillRoutes(api, services);
  registerExtensionRoutes(api, services);
  registerRequirementRoutes(api, loop);
  registerTaskReadRoutes(api, tasks, workflowRuns, requirements);
  registerTaskRoutes(api, resolved);
  const retryDirectNode = registerDirectTaskRoutes(api, resolved);
  registerWorkflowRunRoutes(api, workflows, retryDirectNode);

  app.route("/api", api);
  app.all("/api/*", (c) => c.json({ error: "API route not found" }, 404));
  registerWebRoutes(app, requireApiToken, normalizedApiToken, releaseAssetsRoot, webAssetsRoot);

  return Object.assign(app, instanceLifecycle(services, recoverWorkflows, scheduler, automations, !!options.enableCronScheduler));
}
