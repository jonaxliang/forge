import type { TaskRepository, WorkflowRunRepository } from "@forge/db";
import type { RealtimeEvent } from "./event-hub.js";

export function createRealtimeTaskRepository(
  repository: TaskRepository,
  publish: (event: RealtimeEvent) => void
): TaskRepository {
  return {
    saveImage: repository.saveImage,
    getImage: repository.getImage,
    async acceptDelivery(input) {
      const result = await repository.acceptDelivery(input);
      if (result) {
        for (const task of result.tasks) {
          if (task.status === "completed") publish({ task, type: "task.updated" });
        }
        if (result.closed) publish({ requirement: result.requirement, type: "requirement.updated" });
      }
      return result;
    },
    async generateTasks(input) {
      const result = await repository.generateTasks(input);
      for (const task of result.tasks) publish({ task, type: "task.created" });
      return result;
    },
    async createDirectTask(input) {
      const task = await repository.createDirectTask(input);
      publish({ task, type: "task.created" });
      return task;
    },
    async createTasksFromDecompositionResult(input) {
      const createdTasks = await repository.createTasksFromDecompositionResult(input);

      for (const task of createdTasks) {
        publish({ task, type: "task.created" });
      }

      return createdTasks;
    },
    listDeletedDirectTasks: (projectId) => repository.listDeletedDirectTasks(projectId),
    async restoreDirectTask(projectId, id) {
      const task = await repository.restoreDirectTask(projectId, id);
      if (task) publish({ type: "task.restored", task });
      return task;
    },
    async deleteTask(id) {
      await repository.deleteTask(id);
      publish({ taskId: id, type: "task.deleted" });
    },
    async deleteTasksForRequirement(requirementId) {
      const deleted = await repository.listTasksForRequirement(requirementId);
      await repository.deleteTasksForRequirement(requirementId);
      publish({ taskIds: deleted.map(task => task.id), requirementId, type: "tasks.deleted" });
    },
    getTask: (id) => repository.getTask(id),
    listTasks: (projectId) => repository.listTasks(projectId),
    listTasksById: (ids) => repository.listTasksById(ids),
    listTaskIds: (projectId) => repository.listTaskIds(projectId),
    listTasksForRequirement: (id) => repository.listTasksForRequirement(id),
    async updateTask(input) {
      const task = await repository.updateTask(input);
      publish({ task, type: "task.updated" });
      return task;
    },
    async updateTaskStatus(input) {
      const task = await repository.updateTaskStatus(input);

      publish({ task, type: "task.updated" });

      return task;
    }
  };
}

export function createRealtimeWorkflowRunRepository(
  repository: WorkflowRunRepository,
  publish: (event: RealtimeEvent) => void
): WorkflowRunRepository {
  return {
    getWorkflowRun: (id) => repository.getWorkflowRun(id),
    getDirectPlan: id => repository.getDirectPlan(id),
    listDeliveryMetrics: ids => repository.listDeliveryMetrics(ids),
    listNodeUsage: (since) => repository.listNodeUsage(since),
    listLatestWorkflowRuns: (ids) => repository.listLatestWorkflowRuns(ids),
    listWorkflowRunsWithNodes: (id) => repository.listWorkflowRunsWithNodes(id),
    async cancelWorkflowRun(input) {
      const result = await repository.cancelWorkflowRun(input);
      if (!result) return null;
      const { task, workflowRun, nodeRuns } = result;
      for (const nodeRun of nodeRuns) {
        publish({ nodeRun, type: "nodeRun.updated", workflowRun });
      }
      publish({ workflowRun, type: "workflowRun.updated" });
      if (task) publish({ task, type: "task.updated" });
      return result;
    },
    async createNodeRun(input) {
      const nodeRun = await repository.createNodeRun(input);
      const workflowRun = await repository.getWorkflowRun(nodeRun.workflowRunId);

      publish({ nodeRun, type: "nodeRun.created", workflowRun });

      return nodeRun;
    },
    async createWorkflowRunWithNodes(input) {
      const result = await repository.createWorkflowRunWithNodes(input);
      const { workflowRun, nodeRuns } = result;
      publish({ type: "workflowRun.created", workflowRun });
      for (const nodeRun of nodeRuns) {
        publish({ nodeRun, type: "nodeRun.created", workflowRun });
      }
      return result;
    },
    async createWorkflowRun(input) {
      const workflowRun = await repository.createWorkflowRun(input);

      publish({ type: "workflowRun.created", workflowRun });

      return workflowRun;
    },
    listNodeRuns: (workflowRunId) => repository.listNodeRuns(workflowRunId),
    listWorkflowRuns: (taskId) => repository.listWorkflowRuns(taskId),
    async updateNodeRunStatus(input) {
      const nodeRun = await repository.updateNodeRunStatus(input);
      const workflowRun = await repository.getWorkflowRun(nodeRun.workflowRunId);

      publish({ nodeRun, type: "nodeRun.updated", workflowRun });

      return nodeRun;
    },
    async updateWorkflowRunStatus(input) {
      const workflowRun = await repository.updateWorkflowRunStatus(input);

      publish({ type: "workflowRun.updated", workflowRun });

      return workflowRun;
    }
  };
}
