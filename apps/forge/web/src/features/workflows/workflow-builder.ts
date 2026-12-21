import type { Skill } from "@forge/sdk";

export type TemplateBuilderNode = {
  id: string;
  maxRetries: number;
  output: string;
  skillRef: string;
  type: string;
};

function quoteWorkflowValue(value: string) {
  return JSON.stringify(value.trim());
}

function createWorkflowSkillLocalId(ref: string, fallback: string) {
  const withoutPrefix = ref.startsWith("skill:") ? ref.slice("skill:".length) : ref;
  const normalized = withoutPrefix
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return normalized || fallback;
}

export function createWorkflowSourceFromBuilder(
  name: string,
  nodes: TemplateBuilderNode[],
  availableSkills: Skill[] = []
) {
  const safeName = name.trim() || "Untitled Workflow template";
  const safeNodes =
    nodes.length > 0
      ? nodes
      : [
          {
            id: "work",
            maxRetries: 1,
            output: "work.md",
            skillRef: "",
            type: "task-work"
          }
        ];
  const skillByRef = new Map(availableSkills.map((skill) => [skill.ref, skill]));
  const selectedSkillRefs = [
    ...new Set(safeNodes.map((node) => node.skillRef.trim()).filter(Boolean))
  ];
  const workflowSkillEntries = selectedSkillRefs.map((ref, index) => ({
    id: createWorkflowSkillLocalId(ref, `skill-${index + 1}`),
    ref: skillByRef.get(ref)?.ref ?? ref
  }));
  const workflowSkillLocalIdByRef = new Map(
    workflowSkillEntries.map((skill) => [skill.ref, skill.id])
  );
  const skillsBlock =
    workflowSkillEntries.length > 0
      ? `skills:
${workflowSkillEntries
  .map(
    (skill) => `  - id: ${quoteWorkflowValue(skill.id)}
    ref: ${quoteWorkflowValue(skill.ref)}`
  )
  .join("\n")}
`
      : "";

  return `name: ${quoteWorkflowValue(safeName)}
version: "1.1"
inputs:
  - id: task
    type: task
    required: true
${skillsBlock}nodes:
${safeNodes
  .map((node, index) => {
    const safeNodeId = node.id.trim() || `node-${index + 1}`;
    const previousNodeId =
      safeNodes[index - 1]?.id.trim() || `node-${index}`;
    const dependsOn =
      index === 0
        ? ""
        : `    dependsOn: ${quoteWorkflowValue(previousNodeId)}\n`;
    const skillRef = node.skillRef.trim();
    const skillLocalId = workflowSkillLocalIdByRef.get(skillRef);
    const usesBlock = skillLocalId
      ? `    uses:
      - ${quoteWorkflowValue(`skill:${skillLocalId}`)}
`
      : "";

    return `  - id: ${quoteWorkflowValue(safeNodeId)}
    type: ${quoteWorkflowValue(node.type.trim() || "task-work")}
${dependsOn}${usesBlock}    outputs:
      - kind: file
        ref: ${quoteWorkflowValue(node.output.trim() || `${safeNodeId}.md`)}
    exit:
      maxRetries: ${Number.isFinite(node.maxRetries) ? Math.max(0, Math.trunc(node.maxRetries)) : 1}
      review: model
      criteria:
        - Node output is complete enough for the next Workflow Node.`;
  })
  .join("\n")}
`;
}
