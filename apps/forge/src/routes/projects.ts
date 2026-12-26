import { mkdir, rmdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { autonomyModes, executorTypes, taskCollaborationModes } from "@forge/db";
import { type Hono } from "hono";
import { z } from "zod";
import { getErrorMessage } from "../shared/errors.js";
import { normalizeWorkspacePathInput } from "../workspace/git-workspace.js";
import { removeWorkspace } from "../workspace/task-workspace.js";
import { strategySchema, taskCollaboratorSchema, taskEnvironment } from "./task-inputs.js";
import { type Services } from "../server/services.js";

const createProjectSchema = z.object({
  shortId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/).optional(),
  createWorkspace: z.boolean().optional(),
  name: z.string().trim().min(1),
  artifactStorageMode: z.literal("local-only").optional(),
  autonomyMode: z.enum(autonomyModes).optional(),
  dbStrategy: z.literal("sqlite").optional(),
  defaultExecutorType: z.enum(executorTypes).optional(),
  defaultLocalCliPreset: z.string().trim().nullable().optional(),
  workspacePath: z.string().trim().nullable().optional()
});

const updateProjectSchema = z.object({
  createWorkspace: z.boolean().optional(),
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

async function createProjectDirectory(name: string) {
  const root = join(homedir(), ".forge", "workspaces");
  await mkdir(root, { recursive: true, mode: 0o700 });
  const base = Array.from(name.replace(/[^\p{L}\p{N}_-]+/gu, "-")).slice(0, 48).join("");
  for (let index = 1; ; index++) {
    const directory = join(root, index === 1 ? base : `${base}-${index}`);
    try {
      await mkdir(directory, { mode: 0o700 });
      return directory;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    }
  }
}

async function saveWithWorkspace<T>(
  input: { createWorkspace?: boolean; workspacePath?: string | null; name?: string },
  save: (path: string | null | undefined) => Promise<T>
) {
  if (!input.createWorkspace) {
    return save(input.workspacePath === undefined ? undefined : normalizeWorkspacePathInput(input.workspacePath));
  }
  if (input.workspacePath) throw new Error("Choose either a new workspace or an existing directory");
  if (!input.name) throw new Error("Project name is required");
  const directory = await createProjectDirectory(input.name);
  try {
    return await save(directory);
  } catch (error) {
    await rmdir(directory).catch(() => {});
    throw error;
  }
}

export function registerProjectRoutes(api: Hono, { automations, decompositionResults, executionSettings, extensionRegistrations, projects, requirements, skills, triggers, publishers, tasks }: Services) {
  api.get("/projects", async (c) => {
    return c.json({ projects: await projects.listProjects() });
  });

  api.post("/projects", async (c) => {
    const payload = createProjectSchema.safeParse(await c.req.json().catch(() => null));

    if (!payload.success) {
      return c.json({ error: "Invalid project payload" }, 400);
    }

    try {
      let { defaultExecutorType, defaultLocalCliPreset } = payload.data;
      if (defaultExecutorType === undefined) {
        const settings = await executionSettings.getExecutionSettings();
        const activeConfig =
          settings.modelConfigs.find((config) => config.id === settings.defaultModelConfigId) ??
          settings.modelConfigs[0];
        defaultExecutorType = activeConfig?.kind ?? settings.defaultExecutorType;
        if (defaultExecutorType === "local-cli" && defaultLocalCliPreset === undefined) {
          defaultLocalCliPreset =
            activeConfig?.localCliPreset?.trim() ||
            settings.defaultLocalCliPreset?.trim() ||
            null;
        }
      }
      const project = await saveWithWorkspace(payload.data, workspacePath =>
        projects.createProject({
          ...payload.data,
          defaultExecutorType,
          defaultLocalCliPreset,
          workspacePath
        })
      );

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
      const input = { ...payload.data };
      if (input.createWorkspace && !input.name) {
        const current = (await projects.listProjects()).find(project => project.id === c.req.param("id"));
        if (!current) return c.json({ error: "Project not found" }, 404);
        input.name = current.name;
      }
      const project = await saveWithWorkspace(input, workspacePath => projects.updateProject({
        taskDefaults: payload.data.taskDefaults,
        autonomyMode: payload.data.autonomyMode,
        defaultExecutorType: payload.data.defaultExecutorType,
        defaultLocalCliPreset: payload.data.defaultLocalCliPreset,
        id: c.req.param("id"),
        name: payload.data.name,
        workspacePath
      }));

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
      if (projectTasks.some(task => task.status === "running")) {
        return c.json({ error: "Stop running tasks first." }, 409);
      }
      const projectRequirements = await requirements.listRequirements(projectId);
      if (projectRequirements.some(item => item.status === "decomposing" ||
          item.loopStatus === "running" || item.loopStatus === "waiting_human")) {
        return c.json({ error: "Stop Auto-Loop and wait for decomposition to finish first." }, 409);
      }
      for (const task of projectTasks) {
        if (task.execution?.workspace) {
          await removeWorkspace(task.execution.workspace).catch(() => undefined);
        }
        await tasks.deleteTask(task.id);
      }

      for (const requirement of projectRequirements) {
        if (requirement.workspace) {
          await removeWorkspace(requirement.workspace).catch(() => undefined);
        }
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

      const projectExtensions = await extensionRegistrations.listRegistrations(projectId);
      for (const extension of projectExtensions) {
        await extensionRegistrations.deleteRegistration(extension.id);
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
