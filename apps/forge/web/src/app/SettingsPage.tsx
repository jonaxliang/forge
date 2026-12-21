import { ModelConfigSettingsPanel } from "../features/settings/ModelConfigSettingsPanel";
import { ProjectIntegrationsPanel } from "../features/integrations/ProjectIntegrationsPanel";
import { WorkspaceIcon } from "../shared/components/WorkspaceIcon";
import { ForgeButton } from "@forge/ui";
import { AnalyticsPanel } from "../features/settings/AnalyticsPanel";
import { SkillLibrary } from "../features/settings/SkillLibrary";
import { supportedLocales, type Locale } from "../i18n";
import type { Workbench } from "./useWorkbench";

export function SettingsPage({ workbench }: { workbench: Workbench }) {
  const {
    settings: {
      initialModelEditorKind, initialSelectedSkillId, initialSkillContentDialogOpen,
      initialSkillUploadDialogOpen, initialSkillUploadMode, skills, setSkills, executionSettings,
      localClis, isDetectingLocalClis, settingsStatus, setSettingsStatus
    },
    navigation: {
      activeSettingsSection, setActiveSettingsSection, settingsRef, setActiveWorkbenchAction, locale,
      t
    },
    projects: {
      selectedProjectId, projects, setProjects, editedProjectName, setEditedProjectName,
      selectedProject
    },
    templates: { workflowFiles },
    sync: {
      refreshLocalClis, refreshWorkspaceAfterIntegration, handleChangeLocale,
      handleExecutionSettingsUpdated
    },
    projectActions: { handleSaveProjectName }
  } = workbench;

  return (
    <section className="settings-page" aria-labelledby="settings-heading">
      <div className="section-heading">
        <p className="studio-label">{t.settings.eyebrow}</p>
        <h2 id="settings-heading">{t.settings.title}</h2>
        <p>{t.settings.description}</p>
      </div>
      <div className="settings-layout">
        <aside className="settings-sidebar">
          <nav aria-label={t.settings.navigationLabel}>
            {([
              ["basic", "sliders", t.settings.basicSectionTitle],
              ["model", "artifacts", t.settings.modelSectionTitle],
              ["skills", "books", t.settings.skillSectionTitle],
              ["integrations", "plug", t.analytics.integrations],
              ["analytics", "analytics", t.analytics.title]
            ] as const).map(([section, icon, label]) => (
              <ForgeButton key={section} variant="ghost" className="settings-nav-item"
                aria-controls={`settings-${section}`} aria-pressed={activeSettingsSection === section}
                leadingIcon={<WorkspaceIcon name={icon} />}
                onClick={() => setActiveSettingsSection(section)}>
                {label}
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
              <form
                className="settings-project-form"
                onSubmit={handleSaveProjectName}
              >
                <label>
                  {t.settings.projectNameLabel}
                  <input
                    disabled={!selectedProjectId}
                    onChange={(event) =>
                      setEditedProjectName(event.target.value)
                    }
                    required
                    type="text"
                    value={editedProjectName}
                  />
                </label>
                <p className="form-helper">
                  {selectedProjectId
                    ? t.settings.projectNameHelp
                    : t.settings.noProjectNameHelp}
                </p>
                <div className="settings-actions settings-actions-end">
                  <button
                    className="button-secondary"
                    onClick={() => setActiveWorkbenchAction("projects")}
                    type="button"
                  >
                    {t.workbench.manageAllProjects}
                  </button>
                  <button disabled={!selectedProjectId} type="submit">
                    {t.settings.saveProjectName}
                  </button>
                </div>
              </form>
              <div className="settings-grid">
                <label>
                  {t.settings.languageLabel}
                  <select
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
                  </select>
                </label>
              </div>
              <div
                className="settings-setup-note"
                data-testid="settings-storage-summary"
              >
                <strong>{t.settings.storageBackendLabel}: SQLite</strong>
                <span>{t.settings.storageBackendDescription}</span>
              </div>
            </section>
          ) : null}
          {activeSettingsSection === "skills" ? (
            <SkillLibrary
              key={selectedProjectId}
              t={t}
              selectedProjectId={selectedProjectId}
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
              <ProjectIntegrationsPanel
                locale={locale}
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
