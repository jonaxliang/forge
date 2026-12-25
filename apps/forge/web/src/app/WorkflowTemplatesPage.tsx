import { useState } from "react";
import { ForgeButton, ForgeButtonLink, StatusBadge, ForgeForm, ForgeInput, SegmentedControl } from "@forge/ui";
import { WorkspaceIcon } from "../shared/components/WorkspaceIcon";
import { defaultWorkflowTemplates } from "../features/workflows/default-workflow-templates";
import { getWorkflowTemplateDisplayName, templateScope, templateScopeLabels } from "../features/workflows/templates";
import type { Workbench } from "./useWorkbench";

type TemplateScope = ReturnType<typeof templateScope>;

function ScopeBadge({ scope, label }: { scope: TemplateScope; label: string }) {
  return (
    <span className="template-type-badge" data-scope={scope}>
      <StatusBadge tone={scope === "builtin" ? "info" : "neutral"} showBeacon={false}>
        {scope === "builtin" && <WorkspaceIcon name="artifacts" />}
        {label}
      </StatusBadge>
    </span>
  );
}

export function WorkflowTemplatesPage({ workbench }: { workbench: Workbench }) {
  const {
    navigation: { t, setActiveWorkbenchAction },
    projects: { projects, selectedProject },
    templates: {
      setSelectedPreviewWorkflowId, editedWorkflowNames, setEditedWorkflowNames, editingWorkflowId,
      setEditingWorkflowId, visibleStoredWorkflowTemplates, setCopySource
    },
    sync: { handleOpenWorkflowTemplateDialog },
    workflowActions: { handleUpdateWorkflowFile }
  } = workbench;

  const hasProjects = projects.length > 0;
  const [filter, setFilter] = useState<"all" | TemplateScope>("all");
  const labels = { all: t.workbench.allScopes, ...templateScopeLabels(t) };
  const builtins = filter === "all" || filter === "builtin" ? defaultWorkflowTemplates : [];
  const stored = visibleStoredWorkflowTemplates.filter(item => filter === "all" || templateScope(item) === filter);
  const visibleWorkflowTemplateCount = builtins.length + stored.length;
  const visibleWorkflowNodeCount = builtins.reduce((n, item) => n + item.workflow.nodes.length, 0)
    + stored.reduce((n, item) => n + item.nodeCount, 0);
  function openImport(source = "") {
    setCopySource(source);
    setFilter("all");
    handleOpenWorkflowTemplateDialog("import");
  }

  return (
    <section
      className="workflow-templates-page"
      aria-labelledby="workflow-templates-heading"
    >
      <div className="template-page-heading-row">
        <div className="section-heading">
          <h2 id="workflow-templates-heading">{t.templatePage.title}</h2>
        </div>
        <div className="template-page-actions">
          <ForgeButton variant="ember"
            onClick={() => { setFilter("all"); handleOpenWorkflowTemplateDialog("new"); }}
            type="button"
          >
            {t.templatePage.newWorkflow}
          </ForgeButton>
          <ForgeButton
            variant="secondary"
            onClick={() => openImport()}
            type="button"
          >
            {t.templatePage.importWorkflow}
          </ForgeButton>
        </div>
      </div>
      <section className="template-library-panel template-library-panel-thin">
        <div className="template-library-summary">
          <h3>{t.templatePage.libraryTitle}</h3>
          <SegmentedControl<"all" | TemplateScope>
            aria-label={t.workbench.filterScope}
            className="template-scope-filter"
            tone="ember"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: labels.all },
              { value: "builtin", label: labels.builtin, icon: <WorkspaceIcon name="artifacts" /> },
              { value: "global", label: labels.global },
              { value: "project", label: labels.project }
            ]}
          />
          <span>{t.templatePage.totalTemplates} {visibleWorkflowTemplateCount}</span>
          <span>{t.templatePage.totalWorkflowNodes} {visibleWorkflowNodeCount}</span>
        </div>
        <div className="template-card-list template-thin-list">
          {!visibleWorkflowTemplateCount && (
            filter === "project" && !selectedProject ? (
              <div className="settings-empty-state">
                <p className="form-helper">
                  {hasProjects ? t.workbench.selectProjectTemplates : t.workbench.emptyProjectTemplates}
                </p>
                <ForgeButton
                  variant={hasProjects ? "secondary" : "ember"}
                  onClick={() => setActiveWorkbenchAction(hasProjects ? "projects" : "project")}
                  type="button"
                >
                  {hasProjects ? t.workbench.manageAllProjects : t.workbench.newProject}
                </ForgeButton>
              </div>
            ) : (
              <p className="form-helper">{t.workbench.emptyScope}</p>
            )
          )}
          {builtins.map((template) => (
              <article
                className="template-card template-thin-row"
                key={template.key}
              >
                <div className="template-row-main">
                  <div className="template-row-title">
                    <h3>{template.workflow.name}</h3>
                    <p>
                      {
                        t.templatePage.defaultTemplateDescriptions[
                          template.key
                        ]
                      }
                    </p>
                  </div>
                  <span className="template-node-count">
                    {t.templatePage.templateSummary(
                      template.workflow.nodes.length
                    )}
                  </span>
                  <ScopeBadge scope="builtin" label={labels.builtin} />
                </div>
                <div className="template-row-actions">
                  <ForgeButton variant="secondary" onClick={() => openImport(template.source)}>{t.workbench.copyWorkflow}</ForgeButton>
                  <ForgeButtonLink download={template.workflow.name + ".wf"}
                    href={"data:text/plain;charset=utf-8," + encodeURIComponent(template.source)}>
                    {t.workbench.exportWorkflow}
                  </ForgeButtonLink>
                  <ForgeButton
                    variant="secondary"
                    onClick={() => {
                      setSelectedPreviewWorkflowId(`builtin:${template.key}`);
                    }}
                    type="button"
                  >
                    {t.templatePage.previewEyebrow}
                  </ForgeButton>
                </div>
              </article>
            ))}
          {stored.map((workflowFile) => {
              const isEditing = editingWorkflowId === workflowFile.id;
              const displayName = getWorkflowTemplateDisplayName(
                t,
                workflowFile
              );
              const scope = templateScope(workflowFile);
              return (
                <article
                  className="template-card template-thin-row"
                  key={workflowFile.id}
                >
                  <div className="template-row-main">
                    <div className="template-row-title">
                      <h3>{displayName}</h3>
                      {workflowFile.filename && <p>{workflowFile.filename}</p>}
                    </div>
                    <span className="template-node-count">
                      {t.templatePage.templateSummary(
                        workflowFile.nodeCount
                      )}
                    </span>
                    <ScopeBadge scope={scope} label={labels[scope]} />
                  </div>
                  {isEditing ? (
                    <ForgeForm
                      className="workflow-rename-form workflow-rename-form-inline"
                      onSubmit={(event) =>
                        handleUpdateWorkflowFile(event, workflowFile.id)
                      }
                    >
                      <label>
                        {t.templatePage.workflowNameLabel}
                        <ForgeInput
                          aria-label={`${t.templatePage.renameWorkflow} ${workflowFile.name}`}
                          minLength={1}
                          onChange={(event) =>
                            setEditedWorkflowNames((currentNames) => ({
                              ...currentNames,
                              [workflowFile.id]: event.target.value
                            }))
                          }
                          required
                          value={
                            editedWorkflowNames[workflowFile.id] ??
                            workflowFile.name
                          }
                        />
                      </label>
                      <p className="form-helper">
                        {t.templatePage.workflowRenameHelp}
                      </p>
                      <div className="template-row-actions">
                        <ForgeButton variant="ember" type="submit">
                          {t.templatePage.saveWorkflowName}
                        </ForgeButton>
                        <ForgeButton
                          variant="secondary"
                          onClick={() => {
                            setEditedWorkflowNames((currentNames) => ({
                              ...currentNames,
                              [workflowFile.id]: workflowFile.name
                            }));
                            setEditingWorkflowId("");
                          }}
                          type="button"
                        >
                          {t.templatePage.cancelWorkflowEdit}
                        </ForgeButton>
                      </div>
                    </ForgeForm>
                  ) : (
                    <div className="template-row-actions">
                      <ForgeButtonLink download={workflowFile.name + ".wf"}
                        href={"data:application/json;charset=utf-8," + encodeURIComponent(workflowFile.definition)}>
                        {t.workbench.exportWorkflow}
                      </ForgeButtonLink>
                      <ForgeButton variant="secondary" onClick={() => openImport(workflowFile.definition)}>{t.workbench.copyWorkflow}</ForgeButton>
                      {workflowFile.templateType !== "builtin" && <ForgeButton
                        aria-label={`${t.templatePage.editWorkflowAria} ${workflowFile.name}`}
                        variant="secondary"
                        onClick={() => setEditingWorkflowId(workflowFile.id)}
                        type="button"
                      >
                        {t.templatePage.editWorkflow}
                      </ForgeButton>}
                      <ForgeButton
                        aria-label={`${t.templatePage.previewWorkflow} ${workflowFile.name}`}
                        variant="secondary"
                        onClick={() =>
                          setSelectedPreviewWorkflowId(workflowFile.id)
                        }
                        type="button"
                      >
                        {t.templatePage.previewEyebrow}
                      </ForgeButton>
                    </div>
                  )}
                </article>
              );
            })}
        </div>
      </section>
    </section>
  );
}
