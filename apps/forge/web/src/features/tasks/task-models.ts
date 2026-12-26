import { getLocalCliPreset } from "@forge/core";
import { useMemo } from "react";
import type { Task, DetectedLocalCli, ExecutionSettings, ExecutorType, TaskCollaborator } from "@forge/sdk";

export type ModelChoice = {
  id: string;
  label: string;
  sublabel: string;
  executorType: ExecutorType;
  localCliPreset?: string | null;
  modelProvider?: ExecutionSettings["modelProvider"];
  modelConfigId?: string | null;
  ready: boolean;
  defaultModel?: string;
  supportsModel?: boolean;
};

export function getChoiceIdFromTask(task: Task): string {
  if (task.executorType === "local-cli") {
    return `local-cli:${task.localCliPreset || "claude"}`;
  }
  return "model-api";
}

export function choiceId(member: TaskCollaborator): string {
  return member.modelConfigId ? `model-config:${member.modelConfigId}` :
    member.executorType === "local-cli" ? `local-cli:${member.localCliPreset || "custom"}` : "model-api";
}

export function newMember(choice: ModelChoice, members: TaskCollaborator[]): TaskCollaborator {
  let id = choice.id;
  for (let i = 2; members.some(item => item.id === id); i++) id = `${choice.id}:${i}`;
  return {
    id, label: choice.label, executorType: choice.executorType,
    localCliPreset: choice.localCliPreset ?? null,
    ...(choice.modelConfigId ? { modelConfigId: choice.modelConfigId } : {}),
    role: null
  };
}

export function findModelChoice(modelChoices: ModelChoice[], id: string): ModelChoice | undefined {
  const exact = modelChoices.find((choice) => choice.id === id);
  if (exact) {
    return exact;
  }
  if (id.startsWith("local-cli:")) {
    const preset = id.slice("local-cli:".length);
    return modelChoices.find(
      (choice) => choice.executorType === "local-cli" && choice.localCliPreset === preset
    );
  }
  if (id === "model-api") {
    return modelChoices.find((choice) => choice.executorType === "model-api");
  }
  return undefined;
}

export function useTaskModels(
  executionSettings: ExecutionSettings | null,
  localClis: DetectedLocalCli[],
  isZh: boolean
) {
  const modelChoices = useMemo<ModelChoice[]>(() => {
    const choices: ModelChoice[] = [];
    const cliById = new Map(localClis.map((cli) => [cli.id, cli]));

    for (const config of executionSettings?.modelConfigs ?? []) {
      if (config.kind === "local-cli") {
        const preset = config.localCliPreset || "custom";
        const cliInfo = cliById.get(preset as DetectedLocalCli["id"]);
        choices.push({
          executorType: "local-cli",
          id: `model-config:${config.id}`,
          label: config.name,
          localCliPreset: preset,
          defaultModel: config.localCliModel,
          supportsModel: cliInfo?.supportsModelFlag ?? getLocalCliPreset(preset)?.supportsModelFlag,
          modelConfigId: config.id,
          ready: Boolean(config.localCliCommandOverride?.trim() || (preset !== "custom" && cliInfo?.installed)),
          sublabel:
            config.localCliModel ||
            cliInfo?.version ||
            config.localCliCommandOverride ||
            preset
        });
      } else {
        choices.push({
          executorType: "model-api",
          id: `model-config:${config.id}`,
          label: config.name,
          modelProvider: config.modelProvider,
          defaultModel: config.modelName,
          modelConfigId: config.id,
          ready: config.configured,
          sublabel: config.configured
            ? config.modelName || config.modelProvider || "Model API"
            : isZh
              ? "未配置 Key"
              : "API Key required"
        });
      }
    }

    return choices;
  }, [executionSettings, isZh, localClis]);

  function buildCollaboratorsPayload(choiceIds: string[], roles: Record<string, string> = {}): TaskCollaborator[] {
    return choiceIds
      .map((id) => findModelChoice(modelChoices, id))
      .filter((choice): choice is ModelChoice => Boolean(choice))
      .map((choice) => ({
        executorType: choice.executorType,
        id: choice.id,
        label: choice.label,
        localCliPreset: choice.localCliPreset ?? null,
        ...(choice.modelConfigId ? { modelConfigId: choice.modelConfigId } : {}),
        role: roles[choice.id]?.trim() || null
      }));
  }
  return { modelChoices, buildCollaboratorsPayload };
}
