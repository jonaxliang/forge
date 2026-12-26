import {
  getLocalCliPreset,
  isLocalCliPresetId,
  planWorkflowDag,
  type LocalCliPresetId,
  type WorkflowFile
} from "@forge/core";
import { type ExecutionSettings, type Task, type TaskCollaborator, type WorkflowRun } from "@forge/db";
import { readExecutorAssignments, type ExecutorAssignment } from "./task-workflow-runner.js";
import { resolveSettingsForExecutor } from "../execution/providers.js";
import { type Services } from "../server/services.js";

export type ExecutorSelection = {
  executorType?: "model-api" | "local-cli";
  localCliPreset?: string | null;
  modelConfigId?: string | null;
};

function shortExecutorLabel(executor: ExecutorAssignment) {
  if (executor.executorType === "local-cli") {
    const preset = getLocalCliPreset(executor.localCliPreset);
    return preset?.name ?? executor.localCliPreset ?? "Local CLI";
  }
  return executor.executorLabel.replace(/^Model API\s*·\s*/, "") || "Model API";
}

export function createExecutorResolver({ projects }: Services) {
  async function getExecutorAssignment(
    settings: ExecutionSettings,
    requested?: ExecutorSelection,
    projectDefaults?: {
      defaultExecutorType: "model-api" | "local-cli";
      defaultLocalCliPreset?: string | null;
    } | null
  ): Promise<ExecutorAssignment> {
    if (requested?.modelConfigId) {
      const matchedConfig = settings.modelConfigs.find(
        (item) => item.id === requested.modelConfigId
      );
      if (matchedConfig) {
        if (matchedConfig.kind === "local-cli") {
          const presetId = matchedConfig.localCliPreset?.trim() || "custom";
          return {
            executorLabel: `Local CLI · ${matchedConfig.name}`,
            executorType: "local-cli" as const,
            localCliPreset: presetId,
            modelConfigId: matchedConfig.id
          };
        }
        return {
          executorLabel: `Model API · ${matchedConfig.name}`,
          executorType: "model-api" as const,
          modelConfigId: matchedConfig.id
        };
      }
      throw new Error("Selected model configuration no longer exists. Select another model.");
    }

    const executorType =
      requested?.executorType ??
      projectDefaults?.defaultExecutorType ??
      settings.defaultExecutorType;

    if (executorType === "local-cli") {
      const requestedPreset =
        requested?.localCliPreset?.trim() ||
        projectDefaults?.defaultLocalCliPreset?.trim() ||
        settings.defaultLocalCliPreset?.trim() ||
        "";
      let resolvedPresetId: LocalCliPresetId | null = isLocalCliPresetId(requestedPreset)
        ? requestedPreset
        : null;

      if (requestedPreset && !resolvedPresetId) {
        throw new Error("Unknown Local CLI preset. Select another agent.");
      }
      if (!resolvedPresetId) {
        const configuredCli =
          settings.modelConfigs.find(
            (item) => item.id === settings.defaultModelConfigId && item.kind === "local-cli"
          ) ?? settings.modelConfigs.find((item) => item.kind === "local-cli");
        if (configuredCli) {
          const presetId = configuredCli.localCliPreset?.trim() || "custom";
          return {
            executorLabel: `Local CLI · ${configuredCli.name}`,
            executorType: "local-cli" as const,
            localCliPreset: presetId,
            modelConfigId: configuredCli.id
          };
        }
        resolvedPresetId = settings.localCliCommandOverride ? "custom" : null;
      }

      if (!resolvedPresetId) {
        throw new Error(
          "No Local CLI preset is configured. Choose a Local CLI in Settings or switch to Model API."
        );
      }

      const preset = getLocalCliPreset(resolvedPresetId);

      return {
        executorLabel: `Local CLI · ${preset?.name ?? resolvedPresetId}`,
        executorType: "local-cli" as const,
        localCliPreset: resolvedPresetId
      };
    }

    return {
      executorLabel: `Model API · ${settings.modelName}`,
      executorType: "model-api" as const
    };
  }

  async function resolveTaskCollaborators(
    settings: ExecutionSettings,
    requestedCollaborators: Array<Omit<TaskCollaborator, "id" | "label"> & { id?: string; label?: string }> | undefined,
    fallbackSelection: ExecutorSelection,
    projectDefaults: {
      defaultExecutorType: "model-api" | "local-cli";
      defaultLocalCliPreset?: string | null;
    } | null
  ): Promise<
    Array<{
      collaborator: TaskCollaborator;
      executor: ExecutorAssignment;
    }>
  > {
    if (!requestedCollaborators || requestedCollaborators.length === 0) {
      const primary = await getExecutorAssignment(
        settings,
        fallbackSelection,
        projectDefaults
      );
      const id = primary.modelConfigId
        ? `model-config:${primary.modelConfigId}`
        : primary.executorType === "local-cli"
          ? `local-cli:${primary.localCliPreset || "custom"}`
          : "model-api";
      return [
        {
          collaborator: {
            executorType: primary.executorType,
            id,
            label: shortExecutorLabel(primary),
            localCliPreset: primary.localCliPreset ?? null,
            ...(primary.modelConfigId ? { modelConfigId: primary.modelConfigId } : {}),
            role: null
          },
          executor: primary
        }
      ];
    }

    const seen = new Set<string>();
    const resolved: Array<{
      collaborator: TaskCollaborator;
      executor: ExecutorAssignment;
    }> = [];

    for (const item of requestedCollaborators) {
      const { id: memberId, label, executorType, localCliPreset, modelConfigId, ...options } = item;
      if (executorType === "local-cli" && localCliPreset && !isLocalCliPresetId(localCliPreset)) {
        throw new Error("Unknown Local CLI preset. Select another agent.");
      }
      const assignment = await getExecutorAssignment(settings, { executorType, localCliPreset, modelConfigId }, projectDefaults);
      if (assignment.executorType !== executorType ||
          (executorType === "local-cli" && localCliPreset && assignment.localCliPreset !== localCliPreset)) {
        throw new Error("Selected model configuration has changed. Select the agent again.");
      }
      const executor = { ...assignment, ...options };
      const effective = resolveSettingsForExecutor(settings, executor);
      if (executor.executorType === "local-cli") {
        const preset = getLocalCliPreset(executor.localCliPreset);
        if (item.model && !preset?.supportsModelFlag) throw new Error("This CLI cannot select a model.");
        if ((item.access === "read" || item.duty === "plan" || item.duty === "review") && !preset?.readOnlyArgs) {
          throw new Error("Select a Local CLI with read-only support or a Model API.");
        }
        if (item.effort && !preset?.effortArgPrefix) {
          throw new Error("Unsupported CLI reasoning effort.");
        }
      } else if (item.effort && effective.modelProvider !== "openai") {
        throw new Error("This Model API does not support reasoning effort.");
      }
      const baseId =
        memberId?.trim() ||
        (executor.modelConfigId
          ? `model-config:${executor.modelConfigId}`
          : executor.executorType === "local-cli"
            ? `local-cli:${executor.localCliPreset || "custom"}`
            : "model-api");
      if (memberId && seen.has(baseId)) throw new Error("Each collaborator needs a unique ID.");
      let id = baseId;
      for (let i = 2; seen.has(id); i++) id = `${baseId}:${i}`;
      seen.add(id);
      resolved.push({
        collaborator: {
          ...options,
          executorType: executor.executorType,
          id,
          label: label?.trim() || shortExecutorLabel(executor),
          localCliPreset: executor.localCliPreset ?? null,
          ...(executor.modelConfigId ? { modelConfigId: executor.modelConfigId } : {}),
          role: item.role?.trim() || null
        },
        executor
      });
    }

    return resolved;
  }

  async function getProjectDefaults(record: {
    projectId: string | null;
  }) {
    if (!record.projectId) {
      return null;
    }

    const project = (await projects.listProjects()).find(
      (currentProject) => currentProject.id === record.projectId
    );

    if (!project) {
      throw new Error("Selected Project was not found");
    }

    return {
      autonomyMode: project.autonomyMode,
      taskDefaults: project.taskDefaults,
      defaultExecutorType: project.defaultExecutorType,
      defaultLocalCliPreset: project.defaultLocalCliPreset,
      workspacePath: project.workspacePath
    };
  }

  async function resolveWorkflowRunExecutorAssignments(input: {
    settings: ExecutionSettings;
    task: Task;
    workflow: WorkflowFile;
    workflowRun: WorkflowRun;
  }) {
    const plannedNodes = planWorkflowDag(input.workflow);
    const storedAssignments = readExecutorAssignments({
      executorAssignments: input.workflowRun.executorAssignments
    });
    const projectDefaults = await getProjectDefaults(input.task);
    const executorAssignments: Record<string, ExecutorAssignment> = {};

    for (const node of plannedNodes) {
      executorAssignments[node.id] =
        storedAssignments[node.id] ??
        (await getExecutorAssignment(input.settings, undefined, projectDefaults));
    }

    return executorAssignments;
  }

  return {
    getExecutorAssignment,
    resolveTaskCollaborators,
    getProjectDefaults,
    resolveWorkflowRunExecutorAssignments
  };
}

export type ExecutorResolver = ReturnType<typeof createExecutorResolver>;
