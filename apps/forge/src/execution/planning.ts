import { taskResources, type TaskResources, type LocalCliPresetId } from "@forge/core";
import {
  executorTypes,
  type ExecutionSettings,
  type WorkflowFileMetadata,
  type DecompositionResultItemInput
} from "@forge/db";
import { z } from "zod";
import { type ExecutorAssignment } from "../orchestration/task-workflow-runner.js";
import { resolveSettingsForExecutor, type LocalCliPromptExecutor, createPlanningLanguageModel } from "./providers.js";
import { generateText, Output } from "ai";
import { readOnlyArgs } from "./workflow-executor.js";

export const workflowStepSchema = z.enum([
  "analyze",
  "research",
  "implement",
  "write",
  "verify",
  "review"
]);
export const workflowSteps = z.array(workflowStepSchema).min(1).max(6);
export const plannedStepSkillSchema = z.object({
  step: workflowStepSchema,
  skills: z.array(z.string().trim().min(1))
});

export type PlanningSkillSummary = {
  description: string;
  name: string;
  ref: string;
};

const plannedTaskSchema = z.object({
  body: z.string().trim().min(1),
  dependsOn: z.array(z.string().trim().min(1)).optional(),
  executorLabel: z.string().trim().optional(),
  executorType: z.enum(executorTypes).optional(),
  id: z.string().trim().min(1).optional(),
  title: z.string().trim().min(1)
});

export const plannedTasksSchema = z.object({
  kind: z.literal("tasks").optional(),
  stepSkills: z.array(plannedStepSkillSchema).optional(),
  summary: z.string().trim().optional(),
  steps: workflowSteps.optional(),
  tasks: z.array(plannedTaskSchema.extend({ orderOnly: plannedTaskSchema.shape.dependsOn })).min(1)
});
const modelTasks = z.array(plannedTaskSchema.extend(taskResources.shape)).min(1);
const plannedClarificationSchema = z.object({
  kind: z.literal("clarification"),
  questions: z.array(z.string().trim().min(1)).min(1).max(3),
  summary: z.string().trim().optional()
});
const plannedRequirementOutputSchema = z.object({
  kind: z.enum(["tasks", "clarification"]).optional(),
  questions: z.array(z.string().trim().min(1)).min(1).max(3).optional(),
  stepSkills: z.array(plannedStepSkillSchema).optional(),
  summary: z.string().trim().optional(),
  steps: workflowSteps.optional(),
  tasks: modelTasks.optional()
});

export type RequirementPlanner = (input: {
  executor?: ExecutorAssignment;
  requirement: {
    id: string;
    projectId?: string | null;
    title: string;
    body: string;
  };
  settings: ExecutionSettings;
  skills?: PlanningSkillSummary[];
  workspacePath?: string | null;
  workflowFile: WorkflowFileMetadata;
}) => Promise<PlannedRequirementDecomposition>;

export type PlannedRequirementTasks = {
  kind: "tasks";
  stepSkills?: Array<z.infer<typeof plannedStepSkillSchema>>;
  steps?: z.infer<typeof workflowSteps>;
  items: Array<
    Pick<DecompositionResultItemInput, "body" | "dependsOn" | "orderOnly" | "id" | "sortOrder" | "title"> & TaskResources
  >;
  summary: string;
};

export type PlannedRequirementClarification = {
  kind: "clarification";
  questions: string[];
  summary: string;
};

export type PlannedRequirementDecomposition =
  | PlannedRequirementTasks
  | PlannedRequirementClarification;

export async function planRequirementWithExecutor(
  {
    executor,
    requirement,
    settings,
    skills,
    workflowFile,
    workspacePath
  }: Parameters<RequirementPlanner>[0],
  runLocalCli: LocalCliPromptExecutor
) {
  const effectiveSettings = resolveSettingsForExecutor(settings, executor);
  const planningRequest = buildRequirementPlanningRequest({
    requirement,
    skills,
    workflowFile
  });
  const isDynamic = workflowFile.templateType === "snapshot" && !workflowFile.id;

  if (executor?.executorType === "local-cli") {
    const presetId = (executor.localCliPreset ||
      effectiveSettings.defaultLocalCliPreset ||
      "custom") as LocalCliPresetId;
    const stepSkillsExample =
      isDynamic && skills?.length
        ? '"stepSkills":[{"step":"verify","skills":["' + skills[0]!.ref + '"]}],'
        : "";
    const jsonInstruction = [
      planningRequest.system,
      `Return ONLY a valid JSON object matching either {"kind":"tasks",${isDynamic ? '"steps":["implement","verify"],' + stepSkillsExample : ""}"summary":"...","tasks":[{"id":"item_1","title":"...","body":"...","dependsOn":[],"produces":[],"consumes":[],"reads":[],"writes":[]}]} or {"kind":"clarification","summary":"...","questions":["..."]}. Do not wrap with extra commentary.`
    ].join(" ");
    const result = await runLocalCli({
      cwd: workspacePath ?? undefined,
      extraArgs: readOnlyArgs(presetId),
      model: effectiveSettings.localCliModel || undefined,
      permissionMode: "default",
      presetId,
      sessionTitle: "拆解 · " + requirement.title,
      prompt: planningRequest.prompt,
      systemPrompt: jsonInstruction,
      timeoutMs: Math.max(30, effectiveSettings.nodeTimeoutSeconds) * 1000
    });
    const parsedJson = extractFirstJsonObject(result.stdout);

    if (!parsedJson) {
      throw new Error("Local CLI decomposition did not return valid JSON");
    }

    return normalizePlannedRequirementOutput(
      plannedRequirementOutputSchema.parse(JSON.parse(parsedJson)),
      skills
    );
  }

  const { output } = await generateText({
    model: createPlanningLanguageModel(effectiveSettings),
    output: Output.object({
      description:
        "A Forge Requirement planning result, either clarification questions or executable Tasks.",
      name: "forgeRequirementPlan",
      schema: plannedRequirementOutputSchema
    }),
    prompt: planningRequest.prompt,
    system: planningRequest.system,
    temperature: 0.2
  });

  return normalizePlannedRequirementOutput(output, skills);
}

function extractFirstJsonObject(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    return trimmed;
  }

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    const inner = fenced[1].trim();
    if (inner.startsWith("{") && inner.endsWith("}")) {
      return inner;
    }
  }

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) {
    return trimmed.slice(start, end + 1);
  }

  return null;
}

function normalizeStepSkills(
  rawStepSkills: Array<z.infer<typeof plannedStepSkillSchema>> | undefined,
  steps: z.infer<typeof workflowSteps> | undefined,
  allowedSkills?: PlanningSkillSummary[]
): Array<z.infer<typeof plannedStepSkillSchema>> | undefined {
  if (!rawStepSkills?.length) {
    return undefined;
  }

  const allowedSteps = steps ? new Set<string>(steps) : null;
  const allowedRefs = allowedSkills
    ? new Set(
        allowedSkills.map((skill) =>
          skill.ref.startsWith("skill:") ? skill.ref : `skill:${skill.ref}`
        )
      )
    : null;
  if (allowedRefs && allowedRefs.size === 0) {
    return undefined;
  }

  const byStep = new Map<z.infer<typeof workflowStepSchema>, string[]>();
  for (const entry of rawStepSkills) {
    if (allowedSteps && !allowedSteps.has(entry.step)) {
      continue;
    }
    const existing = byStep.get(entry.step) ?? [];
    for (const rawRef of entry.skills) {
      const normalized = rawRef.startsWith("skill:") ? rawRef : `skill:${rawRef}`;
      if (allowedRefs && !allowedRefs.has(normalized)) {
        continue;
      }
      if (!existing.includes(normalized)) {
        existing.push(normalized);
      }
    }
    if (existing.length > 0) {
      byStep.set(entry.step, existing);
    }
  }

  return byStep.size > 0
    ? [...byStep.entries()].map(([step, skills]) => ({ step, skills }))
    : undefined;
}

function normalizePlannedRequirementOutput(
  output: z.infer<typeof plannedRequirementOutputSchema>,
  allowedSkills?: PlanningSkillSummary[]
): PlannedRequirementDecomposition {
  if (output.kind === "clarification") {
    const clarification = plannedClarificationSchema.parse(output);

    return {
      kind: "clarification",
      questions: clarification.questions.map((question) => question.trim()),
      summary: clarification.summary?.trim() || "Requirement needs clarification."
    };
  }

  const plannedTasks = plannedTasksSchema.extend({ tasks: modelTasks }).parse(output);
  const tasks = plannedTasks.tasks;

  if (tasks.length === 0) {
    throw new Error("Model returned no decomposition result items");
  }

  const stepSkills = normalizeStepSkills(
    plannedTasks.stepSkills,
    plannedTasks.steps,
    allowedSkills
  );

  return {
    kind: "tasks",
    ...(plannedTasks.steps ? { steps: plannedTasks.steps } : {}),
    ...(stepSkills ? { stepSkills } : {}),
    items: tasks.map((task, index) => {
      if (!task.title?.trim() || !task.body?.trim()) {
        throw new Error("Model returned an invalid decomposition result item");
      }

      return {
        ...taskResources.parse(task),
        body: task.body.trim(),
        dependsOn: task.dependsOn ?? [],
        id: task.id ?? `item_${index + 1}`,
        sortOrder: index,
        title: task.title.trim()
      };
    }),
    summary:
      plannedTasks.summary?.trim() ||
      `拆解出 ${tasks.length} 个任务，确认后可生成任务。`
  };
}

export function buildRequirementPlanningRequest({
  requirement,
  skills,
  workflowFile
}: {
  requirement: Pick<Parameters<RequirementPlanner>[0]["requirement"], "body" | "title">;
  skills?: PlanningSkillSummary[];
  workflowFile: Pick<WorkflowFileMetadata, "name"> & { id?: string; templateType?: string; definition?: string };
}) {
  const isFixedSnapshot = Boolean(
    workflowFile.templateType === "snapshot" && workflowFile.id && workflowFile.definition
  );
  const isDynamic = workflowFile.templateType === "snapshot" && !workflowFile.id;
  const availableSkills =
    !isFixedSnapshot && skills?.length
      ? skills.map(({ description, name, ref }) => ({ description, name, ref }))
      : [];

  return {
    prompt: JSON.stringify({
      ...(availableSkills.length > 0 ? { availableSkills } : {}),
      requirement: {
        body: requirement.body,
        title: requirement.title
      },
      workflowFile: {
        ...(isFixedSnapshot
          ? { fixedWorkflow: JSON.parse(workflowFile.definition!) } : {}),
        name: workflowFile.name
      }
    }),
    system: [
      "You plan Forge Requirements before execution. Plan only, never modify files.",
      ...(workflowFile.templateType !== "snapshot" ? [] : [workflowFile.id
        ? "Use the fixed workflow for each task. Do not duplicate its stages as tasks or change review gates."
        : 'For kind tasks MUST include a top-level "steps" array of 1-6 unique stages shared by all tasks, chosen in order from analyze, research, implement, write, verify, review. Example ["implement","verify"]. Choose the shortest sequence that delivers the goal. Do not split these stages into tasks.']),
      ...(isDynamic && availableSkills.length > 0
        ? [
            'When availableSkills are provided and clearly fit chosen stages, bind them in an optional top-level "stepSkills" array such as [{"step":"review","skills":["skill:code-review"]}], using only exact ref values from availableSkills.'
          ]
        : []),
      "Return either kind \"clarification\" with 1-3 concrete questions, or kind \"tasks\" with concise Task titles and actionable Task bodies.",
      "Ask clarification questions when missing information changes the target object, expected deliverable, audience, scope, constraints, or acceptance criteria.",
      "For reversible implementation choices, state reasonable assumptions in the summary and proceed. Never assume authorization.",
      "Prefer one Task for a single deliverable. Give each Task a stable id, list only necessary upstream ids in dependsOn, and include the deliverable, observable acceptance criteria and verification evidence in its body.",
      "For multiple Tasks identify independent work and joins. Preserve requested ordering. Use produces and consumes arrays of matching names for deliverables passed between Tasks only. Exclude external inputs. List known repository-relative file or directory paths in reads and writes without globs. Include shared configuration and tests. Keep dependencies for non-file side effects. Explain the parallel boundaries briefly in the summary.",
      "Preserve the user's target object exactly. Treat capitalized or quoted names as proper nouns unless the Requirement explicitly defines them otherwise.",
      "Do not reinterpret a named target as a generic subject area, acronym expansion, background topic, or encyclopedia category.",
      "For writing and research Requirements, decompose by deliverable workflow such as clarifying target, gathering source material, outlining, drafting, and review instead of inventing content chapters."
    ].join(" ")
  };
}
