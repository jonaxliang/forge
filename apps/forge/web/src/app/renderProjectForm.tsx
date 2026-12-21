import { WorkspaceDirectoryPicker } from "../features/workspace/WorkspaceDirectoryPicker";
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
    <form className="stack-form" onSubmit={handleCreateProject}>
      <label>
        {t.setup.projectNameLabel}
        <input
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
          <input
            data-testid="project-workspace-input"
            onChange={(event) => {
              const next = event.target.value;
              setProjectWorkspacePath(next);
              if (next.trim()) {
                setShowProjectFormWorkspacePicker(true);
              }
            }}
            placeholder={locale === "zh" ? "/Users/you/path/to/repo" : "/path/to/repo"}
            value={projectWorkspacePath}
          />
          <button
            aria-expanded={showProjectFormWorkspacePicker}
            className="button-secondary"
            onClick={() => setShowProjectFormWorkspacePicker((prev) => !prev)}
            type="button"
          >
            {showProjectFormWorkspacePicker
              ? locale === "zh"
                ? "收起目录"
                : "Hide"
              : locale === "zh"
                ? "选择仓库"
                : "Browse"}
          </button>
        </div>
      </label>
      {showProjectFormWorkspacePicker ? (
        <WorkspaceDirectoryPicker
          locale={locale}
          onClose={() => setShowProjectFormWorkspacePicker(false)}
          onNavigate={(nextPath) => setProjectWorkspacePath(nextPath)}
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
      <button type="submit">{t.setup.createProject}</button>
    </form>
  );
}
