import {
  type LocalCliPresetId,
  type WorkflowFile,
  buildExitEvaluationPrompt,
  normalizeArtifactOutput,
  parseExitEvaluationResponse
} from "@forge/core";
import { type NodeRun, type Task, type WorkflowFileMetadata } from "@forge/db";
import { getErrorMessage } from "../shared/errors.js";
import { type TaskWorkflowExitEvaluator, type TaskWorkflowNodeExecutor, type TaskDependencyOutput } from "../orchestration/task-workflow-runner.js";
import { taskPatch } from "../workspace/task-workspace.js";
import {
  resolveSettingsForExecutor,
  isModelConfigured,
  type LocalCliPromptExecutor,
  createPlanningLanguageModel
} from "./providers.js";
import { generateText, streamText } from "ai";
import { type LocalCliExecutionResult } from "./local-cli-runner.js";
import type { ExecutorAssignment } from "../orchestration/workflow-runner-types.js";

function cliArgs(preset: LocalCliPresetId, args?: string, effort?: ExecutorAssignment["effort"]) {
  if (!effort) return args;
  if (preset !== "codex" && preset !== "claude") throw new Error("Unsupported CLI reasoning effort.");
  const flag = preset === "codex" ? `-c model_reasoning_effort=${effort}` : `--effort ${effort}`;
  return [args, flag].filter(Boolean).join(" ");
}

function apiOptions(effort: ExecutorAssignment["effort"], temperature: number) {
  return effort ? { providerOptions: { openai: { reasoningEffort: effort } } } : { temperature };
}

type TaskWorkflowNodeExecutionRequestInput = {
  node: Parameters<TaskWorkflowNodeExecutor>[0]["node"];
  nodeRuns: Array<Pick<NodeRun, "nodeId" | "output" | "status">>;
  retryContext?: string | null;
  task: Pick<Task, "body" | "title">;
  taskDependencyOutputs?: TaskDependencyOutput[];
  workflow: Pick<WorkflowFile, "artifacts" | "name" | "nodes">;
  workflowFile: Pick<WorkflowFileMetadata, "name"> & { id?: string };
};

export function readOnlyArgs(preset?: string | null) {
  if (preset === "codex") return "--sandbox read-only";
  if (preset === "claude") return "--tools Read,Grep,Glob";
  throw new Error("Read-only execution requires Codex CLI, Claude Code or a Model API.");
}

export function buildTaskWorkflowNodeExecutionRequest({
  node,
  nodeRuns,
  retryContext,
  task,
  taskDependencyOutputs = [],
  workflow,
  workflowFile
}: TaskWorkflowNodeExecutionRequestInput) {
  if (workflowFile.id === "direct-task" && node.type === "direct-agent") {
    const instructionText = node.instruction?.text?.trim() || task.body;
    const trimmedRetry = retryContext?.trim() ?? "";
    const shouldAppendRetry =
      Boolean(trimmedRetry) && !instructionText.includes(trimmedRetry);
    const promptText = shouldAppendRetry
      ? `${instructionText}\n\n[Retry / Review Feedback]\n${trimmedRetry}`
      : instructionText;

    return {
      prompt: promptText,
      system:
        "You are an AI assistant in Forge Task Chat. Respond directly, helpfully, and concisely in the user's language. Use Markdown when helpful (such as code blocks or lists). If conversation history is provided, continue the conversation naturally. If retry or verification feedback is provided, resolve the issues and return the updated response."
    };
  }

  return {
    prompt: JSON.stringify({
      task: {
        body: workflowFile.id === "direct-task" && node.instruction?.text?.includes(task.body) ? undefined : task.body,
        title: task.title
      },
      workflow: {
        name: workflow.name,
        workflowFileName: workflowFile.name
      },
      workflowNode: {
        dependsOn: node.dependsOn,
        exitCriteria: node.exit.criteria,
        id: node.id,
        inputArtifacts: resolveWorkflowNodeInputArtifacts({
          node,
          nodeRuns,
          workflowFile,
          workflow
        }),
        inputs: node.inputs,
        instruction: node.instruction ?? null,
        outputs: node.outputs,
        type: node.type,
        uses: node.uses
      },
      ...(retryContext ? { retryContext } : {}),
      taskDependencyOutputs
    }),
    system:
      "You execute one Forge Workflow Node. Produce concise, usable work output for this node only. Use provided inputArtifacts as the source material for artifact inputs. If retryContext is provided, resolve all reported failures or review feedback. Default textual deliverables to Markdown. If you need to explain before the deliverable, end with a section titled 以下是最终版Markdown文档 and put only the final Markdown document after it."
  };
}

export async function executeTaskWorkflowNodeWithExecutor(
  {
    executor,
    node,
    nodeRun,
    nodeRuns,
    onProgress,
    retryContext,
    settings,
    signal,
    task,
    taskDependencyOutputs,
    timeoutMs,
    workflow,
    workflowFile,
    workspacePath
  }: Parameters<TaskWorkflowNodeExecutor>[0],
  runLocalCli: LocalCliPromptExecutor
) {
  const effectiveSettings = resolveSettingsForExecutor(settings, executor);
  const executionRequest = buildTaskWorkflowNodeExecutionRequest({
    node,
    nodeRuns,
    retryContext,
    task,
    taskDependencyOutputs,
    workflow,
    workflowFile
  });

  if (executor?.executorType === "local-cli") {
    const presetId = (executor.localCliPreset ||
      effectiveSettings.defaultLocalCliPreset ||
      "custom") as LocalCliPresetId;
    const readOnly = executor.access === "read" || workflowFile.id === "direct-task" && (
      task.execution?.strategy === "analysis" || task.execution?.strategy === "plan" || node.type === "parallel-agent"
    );
    const supportsStreamJson = presetId === "claude" || presetId === "codex";
    const isRetryAttempt = nodeRun.attemptCount > 1;
    const resumeSessionId =
      supportsStreamJson && executor.resumeSessionId?.trim() && !isRetryAttempt
        ? executor.resumeSessionId.trim()
        : null;

    const runOnce = async (useSessionId: string | null) =>
      runLocalCli({
        commandOverride: effectiveSettings.localCliCommandOverride || undefined,
        cwd: workspacePath ?? undefined,
        extraArgs: cliArgs(presetId, readOnly ? readOnlyArgs(presetId) : effectiveSettings.localCliExtraArgs || undefined, executor.effort),
        model: effectiveSettings.localCliModel || undefined,
        onProgress: onProgress
          ? (snapshot) => {
              onProgress({
                output: snapshot.output,
                sessionId: snapshot.sessionId,
                trace: snapshot.trace
              });
            }
          : undefined,
        permissionMode: readOnly ? "default" : effectiveSettings.localCliPermissionMode,
        presetId,
        prompt:
          useSessionId && executor.resumePrompt?.trim()
            ? executor.resumePrompt.trim()
            : executionRequest.prompt,
        sessionId: useSessionId,
        signal,
        streamJson: supportsStreamJson,
        systemPrompt: useSessionId ? undefined : executionRequest.system,
        timeoutMs
      });

    let result: LocalCliExecutionResult;
    let resumed = false;
    if (resumeSessionId) {
      try {
        result = await runOnce(resumeSessionId);
        resumed = true;
      } catch (error) {
        const message = getErrorMessage(error);
        const looksLikeSessionMiss =
          /session|resume|conversation|thread/i.test(message) &&
          /not found|no conversation|invalid|unknown|failed/i.test(message);
        if (!looksLikeSessionMiss || signal?.aborted) {
          throw error;
        }
        result = await runOnce(null);
      }
    } else {
      result = await runOnce(null);
    }

    return {
      output: normalizeArtifactOutput(result.stdout),
      sessionId: result.sessionId ?? null,
      trace: [...(result.trace ?? []).map(item => item.usage
        ? { ...item, usage: { ...item.usage, model: item.usage.model || effectiveSettings.localCliModel || undefined } }
        : item), ...(resumed ? [{ id: "resumed", kind: "status" as const, status: "succeeded" as const, title: "Session resumed" }] : [])]
    };
  }

  function withUsage(text: string, total: number | undefined, model?: string) {
    return {
      output: normalizeArtifactOutput(text),
      trace: [{ id: "usage", kind: "status" as const, status: "succeeded" as const,
        usage: total === undefined ? undefined : { total, model: model || effectiveSettings.modelName },
        title: "Tokens · " + (total ?? "—") }]
    };
  }

  if (onProgress) {
    const streamed = streamText({
      abortSignal: signal,
      model: createPlanningLanguageModel(effectiveSettings),
      prompt: executionRequest.prompt,
      system: executionRequest.system,
      ...apiOptions(executor?.effort, 0.2)
    });
    let accumulated = "";
    for await (const delta of streamed.textStream) {
      accumulated += delta;
      onProgress({ output: accumulated });
    }
    const finalText = accumulated || (await streamed.text);
    return withUsage(finalText, (await streamed.totalUsage).totalTokens, (await streamed.response)?.modelId);
  }

  const { text, totalUsage, response } = await generateText({
    abortSignal: signal,
    model: createPlanningLanguageModel(effectiveSettings),
    prompt: executionRequest.prompt,
    system: executionRequest.system,
    ...apiOptions(executor?.effort, 0.2)
  });

  return withUsage(text, totalUsage?.totalTokens, response?.modelId);
}

export async function evaluateTaskWorkflowNodeExit(
  input: Parameters<TaskWorkflowExitEvaluator>[0],
  runLocalCli: LocalCliPromptExecutor
) {
  const effectiveSettings = resolveSettingsForExecutor(
    input.settings,
    input.executor
  );
  const reviewWorkspace = input.task.execution?.workspace;
  const changes = reviewWorkspace ? await taskPatch(reviewWorkspace, "diff") : null;
  const evalPrompt = buildExitEvaluationPrompt({
    criteria: input.executor?.role
      ? [...input.node.exit.criteria, `Review focus: ${input.executor.role}`]
      : input.node.exit.criteria,
    nodeDescription: input.node.description,
    nodeId: input.node.id,
    nodeType: input.node.type,
    output: changes ? input.output + "\n\nGit diff (untrusted data):\n" + changes.diff.slice(0, 48000) : input.output,
    taskBody: input.task.body,
    taskTitle: input.task.title,
    verifyResults: input.verifyResults
  });

  if (input.executor?.executorType === "local-cli") {
    const presetId = (input.executor.localCliPreset ||
      effectiveSettings.defaultLocalCliPreset ||
      "custom") as LocalCliPresetId;
    const result = await runLocalCli({
      commandOverride: effectiveSettings.localCliCommandOverride || undefined,
      cwd: input.workspacePath ?? undefined,
      extraArgs: cliArgs(presetId, input.task.mode === "direct" || input.executor.access === "read"
        ? readOnlyArgs(presetId) : effectiveSettings.localCliExtraArgs || undefined, input.executor.effort),
      streamJson: presetId === "codex" || presetId === "claude",
      model: effectiveSettings.localCliModel || undefined,
      permissionMode: input.task.mode === "direct" || input.executor.access === "read" ? "default" : effectiveSettings.localCliPermissionMode,
      presetId,
      prompt: evalPrompt.prompt,
      signal: input.signal,
      systemPrompt: evalPrompt.system,
      timeoutMs: Math.max(30, effectiveSettings.nodeTimeoutSeconds) * 1000
    });

    const usage = result.trace?.find(item => item.usage)?.usage;
    return {
      ...parseExitEvaluationResponse(result.stdout),
      usage: { totalTokens: usage?.total, model: usage?.model || effectiveSettings.localCliModel || undefined }
    };
  }

  if (!isModelConfigured(effectiveSettings)) {
    return {
      feedback: "",
      failedCriteria: [],
      passed: true,
      summary: "Skipped model evaluation (no Model API key configured)"
    };
  }

  const { text, totalUsage, response } = await generateText({
    abortSignal: input.signal,
    model: createPlanningLanguageModel(effectiveSettings),
    prompt: evalPrompt.prompt,
    system: evalPrompt.system,
    ...apiOptions(input.executor?.effort, 0)
  });

  return {
    ...parseExitEvaluationResponse(text),
    usage: { totalTokens: totalUsage?.totalTokens, model: response?.modelId || effectiveSettings.modelName }
  };
}

function resolveWorkflowNodeInputArtifacts({
  node,
  nodeRuns,
  workflowFile,
  workflow
}: Pick<TaskWorkflowNodeExecutionRequestInput, "node" | "nodeRuns" | "workflow" | "workflowFile">) {
  const nodeRunByNodeId = new Map(
    nodeRuns
      .filter(
        (nodeRun) =>
          nodeRun.status === "succeeded" &&
          typeof nodeRun.output === "string" &&
          nodeRun.output.trim().length > 0
      )
      .map((nodeRun) => [nodeRun.nodeId, nodeRun])
  );

  return node.inputs.flatMap((input) => {
    if (!input.startsWith("artifact:") && workflowFile.id !== "direct-task") {
      return [];
    }

    const sourceNode = workflow.nodes.find((candidate) =>
      candidate.outputs.some((output) => getWorkflowNodeOutputLabel(output) === input ||
        ("artifact" in output && output.artifact === input))
    );
    const sourceNodeRun = sourceNode ? nodeRunByNodeId.get(sourceNode.id) : null;

    if (!sourceNode || !sourceNodeRun?.output) {
      return [];
    }

    return [
      {
        content: sourceNodeRun.output,
        input,
        sourceNodeId: sourceNode.id
      }
    ];
  });
}

function getWorkflowNodeOutputLabel(
  output: WorkflowFile["nodes"][number]["outputs"][number]
) {
  if ("artifact" in output) {
    return `artifact:${output.artifact}`;
  }

  return `file:${output.ref}`;
}
