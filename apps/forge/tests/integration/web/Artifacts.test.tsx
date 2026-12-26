import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "../../../web/src/App";
import { ProjectArtifacts } from "../../../web/src/features/artifacts/ProjectArtifacts";
import { getMessages } from "../../../web/src/i18n";

describe("Artifacts", () => {
  it("shows Project Artifacts on the Artifacts page, not the home workspace", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const appProps = {
      initialProjects: [
        {
          artifactStorageMode: "local-only" as const,
          createdAt: timestamp,
          dbStrategy: "sqlite" as const,
          id: "proj_a",
          name: "Project A",
          updatedAt: timestamp
        }
      ],
      initialRequirements: [
        {
          body: "Body",
          createdAt: timestamp,
          deletedAt: null,
          errorMessage: null,
          id: "req_a",
          projectId: "proj_a",
          status: "tasks_generated" as const,
          title: "Research requirement",
          updatedAt: timestamp,
          workflowFileId: "wf_1"
        }
      ],
      initialTasks: [
        {
          body: "Final task body",
          createdAt: timestamp,
          deletedAt: null,
          dependsOn: [],
          executorLabel: "Model API",
          executorType: "model-api" as const,
          id: "tsk_final",
          projectId: "proj_a",
          requirementId: "req_a",
          sourceItemId: "item_final",
          status: "pending_acceptance" as const,
          title: "Final task",
          updatedAt: timestamp
        }
      ],
      initialWorkflowFiles: [
        {
          createdAt: timestamp,
          definition: JSON.stringify({
            name: "Artifact review workflow",
            version: "1.1",
            artifacts: [
              {
                id: "brief",
                path: "research-brief.md",
                type: "markdown"
              }
            ],
            nodes: [
              {
                dependsOn: [],
                exit: { maxRetries: 1 },
                id: "produce",
                outputs: [{ artifact: "brief" }],
                type: "writing"
              }
            ]
          }),
          id: "wf_2",
          name: "Artifact review workflow",
          nodeCount: 1,
          templateType: "custom" as const
        }
      ],
      initialWorkflowRunsByTaskId: {
        tsk_final: [
          {
            nodeRuns: [
              {
                createdAt: timestamp,
                dependsOn: [],
                errorMessage: null,
                id: "ndr_a",
                nodeId: "produce",
                output: "# Research brief",
                sortOrder: 0,
                status: "succeeded" as const,
                updatedAt: timestamp,
                workflowRunId: "wfr_a"
              }
            ],
            workflowRun: {
              createdAt: timestamp,
              executorAssignments: {},
              id: "wfr_a",
              status: "succeeded" as const,
              taskId: "tsk_final",
              updatedAt: timestamp,
              workflowFileId: "wf_2"
            }
          }
        ]
      }
    };
    const homeMarkup = renderToStaticMarkup(<App {...appProps} />);
    const artifactPageMarkup = renderToStaticMarkup(
      <App
        initialPage="artifacts"
        {...appProps}
      />
    );

    expect(homeMarkup).not.toContain("Project Artifacts");
    expect(homeMarkup).toContain('class="workflow-task-list"');
    expect(homeMarkup).not.toContain("No Task created yet");
    expect(homeMarkup).not.toContain("research-brief.md");
    expect(artifactPageMarkup).toContain("Project Artifacts");
    expect(artifactPageMarkup).toContain("research-brief.md");
    expect(artifactPageMarkup).toContain("Markdown");
    expect(artifactPageMarkup).toContain("Research requirement");
  });

  it("renders Markdown Artifact preview content", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const markup = renderToStaticMarkup(
      <App
        initialArtifactPreviewDialog={{
          content:
            "# Final Report\n\n> Reviewed output\n\n1. **Done**\n2. `Verified`\n\n| Field | Value |\n| --- | --- |\n| Format | Markdown |",
          format: "markdown",
          label: "final-report.md",
          requirementTitle: "Requirement",
          taskTitle: "Final task"
        }}
        initialProjects={[
          {
            artifactStorageMode: "local-only",
            createdAt: timestamp,
            dbStrategy: "sqlite",
            id: "proj_a",
            name: "Project A",
            updatedAt: timestamp
          }
        ]}
      />
    );

    expect(markup).toContain(
      '<h2 data-forge-hint="final-report.md" id="artifact-preview-dialog-title">final-report.md</h2>'
    );
    expect(markup).toContain('<p class="eyebrow">Markdown</p>');
    expect(markup).toContain("Requirement");
    expect(markup).toContain("Final task");
    expect(markup).toContain("Download");
    expect(markup).toContain('aria-label="Preview view"');
    expect(markup).toContain("Rendered");
    expect(markup).toContain("Raw");
    expect(markup).toContain("artifact-preview-backdrop");
    expect(markup).toContain("<h1>Final Report</h1>");
    expect(markup).toContain("<blockquote>");
    expect(markup).toContain("<strong>Done</strong>");
    expect(markup).toContain("<code>Verified</code>");
    expect(markup).toContain("<table>");
  });

  it("keeps Markdown Artifact preview scrollable to the bottom", () => {
    const styles = readFileSync(
      new URL("../../../web/src/styles/base/artifacts.css", import.meta.url),
      "utf8"
    );
    const modalRule = styles.match(/\.artifact-preview-modal\s*\{[^}]+\}/)?.[0];
    const bodyRule = styles.match(/\.artifact-preview-body\s*\{[^}]+\}/)?.[0];

    expect(modalRule).toContain("grid-template-rows: auto auto minmax(0, 1fr)");
    expect(modalRule).toContain("overflow: hidden");
    expect(bodyRule).toContain("min-height: 0");
    expect(bodyRule).toContain("overflow-y: auto");
    expect(bodyRule).not.toContain("max-height");
  });

  it("offers a clear action when the selected format has no Artifacts", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const artifacts = [
      {
        description: "research brief",
        format: "markdown",
        id: "wfr:node",
        label: "research-brief.md",
        output: "# Brief",
        requirementId: "req_a",
        requirementTitle: "Research requirement",
        taskId: "tsk_a",
        taskTitle: "Final task",
        updatedAt: timestamp
      }
    ];
    const markup = renderToStaticMarkup(
      <ProjectArtifacts
        artifactFormatFilter="json"
        projectArtifacts={artifacts}
        setArtifactFormatFilter={() => undefined}
        setArtifactPreviewDialog={() => undefined}
        t={getMessages("en")}
      />
    );
    const listMarkup = renderToStaticMarkup(
      <ProjectArtifacts
        artifactFormatFilter="all"
        projectArtifacts={artifacts}
        setArtifactFormatFilter={() => undefined}
        setArtifactPreviewDialog={() => undefined}
        t={getMessages("en")}
      />
    );

    expect(markup).toContain("No Artifacts in this format.");
    expect(markup).toContain("/brand/forge-search.svg");
    expect(markup).toContain("All formats");
    expect(markup).not.toContain("research-brief.md");
    expect(listMarkup).not.toContain("mascot-cue");
    expect(listMarkup).toContain('aria-label="Preview output research-brief.md"');
    expect(listMarkup).toContain('data-forge-hint="research-brief.md"');
  });

  it("guides users to create a Project when opening Artifacts with no Project", () => {
    const markup = renderToStaticMarkup(<App initialPage="artifacts" />);

    expect(markup).toContain("Create a Project to view Artifacts");
    expect(markup).toContain("/brand/forge-guide.svg");
    expect(markup).toContain("New Project");
    expect(markup).not.toContain("All formats");
  });
});
