import {
  TaskGenerationConflictError,
  type ExecutionSettings,
  type DecompositionResult,
  type WorkflowFileMetadata
} from "@forge/db";
import { buildDynamicWorkflow } from "./dynamic-workflow.js";
import { parseRunnableWorkflowDefinition } from "./workflow-definition.js";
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
    coordinator,
    executionSettings,
    decompositionResults,
    dispatchProjectPublishers,
    requirements,
    realtimeEvents,
    tasks,
    workflowRuns,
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
    workflowMode?: "dynamic" | "predefined";
    title: string;
    body: string;
  }) {
    if (requirement.workflowMode === "dynamic" && !requirement.workflowFileId) {
      return { id: "", name: "Dynamic workflow", definition: "{}", templateType: "snapshot" as const, nodeCount: 0, createdAt: "" };
    }
    const workflowFile = await workflowFiles.getWorkflowFileMetadata(
      requirement.workflowFileId
    );

    if (!workflowFile || (workflowFile.projectId && workflowFile.projectId !== requirement.projectId) ||
        (requirement.workflowMode && workflowFile.templateType !== "snapshot")) {
      throw new Error("Selected workflow file was not found");
    }

    return workflowFile;
  }

  async function savePlannedDecomposition(input: {
    executor: ExecutorAssignment;
    plannedDecomposition: PlannedRequirementTasks;
    requirement: {
      workflowMode?: "dynamic" | "predefined";
      id: string;
      projectId: string | null;
    };
  }) {
    const workflow = input.requirement.workflowMode === "dynamic"
      ? buildDynamicWorkflow(input.plannedDecomposition.steps) : null;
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

    const snapshot = workflow && await workflowFiles.createWorkflowFileMetadata({
      definition: JSON.stringify(workflow), name: workflow.name, nodeCount: workflow.nodes.length,
      templateType: "snapshot", projectId: input.requirement.projectId
    });
    const updatedRequirement = await requirements.updateRequirementStatus({
      ...(snapshot ? { workflowFileId: snapshot.id } : {}),
      id: input.requirement.id,
      status: "ready_to_generate_tasks"
    });
    realtimeEvents.publish({
      requirement: updatedRequirement,
      type: "requirement.updated"
    });

    if ((updatedRequirement.workflowMode || updatedRequirement.autoLoop) && updatedRequirement.loopStatus === "running") {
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

    const failed = await requirements.updateRequirementStatus({
      errorMessage,
      id: input.requirement.id,
      status: "decomposition_failed"
    });
    if ((!failed.workflowMode && !failed.autoLoop) || failed.loopStatus !== "running") return failed;
    const waiting = await requirements.updateRequirementLoop({
      id: failed.id, loopStatus: "waiting_human"
    });
    realtimeEvents.publish({ requirement: waiting, type: "requirement.updated" });
    return waiting;
  }

  async function handlePlannedDecomposition(input: {
    executor: ExecutorAssignment;
    plannedDecomposition: PlannedRequirementDecomposition;
    requirement: {
      workflowMode?: "dynamic" | "predefined";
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
      workflowMode?: "dynamic" | "predefined";
      title: string;
      body: string;
    };
    settings: ExecutionSettings;
    workflowFile: WorkflowFileMetadata;
  }) {
    const key = "planning:" + input.requirement.id;
    if (coordinator && !coordinator.claim(key)) return;
    void (async () => {
      try {
        const projectDefaults = await getProjectDefaults(input.requirement);
        const plannedDecomposition = await planner({
          executor: input.executor,
          requirement: input.requirement,
          settings: input.settings,
          workflowFile: input.requirement.workflowMode === "dynamic" ? { ...input.workflowFile, id: "" } : input.workflowFile,
          workspacePath: projectDefaults?.workspacePath ?? null
        });

        const current = await requirements.getRequirement(input.requirement.id);
        if (!current || current.status !== "decomposing") return;
        if (current.body !== input.requirement.body || current.title !== input.requirement.title) {
          throw new Error("Requirement changed while planning. Generate a new plan.");
        }
        await handlePlannedDecomposition({
          executor: input.executor,
          plannedDecomposition,
          requirement: input.requirement
        });
      } catch (error) {
        if ((await requirements.getRequirement(input.requirement.id))?.status !== "decomposing") return;
        let failed = await requirements.updateRequirementStatus({
          errorMessage: getErrorMessage(error),
          id: input.requirement.id,
          status: "decomposition_failed"
        });
        if (failed.autoLoop || (failed.workflowMode && failed.loopStatus === "running")) {
          failed = await requirements.updateRequirementLoop({
            id: failed.id,
            loopStatus: "failed"
          });
        }
        realtimeEvents.publish({
          requirement: failed,
          type: "requirement.updated"
        });
      } finally {
        coordinator?.release(key);
      }
    })();
  }

  const advancing = new Set<string>();
  const requested = new Set<string>();
  async function driveRequirementAutoLoop(requirementId: string) {
    const key = "loop:" + requirementId;
    if (advancing.has(key)) {
      requested.add(key);
      return requirements.getRequirement(requirementId);
    }
    if (coordinator && !coordinator.claim(key)) return requirements.getRequirement(requirementId);
    advancing.add(key);
    try {
      let result;
      do {
        requested.delete(key);
        result = await advanceRequirement(requirementId);
      } while (requested.has(key));
      return result;
    } finally {
      advancing.delete(key);
      requested.delete(key);
      coordinator?.release(key);
    }
  }

  async function advanceRequirement(requirementId: string) {
    const requirement = await requirements.getRequirement(requirementId);
    if ((!requirement?.autoLoop && !(requirement?.workflowMode && requirement.loopStatus !== "idle")) || requirement.status === "completed" ||
        !["idle", "running", "waiting_human"].includes(requirement.loopStatus)) return requirement;
    const activeRequirement = requirement.loopStatus === "idle"
      ? await requirements.updateRequirementLoop({ id: requirementId, loopStatus: "running" })
      : requirement;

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

    const accepted = activeRequirement.workflowMode
      ? { tasks: reqTasks, requirement: activeRequirement, closed: false }
      : await tasks.acceptDelivery({ requirementId, automatic: true });
    if (!accepted) {
      const current = await requirements.getRequirement(requirementId);
      if ((!current?.autoLoop && !current?.workflowMode) || current.loopStatus !== "running") return current;
      const waiting = await requirements.updateRequirementLoop({ id: requirementId, loopStatus: "waiting_human" });
      realtimeEvents.publish({ type: "requirement.updated", requirement: waiting });
      return waiting;
    }
    const refreshedTasks = accepted.tasks;
    if (accepted.closed) {
      const finishedLoop = accepted.requirement;
      const latest = await workflowRuns.listLatestWorkflowRuns(refreshedTasks.map(task => task.id));
      const byTask = new Map(latest.map(entry => [entry.workflowRun.taskId, entry]));
      const details = refreshedTasks.map(task => {
        const run = byTask.get(task.id);
        if (!run || run.workflowRun.status !== "succeeded") return `- ${task.title}: no successful latest run`;
        const recorded = run.nodeRuns.filter(node => node.status === "succeeded" && node.verificationOutput).length;
        return `- ${task.title}: verification records for ${recorded}/${run.nodeRuns.length} nodes (${run.workflowRun.id})`;
      });
      await dispatchProjectPublishers({
        branchSlug: finishedLoop.title,
        details: details.join("\n"),
        event: "requirement.completed",
        projectId: finishedLoop.projectId,
        summary: `Requirement "${finishedLoop.title}" completed (${refreshedTasks.length} tasks).`,
        title: finishedLoop.title
      });
      return finishedLoop;
    }

    const running = refreshedTasks.filter(task => task.status === "running");
    if (accepted.requirement.loopStatus === "waiting_human") {
      if (running.length || refreshedTasks.some(task => task.status === "failed")) return accepted.requirement;
      await requirements.updateRequirementLoop({ id: requirementId, loopStatus: "running" });
    }
    const done = new Set(refreshedTasks.filter(task => task.status === "completed" ||
      (activeRequirement.workflowMode && task.status === "pending_acceptance")).map(task => task.id));
    if (activeRequirement.workflowMode && done.size === refreshedTasks.length) {
      const waiting = await requirements.updateRequirementLoop({ id: requirementId, loopStatus: "stopped" });
      realtimeEvents.publish({ type: "requirement.updated", requirement: waiting });
      return waiting;
    }
    const ready = refreshedTasks.filter(task => task.status === "init" && task.dependsOn.every(id => done.has(id)));
    if (!ready.length || running.length) return accepted.requirement;
    const template = await getRequirementWorkflowFile(activeRequirement);
    const workflow = parseRunnableWorkflowDefinition(template.definition);
    const parallel = ready.length > 1 && ready.every(task => task.executorType === "model-api") &&
      workflow.nodes.every(node => !node.exit.verifyCommands?.length && node.exit.review !== "human");
    for (const task of ready.slice(0, parallel ? 2 : 1)) {
      const current = await requirements.getRequirement(requirementId);
      if ((!current?.autoLoop && !current?.workflowMode) || current.loopStatus !== "running") return current;
      await startTaskWorkflowExecution({
        deferModelExecution: true,
        nodeExecutorAssignments: parallel
          ? workflow.nodes.map(node => ({ nodeId: node.id, executorType: "model-api" as const }))
          : undefined,
        task,
        workflowFileId: activeRequirement.workflowFileId
      });
    }
    return accepted.requirement;
  }

  return { generateTasks, driveRequirementAutoLoop, getRequirementWorkflowFile, startModelDecompositionRun };
}

export type RequirementLoop = ReturnType<typeof createRequirementLoop>;
