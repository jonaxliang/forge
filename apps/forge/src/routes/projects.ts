import { autonomyModes, executorTypes, taskCollaborationModes } from "@forge/db";
import { type Hono } from "hono";
import { z } from "zod";
import { getErrorMessage } from "../shared/errors.js";
import { normalizeWorkspacePathInput } from "../workspace/git-workspace.js";
import { strategySchema, taskCollaboratorSchema, taskEnvironment } from "./task-inputs.js";
import { type Services } from "../server/services.js";

const createProjectSchema = z.object({
  name: z.string().trim().min(1),
  artifactStorageMode: z.literal("local-only").optional(),
  autonomyMode: z.enum(autonomyModes).optional(),
  dbStrategy: z.literal("sqlite").optional(),
  defaultExecutorType: z.enum(executorTypes).optional(),
  defaultLocalCliPreset: z.string().trim().nullable().optional(),
  workspacePath: z.string().trim().nullable().optional()
});

const updateProjectSchema = z.object({
  taskDefaults: z.object({
    ...taskEnvironment,
    strategy: strategySchema,
    isolated: z.boolean(),
    commands: z.string(),
    models: z.array(z.string().min(1)),
    collaborators: z.array(taskCollaboratorSchema.required({ id: true, label: true })).optional(),
    mode: z.enum(taskCollaborationModes)
  }).optional(),
  name: z.string().trim().min(1).optional(),
  autonomyMode: z.enum(autonomyModes).optional(),
  defaultExecutorType: z.enum(executorTypes).optional(),
  defaultLocalCliPreset: z.string().trim().nullable().optional(),
  workspacePath: z.string().trim().nullable().optional()
});

export function registerProjectRoutes(api: Hono, { automations, decompositionResults, projects, requirements, skills, triggers, publishers, tasks }: Services) {
  api.get("/projects", async (c) => {
    return c.json({ projects: await projects.listProjects() });
  });

  api.post("/projects", async (c) => {
    const payload = createProjectSchema.safeParse(await c.req.json().catch(() => null));

    if (!payload.success) {
      return c.json({ error: "Invalid project payload" }, 400);
    }

    try {
      const project = await projects.createProject({
        ...payload.data,
        workspacePath:
          payload.data.workspacePath === undefined
            ? undefined
            : normalizeWorkspacePathInput(payload.data.workspacePath)
      });

      return c.json(project, 201);
    } catch (error) {
      const message = getErrorMessage(error);

      return c.json(
        { error: message },
        message.toLowerCase().includes("already exists") ? 409 : 400
      );
    }
  });

  api.patch("/projects/:id", async (c) => {
    const payload = updateProjectSchema.safeParse(await c.req.json().catch(() => null));

    if (!payload.success) {
      return c.json({ error: "Invalid project payload" }, 400);
    }

    try {
      const project = await projects.updateProject({
        taskDefaults: payload.data.taskDefaults,
        autonomyMode: payload.data.autonomyMode,
        defaultExecutorType: payload.data.defaultExecutorType,
        defaultLocalCliPreset: payload.data.defaultLocalCliPreset,
        id: c.req.param("id"),
        name: payload.data.name,
        workspacePath:
          payload.data.workspacePath === undefined
            ? undefined
            : normalizeWorkspacePathInput(payload.data.workspacePath)
      });

      return c.json(project);
    } catch (error) {
      const message = getErrorMessage(error);
      const status = message.toLowerCase().includes("already exists")
        ? 409
        : message.toLowerCase().includes("not found")
          ? 404
          : 400;

      return c.json({ error: message }, status);
    }
  });

  api.delete("/projects/:id", async (c) => {
    const projectId = c.req.param("id");
    const existing = (await projects.listProjects()).find(
      (candidate) => candidate.id === projectId
    );

    if (!existing) {
      return c.json({ error: `Project not found: ${projectId}` }, 404);
    }

    try {
      const scheduled = automations.list(projectId);
      if (scheduled.some(item => automations.isRunning(item.id))) {
        return c.json({ error: "Automation running" }, 409);
      }
      const projectTasks = await tasks.listTasks(projectId);
      if (projectTasks.some(task => task.execution?.workspace || task.status === "running")) {
        return c.json({ error: "Stop running tasks and remove isolated worktrees first." }, 409);
      }
      const projectRequirements = await requirements.listRequirements(projectId);
      if (projectRequirements.some(item => item.status === "decomposing" ||
          item.loopStatus === "running" || item.loopStatus === "waiting_human")) {
        return c.json({ error: "Stop Auto-Loop and wait for decomposition to finish first." }, 409);
      }
      for (const task of projectTasks) {
        await tasks.deleteTask(task.id);
      }

      for (const requirement of projectRequirements) {
        await decompositionResults.deleteDecompositionResultForRequirement(
          requirement.id
        );
        await requirements.deleteRequirement(requirement.id);
      }

      const projectSkills = (await skills.listSkills(projectId)).filter(
        (skill) => skill.projectId === projectId
      );
      for (const skill of projectSkills) {
        await skills.deleteSkill(skill.id);
      }

      const projectTriggerList = await triggers.listTriggers(projectId);
      for (const trigger of projectTriggerList) {
        await triggers.deleteTrigger(trigger.id);
      }

      const projectPublisherList = await publishers.listPublishers(projectId);
      for (const publisher of projectPublisherList) {
        await publishers.deletePublisher(publisher.id);
      }

      await projects.deleteProject(projectId);
      for (const item of scheduled) automations.remove(item.id);

      return c.body(null, 204);
    } catch (error) {
      const message = getErrorMessage(error);
      const status = message.toLowerCase().includes("not found") ? 404 : 400;

      return c.json({ error: message }, status);
    }
  });
}
