import type { DetectedLocalCli, ExecutionSettings, ExecutorType, Project } from "@forge/sdk";
import { ExecutorBadge, ForgeButton, ForgeSelect, SegmentedControl } from "@forge/ui";
import { getProviderLabel } from "../features/settings";
import type { getMessages } from "../i18n";
import { getModelLogo } from "../shared/components/ModelLogo";
import { useTabIndicator } from "../shared/components/Motion";
import { WorkspaceIcon } from "../shared/components/WorkspaceIcon";
import { getPageMode, getPathForPage, type ActivePage } from "./routes";

function ProjectManageIcon() {
  return (
    <svg
      aria-hidden="true"
      className="project-manage-icon"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="M3.75 6.75A2 2 0 0 1 5.75 4.75h4.17a2 2 0 0 1 1.41.59l1.08 1.07a2 2 0 0 0 1.42.59h4.42a2 2 0 0 1 2 2v8.25a2 2 0 0 1-2 2H5.75a2 2 0 0 1-2-2V6.75Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.9"
      />
      <path
        d="M8 12.25h8M8 15.5h5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function SettingsGearIcon() {
  return (
    <svg
      aria-hidden="true"
      className="settings-gear-icon"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="M12 15.25A3.25 3.25 0 1 0 12 8.75a3.25 3.25 0 0 0 0 6.5Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
      <path
        d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.09a2 2 0 0 1-1-1.74v-.51a2 2 0 0 1 1-1.72l.15-.1a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

export function AppNavigation({
  attentionCount = 0,
  t, projects, selectedProjectId, activePage, executor,
  onNavigate, onProjectAction, onSelectProject, onModelSettings
}: {
  attentionCount?: number;
  t: ReturnType<typeof getMessages>;
  projects: Project[];
  selectedProjectId: string;
  activePage: ActivePage;
  executor: {
    defaultExecutorType: ExecutorType;
    defaultLocalCliPreset: string;
    executionSettings: ExecutionSettings | null;
    localClis: DetectedLocalCli[];
  };
  onNavigate: (page: ActivePage) => void;
  onProjectAction: (action: "project" | "projects") => void;
  onSelectProject: (projectId: string) => void;
  onModelSettings: () => void;
}) {
  const locale = t.locale;
  const selectedProject = projects.find((project) => project.id === selectedProjectId);
  const { executionSettings, defaultExecutorType, defaultLocalCliPreset, localClis } = executor;
  const mode = getPageMode(activePage);
  const indicator = useTabIndicator();
  const workflowPages = [
    { label: t.nav.overview, page: "control-room" },
    { label: t.nav.requirements, page: "requirements" },
    { label: t.progress.artifacts, page: "artifacts" },
    { label: t.nav.workflowTemplates, page: "workflow-templates" }
  ] as const;

  const activeDefaultModelConfig = executionSettings?.modelConfigs?.find(
    (config) => config.id === executionSettings.defaultModelConfigId
  );
  const activeExecutorChipLabel = activeDefaultModelConfig
    ? activeDefaultModelConfig.name
    : defaultExecutorType === "local-cli"
      ? defaultLocalCliPreset
        ? localClis.find((cli) => cli.id === defaultLocalCliPreset)?.name ??
          defaultLocalCliPreset
        : locale === "zh"
          ? "本机 CLI"
          : "Local CLI"
      : executionSettings?.modelName || "Model API";
  const kind = activeDefaultModelConfig?.kind ?? defaultExecutorType;
  const provider = activeDefaultModelConfig ? activeDefaultModelConfig.modelProvider : executionSettings?.modelProvider;
  const preset = activeDefaultModelConfig ? activeDefaultModelConfig.localCliPreset : defaultLocalCliPreset;
  const logo = getModelLogo(kind === "local-cli" ? preset : provider);
  const modelName = activeDefaultModelConfig?.modelName;
  const compactLabel = kind === "local-cli"
    ? activeExecutorChipLabel.replace(/ CLI$/, "")
    : modelName && activeExecutorChipLabel === `${getProviderLabel(provider)} · ${modelName}`
      ? modelName
      : activeExecutorChipLabel;
  const activeExecutorReady = activeDefaultModelConfig
    ? activeDefaultModelConfig.kind === "local-cli"
      ? activeDefaultModelConfig.localCliPreset === "custom"
        ? Boolean(activeDefaultModelConfig.localCliCommandOverride)
        : localClis.some(
            (cli) =>
              cli.id === activeDefaultModelConfig.localCliPreset && cli.installed
          )
      : activeDefaultModelConfig.configured
    : defaultExecutorType === "local-cli"
      ? localClis.some(
          (cli) =>
            (cli.id === (defaultLocalCliPreset || "claude") && cli.installed) ||
            (cli.id !== "custom" && cli.installed)
        )
      : Boolean(executionSettings?.modelConfigured);

  return (
    <header className="studio-nav" aria-label={t.nav.statusLabel}>
      <a className="brand-lockup" aria-label={t.nav.controlRoom} href="/">
        <img
          alt={t.nav.brandAlt}
          className="brand-logo"
          height="56"
          src="/brand/forge.svg"
          width="56"
        />
        <div>
          <h1>{t.nav.appLabel}</h1>
          <p className="brand-tagline">{t.hero.title}</p>
        </div>
      </a>
      <div className="nav-actions">
        <div className="project-switcher" aria-label={t.workbench.currentProject}>
          <span className="project-switcher-label">
            {t.workbench.currentProject}
          </span>
          <div className="project-switcher-control">
            <ForgeButton variant="custom"
              aria-label={t.workbench.newProject}
              className="project-create-button"
              onClick={() => onProjectAction("project")}
              data-forge-hint={t.workbench.newProject}
              type="button"
            >
              <WorkspaceIcon name="plus" />
            </ForgeButton>
            <ForgeSelect
              aria-label={t.workbench.currentProject}
              data-testid="project-switcher-select"
              data-forge-hint={selectedProject?.name}
              disabled={projects.length === 0}
              onChange={(event) => onSelectProject(event.target.value)}
              value={selectedProjectId}
            >
              {projects.length === 0 ? (
                <option value="">{t.workbench.noActiveProject}</option>
              ) : null}
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </ForgeSelect>
            <ForgeButton variant="custom"
              aria-label={t.workbench.manageProjects}
              className="project-manage-button"
              data-testid="project-manage-button"
              onClick={() => onProjectAction("projects")}
              data-forge-hint={t.workbench.manageProjects}
              type="button"
            >
              <ProjectManageIcon />
            </ForgeButton>
          </div>
        </div>
        <SegmentedControl
          aria-label={locale === "zh" ? "工作模式切换" : "Workspace Mode"}
          className="mode-segmented-control"
          itemClassName="mode-segment-btn"
          onChange={(nextMode) => onNavigate(nextMode)}
          options={[
            {
              icon: <WorkspaceIcon name="tasks" />,
              label: locale === "zh" ? "任务模式" : "Task Mode",
              value: "tasks" as const
            },
            {
              icon: <WorkspaceIcon name="workflow" />,
              label: locale === "zh" ? "工作流模式" : "Workflow Mode",
              value: "control-room" as const
            }
          ]}
          selectionAttr="aria-current"
          tone="ember"
          value={mode === "workflow" ? "control-room" : mode}
        />
        {attentionCount > 0 && activePage !== "control-room" && (
          <ForgeButton size="sm" onClick={() => onNavigate("control-room")}>
            {t.workspace.attention} · {attentionCount}
          </ForgeButton>
        )}
        <ExecutorBadge
          className="executor-status-chip"
          aria-label={activeExecutorChipLabel}
          icon={logo}
          kind={kind}
          label={logo ? compactLabel : activeExecutorChipLabel}
          onClick={onModelSettings}
          ready={activeExecutorReady}
          size="md"
          data-forge-hint={`${activeExecutorChipLabel} · ${locale === "zh" ? "管理模型配置" : "Manage model settings"}`}
        />
        <ForgeButton variant="custom"
          aria-current={activePage === "settings" ? "page" : undefined}
          aria-label={t.nav.settings}
          className="button-secondary settings-icon-button"
          onClick={() => onNavigate("settings")}
          data-forge-hint={t.nav.settings}
          type="button"
        >
          <SettingsGearIcon />
        </ForgeButton>
      </div>
      {mode === "workflow" && (
        <nav className="workflow-nav" aria-label={t.nav.workflowPages}>
          {workflowPages.map(({ page, label }) => (
            <a
              key={page}
              href={getPathForPage(page)}
              aria-current={page === activePage ? "page" : undefined}
              onClick={(event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                onNavigate(page);
              }}
            >
              {label}
              {page === activePage && indicator}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}
