import { useState } from "react";
import { ForgeButton, ForgeButtonLink, StatusBadge, ForgeForm, ForgeInput, SegmentedControl } from "@forge/ui";
import { WorkspaceIcon } from "../shared/components/WorkspaceIcon";
import { MascotCue, MascotLaneEmpty } from "../shared/components/Feedback";
import { defaultWorkflowTemplates } from "../features/workflows/default-workflow-templates";
import { getWorkflowTemplateDisplayName, parseWorkflowDefinition, templateScope, templateScopeLabels } from "../features/workflows/templates";
import { workflowStepSummary } from "../features/workflows/workflow-dag-layout";
import type { Workbench } from "./useWorkbench";

type TemplateScope = ReturnType<typeof templateScope>;

const templateIcons = {
  "software-change-task": "terminal",
  "research-writing-task": "books",
  "creative-writing-task": "pen",
  "bug-fix-task": "bug",
  "option-comparison-task": "fork",
  "release-notes-task": "checklist"
} as const;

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
  const templates = [
    ...builtins.map(({ key, workflow, source }) => {
      const copy = t.templatePage.defaultTemplates[key];
      return {
        id: "builtin:" + key, scope: "builtin" as const, icon: templateIcons[key],
        name: copy.name, example: copy.example, steps: copy.steps, file: null,
        nodeCount: workflow.nodes.length, workflow, source
      };
    }),
    ...stored.map(file => ({
      id: file.id, scope: templateScope(file), icon: "workflow",
      name: getWorkflowTemplateDisplayName(t, file), example: null, steps: undefined, file,
      nodeCount: file.nodeCount, workflow: parseWorkflowDefinition(file.definition), source: file.definition
    } as const))
  ];
  const visibleWorkflowNodeCount = templates.reduce((n, item) => n + item.nodeCount, 0);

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
          <ForgeButton variant="ember" leadingIcon={<WorkspaceIcon name="plus" />}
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
      <section className="template-library-panel">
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
          <div className="template-library-totals">
            <span>{t.templatePage.totalTemplates} <strong>{templates.length}</strong></span>
            <span>{t.templatePage.totalWorkflowNodes} <strong>{visibleWorkflowNodeCount}</strong></span>
          </div>
        </div>
        <div className="template-card-list">
          {!templates.length && (
            filter === "project" && !selectedProject ? (
              <div className="settings-empty-state">
                <MascotCue className="mascot-cue-empty" variant="guide" />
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
              <MascotLaneEmpty variant="search">{t.workbench.emptyScope}</MascotLaneEmpty>
            )
          )}
          {templates.map(({ id, icon, name, scope, example, workflow, steps, source, nodeCount, file }) => (
            <article className="template-card" key={id}>
              <header className="template-card-heading">
                <span className="template-card-icon"><WorkspaceIcon name={icon} /></span>
                <h3>{name}</h3>
                <ScopeBadge scope={scope} label={labels[scope]} />
              </header>
              {example ? (
                <p className="template-example"><strong>{t.templatePage.exampleLabel}</strong>{example}</p>
              ) : file?.filename && <p>{file.filename}</p>}
              {workflow && (
                <p className="template-steps">{workflowStepSummary(workflow, steps)}</p>
              )}
              {file && editingWorkflowId === id ? (
                <ForgeForm
                  className="workflow-rename-form"
                  onSubmit={event => handleUpdateWorkflowFile(event, id)}
                >
                  <label>
                    {t.templatePage.workflowNameLabel}
                    <ForgeInput
                      aria-label={`${t.templatePage.renameWorkflow} ${file.name}`}
                      minLength={1}
                      onChange={event => setEditedWorkflowNames(current => ({
                        ...current, [id]: event.target.value
                      }))}
                      required
                      value={editedWorkflowNames[id] ?? file.name}
                    />
                  </label>
                  <p className="form-helper">{t.templatePage.workflowRenameHelp}</p>
                  <div className="template-row-actions">
                    <ForgeButton size="sm" variant="ember" type="submit">
                      {t.templatePage.saveWorkflowName}
                    </ForgeButton>
                    <ForgeButton size="sm" onClick={() => {
                      setEditedWorkflowNames(current => ({ ...current, [id]: file.name }));
                      setEditingWorkflowId("");
                    }}>
                      {t.templatePage.cancelWorkflowEdit}
                    </ForgeButton>
                  </div>
                </ForgeForm>
              ) : (
                <footer className="template-card-footer">
                  <span className="template-node-count">{t.templatePage.templateSummary(nodeCount)}</span>
                  <div className="template-row-actions">
                    <ForgeButton
                      aria-label={`${t.templatePage.previewWorkflow} ${name}`}
                      aria-haspopup="dialog"
                      size="sm"
                      leadingIcon={<WorkspaceIcon name="preview" />}
                      onClick={() => setSelectedPreviewWorkflowId(id)}
                    >
                      {t.templatePage.previewEyebrow}
                    </ForgeButton>
                    <ForgeButton size="sm" onClick={() => openImport(source)}>{t.workbench.copyWorkflow}</ForgeButton>
                    {file && scope !== "builtin" && (
                      <ForgeButton
                        aria-label={`${t.templatePage.editWorkflowAria} ${name}`}
                        size="sm"
                        onClick={() => setEditingWorkflowId(id)}
                      >
                        {t.templatePage.editWorkflow}
                      </ForgeButton>
                    )}
                    <ForgeButtonLink
                      size="sm"
                      download={name + ".wf"}
                      href={`data:${file ? "application/json" : "text/plain"};charset=utf-8,${encodeURIComponent(source)}`}
                    >
                      {t.workbench.exportWorkflow}
                    </ForgeButtonLink>
                  </div>
                </footer>
              )}
            </article>
          ))}
        </div>
      </section>
    </section>
  );
}
