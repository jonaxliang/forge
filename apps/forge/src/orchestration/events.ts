import type { TaskWorkflowRunnerEvent } from "./task-workflow-runner.js";
import type { Services } from "../server/services.js";
import type { RequirementLoop } from "./requirements.js";
import { checkpoint, workspaceTree } from "../workspace/task-workspace.js";

export function createWorkflowEvents({
    requirements,
    realtimeEvents,
    tasks,
    workflowRuns,
    dispatchProjectPublishers,
    driveRequirementAutoLoop
  }: Services & RequirementLoop,
  consumePending: (taskId: string) => Promise<Response>,
  autoApplyTask?: (taskId: string, complete: boolean) => Promise<Response>) {

  async function handleWorkflowRunnerEvent(event: TaskWorkflowRunnerEvent) {
    const requirement = await requirements.getRequirement(event.task.requirementId);

    if (event.type === "node.reviewing") {
      if ((requirement?.autoLoop || (requirement?.workflowMode && ["running", "waiting_human"].includes(requirement.loopStatus)))) {
        const updated = await requirements.updateRequirementLoop({
          id: requirement.id,
          loopStatus: "waiting_human"
        });
        realtimeEvents.publish({
          requirement: updated,
          type: "requirement.updated"
        });
      }
      await dispatchProjectPublishers({
        details: event.nodeRun.output ?? "",
        event: "node.reviewing",
        projectId: event.task.projectId,
        summary: `Task "${event.task.title}" node "${event.node.id}" is waiting for human review.`,
        title: event.task.title
      });
      return;
    }

    if (event.type === "node.blocked") {
      if ((requirement?.autoLoop || (requirement?.workflowMode && ["running", "waiting_human"].includes(requirement.loopStatus)))) {
        const updated = await requirements.updateRequirementLoop({
          id: requirement.id,
          loopStatus: "waiting_human"
        });
        realtimeEvents.publish({
          requirement: updated,
          type: "requirement.updated"
        });
      }
      await dispatchProjectPublishers({
        details: event.reason,
        event: "node.blocked",
        projectId: event.task.projectId,
        summary: `Task "${event.task.title}" node "${event.node.id}" is blocked: ${event.reason}`,
        title: event.task.title
      });
      return;
    }

    if (event.type === "run.failed") {
      if (event.task.mode === "direct" && event.task.execution?.autoApplyAfterRun) {
        const latest = await tasks.getTask(event.task.id);
        if (latest?.execution?.autoApplyAfterRun) {
          await tasks.updateTask({
            id: latest.id,
            execution: { ...latest.execution, autoApplyAfterRun: undefined }
          });
        }
      }
      if ((requirement?.autoLoop || (requirement?.workflowMode && ["running", "waiting_human"].includes(requirement.loopStatus)))) {
        const updated = await requirements.updateRequirementLoop({
          id: requirement.id,
          loopStatus: "failed"
        });
        realtimeEvents.publish({
          requirement: updated,
          type: "requirement.updated"
        });
      }
      await dispatchProjectPublishers({
        details: event.reason,
        event: "run.failed",
        projectId: event.task.projectId,
        summary: `Task "${event.task.title}" failed: ${event.reason}`,
        title: event.task.title
      });
      return;
    }

    if (event.type === "workflowRun.succeeded") {
      if (event.task.mode === "direct" && event.task.execution?.pending.length) {
        await consumePending(event.task.id);
      } else if (event.task.mode === "direct" && event.task.execution?.autoApplyAfterRun && autoApplyTask) {
        const latest = await tasks.getTask(event.task.id);
        const pendingAutoApply = latest?.execution?.autoApplyAfterRun;
        if (latest?.execution && pendingAutoApply) {
          await tasks.updateTask({
            id: latest.id,
            execution: { ...latest.execution, autoApplyAfterRun: undefined }
          });
          if (latest.execution.workspace && !latest.execution.workspace.applied && latest.execution.verifiedTree) {
            await autoApplyTask(latest.id, pendingAutoApply.complete).catch(() => undefined);
          }
        }
      }
      if (requirement?.workspace?.path) {
        const tree = await workspaceTree(requirement.workspace.path).catch(() => undefined);
        if (tree) {
          const point = await checkpoint(requirement.workspace, event.task.title, tree).catch(() => undefined);
          const updatedRequirement = await requirements.updateRequirementWorkspace({
            id: requirement.id,
            isolated: true,
            workspace: {
              ...requirement.workspace,
              verifiedTree: tree,
              checkpoints: point ? [...(requirement.workspace.checkpoints ?? []), point] : requirement.workspace.checkpoints
            }
          });
          realtimeEvents.publish({ type: "requirement.updated", requirement: updatedRequirement });
        }
      }
      const nodeRuns = await workflowRuns.listNodeRuns(event.workflowRun.id);
      const finalOutput = [...nodeRuns]
        .reverse()
        .find((nodeRun) => nodeRun.output?.trim())?.output ?? "";

      await dispatchProjectPublishers({
        branchSlug: event.task.title,
        details: finalOutput.slice(0, 2000),
        event: "task.completed",
        projectId: event.task.projectId,
        summary: `Task "${event.task.title}" workflow succeeded.`,
        title: event.task.title
      });

      if ((requirement?.autoLoop || (requirement?.workflowMode && ["running", "waiting_human"].includes(requirement.loopStatus))) &&
          (requirement.loopStatus === "running" || requirement.loopStatus === "waiting_human")) {
        await driveRequirementAutoLoop(requirement.id);
      }
    }
  }

  return { handleWorkflowRunnerEvent };
}
