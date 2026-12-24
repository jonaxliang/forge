import {
  type LocalCliPresetId,
  type WorkflowFile,
  buildExitEvaluationPrompt,
  getLocalCliPreset,
  normalizeArtifactOutput,
  parseExitEvaluationResponse
} from "@forge/core";
import { type NodeRun, type Task, type WorkflowFileMetadata } from "@forge/db";
import { getErrorMessage } from "../shared/errors.js";
import { diagnostic } from "../shared/diagnostics.js";
import { allocateContext } from "./context-budget.js";
import { type TaskWorkflowExitEvaluator, type TaskWorkflowNodeExecutor, type TaskDependencyOutput } from "../orchestration/task-workflow-runner.js";
import { taskPatch } from "../workspace/task-workspace.js";
import {
  resolveExecutorUsageModel,
  resolveSettingsForExecutor,
  isModelConfigured,
  type LocalCliPromptExecutor,
  createPlanningLanguageModel
} from "./providers.js";
import { parseTaskImages, taskImageRef } from "@forge/core";
import { generateText, streamText } from "ai";
import { type LocalCliExecutionResult } from "./local-cli-runner.js";
import type { ExecutorAssignment } from "../orchestration/workflow-runner-types.js";

function cliArgs(preset: LocalCliPresetId, args?: string, effort?: ExecutorAssignment["effort"]) {
  if (!effort) return args;
  const prefix = getLocalCliPreset(preset)?.effortArgPrefix;
  if (!prefix) throw new Error("Unsupported CLI reasoning effort.");
  const flag = prefix + effort;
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

const planningTypes = new Set(["planning", "planning-agent", "plan", "analyze", "analysis"]);

export function readOnlyArgs(preset?: string | null) {
  const args = getLocalCliPreset(preset)?.readOnlyArgs;
  if (!args) throw new Error("Select a Local CLI with read-only support or a Model API.");
  return args;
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

  const sources = new Map<string, string>();
  const inputArtifacts = resolveWorkflowNodeInputArtifacts({ node, nodeRuns, workflowFile, workflow })
    .map((artifact, index) => {
      const { content, ...source } = artifact;
      const contentRef = sources.get(content);
      if (contentRef && content.length > contentRef.length + 3) return { ...source, contentRef };
      if (!contentRef) sources.set(content, `workflowNode.inputArtifacts[${index}].content`);
      return artifact;
    });
  const excerpts = allocateContext(taskDependencyOutputs.flatMap(task =>
    task.outputs.map(entry => entry.output).filter(value => !sources.has(value))));
  const dependencies = taskDependencyOutputs.map((task, i) => ({
    ...task,
    outputs: task.outputs.map((entry, j) => {
      const { output, ...source } = entry;
      const outputRef = sources.get(output);
      if (outputRef) return { ...source, outputRef };
      sources.set(output, `taskDependencyOutputs[${i}].outputs[${j}].output`);
      const content = excerpts.get(output)!;
      return content === output ? entry : { ...source, output: content, originalChars: output.length, truncated: true };
    })
  }));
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
        inputArtifacts,
        inputs: node.inputs,
        instruction: node.instruction ?? null,
        outputs: node.outputs,
        type: node.type,
        uses: node.uses
      },
      ...(retryContext ? { retryContext } : {}),
      taskDependencyOutputs: dependencies
    }),
    system:
      "You execute one Forge Workflow Node. Produce concise, usable work output for this node only. Use provided inputArtifacts as the source material for artifact inputs. If retryContext is provided, resolve all reported failures or review feedback. Default textual deliverables to Markdown. If you need to explain before the deliverable, end with a section titled 以下是最终版Markdown文档 and put only the final Markdown document after it."
  };
}

type TaskImage = { id: string; mediaType: string; data: string };

function labelImages(prompt: string, images: TaskImage[]) {
  const labeled = images.reduce((text, image, index) =>
    text.replaceAll(taskImageRef(image.id), "[Image " + (index + 1) + "]"), prompt);
  return parseTaskImages(labeled).text;
}

export function imagePrompt(prompt: string, images: TaskImage[]) {
  if (!images.length) return prompt;
  return [{ role: "user" as const, content: [
    { type: "text" as const, text: labelImages(prompt, images) },
    ...images.map(({ data, mediaType }) => ({ type: "image" as const, image: Buffer.from(data, "base64"), mediaType }))
  ] }];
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
  runLocalCli: LocalCliPromptExecutor,
  images: TaskImage[] = []
) {
  const effectiveSettings = resolveSettingsForExecutor(settings, executor);
  diagnostic("executor.start", { taskId: task.id, nodeRunId: nodeRun.id, workflowRunId: nodeRun.workflowRunId,
    executorType: executor?.executorType ?? "model-api", attempt: nodeRun.attemptCount, timeoutMs });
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
    const readOnly = executor.access === "read" || planningTypes.has(node.type) ||
      workflowFile.id === "direct-task" && (
      task.execution?.strategy === "analysis" || task.execution?.strategy === "plan" || node.type === "parallel-agent"
    );
    const preset = getLocalCliPreset(presetId);
    const isRetryAttempt = nodeRun.attemptCount > 1;
    const session = isRetryAttempt ? executor.repairSessionId : executor.resumeSessionId;
    const resumeSessionId = preset?.supportsSessionResume && session?.trim() || null;

    const fallbackModel = resolveExecutorUsageModel(executor, effectiveSettings);
    const applyUsageModel = (trace?: NodeRun["trace"]) =>
      (trace ?? []).map(item => item.usage
        ? { ...item, usage: { ...item.usage, model: item.usage.model?.trim() || fallbackModel } }
        : item);

    const runOnce = async (useSessionId: string | null) => {
      diagnostic("cli.start", { taskId: task.id, nodeRunId: nodeRun.id, resume: !!useSessionId, readOnly });
      const delta = isRetryAttempt ? retryContext : executor.resumePrompt;
      const prompt = useSessionId && delta?.trim() || executionRequest.prompt;
      const ids = parseTaskImages(prompt).ids;
      const attached = useSessionId ? images.filter(image => ids.includes(image.id)) : images;
      return runLocalCli({
        commandOverride: readOnly ? undefined : effectiveSettings.localCliCommandOverride || undefined,
        cwd: workspacePath ?? undefined,
        extraArgs: cliArgs(presetId, readOnly ? readOnlyArgs(presetId) : effectiveSettings.localCliExtraArgs || undefined, executor.effort),
        model: effectiveSettings.localCliModel || undefined,
        onProgress: onProgress
          ? (snapshot) => {
              onProgress({
                output: snapshot.output,
                sessionId: snapshot.sessionId,
                trace: applyUsageModel(snapshot.trace)
              });
            }
          : undefined,
        permissionMode: readOnly ? "default" : effectiveSettings.localCliPermissionMode,
        presetId,
        prompt: labelImages(prompt, attached),
        images: attached,
        sessionId: useSessionId,
        sessionTitle: node.id + " · " + task.title,
        signal,
        streamJson: Boolean(preset?.streamProtocol),
        systemPrompt: useSessionId ? undefined : executionRequest.system,
        timeoutMs
      });
    };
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
      trace: [...applyUsageModel(result.trace), ...(resumed ? [{ id: "resumed", kind: "status" as const, status: "succeeded" as const, title: "Session resumed" }] : [])]
    };
  }

  function withUsage(text: string, total: number | undefined, model?: string) {
    const resolvedModel = model?.trim() || resolveExecutorUsageModel(executor, effectiveSettings);
    return {
      output: normalizeArtifactOutput(text),
      trace: [{ id: "usage", kind: "status" as const, status: "succeeded" as const,
        usage: total === undefined ? undefined : { total, ...(resolvedModel ? { model: resolvedModel } : {}) },
        title: "Tokens · " + (total ?? "—") }]
    };
  }

  if (onProgress) {
    const streamed = streamText({
      abortSignal: signal,
      model: createPlanningLanguageModel(effectiveSettings),
      prompt: imagePrompt(executionRequest.prompt, images),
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
    prompt: imagePrompt(executionRequest.prompt, images),
    system: executionRequest.system,
    ...apiOptions(executor?.effort, 0.2)
  });

  return withUsage(text, totalUsage?.totalTokens, response?.modelId);
}

export async function evaluateTaskWorkflowNodeExit(
  input: Parameters<TaskWorkflowExitEvaluator>[0],
  runLocalCli: LocalCliPromptExecutor,
  images: TaskImage[] = []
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
    const readOnly = input.task.mode === "direct" || input.executor.access === "read" ||
      planningTypes.has(input.node.type);
    const result = await runLocalCli({
      commandOverride: readOnly ? undefined : effectiveSettings.localCliCommandOverride || undefined,
      cwd: input.workspacePath ?? undefined,
      extraArgs: cliArgs(presetId, readOnly
        ? readOnlyArgs(presetId) : effectiveSettings.localCliExtraArgs || undefined, input.executor.effort),
      streamJson: Boolean(getLocalCliPreset(presetId)?.streamProtocol),
      model: effectiveSettings.localCliModel || undefined,
      permissionMode: readOnly ? "default" : effectiveSettings.localCliPermissionMode,
      presetId,
      sessionTitle: "评审 · " + input.task.title,
      prompt: labelImages(evalPrompt.prompt, images),
      images,
      signal: input.signal,
      systemPrompt: evalPrompt.system,
      timeoutMs: Math.max(30, effectiveSettings.nodeTimeoutSeconds) * 1000
    });

    const usage = result.trace?.find(item => item.usage)?.usage;
    const fallbackModel = resolveExecutorUsageModel(input.executor, effectiveSettings);
    return {
      ...parseExitEvaluationResponse(result.stdout),
      usage: { totalTokens: usage?.total, costUsd: usage?.costUsd, model: usage?.model?.trim() || fallbackModel }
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
    prompt: imagePrompt(evalPrompt.prompt, images),
    system: evalPrompt.system,
    ...apiOptions(input.executor?.effort, 0)
  });

  return {
    ...parseExitEvaluationResponse(text),
    usage: {
      totalTokens: totalUsage?.totalTokens,
      model: response?.modelId?.trim() || resolveExecutorUsageModel(input.executor, effectiveSettings)
    }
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
