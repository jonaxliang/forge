import { useState } from "react";
import { userError } from "../shared/user-error";
import { RequirementTrash, TaskTrash } from "../features/settings/TaskTrash";
import { ModelConfigSettingsPanel } from "../features/settings/ModelConfigSettingsPanel";
import { ProjectIntegrationsPanel } from "../features/integrations/ProjectIntegrationsPanel";
import { WorkspaceIcon } from "../shared/components/WorkspaceIcon";
import { useTabIndicator } from "../shared/components/Motion";
import { ForgeAlert, ForgeButton, ForgeForm, ForgeInput, ForgeSelect } from "@forge/ui";
import { AnalyticsPanel } from "../features/settings/AnalyticsPanel";
import { SkillLibrary } from "../features/settings/SkillLibrary";
import { supportedLocales, type Locale } from "../i18n";
import type { Workbench } from "./useWorkbench";

export function SettingsPage({ workbench }: { workbench: Workbench }) {
  const indicator = useTabIndicator();
  const {
    settings: {
      initialModelEditorKind, initialSelectedSkillId, initialSkillContentDialogOpen,
      initialSkillUploadDialogOpen, initialSkillUploadMode, skills, setSkills, executionSettings,
      localClis, isDetectingLocalClis, settingsStatus, setSettingsStatus
    },
    navigation: {
      activeSettingsSection, settingsRef, setActiveWorkbenchAction, locale,
      t
    },
    projects: {
      selectedProjectId, projects, setProjects, editedProjectName, setEditedProjectName,
      selectedProject
    },
    templates: { workflowFiles },
    sync: {
      refreshLocalClis, refreshWorkspaceAfterIntegration, handleChangeLocale, handleNavigatePage,
      handleExecutionSettingsUpdated
    },
    projectActions: { handleRenameProjectById }
  } = workbench;
  const hasProjects = projects.length > 0;
  const [rename, setRename] = useState<{ id: string; busy: boolean; error?: string }>();
  const feedback = rename?.id === selectedProjectId ? rename : undefined;
  const name = editedProjectName.trim();
  const canSave = selectedProject && name && name !== selectedProject.name && !feedback?.busy;

  return (
    <section className="settings-page" aria-labelledby="settings-heading">
      <div className="settings-layout">
        <aside className="settings-sidebar">
          <h2 id="settings-heading">{t.settings.title}</h2>
          <p>{t.settings.eyebrow}</p>
          <nav aria-label={t.settings.navigationLabel}>
            {([
              ["basic", "sliders", t.settings.basicSectionTitle],
              ["model", "artifacts", t.settings.modelSectionTitle],
              ["skills", "books", t.settings.skillSectionTitle],
              ["integrations", "plug", t.settings.automation],
              ["analytics", "analytics", t.analytics.title]
            ] as const).map(([section, icon, label]) => (
              <ForgeButton key={section} variant="ghost" className="settings-nav-item"
                aria-controls={`settings-${section}`} aria-pressed={activeSettingsSection === section}
                leadingIcon={<WorkspaceIcon name={icon} />}
                onClick={() => handleNavigatePage("settings", undefined, section)}>
                {label}
                {activeSettingsSection === section && indicator}
              </ForgeButton>
            ))}
          </nav>
        </aside>
        <div className="settings-content" ref={settingsRef}>
          {activeSettingsSection === "analytics" && <AnalyticsPanel projects={projects} locale={locale} />}
          {activeSettingsSection === "basic" ? (
            <section
              className="settings-section"
              id="settings-basic"
              aria-labelledby="settings-basic-heading"
            >
              <div className="section-heading">
                <h3 id="settings-basic-heading">
                  {t.settings.basicSectionTitle}
                </h3>
                <p>{t.settings.basicSectionDescription}</p>
              </div>
              {selectedProject ? (
                <ForgeForm
                  className="preference-row"
                  onSubmit={async event => {
                    event.preventDefault();
                    if (!canSave) return;
                    const id = selectedProjectId;
                    setRename({ id, busy: true });
                    try {
                      await handleRenameProjectById(id, name);
                      setRename({ id, busy: false });
                    } catch (error) {
                      setRename({ id, busy: false, error: userError(error, locale, t.status.settingsSaveFailed) });
                    }
                  }}
                >
                  <div className="preference-copy">
                    <WorkspaceIcon name="folder" />
                    <label htmlFor="settings-project-name">{t.settings.projectNameLabel}</label>
                    <p id="project-name-help">{t.settings.projectNameHelp}</p>
                  </div>
                  <div className="preference-editor">
                    <ForgeInput
                      id="settings-project-name"
                      aria-describedby="project-name-help"
                      disabled={feedback?.busy}
                      onChange={event => {
                        setRename(undefined);
                        setEditedProjectName(event.target.value);
                      }}
                      required
                      type="text"
                      value={editedProjectName}
                    />
                    <div className="preference-actions">
                      <ForgeButton onClick={() => setActiveWorkbenchAction("projects")}>
                        {t.workbench.manageAllProjects}
                      </ForgeButton>
                      <ForgeButton variant="ember" disabled={!canSave} type="submit">
                        {feedback?.busy ? t.status.savingSettings : t.settings.saveProjectName}
                      </ForgeButton>
                    </div>
                    {feedback && !feedback.busy && <ForgeAlert tone={feedback.error ? "danger" : "success"}>
                      {feedback.error ?? t.status.settingsSaved}
                    </ForgeAlert>}
                  </div>
                </ForgeForm>
              ) : (
                <div className="preference-row">
                  <div className="preference-copy">
                    <WorkspaceIcon name="folder" />
                    <strong>{t.settings.projectNameLabel}</strong>
                    <p id="project-name-help">
                      {hasProjects ? t.settings.noProjectNameHelp : t.settings.noProjectsNameHelp}
                    </p>
                  </div>
                  <div className="preference-actions">
                    <ForgeButton
                      variant={hasProjects ? "secondary" : "ember"}
                      onClick={() => setActiveWorkbenchAction(hasProjects ? "projects" : "project")}
                    >
                      {hasProjects ? t.workbench.manageAllProjects : t.workbench.newProject}
                    </ForgeButton>
                  </div>
                </div>
              )}
              <div className="preference-row">
                <div className="preference-copy">
                  <WorkspaceIcon name="globe" />
                  <label htmlFor="settings-language">{t.settings.languageLabel}</label>
                  <p>{t.settings.languageHelp}</p>
                </div>
                <ForgeSelect
                  id="settings-language"
                  data-testid="language-select"
                  onChange={(event) =>
                    handleChangeLocale(event.target.value as Locale)
                  }
                  value={locale}
                >
                  {supportedLocales.map((language) => (
                    <option key={language.code} value={language.code}>
                      {language.label}
                    </option>
                  ))}
                </ForgeSelect>
              </div>
              <div
                className="preference-row"
                data-testid="settings-storage-summary"
              >
                <div className="preference-copy">
                  <WorkspaceIcon name="tokens" />
                  <strong>{t.settings.storageBackendLabel}</strong>
                  <p>{t.settings.storageBackendDescription}</p>
                </div>
                <code>SQLite</code>
              </div>
              {selectedProjectId && (
                <>
                  <TaskTrash key={selectedProjectId} projectId={selectedProjectId} locale={locale}
                    onRestore={task => workbench.board.dispatchTasks({ type: "task.restored", task })} />
                  <RequirementTrash key={`requirements-${selectedProjectId}`} projectId={selectedProjectId} locale={locale}
                    onRestore={workbench.sync.refreshWorkspaceAfterIntegration} />
                </>
              )}
            </section>
          ) : null}
          {activeSettingsSection === "skills" ? (
            <SkillLibrary
              key={selectedProjectId}
              t={t}
              selectedProjectId={selectedProjectId}
              hasProjects={hasProjects}
              onProjectAction={setActiveWorkbenchAction}
              skills={skills}
              setSkills={setSkills}
              settingsStatus={settingsStatus}
              setSettingsStatus={setSettingsStatus}
              initialSelectedSkillId={initialSelectedSkillId}
              initialSkillContentDialogOpen={initialSkillContentDialogOpen}
              initialSkillUploadDialogOpen={initialSkillUploadDialogOpen}
              initialSkillUploadMode={initialSkillUploadMode}
            />
          ) : null}
          {activeSettingsSection === "integrations" ? (
            <div id="settings-integrations">
              <h3>{t.settings.automation}</h3>
              <ProjectIntegrationsPanel
                key={selectedProjectId}
                locale={locale}
                hasProjects={hasProjects}
                onProjectAction={setActiveWorkbenchAction}
                onProjectUpdated={(updatedProject) =>
                  setProjects((currentProjects) =>
                    currentProjects.map((project) =>
                      project.id === updatedProject.id
                        ? updatedProject
                        : project
                    )
                  )
                }
                onRefreshWorkspace={refreshWorkspaceAfterIntegration}
                project={selectedProject}
                workflowFiles={workflowFiles}
              />
            </div>
          ) : null}
          {activeSettingsSection === "model" ? (
            <ModelConfigSettingsPanel
              cliScanFailed={workbench.sync.cliScanFailed}
              detectingLocalClis={isDetectingLocalClis}
              executionSettings={executionSettings}
              initialEditorKind={initialModelEditorKind}
              localClis={localClis}
              locale={locale}
              onExecutionSettingsUpdated={handleExecutionSettingsUpdated}
              onRefreshLocalClis={refreshLocalClis}
              selectedProject={selectedProject}
            />
          ) : null}
        </div>
      </div>
    </section>
  );
}
