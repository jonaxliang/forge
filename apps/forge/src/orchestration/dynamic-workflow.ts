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

export function buildDynamicWorkflow(input: unknown, name = "Dynamic workflow") {
  const steps = workflowSteps.parse(input);
  if (new Set(steps).size !== steps.length) throw new Error("Duplicate workflow stage");
  const workflow = workflowFileSchema.parse({
    name, version: "1.1",
    inputs: [{ id: "task", type: "task", required: true }],
    artifacts: steps.map(id => ({ id, type: "markdown", path: id + ".md" })),
    nodes: steps.map((id, index) => ({
      id, type: id,
      dependsOn: index ? [steps[index - 1]] : [],
      inputs: ["task", ...steps.slice(0, index).map(step => "artifact:" + step)],
      instruction: { text: stages[id] },
      outputs: [{ artifact: id }],
      exit: { maxRetries: 1, review: "model", criteria: [stages[id]] }
    }))
  });
  return { ...workflow, scope: "task" };
}
