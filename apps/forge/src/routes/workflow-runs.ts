import { type Task } from "@forge/db";
import { type Hono, type Context } from "hono";
import { z } from "zod";
import { getErrorMessage } from "../shared/errors.js";
import { parseRunnableWorkflowDefinition } from "../orchestration/workflow-definition.js";
import { type ExecutorResolver } from "../orchestration/executors.js";
import { type Services } from "../server/services.js";
import type { registerDirectTaskRoutes } from "./direct-task.js";
import { nodeExecutorAssignmentSchema, type WorkflowStarter } from "../orchestration/workflow-start.js";

const reviewNodeRunSchema = z.object({
  decision: z.enum(["approve", "request_changes"]),
  feedback: z.string().trim().optional()
});

export function registerWorkflowRunRoutes(api: Hono, {
    executionSettings,
    requirements,
    realtimeEvents,
    tasks,
    workflowRuns,
    workflowFiles,
    taskWorkflowRunner,
    resolveWorkflowRunExecutorAssignments,
    startTaskWorkflowExecution
  }: Services & ExecutorResolver & WorkflowStarter, retryDirectNode: ReturnType<typeof registerDirectTaskRoutes>) {
  api.post("/tasks/:id/workflow-runs", async (c) => {
    const payload = z
      .object({
        nodeExecutorAssignments: z.array(nodeExecutorAssignmentSchema).optional(),
        workflowFileId: z.string().trim().min(1)
      })
      .strict()
      .safeParse(await c.req.json().catch(() => null));

    if (!payload.success) {
      return c.json({ error: "Invalid workflow run payload" }, 400);
    }

    try {
      const task = await tasks.getTask(c.req.param("id"));

      if (!task) {
        return c.json({ error: "Task not found" }, 404);
      }

      if (task.status === "running") {
        return c.json({ error: "Task is already running" }, 409);
      }
      const unfinishedDependencyId = await findUnfinishedTaskDependency(task);

      if (unfinishedDependencyId) {
        return c.json(
          {
            error: `Task dependency is not complete: ${unfinishedDependencyId}`
          },
          409
        );
      }

      const started = await startTaskWorkflowExecution({
        deferModelExecution: true,
        nodeExecutorAssignments: payload.data.nodeExecutorAssignments,
        task,
        workflowFileId: payload.data.workflowFileId
      });

      return c.json(started, 201);
    } catch (error) {
      const statusCode =
        (error as Error & { statusCode?: number }).statusCode === 409 ? 409 : 400;
      return c.json({ error: getErrorMessage(error) }, statusCode);
    }
  });

  async function handleNodeAction(
    c: Context,
    review?: z.infer<typeof reviewNodeRunSchema>
  ) {
    try {
      const task = await tasks.getTask(c.req.param("taskId")!);

      if (!task) {
        return c.json({ error: "Task not found" }, 404);
      }

      const workflowRun = await workflowRuns.getWorkflowRun(c.req.param("workflowRunId")!);

      if (!workflowRun || workflowRun.taskId !== task.id) {
        return c.json({ error: "Workflow Run not found" }, 404);
      }

      if (!review && workflowRun.workflowFileId === "direct-task") {
        const nodeRuns = await retryDirectNode(task, workflowRun, c.req.param("nodeRunId")!);
        return c.json({ nodeRuns, task: await tasks.getTask(task.id), workflowRun: await workflowRuns.getWorkflowRun(workflowRun.id) });
      }

      const workflowFile = await workflowFiles.getWorkflowFileMetadata(
        workflowRun.workflowFileId
      );

      if (!workflowFile) {
        return c.json({ error: "Workflow File not found" }, 404);
      }

      const settings = await executionSettings.getExecutionSettings();
      const workflow = parseRunnableWorkflowDefinition(workflowFile.definition);
      const executorAssignments =
        await resolveWorkflowRunExecutorAssignments({
          settings,
          task,
          workflow,
          workflowRun
        });
      const input = {
        deferModelExecution: true,
        executorAssignments,
        nodeRunId: c.req.param("nodeRunId")!,
        settings, task, workflow, workflowFile, workflowRun
      };
      const nodeRuns = review
        ? await taskWorkflowRunner.reviewNodeRun({ ...input, ...review })
        : await taskWorkflowRunner.retryFailedNodeRun(input);
      const parentRequirement = await requirements.getRequirement(task.requirementId);
      const updatedWorkflowRun = await workflowRuns.getWorkflowRun(workflowRun.id);
      if (
        updatedWorkflowRun?.status === "running" &&
        !nodeRuns.some(node => node.status === "reviewing") &&
        (parentRequirement?.autoLoop || parentRequirement?.workflowMode) &&
        (parentRequirement.loopStatus === "waiting_human" ||
          parentRequirement.loopStatus === "failed")
      ) {
        const resumed = await requirements.updateRequirementLoop({
          id: parentRequirement.id,
          loopStatus: "running"
        });
        realtimeEvents.publish({
          requirement: resumed,
          type: "requirement.updated"
        });
      }

      const updatedTask = await tasks.getTask(task.id);

      return c.json({
        nodeRuns,
        task: updatedTask,
        workflowRun: updatedWorkflowRun
      });
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  }

  api.post(
    "/tasks/:taskId/workflow-runs/:workflowRunId/node-runs/:nodeRunId/review",
    async (c) => {
      const payload = reviewNodeRunSchema.safeParse(
        await c.req.json().catch(() => null)
      );

      if (!payload.success) {
        return c.json({ error: "Invalid review payload" }, 400);
      }

      return handleNodeAction(c, payload.data);
    }
  );

  api.post("/tasks/:taskId/workflow-runs/:workflowRunId/cancel", async (c) => {
    const task = await tasks.getTask(c.req.param("taskId"));

    if (!task) {
      return c.json({ error: "Task not found" }, 404);
    }

    const workflowRun = await workflowRuns.getWorkflowRun(c.req.param("workflowRunId"));
    if (!workflowRun || workflowRun.taskId !== task.id) {
      return c.json({ error: "Workflow Run not found" }, 404);
    }

    const cancelled = await taskWorkflowRunner.cancelWorkflowRun({
      taskId: task.id,
      workflowRunId: workflowRun.id
    });

    if (!cancelled) return c.json({ error: "Workflow Run is no longer active" }, 409);
    return c.json(cancelled);
  });

  async function findUnfinishedTaskDependency(task: Task) {
    if (!task.dependsOn.length) return null;
    const dependencies = await tasks.listTasksById(task.dependsOn);
    const runs = await workflowRuns.listLatestWorkflowRuns(dependencies.map(item => item.id));
    const succeeded = new Set(runs
      .filter(entry => entry.workflowRun.status === "succeeded")
      .map(entry => entry.workflowRun.taskId));
    return task.dependsOn.find(id => !succeeded.has(id)) ?? null;
  }

  api.post(
    "/tasks/:taskId/workflow-runs/:workflowRunId/node-runs/:nodeRunId/retry",
    (c) => handleNodeAction(c)
  );
}
