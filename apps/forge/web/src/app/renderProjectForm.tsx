import { ForgeButton, ForgeDetails, ForgeForm, ForgeInput, ForgeSummary } from "@forge/ui";
import { WorkspaceDirectoryDialog } from "../features/workspace/WorkspaceDirectoryDialog";
import { WorkspaceIcon } from "../shared/components/WorkspaceIcon";
import type { Workbench } from "./useWorkbench";
import { ProjectIdField } from "../features/projects/ProjectIdField";

export function renderProjectForm(
  {
    navigation: { locale, t },
    projects: {
      projectName, setProjectName, projectWorkspacePath, setProjectWorkspacePath,
      showProjectFormWorkspacePicker, setShowProjectFormWorkspacePicker
    },
    projectActions: { handleCreateProject }
  }: Pick<Workbench, "navigation" | "projects" | "projectActions">,
  options?: { onboarding?: boolean }
) {
  const isOnboarding = Boolean(options?.onboarding);
  const trimmedName = projectName.trim();
  const hasWorkspacePath = projectWorkspacePath.trim().length > 0;
  const workspaceFolderLabel = hasWorkspacePath
    ? projectWorkspacePath.split(/[\\/]/).filter(Boolean).pop() || projectWorkspacePath
    : t.workbench.onboardingOptionsDefault;

  const optionalFields = (
    <>
      <ProjectIdField locale={locale} />
      <div className="project-create-workspace-field">
        <label htmlFor="project-workspace-input">{locale === "zh"
          ? "本地工作目录（可选，用于 Git Diff 与 CLI 执行）"
          : "Local workspace directory (optional)"}</label>
        <div className="project-manager-workspace-edit-row">
          <ForgeInput
            data-testid="project-workspace-input"
            id="project-workspace-input"
            onChange={event => setProjectWorkspacePath(event.target.value)}
            placeholder={t.workspace.defaultDirectory}
            value={projectWorkspacePath}
          />
          <ForgeButton
            aria-haspopup="dialog"
            variant="secondary"
            onClick={() => setShowProjectFormWorkspacePicker(true)}
            type="button"
          >
            {locale === "zh" ? "选择仓库" : "Browse"}
          </ForgeButton>
        </div>
      </div>
    </>
  );

  return (
    <ForgeForm
      className={
        isOnboarding
          ? `stack-form first-project-form${trimmedName ? " is-ready" : ""}`
          : "stack-form"
      }
      onSubmit={handleCreateProject}
    >
      <label className={isOnboarding ? "first-project-name-field" : undefined}>
        {t.setup.projectNameLabel}
        <ForgeInput
          data-testid="project-name-input"
          minLength={1}
          onChange={(event) => setProjectName(event.target.value)}
          placeholder={t.setup.projectNamePlaceholder}
          required
          value={projectName}
        />
        {isOnboarding ? (
          <span className="first-project-field-help">{t.workbench.onboardingNameHelp}</span>
        ) : null}
      </label>

      {isOnboarding ? (
        <ForgeDetails
          className="first-project-options"
          open={hasWorkspacePath || undefined}
        >
          <ForgeSummary>
            <span className="first-project-options-title">{t.workbench.onboardingOptionsLabel}</span>
            <span className="first-project-options-tag">{workspaceFolderLabel}</span>
          </ForgeSummary>
          <div className="first-project-options-body">
            {optionalFields}
          </div>
        </ForgeDetails>
      ) : (
        optionalFields
      )}

      {showProjectFormWorkspacePicker ? (
        <WorkspaceDirectoryDialog
          creating
          locale={locale}
          onClose={() => setShowProjectFormWorkspacePicker(false)}
          onSelect={(pickedPath, repoName) => {
            setProjectWorkspacePath(pickedPath);
            if (!projectName.trim() && repoName) {
              setProjectName(repoName);
            }
            setShowProjectFormWorkspacePicker(false);
          }}
          value={projectWorkspacePath}
        />
      ) : null}

      {isOnboarding ? (
        <>
          <ForgeButton
            variant="ember"
            className={trimmedName ? "first-project-submit is-ready" : "first-project-submit"}
            type="submit"
          >
            {t.setup.createProject}
          </ForgeButton>
          <p className="first-project-storage-note" data-testid="current-storage-summary">
            <WorkspaceIcon name="tokens" />
            <span>{t.setup.storageDescription}</span>
          </p>
        </>
      ) : (
        <>
          <div className="settings-setup-note" data-testid="current-storage-summary">
            <strong>{t.setup.storageLabel}</strong>
            <span>{t.setup.storageDescription}</span>
          </div>
          <ForgeButton variant="ember" type="submit">{t.setup.createProject}</ForgeButton>
        </>
      )}
    </ForgeForm>
  );
}
