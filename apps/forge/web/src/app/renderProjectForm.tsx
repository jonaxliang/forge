import { ForgeButton, ForgeForm, ForgeInput } from "@forge/ui";
import { WorkspaceDirectoryDialog } from "../features/workspace/WorkspaceDirectoryDialog";
import type { Workbench } from "./useWorkbench";

export function renderProjectForm(
  {
    navigation: { locale, t },
    projects: {
      projectName, setProjectName, projectWorkspacePath, setProjectWorkspacePath,
      showProjectFormWorkspacePicker, setShowProjectFormWorkspacePicker
    },
    projectActions: { handleCreateProject }
  }: Pick<Workbench, "navigation" | "projects" | "projectActions">
) {
  return (
    <ForgeForm className="stack-form" onSubmit={handleCreateProject}>
      <label>
        {t.setup.projectNameLabel}
        <ForgeInput
          data-testid="project-name-input"
          minLength={1}
          onChange={(event) => setProjectName(event.target.value)}
          placeholder={t.setup.projectNamePlaceholder}
          required
          value={projectName}
        />
      </label>
      <label>
        {locale === "zh"
          ? "本地工作目录（可选，用于 Git Diff 与 CLI 执行）"
          : "Local workspace directory (optional)"}
        <div className="project-manager-workspace-edit-row">
          <ForgeInput
            data-testid="project-workspace-input"
            onChange={event => setProjectWorkspacePath(event.target.value)}
            placeholder={locale === "zh" ? "/Users/you/path/to/repo" : "/path/to/repo"}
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
      </label>
      {showProjectFormWorkspacePicker ? (
        <WorkspaceDirectoryDialog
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
      <div className="settings-setup-note" data-testid="current-storage-summary">
        <strong>{t.setup.storageLabel}</strong>
        <span>{t.setup.storageDescription}</span>
      </div>
      <ForgeButton variant="ember" type="submit">{t.setup.createProject}</ForgeButton>
    </ForgeForm>
  );
}
