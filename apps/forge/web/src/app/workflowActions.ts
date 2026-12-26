import { userError } from "../shared/user-error";
import {
  acceptTask,
  cancelTaskWorkflowRun,
  importWorkflowFile,
  retryTaskWorkflowNodeRun,
  reviewTaskWorkflowNodeRun,
  startTaskWorkflowRun,
  updateWorkflowFile,
  type AttentionInboxItem,
  type Task,
  type WorkflowRunWithNodes
} from "@forge/sdk";
import { type FormEvent } from "react";
import { getBrowserStorage, saveStoredTaskBoardRequirementId, saveStoredTaskWorkflowSelection } from "./preferences";
import { errorStatus } from "../shared/components/Feedback";
import { parseWorkflowDefinition } from "../features/workflows/templates";
import {
  resolveTaskWorkflowSelection,
  getTaskRunOrder,
  hasSucceededWorkflowRun,
  canStartTaskWorkflow
} from "../features/tasks/board";
import {
  readExecutorOptionValue,
  resolveDefaultExecutorOptionValue,
  createWorkflowRunExecutorAssignments
} from "../features/settings/executors";
import type { WorkbenchState } from "./useWorkbenchState";

export function workflowActions(
  {
    templates: {
      snapshots, activeWorkflowTemplateDialog, setActiveWorkflowTemplateDialog, selectedPreviewWorkflowId,
      setWorkflowPreview, workflowFiles, setWorkflowFiles, editedWorkflowNames,
      setEditedWorkflowNames, setEditingWorkflowId, setWorkflowImportStatus, taskWorkflowFiles
    },
    navigation: { locale, t },
    board: {
      setSelectedTaskBoardRequirementId, selectedTaskWorkflowIds, setSelectedTaskWorkflowIds,
      setTaskBoardStatus, workflowRunExecutorDialog, setWorkflowRunExecutorDialog,
      workflowRunsByTaskId, dispatchTasks, mergeExecution, waitForTaskWorkflowRunCompletion,
      setRetryingNodeRunIds, setIsRunningAllTaskWorkflows, setWorkflowRunExecutorError,
      projectTasks, visibleTaskBoardTasks
    },
    planning: { projectRequirements, setSelectedRequirementWorkflowId, setRequirementAcceptanceDialogRequirementId },
    projects: { selectedProject },
    settings: { executionSettings, executorOptions }
  }: Pick<WorkbenchState, "templates" | "navigation" | "board" | "planning" | "projects" | "settings">,
  refreshAttentionInbox: () => Promise<void>
) {
  async function handleReviewWorkflowNodeRun(
    taskId: string,
    workflowRunId: string,
    nodeRunId: string,
    decision: "approve" | "request_changes",
    feedback?: string
  ) {
    try {
      const result = await reviewTaskWorkflowNodeRun(
        taskId,
        workflowRunId,
        nodeRunId,
        { decision, feedback }
      );
      mergeExecution(result);
      await refreshAttentionInbox();
    } catch (error) {
      setTaskBoardStatus(errorStatus(error, "nodeReviewFailed"));
    }
  }

  async function handleCancelWorkflowRun(taskId: string, workflowRunId: string) {
    try {
      const result = await cancelTaskWorkflowRun(taskId, workflowRunId);
      mergeExecution(result);
      await refreshAttentionInbox();
    } catch (error) {
      setTaskBoardStatus(errorStatus(error, "cancelRunFailed"));
    }
  }

  async function handleInboxAcceptTask(item: AttentionInboxItem) {
    if (!item.taskId) {
      return;
    }
    try {
      const accepted = await acceptTask(item.taskId);
      dispatchTasks({ type: "merge", tasks: [accepted] });
      await refreshAttentionInbox();
    } catch (error) {
      setTaskBoardStatus(errorStatus(error, "taskAcceptanceFailed"));
    }
  }

  async function handleImportWorkflow(workflowSource: string, projectId?: string) {
    setWorkflowImportStatus({
      kind: "status",
      key: "importingWorkflowFile"
    });

    try {
      const result = await importWorkflowFile(workflowSource, "", { projectId });

      setWorkflowPreview(result.workflow);
      setWorkflowFiles((currentWorkflowFiles) => [
        ...currentWorkflowFiles.filter(file => file.id !== result.workflowFile.id),
        result.workflowFile
      ]);
      setEditedWorkflowNames((currentNames) => ({
        ...currentNames,
        [result.workflowFile.id]: result.workflowFile.name
      }));
      if (activeWorkflowTemplateDialog === "import") {
        setSelectedRequirementWorkflowId(result.workflowFile.id);
      }
      setActiveWorkflowTemplateDialog(null);
      setWorkflowImportStatus({
        kind: "named",
        key: "importedWorkflow",
        name: result.workflowFile.name
      });
    } catch (error) {
      setWorkflowPreview(null);
      setWorkflowImportStatus(errorStatus(error, "workflowImportFailed"));
    }
  }

  async function handleUpdateWorkflowFile(
    event: FormEvent<HTMLFormElement>,
    workflowFileId: string
  ) {
    event.preventDefault();
    setWorkflowImportStatus({ kind: "status", key: "savingWorkflow" });

    try {
      const updatedWorkflowFile = await updateWorkflowFile(workflowFileId, {
        name: editedWorkflowNames[workflowFileId] ?? ""
      }, "", selectedProject?.id);

      setWorkflowFiles((currentWorkflowFiles) =>
        currentWorkflowFiles.map((workflowFile) =>
          workflowFile.id === updatedWorkflowFile.id
            ? updatedWorkflowFile
            : workflowFile
        )
      );
      setEditedWorkflowNames((currentNames) => ({
        ...currentNames,
        [updatedWorkflowFile.id]: updatedWorkflowFile.name
      }));
      if (selectedPreviewWorkflowId === updatedWorkflowFile.id) {
        const updatedWorkflow = parseWorkflowDefinition(
          updatedWorkflowFile.definition
        );

        setWorkflowPreview(updatedWorkflow);
      }
      setEditingWorkflowId("");
      setWorkflowImportStatus({ kind: "status", key: "renamedWorkflow" });
    } catch (error) {
      setWorkflowImportStatus(errorStatus(error, "workflowUpdateFailed"));
    }
  }

  function getSelectedTaskWorkflowId(taskId: string) {
    const task = projectTasks.find(item => item.id === taskId);
    const owner = projectRequirements.find(item => item.id === task?.requirementId);
    if (owner?.workflowMode) return owner.workflowFileId;
    return resolveTaskWorkflowSelection(
      taskId,
      selectedTaskWorkflowIds,
      taskWorkflowFiles
    );
  }

  function handleSelectTaskWorkflow(taskId: string, workflowFileId: string) {
    setSelectedTaskWorkflowIds((currentSelections) => ({
      ...currentSelections,
      [taskId]: workflowFileId
    }));
    saveStoredTaskWorkflowSelection(
      getBrowserStorage(),
      taskId,
      workflowFileId
    );
  }

  function handleSelectTaskBoardRequirement(requirementId: string) {
    setSelectedTaskBoardRequirementId(requirementId);
    saveStoredTaskBoardRequirementId(getBrowserStorage(), requirementId);
  }

  function handleOpenWorkflowRunExecutorDialog(
    taskId: string,
    workflowFileIdOverride?: string
  ) {
    setWorkflowRunExecutorError("");
    const selectedTaskWorkflowId =
      workflowFileIdOverride ?? getSelectedTaskWorkflowId(taskId);

    if (!selectedTaskWorkflowId) {
      setTaskBoardStatus({ kind: "status", key: "importTaskWorkflowFirst" });
      return;
    }

    const workflowFile = [...workflowFiles, ...snapshots].find(
      (candidate) => candidate.id === selectedTaskWorkflowId
    );
    const workflow = workflowFile
      ? parseWorkflowDefinition(workflowFile.definition)
      : null;

    if (!workflowFile || !workflow) {
      setTaskBoardStatus({
        kind: "error",
        message: t.workspace.unknownWorkflowTemplate
      });
      return;
    }

    setWorkflowRunExecutorDialog({
      assignments: createWorkflowRunExecutorAssignments(
        workflow,
        resolveDefaultExecutorOptionValue(
          executorOptions,
          selectedProject,
          executionSettings
        )
      ),
      taskId,
      workflowFileId: workflowFile.id
    });
  }

  async function handleStartTaskWorkflowRun(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!workflowRunExecutorDialog) {
      return;
    }

    setWorkflowRunExecutorError("");
    setTaskBoardStatus({ kind: "status", key: "startingWorkflowRun" });

    try {
      const nodeExecutorAssignments = Object.entries(
        workflowRunExecutorDialog.assignments
      ).map(([nodeId, value]) => ({
        ...readExecutorOptionValue(value, executorOptions),
        nodeId
      }));
      const workflowRun = await startTaskWorkflowRun(
        workflowRunExecutorDialog.taskId,
        workflowRunExecutorDialog.workflowFileId,
        { nodeExecutorAssignments }
      );

      mergeExecution(workflowRun);
      setWorkflowRunExecutorDialog(null);
      setWorkflowRunExecutorError("");
      setTaskBoardStatus({
        kind: "named",
        key: "workflowRunStatus",
        name: workflowRun.workflowRun.status
      });
    } catch (error) {
      const message =
        userError(error, locale, t.status.workflowRunFailed);
      setWorkflowRunExecutorError(message);
      setTaskBoardStatus({ kind: "error", message });
    }
  }

  async function handleRunAllTaskWorkflows(scopedTasks = visibleTaskBoardTasks) {
    if (!taskWorkflowFiles.length && !snapshots.length) {
      setTaskBoardStatus({ kind: "status", key: "importTaskWorkflowFirst" });
      return;
    }

    const runAllTasks = scopedTasks.filter(
      (task) => canStartTaskWorkflow(task)
    );

    if (runAllTasks.length === 0) {
      setTaskBoardStatus({ kind: "status", key: "ranAllTaskWorkflows" });
      return;
    }

    setIsRunningAllTaskWorkflows(true);
    setTaskBoardStatus({ kind: "status", key: "runningAllTaskWorkflows" });

    try {
      let latestWorkflowRunsByTaskId = workflowRunsByTaskId;
      const orderedTaskIds = getTaskRunOrder(scopedTasks).filter((taskId) =>
        runAllTasks.some((task) => task.id === taskId)
      );

      for (const taskId of orderedTaskIds) {
        const task = scopedTasks.find((candidate) => candidate.id === taskId);

        if (!task) {
          continue;
        }

        const unfinishedDependencyId = task.dependsOn.find(
          (dependencyId) =>
            !hasSucceededWorkflowRun(dependencyId, latestWorkflowRunsByTaskId)
        );

        if (unfinishedDependencyId) {
          throw new Error(
            `Task dependency is not complete: ${unfinishedDependencyId}`
          );
        }

        const workflowFileId = getSelectedTaskWorkflowId(task.id);
        const workflowFile = [...taskWorkflowFiles, ...snapshots].find(
          (candidate) => candidate.id === workflowFileId
        );
        const workflow = workflowFile
          ? parseWorkflowDefinition(workflowFile.definition)
          : null;

        if (!workflowFile || !workflow) {
          throw new Error(t.workspace.unknownWorkflowTemplate);
        }

        const nodeExecutorAssignments = Object.entries(
          createWorkflowRunExecutorAssignments(
            workflow,
            resolveDefaultExecutorOptionValue(
              executorOptions,
              selectedProject,
              executionSettings
            )
          )
        ).map(([nodeId, value]) => ({
          ...readExecutorOptionValue(value, executorOptions),
          nodeId
        }));
        const startedRun = await startTaskWorkflowRun(
          task.id,
          workflowFile.id,
          { nodeExecutorAssignments }
        );

        latestWorkflowRunsByTaskId = {
          ...latestWorkflowRunsByTaskId,
          [task.id]: [
            ...(latestWorkflowRunsByTaskId[task.id] ?? []),
            startedRun
          ]
        };
        mergeExecution(startedRun);

        const completedRun = await waitForTaskWorkflowRunCompletion(
          task.id,
          startedRun.workflowRun.id
        );

        latestWorkflowRunsByTaskId = {
          ...latestWorkflowRunsByTaskId,
          [task.id]: completedRun.runs
        };

        if (completedRun.run.workflowRun.status !== "succeeded") {
          throw new Error(
            `Task Workflow ${completedRun.run.workflowRun.status}: ${task.title}`
          );
        }
      }

      setTaskBoardStatus({ kind: "status", key: "ranAllTaskWorkflows" });
    } catch (error) {
      setTaskBoardStatus(errorStatus(error, "runAllTaskWorkflowsFailed"));
    } finally {
      setIsRunningAllTaskWorkflows(false);
    }
  }

  async function handleRetryTaskWorkflowNodeRun(
    taskId: string,
    workflowRunId: string,
    nodeRunId: string
  ) {
    setRetryingNodeRunIds((currentIds) => new Set(currentIds).add(nodeRunId));
    setTaskBoardStatus({ kind: "status", key: "retryingWorkflowNode" });

    try {
      const workflowRun = await retryTaskWorkflowNodeRun(
        taskId,
        workflowRunId,
        nodeRunId
      );

      mergeExecution(workflowRun);
      setTaskBoardStatus({
        kind: "named",
        key: "workflowRunStatus",
        name: workflowRun.workflowRun.status
      });
    } catch (error) {
      setTaskBoardStatus(errorStatus(error, "workflowRunFailed"));
    } finally {
      setRetryingNodeRunIds((currentIds) => {
        const nextIds = new Set(currentIds);

        nextIds.delete(nodeRunId);

        return nextIds;
      });
    }
  }

  function handleRejectRequirementAcceptance(task: Task, run: WorkflowRunWithNodes) {
    setRequirementAcceptanceDialogRequirementId("");
    handleOpenWorkflowRunExecutorDialog(task.id, run.workflowRun.workflowFileId);
  }

  function openTaskBoard(requirementId = "") {
    handleSelectTaskBoardRequirement(requirementId);
    document.getElementById("task-board")?.focus();
  }

  return {
    handleReviewWorkflowNodeRun, handleCancelWorkflowRun, handleInboxAcceptTask,
    handleImportWorkflow, handleUpdateWorkflowFile, getSelectedTaskWorkflowId,
    handleSelectTaskWorkflow, handleSelectTaskBoardRequirement,
    handleOpenWorkflowRunExecutorDialog, handleStartTaskWorkflowRun, handleRunAllTaskWorkflows,
    handleRetryTaskWorkflowNodeRun, handleRejectRequirementAcceptance, openTaskBoard
  };
}
