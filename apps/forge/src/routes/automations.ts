import { randomUUID } from "node:crypto";
import {
  automationScheduleIntervalMinutes,
  automationScheduleSchema,
  automationSchedulesEqual,
  getLocalCliPreset,
  localCliPresetIds,
  normalizeAutomationSchedule
} from "@forge/core";
import type { Hono } from "hono";
import { z } from "zod";
import type { Services } from "../server/services.js";
import type { ExecutorResolver } from "../orchestration/executors.js";
import { nextAt, type createAutomations } from "../orchestration/automations.js";

const id = z.string().trim().min(1);
const command = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("save"), id: id.optional(), authorize: id.optional(),
    config: z.object({
      executorType: z.enum(["local-cli", "model-api"]).optional(),
      localCliPreset: z.enum(localCliPresetIds).nullable().optional(),
      name: id.max(120), goal: id.max(12000),
      intervalMinutes: z.number().int().min(5).max(525600).optional(),
      schedule: automationScheduleSchema.optional(),
      modelConfigId: id.nullable(), mode: z.enum(["report", "review", "execute"]),
      notify: z.enum(["always", "changes", "never"])
    }).refine(value => value.schedule !== undefined || value.intervalMinutes !== undefined, {
      message: "Schedule or intervalMinutes is required"
    })
  }),
  z.object({ op: z.literal("enable"), id, enabled: z.boolean() }),
  z.object({ op: z.literal("delete"), id }),
  z.object({ op: z.literal("run"), id }),
  z.object({ op: z.literal("read"), id }),
  z.object({
    op: z.literal("decide"), id, runId: id, key: id,
    decision: z.enum(["task", "requirement", "dismiss"]), workflowFileId: id.optional()
  })
]);

export function registerAutomationRoutes(api: Hono, services: Services & ExecutorResolver,
  scheduler: ReturnType<typeof createAutomations>) {
  const { automations, projects, executionSettings, workflowFiles, tasks, requirements } = services;
  const path = "/projects/:projectId/automations";
  const busy = new Set<string>();
  api.get(path, c => {
    const items = automations.list(c.req.param("projectId"));
    const results = items.map(item => ({
      ...item, unread: automations.unread(item.id),
      running: automations.isRunning(item.id),
      runs: c.req.query("history") === "1" ? automations.history(item.id) : []
    }));
    return c.json(results);
  });
  api.post(path, async c => {
    const projectId = c.req.param("projectId");
    const parsed = command.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Invalid automation request" }, 400);
    const input = parsed.data;
    const project = (await projects.listProjects()).find(p => p.id === projectId);
    if (!project) return c.json({ error: "Unknown project" }, 404);
    const item = automations.list(projectId).find(a => a.id === input.id);
    if (input.id && !item) return c.json({ error: "Unknown automation" }, 404);
    const lock = item?.id ?? randomUUID();
    if (busy.has(lock)) return c.json({ error: "Operation in progress" }, 409);
    busy.add(lock);
    try {
      const history = item ? automations.history(item.id) : [];
      if (history.some(r => r.status === "running") && !["read", "enable", "decide"].includes(input.op)) {
        return c.json({ error: "Automation running" }, 409);
      }
      if (input.op === "save") {
        const { config } = input;
        const settings = await executionSettings.getExecutionSettings();
        const model = settings.modelConfigs.find(m => m.id === config.modelConfigId);
        if (config.modelConfigId && !model) return c.json({ error: "Unknown model" }, 400);
        const kind = model?.kind ?? config.executorType;
        if (config.mode === "execute" && (input.authorize !== project.workspacePath || !project.workspacePath ||
          kind !== "local-cli" || !(model?.localCliPreset ?? config.localCliPreset))) {
          return c.json({ error: "Select a local CLI, workspace and authorize execution" }, 400);
        }
        const preset = model ? model.localCliPreset : config.localCliPreset ?? project.defaultLocalCliPreset ?? settings.defaultLocalCliPreset;
        if ((kind ?? project.defaultExecutorType) === "local-cli" &&
            (!project.workspacePath || !getLocalCliPreset(preset)?.readOnlyArgs)) {
          return c.json({ error: "Choose a Local CLI with read-only support and a project workspace" }, 400);
        }
        const normalizedSchedule = normalizeAutomationSchedule({
          schedule: config.schedule,
          intervalMinutes: config.intervalMinutes ?? 360
        });
        const savedConfig = {
          ...config,
          schedule: normalizedSchedule,
          intervalMinutes: automationScheduleIntervalMinutes(normalizedSchedule),
          ...(config.mode === "execute" ? { authorizedWorkspace: project.workspacePath! } : {})
        };
        const scheduleUnchanged = item &&
          automationSchedulesEqual(normalizeAutomationSchedule(item.config), normalizedSchedule);
        automations.save({ id: lock, projectId,
          config: savedConfig,
          enabled: item?.enabled ?? true,
          nextAt: scheduleUnchanged ? item.nextAt : nextAt(savedConfig) });
      } else if (item) {
        switch (input.op) {
          case "delete": automations.remove(item.id); break;
          case "enable":
            automations.save({ ...item, enabled: input.enabled, nextAt: nextAt(item.config) });
            break;
          case "run":
            if (!scheduler.start(item)) return c.json({ error: "Already running" }, 409);
            return c.json({ id: item.id }, 202);
          case "read":
            for (const run of history) if (run.unread) automations.update({ ...run, unread: false });
            break;
          case "decide": {
            const run = history.find(r => r.id === input.runId);
            const finding = run?.result.findings.find(f => f.key === input.key);
            if (!run || !finding || run.result.mode !== "review" || finding.decision) {
              return c.json({ error: "No pending proposal" }, 409);
            }
            const content = { projectId, title: finding.title, body: finding.action };
            if (input.decision === "requirement") {
              const template = input.workflowFileId && await workflowFiles.getWorkflowFileMetadata(input.workflowFileId);
              if (!template || template.templateType === "snapshot" || (template.projectId && template.projectId !== projectId)) {
                return c.json({ error: "Choose a workflow template" }, 400);
              }
              const requirement = await requirements.createRequirement({
                ...content, workflowFileId: template.id, triggerSource: "automation", externalRef: run.id
              });
              finding.targetId = requirement.id;
              services.realtimeEvents.publish({ type: "requirement.updated", requirement });
            } else if (input.decision === "task") {
              const settings = await executionSettings.getExecutionSettings();
              const [primary] = await services.resolveTaskCollaborators(settings, undefined, item.config, project);
              const task = await tasks.createDirectTask({ ...content, ...primary!.executor, collaborators: [primary!.collaborator] });
              finding.targetId = task.id;
            }
            finding.decision = input.decision;
            run.unread = run.unread && run.result.findings.some(f => !f.decision);
            automations.update(run);
            break;
          }
        }
      }
      scheduler.changed(projectId);
      return c.json({ id: lock });
    } catch {
      return c.json({ error: "Unable to save. Check the model, title and template." }, 400);
    } finally {
      busy.delete(lock);
    }
  });
}
