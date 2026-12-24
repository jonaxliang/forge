import { parseWorkflowFile, readLegacyWorkflowScope } from "@forge/core";
import { TaskGenerationConflictError, executorTypes, type Task } from "@forge/db";
import { type Hono } from "hono";
import { z } from "zod";
import { getErrorMessage } from "../shared/errors.js";
import { isTaskWorkflowDefinition, parseRunnableWorkflowDefinition } from "../orchestration/workflow-definition.js";
import { buildDynamicWorkflow } from "../orchestration/dynamic-workflow.js";
import { plannedTasksSchema } from "../execution/planning.js";
import { isModelConfigured } from "../execution/providers.js";
import { type ExecutorResolver } from "../orchestration/executors.js";
import { type Services } from "../server/services.js";
import { type RequirementLoop } from "../orchestration/requirements.js";

const createRequirementSchema = z.object({
  autoLoop: z.boolean().optional(),
  externalRef: z.string().trim().nullable().optional(),
  projectId: z.string().trim().min(1).nullable().optional(),
  title: z.string().trim().min(1),
  body: z.string().trim().min(1),
  triggerSource: z.string().trim().nullable().optional(),
  workflowSource: z.string().trim().min(1).optional(),
  workflowMode: z.enum(["dynamic", "predefined"]).optional(),
  workflowFileId: z.string().trim().min(1).optional()
});

const updateRequirementSchema = z.object({
  body: z.string().trim().min(1),
  title: z.string().trim().min(1)
});

const startRequirementDecompositionSchema = z.object({
  executorType: z.enum(executorTypes).optional(),
  localCliPreset: z.string().trim().nullable().optional()
});

function isTaskExecutionFinished(task: Task) {
  return task.status === "pending_acceptance" || task.status === "completed";
}

function getFinalTaskForRequirement(tasks: Task[]) {
  const pendingTasks = new Map(tasks.map((task) => [task.id, task]));
  const orderedTaskIds: string[] = [];

  while (pendingTasks.size > 0) {
    const nextTask = tasks.find(
      (task) =>
        pendingTasks.has(task.id) &&
        task.dependsOn.every((dependencyId) => !pendingTasks.has(dependencyId))
    );

    if (!nextTask) {
      orderedTaskIds.push(...pendingTasks.keys());
      break;
    }

    orderedTaskIds.push(nextTask.id);
    pendingTasks.delete(nextTask.id);
  }

  const finalTaskId = orderedTaskIds.at(-1);

  return finalTaskId
    ? tasks.find((task) => task.id === finalTaskId) ?? null
    : null;
}

export function registerRequirementRoutes(api: Hono, {
    workflowFiles,
    workflowRuns,
    executionSettings,
    decompositionResults,
    projects,
    requirements,
    realtimeEvents,
    tasks,
    getExecutorAssignment,
    getProjectDefaults,
    generateTasks,
    driveRequirementAutoLoop,
    getRequirementWorkflowFile,
    startModelDecompositionRun
  }: Services & ExecutorResolver & RequirementLoop) {
  api.get("/requirements", async (c) => {
    return c.json({ requirements: await requirements.listRequirements() });
  });

  api.post("/requirements", async (c) => {
    const payload = createRequirementSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid requirement payload" }, 400);
    }

    let requirement;

    try {
      const { workflowMode, workflowFileId, workflowSource } = payload.data;
      if (workflowSource && (workflowMode !== "predefined" || workflowFileId || readLegacyWorkflowScope(workflowSource) !== "task")) {
        return c.json({ error: "Invalid workflow source" }, 400);
      }
      if (workflowMode === "dynamic" ? workflowFileId !== undefined : !workflowFileId && !workflowSource) {
        return c.json({ error: "Invalid workflow selection" }, 400);
      }
      let id = workflowFileId ?? "";
      const selected = id ? await workflowFiles.getWorkflowFileMetadata(id) : null;
      if (selected?.templateType === "snapshot" || (selected?.projectId && selected.projectId !== payload.data.projectId)) {
        return c.json({ error: "Workflow file was not found" }, 404);
      }
      if (workflowMode === "predefined") {
        const definition = workflowSource ? JSON.stringify({ ...parseWorkflowFile(workflowSource), scope: "task" }) : selected?.definition;
        if (!definition || !isTaskWorkflowDefinition(definition)) {
          return c.json({ error: "Task Workflow File must declare scope: task" }, 400);
        }
        const workflow = parseRunnableWorkflowDefinition(definition);
        const snapshot = await workflowFiles.createWorkflowFileMetadata({
          name: workflow.name, definition: JSON.stringify({ ...workflow, scope: "task" }), nodeCount: workflow.nodes.length,
          templateType: "snapshot", projectId: payload.data.projectId
        });
        id = snapshot.id;
      }
      requirement = await requirements.createRequirement({
        ...payload.data, autoLoop: workflowMode ? false : payload.data.autoLoop, workflowFileId: id
      });
    } catch (error) {
      const message = getErrorMessage(error);

      return c.json(
        { error: message },
        message.toLowerCase().includes("already exists") ? 409 : 400
      );
    }

    return c.json(
      {
        decompositionResult: null,
        requirement
      },
      201
    );
  });

  api.get("/requirements/:id/snapshot", async c => {
    const owner = await requirements.getRequirement(c.req.param("id"));
    if (!owner || (owner.projectId ?? "") !== (c.req.query("projectId") ?? "")) {
      return c.json({ error: "Snapshot not found" }, 404);
    }
    let id = owner.workflowFileId;
    if (!owner.workflowMode) {
      const runId = c.req.query("runId");
      const run = runId && await workflowRuns.getWorkflowRun(runId);
      if (!run || (await tasks.getTask(run.taskId))?.requirementId !== owner.id) {
        return c.json({ error: "Snapshot not found" }, 404);
      }
      id = run.workflowFileId;
    }
    const file = await workflowFiles.getWorkflowFileMetadata(id);
    if (file?.templateType !== "snapshot" || (file.projectId ?? null) !== owner.projectId) return c.json({ error: "Snapshot not found" }, 404);
    return c.json({ workflowFile: file });
  });

  api.post("/requirements/:id/template", async c => {
    const payload = z.object({
      name: z.string().trim().min(1).max(100),
      shared: z.boolean().default(false),
      workflowFileId: z.string().min(1)
    }).strict().safeParse(await c.req.json().catch(() => null));
    if (!payload.success) return c.json({ error: "Invalid template" }, 400);
    const requirement = await requirements.getRequirement(c.req.param("id"));
    if (requirement?.workflowMode !== "dynamic" || requirement.status !== "completed" ||
        requirement.workflowFileId !== payload.data.workflowFileId || (!payload.data.shared && !requirement.projectId)) {
      return c.json({ error: "Expected an accepted dynamic workflow" }, 409);
    }
    const snapshot = await workflowFiles.getWorkflowFileMetadata(requirement.workflowFileId);
    if (snapshot?.templateType !== "snapshot") return c.json({ error: "Missing snapshot" }, 409);
    const { name, shared } = payload.data;
    const projectId = shared ? null : requirement.projectId;
    try {
      const files = await workflowFiles.listWorkflowFileMetadata(projectId ?? undefined);
      if (files.some(file => (file.projectId ?? null) === projectId && file.name === name)) {
        return c.json({ error: "Template name already exists" }, 409);
      }
      const steps = parseRunnableWorkflowDefinition(snapshot.definition).nodes.map(node => node.type);
      const workflow = buildDynamicWorkflow(steps, name);
      const workflowFile = await workflowFiles.createWorkflowFileMetadata({
        projectId, name, definition: JSON.stringify(workflow), nodeCount: steps.length, templateType: "custom"
      });
      return c.json({ workflowFile }, 201);
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  api.patch("/requirements/:id", async (c) => {
    const payload = updateRequirementSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid requirement payload" }, 400);
    }

    try {
      return c.json(
        await requirements.updateRequirement({
          body: payload.data.body,
          id: c.req.param("id"),
          title: payload.data.title
        })
      );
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

  api.post("/requirements/:id/acceptance", async (c) => {
    const requirementId = c.req.param("id");

    try {
      const requirement = await requirements.getRequirement(requirementId);

      if (!requirement) {
        return c.json({ error: "Requirement not found" }, 404);
      }

      const linkedTasks = await tasks.listTasksForRequirement(requirement.id);

      if (linkedTasks.length === 0) {
        return c.json({ error: "Requirement has no linked Tasks" }, 409);
      }

      const unfinishedTaskCount = linkedTasks.filter(
        (task) => !isTaskExecutionFinished(task)
      ).length;

      if (unfinishedTaskCount > 0) {
        return c.json(
          {
            error: `${unfinishedTaskCount} linked Task${
              unfinishedTaskCount === 1 ? "" : "s"
            } unfinished`
          },
          409
        );
      }

      const finalTask = getFinalTaskForRequirement(linkedTasks);

      if (!finalTask) {
        return c.json({ error: "Final Task not found" }, 409);
      }

      const input = z.object({
        versions: z.array(z.object({
          taskId: z.string().min(1), updatedAt: z.string().min(1), runId: z.string().min(1)
        })).min(1).optional()
      }).strict().safeParse(c.req.raw.body ? await c.req.json().catch(() => null) : {});
      if (!input.success) return c.json({ error: "Invalid acceptance request" }, 400);
      const result = await tasks.acceptDelivery({ requirementId, automatic: false, versions: input.data.versions });
      if (!result) return c.json({ error: "Delivery changed or incomplete. Refresh before acceptance." }, 409);
      return c.json({
        requirement: result.requirement,
        task: result.tasks.find(task => task.id === finalTask.id),
        tasks: result.tasks
      });
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  api.get("/projects/:projectId/requirements/trash", async (c) => {
    if (!(await projects.listProjects()).some(project => project.id === c.req.param("projectId"))) {
      return c.json({ error: "Project not found" }, 404);
    }
    const deleted = await requirements.listDeletedRequirements(c.req.param("projectId"));
    return c.json({ requirements: deleted.map(({ id, title, deletedAt }) => ({ id, title, deletedAt })) });
  });

  api.post("/projects/:projectId/requirements/:id/restore", async (c) => {
    try {
      if (!(await projects.listProjects()).some(project => project.id === c.req.param("projectId"))) {
        return c.json({ error: "Project not found" }, 404);
      }
      const requirement = await requirements.restoreRequirement(c.req.param("projectId"), c.req.param("id"));
      if (!requirement) return c.json({ error: "Deleted Requirement not found" }, 404);
      for (const task of await tasks.listTasksForRequirement(requirement.id)) {
        realtimeEvents.publish({ type: "task.restored", task });
      }
      return c.json({ requirement });
    } catch (error) {
      const message = getErrorMessage(error);
      return c.json({ error: message }, message.includes("already exists") ? 409 : 500);
    }
  });

  api.delete("/requirements/:id", async (c) => {
    const requirementId = c.req.param("id");

    try {
      const taskIds = await requirements.deleteRequirement(requirementId);
      realtimeEvents.publish({ type: "tasks.deleted", requirementId, taskIds });

      return c.body(null, 204);
    } catch (error) {
      const message = getErrorMessage(error);
      return c.json({ error: message }, message.includes("not found") ? 404 : 409);
    }
  });

  api.post("/requirements/:id/auto-loop/start", async (c) => {
    const requirement = await requirements.getRequirement(c.req.param("id"));

    if (!requirement) {
      return c.json({ error: "Requirement not found" }, 404);
    }

    if (requirement.status === "completed") return c.json({ requirement });
    try {
      await requirements.updateRequirementLoop({
        autoLoop: !requirement.workflowMode,
        id: requirement.id,
        loopStatus: "running"
      });
      const updated = await driveRequirementAutoLoop(requirement.id);
      return c.json({ requirement: updated });
    } catch (error) {
      await requirements.updateRequirementLoop({
        autoLoop: false,
        id: requirement.id,
        loopStatus: "failed"
      });
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  api.post("/requirements/:id/auto-loop/stop", async (c) => {
    const requirement = await requirements.getRequirement(c.req.param("id"));

    if (!requirement) {
      return c.json({ error: "Requirement not found" }, 404);
    }

    const updated = await requirements.updateRequirementLoop({
      autoLoop: false,
      id: requirement.id,
      loopStatus: "stopped"
    });
    realtimeEvents.publish({
      requirement: updated,
      type: "requirement.updated"
    });
    return c.json({ requirement: updated });
  });

  api.post("/requirements/:id/reset", async (c) => {
    const requirementId = c.req.param("id");

    try {
      const requirement = await requirements.updateRequirementStatus({
        errorMessage: null,
        id: requirementId,
        status: "init"
      });

      await decompositionResults.deleteDecompositionResultForRequirement(
        requirementId
      );
      await tasks.deleteTasksForRequirement(requirementId);

      return c.json({ requirement });
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 404);
    }
  });

  api.post("/requirements/:id/decomposition-result", async (c) => {
    const payload = startRequirementDecompositionSchema.safeParse(
      await c.req.json().catch(() => ({}))
    );

    if (!payload.success) {
      return c.json({ error: "Invalid requirement decomposition payload" }, 400);
    }

    const requirement = await requirements.getRequirement(c.req.param("id"));

    if (!requirement) {
      return c.json({ error: "Requirement not found" }, 404);
    }

    const existingTasks = await tasks.listTasksForRequirement(requirement.id);

    if (existingTasks.length > 0) {
      return c.json({ error: "Requirement already has generated tasks" }, 409);
    }

    try {
      const workflowFile = await getRequirementWorkflowFile(requirement);
      const settings = await executionSettings.getExecutionSettings();
      const projectDefaults = await getProjectDefaults(requirement);
      const executor = await getExecutorAssignment(
        settings,
        payload.data,
        projectDefaults
      );

      if (executor.executorType === "model-api" && !isModelConfigured(settings)) {
        throw new Error("Model configuration is required before decomposing requirements");
      }

      const updatedRequirement = await requirements.updateRequirementStatus({
        errorMessage: null,
        id: requirement.id,
        status: "decomposing"
      });

      await startModelDecompositionRun({
        executor,
        requirement,
        settings,
        workflowFile
      });

      return c.json(
        {
          decompositionResult: null,
          estimatedSeconds: 20,
          executor,
          requirement: updatedRequirement
        },
        202
      );
    } catch (error) {
      const message = getErrorMessage(error);
      const failedRequirement = await requirements.updateRequirementStatus({
        errorMessage: message,
        id: requirement.id,
        status: "decomposition_failed"
      });

      return c.json(
        {
          decompositionResult: null,
          error: message,
          requirement: failedRequirement
        },
        400
      );
    }
  });

  api.get("/decomposition-results", async (c) => {
    const ids = (await requirements.listRequirements()).map(({ id }) => id);
    return c.json({
      decompositionResults: await decompositionResults.listDecompositionResults(ids)
    });
  });

  api.patch("/decomposition-results/:id", async (c) => {
    const payload = plannedTasksSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid decomposition result payload" }, 400);
    }

    try {
      return c.json({
        decompositionResult:
          await decompositionResults.updateDecompositionResult({
            id: c.req.param("id"),
            items: payload.data.tasks.map((task, index) => ({
              body: task.body,
              dependsOn: task.dependsOn ?? [],
              orderOnly: task.orderOnly,
              executorLabel:
                task.executorLabel ??
                (task.executorType === "local-cli" ? "Local CLI" : "Model API"),
              executorType: task.executorType ?? "model-api",
              id: task.id ?? `item_${index + 1}`,
              sortOrder: index,
              title: task.title
            })),
            summary: payload.data.summary ?? ""
          })
      });
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 404);
    }
  });

  api.post("/decomposition-results/:id/generate-tasks", async (c) => {
    const decompositionResult = await decompositionResults.getDecompositionResult(
      c.req.param("id")
    );

    if (!decompositionResult) {
      return c.json({ error: "Decomposition result not found" }, 404);
    }

    try {
      return c.json(await generateTasks(decompositionResult), 201);
    } catch (error) {
      if (error instanceof TaskGenerationConflictError) {
        return c.json({ error: error.message }, 409);
      }
      throw error;
    }
  });
}
