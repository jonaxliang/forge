import {
  TaskGenerationConflictError,
  type ExecutionSettings,
  type DecompositionResult,
  type WorkflowFileMetadata
} from "@forge/db";
import { getErrorMessage } from "../shared/errors.js";
import { type ExecutorAssignment } from "./task-workflow-runner.js";
import { isModelConfigured } from "../execution/providers.js";
import {
  type PlannedRequirementTasks,
  type PlannedRequirementClarification,
  type PlannedRequirementDecomposition
} from "../execution/planning.js";
import { type ExecutorResolver } from "./executors.js";
import { type Services } from "../server/services.js";
import { type WorkflowStarter } from "./workflow-start.js";

export function createRequirementLoop({
    executionSettings,
    decompositionResults,
    dispatchProjectPublishers,
    requirements,
    realtimeEvents,
    tasks,
    workflowFiles,
    planner,
    getExecutorAssignment,
    getProjectDefaults,
    startTaskWorkflowExecution
  }: Services & ExecutorResolver & WorkflowStarter) {
  async function generateTasks(decomposition: DecompositionResult) {
    const result = await tasks.generateTasks(decomposition);
    const requirement = result.requirement ?? await requirements.updateRequirementStatus({
      id: decomposition.requirementId,
      status: "tasks_generated"
    });
    realtimeEvents.publish({ requirement, type: "requirement.updated" });
    return { requirement, tasks: result.tasks };
  }

  async function getRequirementWorkflowFile(requirement: {
    id: string;
    projectId: string | null;
    workflowFileId: string;
    title: string;
    body: string;
  }) {
    const workflowFile = await workflowFiles.getWorkflowFileMetadata(
      requirement.workflowFileId
    );

    if (!workflowFile) {
      throw new Error("Selected workflow file was not found");
    }

    return workflowFile;
  }

  async function savePlannedDecomposition(input: {
    executor: ExecutorAssignment;
    plannedDecomposition: PlannedRequirementTasks;
    requirement: {
      id: string;
      projectId: string | null;
    };
  }) {
    const decompositionResult =
      await decompositionResults.saveDecompositionResult({
        items: input.plannedDecomposition.items.map((item) => ({
          ...item,
          ...input.executor
        })),
        projectId: input.requirement.projectId,
        requirementId: input.requirement.id,
        summary: input.plannedDecomposition.summary
      });

    const updatedRequirement = await requirements.updateRequirementStatus({
      id: input.requirement.id,
      status: "ready_to_generate_tasks"
    });
    realtimeEvents.publish({
      requirement: updatedRequirement,
      type: "requirement.updated"
    });

    if (updatedRequirement.autoLoop && updatedRequirement.loopStatus === "running") {
      void driveRequirementAutoLoop(updatedRequirement.id).catch(async (error) => {
        await requirements.updateRequirementLoop({
          autoLoop: false,
          id: updatedRequirement.id,
          loopStatus: "failed"
        });
        await requirements.updateRequirementStatus({
          errorMessage: getErrorMessage(error),
          id: updatedRequirement.id,
          status: updatedRequirement.status
        });
      });
    }

    return { decompositionResult, requirement: updatedRequirement };
  }

  async function recordRequirementClarification(input: {
    plannedDecomposition: PlannedRequirementClarification;
    requirement: {
      id: string;
    };
  }) {
    const questions = input.plannedDecomposition.questions
      .map((question) => question.trim())
      .filter(Boolean);
    const errorMessage = [
      input.plannedDecomposition.summary || "Requirement needs clarification.",
      ...questions.map((question) => `- ${question}`)
    ].join("\n");

    return requirements.updateRequirementStatus({
      errorMessage,
      id: input.requirement.id,
      status: "decomposition_failed"
    });
  }

  async function handlePlannedDecomposition(input: {
    executor: ExecutorAssignment;
    plannedDecomposition: PlannedRequirementDecomposition;
    requirement: {
      id: string;
      projectId: string | null;
    };
  }) {
    if (input.plannedDecomposition.kind === "clarification") {
      const requirement = await recordRequirementClarification({
        plannedDecomposition: input.plannedDecomposition,
        requirement: input.requirement
      });

      return { decompositionResult: null, requirement };
    }

    return savePlannedDecomposition({
      executor: input.executor,
      plannedDecomposition: input.plannedDecomposition,
      requirement: input.requirement
    });
  }

  async function startModelDecompositionRun(input: {
    executor: ExecutorAssignment;
    requirement: {
      id: string;
      projectId: string | null;
      workflowFileId: string;
      title: string;
      body: string;
    };
    settings: ExecutionSettings;
    workflowFile: WorkflowFileMetadata;
  }) {
    void (async () => {
      try {
        const projectDefaults = await getProjectDefaults(input.requirement);
        const plannedDecomposition = await planner({
          executor: input.executor,
          requirement: input.requirement,
          settings: input.settings,
          workflowFile: input.workflowFile,
          workspacePath: projectDefaults?.workspacePath ?? null
        });

        await handlePlannedDecomposition({
          executor: input.executor,
          plannedDecomposition,
          requirement: input.requirement
        });
      } catch (error) {
        const failed = await requirements.updateRequirementStatus({
          errorMessage: getErrorMessage(error),
          id: input.requirement.id,
          status: "decomposition_failed"
        });
        if (failed.autoLoop) {
          await requirements.updateRequirementLoop({
            id: failed.id,
            loopStatus: "failed"
          });
        }
        realtimeEvents.publish({
          requirement: failed,
          type: "requirement.updated"
        });
      }
    })();
  }

  async function driveRequirementAutoLoop(requirementId: string) {
    const requirement = await requirements.getRequirement(requirementId);

    if (!requirement || !requirement.autoLoop) {
      return requirement ?? null;
    }

    const activeRequirement =
      requirement.loopStatus === "running"
        ? requirement
        : await requirements.updateRequirementLoop({
            autoLoop: true,
            id: requirement.id,
            loopStatus: "running"
          });

    // Stage 1: Decompose if needed
    if (
      activeRequirement.status === "init" ||
      activeRequirement.status === "decomposition_failed"
    ) {
      const workflowFile = await getRequirementWorkflowFile(activeRequirement);
      const settings = await executionSettings.getExecutionSettings();
      const projectDefaults = await getProjectDefaults(activeRequirement);
      const executor = await getExecutorAssignment(
        settings,
        undefined,
        projectDefaults
      );

      if (executor.executorType === "model-api" && !isModelConfigured(settings)) {
        throw new Error(
          "Configure a Local CLI or Model API key before starting Auto-Loop"
        );
      }

      const decomposing = await requirements.updateRequirementStatus({
        errorMessage: null,
        id: activeRequirement.id,
        status: "decomposing"
      });
      realtimeEvents.publish({
        requirement: decomposing,
        type: "requirement.updated"
      });

      await startModelDecompositionRun({
        executor,
        requirement: activeRequirement,
        settings,
        workflowFile
      });

      return decomposing;
    }

    // Stage 2: Generate tasks if ready
    if (activeRequirement.status === "ready_to_generate_tasks") {
      const decomposition =
        await decompositionResults.getDecompositionResultForRequirement(
          activeRequirement.id
        );
      if (decomposition) {
        try {
          await generateTasks(decomposition);
        } catch (error) {
          if (!(error instanceof TaskGenerationConflictError)) throw error;
        }
      }
    }

    // Stage 3: Schedule ready tasks in topological dependency order
    const reqTasks = await tasks.listTasksForRequirement(activeRequirement.id);

    if (reqTasks.length === 0) {
      return activeRequirement;
    }

    // Auto-accept any pending_acceptance task in auto-loop mode
    for (const pendingTask of reqTasks) {
      if (pendingTask.status === "pending_acceptance") {
        await tasks.updateTaskStatus({
          id: pendingTask.id,
          status: "completed"
        });
      }
    }

    const refreshedTasks = await tasks.listTasksForRequirement(activeRequirement.id);

    if (refreshedTasks.every((task) => task.status === "completed")) {
      const completedReq = await requirements.updateRequirementStatus({
        id: activeRequirement.id,
        status: "completed"
      });
      const finishedLoop = await requirements.updateRequirementLoop({
        id: completedReq.id,
        loopStatus: "completed"
      });
      realtimeEvents.publish({
        requirement: finishedLoop,
        type: "requirement.updated"
      });
      await dispatchProjectPublishers({
        branchSlug: finishedLoop.title,
        details: refreshedTasks.map((t) => `- ${t.title}`).join("\n"),
        event: "requirement.completed",
        projectId: finishedLoop.projectId,
        summary: `Requirement "${finishedLoop.title}" completed (${refreshedTasks.length} tasks).`,
        title: finishedLoop.title
      });
      return finishedLoop;
    }

    if (refreshedTasks.some((task) => task.status === "running")) {
      return activeRequirement;
    }

    const taskStatusById = new Map(
      refreshedTasks.map((task) => [task.id, task.status])
    );
    const readyTask = refreshedTasks.find(
      (task) =>
        task.status === "init" &&
        task.dependsOn.every((depId) => taskStatusById.get(depId) === "completed")
    );

    if (readyTask) {
      await startTaskWorkflowExecution({
        deferModelExecution: true,
        task: readyTask,
        workflowFileId: activeRequirement.workflowFileId
      });
    }

    return activeRequirement;
  }

  return { generateTasks, driveRequirementAutoLoop, getRequirementWorkflowFile, startModelDecompositionRun };
}

export type RequirementLoop = ReturnType<typeof createRequirementLoop>;
