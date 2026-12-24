import type {
  RequirementRepository, TaskRepository, WorkflowRunRepository, WorkflowRunWithNodes
} from "@forge/db";
import type { Hono } from "hono";

export function registerTaskReadRoutes(
  api: Hono,
  tasks: TaskRepository,
  workflowRuns: WorkflowRunRepository,
  requirements: RequirementRepository
) {
  api.get("/analytics", async (c) => {
    const since = new Date(Date.now() - 31 * 86400000).toISOString();
    const [allTasks, allRequirements, usage] = await Promise.all([
      tasks.listTasks(), requirements.listRequirements(), workflowRuns.listNodeUsage(since)
    ]);
    const projects = new Map(allTasks.map(task => [task.id, task.projectId]));
    const recent = allTasks.filter(task => task.createdAt >= since);
    const metrics = await workflowRuns.listDeliveryMetrics(recent.map(task => task.id));
    return c.json({
      requirements: allRequirements.filter(item => item.createdAt >= since)
        .map(({ projectId, createdAt }) => ({ projectId, createdAt })),
      tasks: recent.map(({ id, projectId, createdAt, status }) => ({
        projectId, createdAt, status, delivery: metrics.get(id)
      })),
      usage: usage.filter(item => projects.has(item.taskId))
        .map(({ taskId, at, model, total }) => ({ projectId: projects.get(taskId), at, model, total }))
    });
  });

  api.get("/tasks", async (c) => {
    return c.json({ tasks: await tasks.listTasks(c.req.query("projectId")) });
  });

  api.get("/workflow-runs/latest", async (c) => {
    const ids = await tasks.listTaskIds(c.req.query("projectId"));
    const summaries = await workflowRuns.listLatestWorkflowRuns(ids);
    const workflowRunsByTaskId: Record<string, WorkflowRunWithNodes[]> = {};
    for (const entry of summaries) {
      (workflowRunsByTaskId[entry.workflowRun.taskId] ??= []).push(entry);
    }
    return c.json({ workflowRunsByTaskId });
  });

  api.get("/tasks/:id/workflow-runs", async (c) => {
    const task = await tasks.getTask(c.req.param("id"));
    if (!task) return c.json({ error: "Task not found" }, 404);
    return c.json({ workflowRuns: await workflowRuns.listWorkflowRunsWithNodes(task.id) });
  });

  api.get("/attention-inbox", async (c) => {
    const projectId = c.req.query("projectId")?.trim() || null;
    const allRequirements = await requirements.listRequirements(projectId ?? undefined);
    const reqById = new Map(allRequirements.map((req) => [req.id, req]));
    const allTasks = await tasks.listTasks(projectId ?? undefined);
    const summaries = await workflowRuns.listLatestWorkflowRuns(allTasks.map(task => task.id));
    const latest = new Map(summaries.map(entry => [entry.workflowRun.taskId, entry]));
    const items: Array<{
      id: string;
      kind:
        | "node_review"
        | "node_blocked"
        | "node_failed"
        | "task_acceptance"
        | "requirement_clarification";
      projectId: string | null;
      requirementId: string;
      requirementTitle: string;
      taskId?: string;
      taskTitle?: string;
      workflowRunId?: string;
      nodeRunId?: string;
      nodeId?: string;
      attemptCount?: number;
      summary: string;
      detail: string;
      updatedAt: string;
    }> = [];

    for (const req of allRequirements) {
      if (req.status === "decomposition_failed") {
        items.push({
          detail: req.errorMessage ?? "Requirement decomposition needs clarification",
          id: `inbox_req_${req.id}`,
          kind: "requirement_clarification",
          projectId: req.projectId,
          requirementId: req.id,
          requirementTitle: req.title,
          summary: `Requirement "${req.title}" needs clarification or retry`,
          updatedAt: req.updatedAt
        });
      }
    }

    for (const task of allTasks) {
      const req = reqById.get(task.requirementId);
      const entry = latest.get(task.id);
      if (entry) {
        const { workflowRun: latestRun, nodeRuns } = entry;
        for (const nodeRun of nodeRuns) {
          if (nodeRun.status === "reviewing") {
            items.push({
              attemptCount: nodeRun.attemptCount,
              detail: nodeRun.output ?? "",
              id: `inbox_review_${nodeRun.id}`,
              kind: "node_review",
              nodeId: nodeRun.nodeId,
              nodeRunId: nodeRun.id,
              projectId: task.projectId,
              requirementId: task.requirementId,
              requirementTitle: req?.title ?? "",
              summary: `Node "${nodeRun.nodeId}" on "${task.title}" awaits human review`,
              taskId: task.id,
              taskTitle: task.title,
              updatedAt: nodeRun.updatedAt,
              workflowRunId: latestRun.id
            });
          } else if (nodeRun.status === "blocked") {
            items.push({
              attemptCount: nodeRun.attemptCount,
              detail: nodeRun.errorMessage ?? "Node blocked after retries",
              id: `inbox_blocked_${nodeRun.id}`,
              kind: "node_blocked",
              nodeId: nodeRun.nodeId,
              nodeRunId: nodeRun.id,
              projectId: task.projectId,
              requirementId: task.requirementId,
              requirementTitle: req?.title ?? "",
              summary: `Node "${nodeRun.nodeId}" on "${task.title}" is blocked`,
              taskId: task.id,
              taskTitle: task.title,
              updatedAt: nodeRun.updatedAt,
              workflowRunId: latestRun.id
            });
          } else if (nodeRun.status === "failed") {
            items.push({
              attemptCount: nodeRun.attemptCount,
              detail: nodeRun.errorMessage ?? "Node execution failed",
              id: `inbox_failed_${nodeRun.id}`,
              kind: "node_failed",
              nodeId: nodeRun.nodeId,
              nodeRunId: nodeRun.id,
              projectId: task.projectId,
              requirementId: task.requirementId,
              requirementTitle: req?.title ?? "",
              summary: `Node "${nodeRun.nodeId}" on "${task.title}" failed`,
              taskId: task.id,
              taskTitle: task.title,
              updatedAt: nodeRun.updatedAt,
              workflowRunId: latestRun.id
            });
          }
        }
      }

      if (task.status === "pending_acceptance") {
        items.push({
          detail: task.body,
          id: `inbox_accept_${task.id}`,
          kind: "task_acceptance",
          projectId: task.projectId,
          requirementId: task.requirementId,
          requirementTitle: req?.title ?? "",
          summary: `Task "${task.title}" is ready for acceptance`,
          taskId: task.id,
          taskTitle: task.title,
          updatedAt: task.updatedAt
        });
      }
    }

    items.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

    return c.json({ items });
  });
}
