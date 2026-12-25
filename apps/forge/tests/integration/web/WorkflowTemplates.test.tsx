import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "../../../web/src/App";
import { getPathForPage, resolvePageFromPath } from "../../../web/src/app/routes";

describe("Workflow Templates", () => {
  it("offers default Workflow templates in the template manager", () => {
    const markup = renderToStaticMarkup(
      <App initialPage="workflow-templates" />
    );

    expect(markup).toContain("New Workflow");
    expect(markup).toContain("Import Workflow");
    expect(markup).toContain("Available templates");
    expect(markup).toContain('aria-label="Filter by scope"');
    expect(markup).toContain("template-scope-filter");
    expect(markup).toContain("All scopes");
    expect(markup).toContain("System template");
    expect(markup).toContain("Software change");
    expect(markup).toContain("Research and writing");
    expect(markup).toContain("Creative writing");
    expect(markup).toContain("Bug fix");
    expect(markup).toContain("Option comparison");
    expect(markup).toContain("Release notes");
    expect(markup.match(/class="template-example"/g)).toHaveLength(6);
    expect(markup).toContain("Set criteria → Features ∥ Costs → Recommend");
    expect(markup).toContain("Preview");
    expect(markup).not.toContain("Use built-in template");
    expect(markup).not.toContain("Built-in templates");
    expect(markup).not.toContain("workflow-preview-graph");
    expect(markup).not.toContain("intake");
  });

  it("lists system templates together with Project-created templates", () => {
    const markup = renderToStaticMarkup(
      <App
        initialPage="workflow-templates"
        initialWorkflowFiles={[
          {
            createdAt: "2026-06-14T00:00:00.000Z",
            definition: JSON.stringify({
              name: "Project QA workflow",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "qa",
                  outputs: ["qa.md"],
                  type: "quality-review"
                }
              ]
            }),
            id: "wf_project_qa",
            projectId: "test",
            filename: "qa.wf",
            name: "Project QA workflow",
            nodeCount: 1,
            templateType: "custom"
          }
        ]}
      />
    );

    expect(markup).toContain("Total templates <strong>7</strong>");
    expect(markup).toContain("<h3>Software change</h3>");
    expect(markup).toContain("<h3>Research and writing</h3>");
    expect(markup).toContain("<h3>Creative writing</h3>");
    expect(markup).toContain("<h3>Project QA workflow</h3>");
    expect(markup).toContain("System template");
    expect(markup).toContain("Current project");
    expect(markup).toContain("qa.wf");
    expect(markup.match(/data-scope="builtin"/g)).toHaveLength(6);
    expect(markup).toContain('data-scope="project"');
  });

  it("shows stored system Task Workflow templates that task runs can select", () => {
    const markup = renderToStaticMarkup(
      <App
        initialPage="workflow-templates"
        initialWorkflowFiles={[
          {
            createdAt: "2026-06-14T00:00:00.000Z",
            definition: JSON.stringify({
              name: "旅行攻略模板",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "write_travel_guide",
                  outputs: ["travel-guide.md"],
                  type: "coding"
                }
              ]
            }),
            id: "wf_travel",
            name: "旅行攻略模板",
            nodeCount: 1,
            templateType: "builtin"
          }
        ]}
      />
    );

    expect(markup).toContain("Total templates <strong>7</strong>");
    expect(markup).toContain("<h3>旅行攻略模板</h3>");
    expect(markup.match(/data-scope="builtin"/g)).toHaveLength(7);
    expect(markup).toContain("System template");
  });

  it("does not expose default Requirement decomposition templates as selectable Workflow templates", () => {
    const markup = renderToStaticMarkup(
      <App
        initialPage="workflow-templates"
        initialWorkflowTemplateDialog="new"
      />
    );

    expect(markup).not.toContain("需求拆解模板");
    expect(markup).not.toContain("调研写作拆解模板");
    expect(markup).not.toContain("创意写作拆解模板");
    expect(markup).toContain("Software change");
    expect(markup).toContain("Research and writing");
    expect(markup).toContain("Creative writing");
    expect(markup).toContain("No Project selected; templates will be saved globally.");
    expect(markup).not.toContain("Bind a local project directory to enable project templates.");
  });

  it("shows stored workflow names without exposing inferred categories", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const workflowFiles = [
      {
        createdAt: timestamp,
        definition: JSON.stringify({
          name: "Requirement split",
          nodes: [
            {
              dependsOn: [],
              exit: { maxRetries: 1 },
              id: "analyze",
              outputs: ["analysis.md"],
              type: "requirement-analysis"
            },
            {
              dependsOn: ["analyze"],
              exit: { maxRetries: 1 },
              id: "implement",
              outputs: ["tasks.md"],
              type: "task-drafting"
            }
          ],
        }),
        id: "wf_requirement_split",
        name: "Requirement split",
        nodeCount: 2,
      },
      {
        createdAt: timestamp,
        definition: JSON.stringify({
          name: "Autonomous research plan",
          nodes: [
            {
              dependsOn: [],
              exit: { maxRetries: 1 },
              id: "scope",
              outputs: ["scope.md"],
              type: "research-scope"
            },
            {
              dependsOn: ["scope"],
              exit: { maxRetries: 1 },
              id: "compare",
              outputs: ["options.md"],
              type: "option-comparison"
            }
          ],
        }),
        id: "wf_research",
        name: "Autonomous research plan",
        nodeCount: 2,
      },
      {
        createdAt: timestamp,
        definition: JSON.stringify({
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
              exit: { maxRetries: 1 },
              id: "code",
              outputs: ["diff.patch"],
              type: "code-change"
            }
          ],
        }),
        id: "wf_code",
        name: "Code Implementation",
        nodeCount: 2,
      },
      {
        createdAt: timestamp,
        definition: JSON.stringify({
          name: "Writing Review",
          nodes: [
            {
              dependsOn: [],
              exit: { maxRetries: 1 },
              id: "draft",
              outputs: ["draft.md"],
              type: "writing-draft"
            },
            {
              dependsOn: ["draft"],
              exit: { maxRetries: 1 },
              id: "edit",
              outputs: ["edited.md"],
              type: "editorial-review"
            }
          ],
        }),
        id: "wf_writing",
        name: "Writing Review",
        nodeCount: 2,
      },
      {
        createdAt: timestamp,
        definition: JSON.stringify({
          name: "Human Approval",
          nodes: [
            {
              dependsOn: [],
              exit: { maxRetries: 1 },
              id: "review",
              outputs: ["review.md"],
              type: "human-review"
            },
            {
              dependsOn: ["review"],
              exit: { maxRetries: 1 },
              id: "approve",
              outputs: ["approval.md"],
              type: "approval-gate"
            }
          ],
        }),
        id: "wf_approval",
        name: "Human Approval",
        nodeCount: 2,
      }
    ];

    const markup = renderToStaticMarkup(
      <App
        initialPage="workflow-templates"
        initialWorkflowFiles={workflowFiles}
      />
    );

    expect(markup).toContain("Total templates <strong>11</strong>");
    expect(markup).not.toContain("Scope:");
    expect(markup).not.toContain("作用域");
    expect(markup).not.toContain("Business function:");
    expect(markup).toContain("<h3>Requirement split</h3>");
    expect(markup).toContain("<h3>Autonomous research plan</h3>");
    expect(markup).toContain("<h3>Code Implementation</h3>");
    expect(markup).toContain("<h3>Writing Review</h3>");
    expect(markup).toContain("<h3>Human Approval</h3>");
    expect(markup).not.toContain("<h3>Requirement planning template</h3>");
    expect(markup).not.toContain("<h3>Research analysis template</h3>");
    expect(markup).not.toContain("<h3>Code implementation template</h3>");
    expect(markup).not.toContain("<h3>Writing and editing template</h3>");
    expect(markup).not.toContain("<h3>Review and approval template</h3>");
  });

  it("filters requirement-scoped workflow files out of template management", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const markup = renderToStaticMarkup(
      <App
        initialPage="workflow-templates"
        initialWorkflowFiles={[
          {
            createdAt: timestamp,
            definition: JSON.stringify({
              name: "Requirement split",
              scope: "requirement",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "split",
                  outputs: ["tasks.md"],
                  type: "task-drafting"
                }
              ],
            }),
            id: "wf_requirement_split",
            name: "Requirement split",
            nodeCount: 2,
          },
          {
            createdAt: timestamp,
            definition: JSON.stringify({
              name: "Software Change Requirement",
              scope: "requirement",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "intake",
                  outputs: ["requirement-brief.md"],
                  type: "requirement-intake"
                },
                {
                  dependsOn: ["intake"],
                  exit: { maxRetries: 1 },
                  id: "decompose",
                  outputs: ["decomposition-result.json"],
                  type: "requirement-decomposition"
                },
                {
                  dependsOn: ["decompose"],
                  exit: { maxRetries: 1 },
                  id: "risk-review",
                  outputs: ["risk-check.md"],
                  type: "risk-review"
                },
                {
                  dependsOn: ["risk-review"],
                  exit: { maxRetries: 1 },
                  id: "package",
                  outputs: ["approval-notes.md"],
                  type: "requirement-package"
                }
              ],
            }),
            id: "wf_software_requirement",
            name: "Software Change Requirement",
            nodeCount: 4,
          },
          {
            createdAt: timestamp,
            definition: JSON.stringify({
              name: "Software Change Requirement 2",
              scope: "requirement",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "split",
                  outputs: ["tasks.md"],
                  type: "task-drafting"
                }
              ],
            }),
            id: "wf_software_requirement_2",
            name: "Software Change Requirement 2",
            nodeCount: 1,
          },
          {
            createdAt: timestamp,
            definition: JSON.stringify({
              name: "Research Analysis",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "analyze",
                  outputs: ["analysis.md"],
                  type: "research-analysis"
                }
              ],
            }),
            id: "wf_research",
            name: "Research Analysis",
            nodeCount: 1,
          }
        ]}
      />
    );

    expect(markup).toContain("<h3>Research Analysis</h3>");
    expect(markup).toContain("1 node");
    expect(markup).not.toContain("Scope:");
    expect(markup).not.toContain("Scope: requirement");
    expect(markup).not.toContain("<h3>需求拆解模板</h3>");
    expect(markup).not.toContain("<h3>Requirement split</h3>");
    expect(markup).not.toContain("<h3>Software Change Requirement</h3>");
    expect(markup).not.toContain("<h3>Software Change Requirement 2</h3>");
  });

  it("keeps autonomous test Workflow template names unchanged", () => {
    const markup = renderToStaticMarkup(
      <App
        initialPage="workflow-templates"
        initialWorkflowFiles={[
          {
            createdAt: "2026-06-14T00:00:00.000Z",
            definition: JSON.stringify({
              name: "自主测试任务完成",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "write_travel_guide",
                  outputs: ["travel-guide.md"],
                  type: "coding"
                }
              ],
            }),
            id: "wf_autonomous_test",
            name: "自主测试任务完成",
            nodeCount: 1,
          }
        ]}
      />
    );

    expect(markup).toContain("<h3>自主测试任务完成</h3>");
    expect(markup).not.toContain("Scope:");
    expect(markup).not.toContain("Business function:");
    expect(markup).not.toContain("<h3>旅行指南编写测试模板</h3>");
  });

  it("keeps workflow template rows compact until editing or previewing", () => {
    const markup = renderToStaticMarkup(
      <App
        initialPage="workflow-templates"
        initialWorkflowFiles={[
          {
            createdAt: "2026-06-14T00:00:00.000Z",
            definition: JSON.stringify({
              name: "Research Analysis",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "analyze",
                  outputs: ["analysis.md"],
                  type: "research-analysis"
                }
              ],
            }),
            id: "wf_research",
            name: "Research Analysis",
            nodeCount: 1,
          }
        ]}
      />
    );

    expect(markup).toContain("Research Analysis");
    expect(markup).not.toContain("Scope:");
    expect(markup).not.toContain("Business function:");
    expect(markup).toContain("1 node");
    expect(markup).toContain('aria-label="Edit Workflow Research Analysis"');
    expect(markup).toContain('aria-label="Preview Workflow Research Analysis"');
    expect(markup).not.toContain("Workflow name");
    expect(markup).not.toContain("workflow-preview-graph");
    expect(markup).not.toContain('role="dialog"');
  });

  it("shows rename controls for workflow templates only while editing", () => {
    const markup = renderToStaticMarkup(
      <App
        initialPage="workflow-templates"
        initialEditingWorkflowId="wf_research"
        initialWorkflowFiles={[
          {
            createdAt: "2026-06-14T00:00:00.000Z",
            definition: JSON.stringify({
              name: "Research Analysis",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "analyze",
                  outputs: ["analysis.md"],
                  type: "research-analysis"
                }
              ],
            }),
            id: "wf_research",
            name: "Research Analysis",
            nodeCount: 1,
          }
        ]}
      />
    );

    expect(markup).toContain("Workflow name");
    expect(markup).toContain('aria-label="Rename Workflow Research Analysis"');
    expect(markup).toContain("Save Workflow name");
    expect(markup).toContain("Cancel");
  });

  it("maps Workflow template management to its own route path", () => {
    expect(resolvePageFromPath("/artifacts")).toBe("artifacts");
    expect(resolvePageFromPath("/workflow-templates")).toBe("workflow-templates");
    expect(resolvePageFromPath("/settings")).toBe("settings");
    expect(resolvePageFromPath("/main")).toBe("control-room");
    expect(resolvePageFromPath("/control-room")).toBe("control-room");
    expect(resolvePageFromPath("/")).toBe("control-room");
    expect(getPathForPage("artifacts")).toBe("/artifacts");
    expect(getPathForPage("control-room")).toBe("/main");
    expect(getPathForPage("workflow-templates")).toBe("/workflow-templates");
  });
});
