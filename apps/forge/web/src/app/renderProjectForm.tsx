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
  options?: { onboarding?: boolean; formId?: string }
) {
  const isOnboarding = Boolean(options?.onboarding);
  const isZh = locale === "zh";
  const formId = options?.formId;
  const trimmedName = projectName.trim();
  const hasWorkspacePath = projectWorkspacePath.trim().length > 0;
  const workspaceFolderLabel = hasWorkspacePath
    ? projectWorkspacePath.split(/[\\/]/).filter(Boolean).pop() || projectWorkspacePath
    : t.workbench.onboardingOptionsDefault;

  const optionalFields = (
    <>
      <div className="project-create-workspace-field">
        <label htmlFor="project-workspace-input">{isZh
          ? "本地工作目录 · 用于 Git Diff 与 CLI 执行"
          : "Local workspace directory · for Git Diff & CLI"}</label>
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
            {isZh ? "选择仓库" : "Browse"}
          </ForgeButton>
        </div>
      </div>
      <ProjectIdField locale={locale} />
    </>
  );

  return (
    <ForgeForm
      id={formId}
      className={
        isOnboarding
          ? `stack-form first-project-form${trimmedName ? " is-ready" : ""}`
          : "forge-dialog-form"
      }
      onSubmit={handleCreateProject}
    >
      {isOnboarding ? (
        <label className="first-project-name-field">
          {t.setup.projectNameLabel}
          <ForgeInput
            data-testid="project-name-input"
            minLength={1}
            onChange={(event) => setProjectName(event.target.value)}
            placeholder={t.setup.projectNamePlaceholder}
            required
            value={projectName}
          />
          <span className="first-project-field-help">{t.workbench.onboardingNameHelp}</span>
        </label>
      ) : (
        <div className="forge-form-primary">
          <label className="forge-form-primary-field">
            {t.setup.projectNameLabel}
            <ForgeInput
              autoFocus
              data-testid="project-name-input"
              minLength={1}
              onChange={(event) => setProjectName(event.target.value)}
              placeholder={t.setup.projectNamePlaceholder}
              required
              value={projectName}
            />
            <span className="forge-form-primary-help">{t.workbench.onboardingNameHelp}</span>
          </label>
        </div>
      )}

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
        <div className="forge-form-secondary">
          <div className="forge-form-section-head">
            <span className="forge-form-section-title">
              {isZh ? "工作区与标识" : "Workspace & identifier"}
            </span>
            <span className="forge-form-section-tag">
              {isZh ? "可选 · 留空自动生成" : "Optional · auto-generated"}
            </span>
          </div>
          {optionalFields}
        </div>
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
          <p className="forge-form-footnote" data-testid="current-storage-summary">
            <WorkspaceIcon name="tokens" />
            <span>{t.setup.storageDescription}</span>
          </p>
          {!formId ? (
            <ForgeButton variant="ember" type="submit">{t.setup.createProject}</ForgeButton>
          ) : null}
        </>
      )}
    </ForgeForm>
  );
}
