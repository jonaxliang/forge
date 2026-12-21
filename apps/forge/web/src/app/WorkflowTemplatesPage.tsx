import { ForgeButton, ForgeForm, ForgeInput } from "@forge/ui";
import { defaultWorkflowTemplates } from "../features/workflows/default-workflow-templates";
import { getWorkflowTemplateType, getWorkflowTemplateDisplayName } from "../features/workflows/templates";
import type { Workbench } from "./useWorkbench";

export function WorkflowTemplatesPage({ workbench }: { workbench: Workbench }) {
  const {
    navigation: { t },
    templates: {
      setSelectedPreviewWorkflowId, editedWorkflowNames, setEditedWorkflowNames, editingWorkflowId,
      setEditingWorkflowId, visibleStoredWorkflowTemplates, visibleWorkflowTemplateCount,
      visibleWorkflowNodeCount
    },
    sync: { handleOpenWorkflowTemplateDialog },
    workflowActions: { handleUpdateWorkflowFile }
  } = workbench;

  return (
    <section
      className="workflow-templates-page"
      aria-labelledby="workflow-templates-heading"
    >
      <div className="template-page-heading-row">
        <div className="section-heading">
          <p className="studio-label">{t.templatePage.eyebrow}</p>
          <h2 id="workflow-templates-heading">{t.templatePage.title}</h2>
          <p>{t.templatePage.description}</p>
        </div>
        <div className="template-page-actions">
          <ForgeButton variant="ember"
            onClick={() => handleOpenWorkflowTemplateDialog("new")}
            type="button"
          >
            {t.templatePage.newWorkflow}
          </ForgeButton>
          <ForgeButton
            variant="secondary"
            onClick={() => handleOpenWorkflowTemplateDialog("import")}
            type="button"
          >
            {t.templatePage.importWorkflow}
          </ForgeButton>
        </div>
      </div>
      <div className="template-overview-grid">
        <article className="template-stat">
          <span>{t.templatePage.totalTemplates}</span>
          <strong>{visibleWorkflowTemplateCount}</strong>
        </article>
        <article className="template-stat">
          <span>{t.templatePage.totalWorkflowNodes}</span>
          <strong>{visibleWorkflowNodeCount}</strong>
        </article>
      </div>
      <section className="template-library-panel template-library-panel-thin">
        <div className="section-heading">
          <p className="studio-label">{t.templatePage.libraryEyebrow}</p>
          <h3>{t.templatePage.libraryTitle}</h3>
          <p>{t.templatePage.libraryDescription}</p>
        </div>
        <div className="template-card-list template-thin-list">
          {defaultWorkflowTemplates.map((template) => (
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
                  <span className="template-type-badge">
                    {t.templatePage.templateTypeLabels.builtin}
                  </span>
                </div>
                <div className="template-row-actions">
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
          {visibleStoredWorkflowTemplates.map((workflowFile) => {
              const isEditing = editingWorkflowId === workflowFile.id;
              const displayName = getWorkflowTemplateDisplayName(
                t,
                workflowFile
              );
              const templateType =
                t.templatePage.templateTypeLabels[
                  getWorkflowTemplateType(workflowFile)
                ];
              return (
                <article
                  className="template-card template-thin-row"
                  key={workflowFile.id}
                >
                  <div className="template-row-main">
                    <div className="template-row-title">
                      <h3>{displayName}</h3>
                    </div>
                    <span className="template-node-count">
                      {t.templatePage.templateSummary(
                        workflowFile.nodeCount
                      )}
                    </span>
                    <span className="template-type-badge">
                      {templateType}
                    </span>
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
                      <ForgeButton
                        aria-label={`${t.templatePage.editWorkflowAria} ${workflowFile.name}`}
                        variant="secondary"
                        onClick={() => setEditingWorkflowId(workflowFile.id)}
                        type="button"
                      >
                        {t.templatePage.editWorkflow}
                      </ForgeButton>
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
