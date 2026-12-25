import { parseWorkflowFile, readLegacyWorkflowScope } from "@forge/core";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "../../../web/src/App";
import { createWorkflowSourceFromBuilder } from "../../../web/src/features/workflows/workflow-builder";
import { defaultWorkflowTemplates } from "../../../web/src/features/workflows/default-workflow-templates";
import { getMessages, supportedLocales } from "../../../web/src/i18n";

describe("Workflow Builder", () => {
  it("generates Workflow File Skill declarations from selected builder tools", () => {
    const source = createWorkflowSourceFromBuilder(
      "Code workflow",
      [
        {
          id: "review",
          maxRetries: 1,
          output: "review.md",
          skillRef: "skill:code-review",
          type: "code-review"
        }
      ],
      [
        {
          body: "# Code Review",
          createdAt: "2026-06-14T00:00:00.000Z",
          description: "Reviews code changes.",
          files: [{ content: "# Code Review", path: "SKILL.md" }],
          id: "skl_code_review",
          name: "Code Review",
          projectId: "proj_test",
          ref: "skill:code-review",
          sourceConfigured: false,
          updatedAt: "2026-06-14T00:00:00.000Z"
        }
      ]
    );

    expect(source).toContain("skills:\n  - id: \"code-review\"\n    ref: \"skill:code-review\"");
    expect(source).toContain("uses:\n      - \"skill:code-review\"");
    expect(source).not.toContain("executor:");
    expect(source).not.toContain("agent:worker");
  });

  it("keeps workflow creation and import forms behind modal actions", () => {
    const markup = renderToStaticMarkup(
      <App initialPage="workflow-templates" />
    );

    expect(markup).toContain("New Workflow");
    expect(markup).toContain("Import Workflow");
    expect(markup).not.toContain("Workflow template source");
    expect(markup).not.toContain("Import Recipe");
  });

  it("opens a visual Workflow builder as the new template modal", () => {
    const markup = renderToStaticMarkup(
      <App
        initialPage="workflow-templates"
        initialWorkflowTemplateDialog="new"
      />
    );

    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('id="workflow-template-modal-heading"');
    expect(markup).toContain("New Workflow");
    expect(markup).toContain("Template name");
    expect(markup).toContain("Human-readable name shown in the Workflow template library.");
    expect(markup).toContain("Workflow Nodes");
    expect(markup).toContain("Node ID");
    expect(markup).toContain("template-builder-helper");
    expect(markup).toContain("Stable identifier used by dependencies and run history.");
    expect(markup).toContain("Semantic label for what this Workflow Node does.");
    expect(markup).toContain("Optional reusable tool instructions for this Workflow Node.");
    expect(markup).toContain("Artifact file this Workflow Node should produce.");
    expect(markup).toContain("How many times Forge may retry this Workflow Node.");
    expect(markup).toContain("Add Workflow Node");
    expect(markup).toContain("Create Workflow");
    expect(markup).not.toContain("Workflow template source");
    expect(markup).not.toContain("Built-in templates");
    expect(markup).not.toContain("调研写作拆解模板");
    expect(markup).not.toContain("创意写作拆解模板");
    expect(markup).not.toContain("default-template-card");
    expect(markup).not.toContain("Import Recipe");
  });

  it("derives default template previews from parsed workflow source", () => {
    expect(defaultWorkflowTemplates).toHaveLength(6);

    for (const template of defaultWorkflowTemplates) {
      const parsedWorkflow = parseWorkflowFile(template.source);

      expect(template.workflow).toEqual(parsedWorkflow);
      expect(parsedWorkflow.version).toBe("1.1");
      expect(readLegacyWorkflowScope(template.source)).toBe("task");
      expect(parsedWorkflow.inputs.length).toBeGreaterThan(0);
      expect(parsedWorkflow.skills.length).toBeGreaterThan(0);
      expect(parsedWorkflow.agents.length).toBeGreaterThan(0);
      expect(parsedWorkflow.artifacts.length).toBeGreaterThan(0);
      expect(parsedWorkflow.nodes.length).toBeGreaterThanOrEqual(4);
      for (const { code } of supportedLocales) {
        const { defaultTemplates, builtinCriteria } = getMessages(code).templatePage;
        const copy = defaultTemplates[template.key];
        expect(copy.example).toBeTruthy();
        expect(Object.keys(copy.steps).sort()).toEqual(parsedWorkflow.nodes.map(node => node.id).sort());
        if (code === "zh") {
          expect(copy.name).toBe(parsedWorkflow.name);
          for (const node of parsedWorkflow.nodes) {
            for (const criterion of node.exit.criteria) expect(builtinCriteria?.[criterion]).toBeTruthy();
          }
        }
      }
      expect(
        parsedWorkflow.nodes.every((node) => node.exit.criteria.length > 0)
      ).toBe(true);
    }
  });

  it("keeps default workflow source as the single template definition", () => {
    const moduleSource = readFileSync(
      new URL("../../../web/src/features/workflows/default-workflow-templates.ts", import.meta.url),
      "utf8"
    );

    expect(moduleSource).toContain("createDefaultWorkflowTemplate");
    expect(moduleSource).not.toContain(": WorkflowFile = {");
  });

  it("previews rich Workflow template contracts", () => {
    const markup = renderToStaticMarkup(
      <App initialPage="workflow-templates" initialPreviewWorkflowId="builtin:software-change-task" />
    );

    expect(markup).toContain("Inputs");
    expect(markup).toContain("Skills");
    expect(markup).toContain("Agent Roles");
    expect(markup).toContain("Artifact Types");
    expect(markup).toContain("Exit Criteria");
    expect(markup).toContain("Plan names target files, risks, and the narrow verification path.");
    expect(markup).toContain("plan.md");
    expect(markup).toContain("1 retry");
    expect(markup).toContain("Review");
    expect(markup).toContain("Model review");
  });

  it("opens the source import Workflow form as a modal without default templates", () => {
    const markup = renderToStaticMarkup(
      <App
        initialPage="workflow-templates"
        initialWorkflowTemplateDialog="import"
      />
    );

    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('id="workflow-template-modal-heading"');
    expect(markup).toContain("Import Workflow");
    expect(markup).toContain("Workflow template source");
    expect(markup).toContain("Upload .wf");
    expect(markup).not.toContain("Built-in templates");
  });

  it("previews the selected workflow template as a node graph", () => {
    const taskWorkflow = {
      name: "Code Implementation",
      nodes: [
        {
          dependsOn: [],
          exit: { maxRetries: 1 },
          id: "plan",
          outputs: ["plan.md"],
          type: "implementation-plan"
        },
        {
          dependsOn: ["plan"],
          exit: { maxRetries: 2 },
          id: "code",
          outputs: ["diff.patch"],
          type: "code-change"
        },
        {
          dependsOn: ["plan"],
          exit: { maxRetries: 1 },
          id: "verify",
          outputs: ["verification.md"],
          type: "verification"
        },
        {
          dependsOn: ["code", "verify"],
          exit: { maxRetries: 1 },
          id: "handoff",
          outputs: ["summary.md"],
          type: "handoff"
        }
      ]
    };
    const markup = renderToStaticMarkup(
      <App
        initialPage="workflow-templates"
        initialPreviewWorkflowId="wf_code"
        initialWorkflowFiles={[
          {
            createdAt: "2026-06-14T00:00:00.000Z",
            definition: JSON.stringify(taskWorkflow),
            id: "wf_code",
            name: "Code Implementation",
            nodeCount: 4,
          }
        ]}
      />
    );

    expect(markup).toContain('role="dialog"');
    expect(markup).toContain("Workflow preview");
    expect(markup).toContain("workflow-preview-graph");
    expect(markup).toContain("workflow-dag-map");
    expect(markup.match(/class="workflow-dag-node"/g)).toHaveLength(4);
    expect(markup.match(/class="workflow-dag-edges"/g)).toHaveLength(2);
    expect(markup.match(/vector-effect="non-scaling-stroke"/g)).toHaveLength(4);
    expect(markup.match(/class="workflow-step-detail"/g)).toHaveLength(1);
    expect(markup).toContain("Code Implementation");
    expect(markup).toContain("Start");
    expect(markup).toContain("End");
    expect(markup).toContain("Start node");
    expect(markup).toContain("End node");
    expect(markup).toContain("plan");
    expect(markup).toContain("code");
    expect(markup).toContain("verify");
    expect(markup).toContain("handoff");
    expect(markup).toContain("plan.md");
    expect(markup).toContain("verification.md");
    expect(markup).toContain("Depends on plan");
    expect(markup).toContain("Depends on code, verify");
    expect(markup).toContain('aria-label="plan, Start node"');
    expect(markup).toContain('aria-label="handoff, Depends on code, verify, End node"');
    expect(markup).not.toContain("agent:coder");
  });

  it("does not preview requirement-scoped workflow file definitions", () => {
    const requirementWorkflow = {
      name: "Requirement Planning",
      scope: "requirement",
      nodes: [
        {
          dependsOn: [],
          exit: { maxRetries: 1 },
          id: "split",
          outputs: ["tasks.md"],
          type: "task-drafting"
        }
      ]
    };
    const markup = renderToStaticMarkup(
      <App
        initialPage="workflow-templates"
        initialPreviewWorkflowId="wf_requirement"
        initialWorkflowFiles={[
          {
            createdAt: "2026-06-14T00:00:00.000Z",
            definition: JSON.stringify(requirementWorkflow),
            id: "wf_requirement",
            name: "Requirement Planning",
            nodeCount: 1,
          }
        ]}
      />
    );

    expect(markup).not.toContain('role="dialog"');
    expect(markup).not.toContain("workflow-preview-graph");
    expect(markup).not.toContain("Requirement Planning");
    expect(markup).not.toContain("split");
    expect(markup).not.toContain("tasks.md");
    expect(markup).not.toContain("intake");
  });
});
