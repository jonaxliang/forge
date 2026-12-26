import type {
  DetectedLocalCli,
  ExecutionSettings,
  ExecutorType,
  Project,
  WorkflowFile
} from "@forge/sdk";

export type ExecutorOption = {
  label: string;
  value: string;
  executorType: ExecutorType;
  localCliPreset?: string | null;
  modelConfigId?: string | null;
  brand?: string;
};

export function buildConfiguredExecutorOptions(
  executionSettings: ExecutionSettings | null,
  localClis: DetectedLocalCli[]
): ExecutorOption[] {
  const cliById = new Map(localClis.map((cli) => [cli.id, cli]));
  const options: ExecutorOption[] = [];

  for (const config of executionSettings?.modelConfigs ?? []) {
    if (config.kind === "local-cli") {
      const preset = config.localCliPreset?.trim() || "custom";
      const cliInfo = cliById.get(preset as DetectedLocalCli["id"]);
      const ready =
        localClis.length === 0 ||
        Boolean(
          config.localCliCommandOverride?.trim() ||
            (preset !== "custom" && cliInfo?.installed)
        );
      if (!ready) {
        continue;
      }
      options.push({
        brand: preset,
        executorType: "local-cli",
        label: config.name,
        localCliPreset: preset,
        modelConfigId: config.id,
        value: `model-config:${config.id}`
      });
    } else if (config.configured) {
      options.push({
        brand: config.modelProvider,
        executorType: "model-api",
        label: config.name,
        modelConfigId: config.id,
        value: `model-config:${config.id}`
      });
    }
  }

  return options;
}

export function resolveDefaultExecutorOptionValue(
  options: ExecutorOption[],
  project: Project | null,
  executionSettings: ExecutionSettings | null
): string {
  const preferred = options.find(
    (option) =>
      option.modelConfigId &&
      option.modelConfigId === executionSettings?.defaultModelConfigId
  );
  const matchesProject = (option: ExecutorOption) =>
    option.executorType === project?.defaultExecutorType &&
    (option.executorType !== "local-cli" ||
      !project.defaultLocalCliPreset ||
      option.localCliPreset === project.defaultLocalCliPreset);

  if (preferred && (!project || matchesProject(preferred))) {
    return preferred.value;
  }
  const projectMatch = project ? options.find(matchesProject) : undefined;
  return projectMatch?.value ?? preferred?.value ?? options[0]?.value ?? "";
}

export function getExecutorOptionValue(
  executorType: ExecutorType,
  localCliPreset?: string | null
) {
  if (executorType === "local-cli") {
    return localCliPreset?.trim()
      ? `local-cli:${localCliPreset.trim()}`
      : "local-cli";
  }
  return "model-api";
}

export function readExecutorOptionValue(
  value: string,
  options: ExecutorOption[] = []
): {
  executorType: ExecutorType;
  localCliPreset?: string | null;
  modelConfigId?: string | null;
} {
  const matched = options.find((option) => option.value === value);
  if (matched) {
    return {
      executorType: matched.executorType,
      ...(matched.executorType === "local-cli"
        ? { localCliPreset: matched.localCliPreset ?? null }
        : {}),
      ...(matched.modelConfigId ? { modelConfigId: matched.modelConfigId } : {})
    };
  }
  if (value === "local-cli" || value.startsWith("local-cli:")) {
    const preset = value.startsWith("local-cli:")
      ? value.replace("local-cli:", "")
      : null;
    return {
      executorType: "local-cli",
      localCliPreset: preset || null
    };
  }

  return {
    executorType: "model-api"
  };
}

export function getProjectDefaultExecutorValue(project: Project | null) {
  return getExecutorOptionValue(
    project?.defaultExecutorType ?? "model-api",
    project?.defaultLocalCliPreset ?? null
  );
}

export function createWorkflowRunExecutorAssignments(
  workflow: WorkflowFile,
  defaultExecutorValue: string
) {
  return Object.fromEntries(
    workflow.nodes.map((node) => [node.id, defaultExecutorValue])
  );
}
