import { workflowFileSchema } from "@forge/core";
import { workflowSteps } from "../execution/planning.js";

const stages = {
  analyze: "Identify constraints, dependencies and observable acceptance criteria.",
  research: "Gather relevant evidence, cite sources and identify uncertainties.",
  implement: "Implement the requested changes within the authorized scope and report the changes.",
  write: "Produce the requested deliverable for its intended audience using the available evidence.",
  verify: "Check the deliverable against each acceptance criterion. Record evidence and unverified items.",
  review: "Review the deliverable for correctness and scope. Report unresolved risks with evidence."
};

export type DynamicWorkflowStepSkill = {
  step: string;
  skills: string[];
};

function createLocalSkillId(ref: string, usedIds: Set<string>, index: number): string {
  const withoutPrefix = ref.startsWith("skill:") ? ref.slice("skill:".length) : ref;
  const base =
    withoutPrefix
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || `skill-${index + 1}`;
  let candidate = base;
  let suffix = 2;
  while (usedIds.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

export function buildDynamicWorkflow(
  input: unknown,
  name = "Dynamic workflow",
  stepSkills?: DynamicWorkflowStepSkill[]
) {
  const steps = workflowSteps.parse(input);
  if (new Set(steps).size !== steps.length) throw new Error("Duplicate workflow stage");

  const validStepSet = new Set<string>(steps);
  const refsByStep = new Map<string, string[]>();
  const uniqueRefs: string[] = [];

  for (const entry of stepSkills ?? []) {
    if (!validStepSet.has(entry.step)) {
      continue;
    }
    const list = refsByStep.get(entry.step) ?? [];
    for (const rawRef of entry.skills) {
      const trimmed = rawRef.trim();
      if (!trimmed) continue;
      const normalizedRef = trimmed.startsWith("skill:") ? trimmed : `skill:${trimmed}`;
      if (!list.includes(normalizedRef)) {
        list.push(normalizedRef);
      }
      if (!uniqueRefs.includes(normalizedRef)) {
        uniqueRefs.push(normalizedRef);
      }
    }
    if (list.length > 0) {
      refsByStep.set(entry.step, list);
    }
  }

  const usedIds = new Set<string>();
  const workflowSkills = uniqueRefs.map((ref, index) => ({
    id: createLocalSkillId(ref, usedIds, index),
    ref
  }));
  const localIdByRef = new Map(workflowSkills.map((skill) => [skill.ref, skill.id]));

  const workflow = workflowFileSchema.parse({
    name, version: "1.1",
    inputs: [{ id: "task", type: "task", required: true }],
    ...(workflowSkills.length > 0 ? { skills: workflowSkills } : {}),
    artifacts: steps.map(id => ({ id, type: "markdown", path: id + ".md" })),
    nodes: steps.map((id, index) => {
      const uses = (refsByStep.get(id) ?? []).map((ref) => `skill:${localIdByRef.get(ref)!}`);
      return {
        id, type: id,
        dependsOn: index ? [steps[index - 1]] : [],
        ...(uses.length > 0 ? { uses } : {}),
        inputs: ["task", ...steps.slice(0, index).map(step => "artifact:" + step)],
        instruction: { text: stages[id] },
        outputs: [{ artifact: id }],
        exit: { maxRetries: 1, review: "model", criteria: [stages[id]] }
      };
    })
  });
  return { ...workflow, scope: "task" };
}
