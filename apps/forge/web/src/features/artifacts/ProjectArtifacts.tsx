import { ForgeButton } from "@forge/ui";
import type { getMessages } from "../../i18n";
import { MascotEmptyState, MascotLaneEmpty } from "../../shared/components/Feedback";
import { useViewTransition } from "../../shared/components/Motion";
import {
  getArtifactFileBadge, getArtifactFormatDisplayName,
  type ArtifactPreviewDialogState, type getProjectArtifacts
} from "./artifacts";

export function ProjectArtifacts({
  t, projectArtifacts, artifactFormatFilter, setArtifactFormatFilter, setArtifactPreviewDialog,
  hasProject = true, hasProjects = hasProject, onProjectAction
}: {
  t: ReturnType<typeof getMessages>;
  projectArtifacts: ReturnType<typeof getProjectArtifacts>;
  artifactFormatFilter: string;
  setArtifactFormatFilter: (format: string) => void;
  setArtifactPreviewDialog: (artifact: ArtifactPreviewDialogState) => void;
  hasProject?: boolean;
  hasProjects?: boolean;
  onProjectAction?: (action: "project" | "projects") => void;
}) {
  const listRef = useViewTransition<HTMLDivElement>(artifactFormatFilter);
  const projectArtifactFormats = Array.from(
    new Set(projectArtifacts.map((artifact) => artifact.format))
  ).sort();
  const visibleProjectArtifacts =
    artifactFormatFilter === "all"
      ? projectArtifacts
      : projectArtifacts.filter(
          (artifact) => artifact.format === artifactFormatFilter
        );
  const showNoProjectEmpty = !hasProject && projectArtifacts.length === 0;

  return (
    <section
      className="work-section project-artifacts-section"
      aria-labelledby="project-artifacts-heading"
    >
      <div className="section-heading section-heading-with-action">
        <div>
          <h2 id="project-artifacts-heading">
            {t.workspace.projectArtifactsHeading}
          </h2>
          <p>{t.workspace.projectArtifactsBody}</p>
        </div>
        {!showNoProjectEmpty ? (
          <div
            className="artifact-format-filter"
            aria-label={t.workspace.projectArtifactsFormatLabel}
          >
            <ForgeButton
              aria-pressed={artifactFormatFilter === "all"}
              variant="secondary"
              onClick={() => setArtifactFormatFilter("all")}
              type="button"
            >
              {t.workspace.projectArtifactsFilterAll}
            </ForgeButton>
            {projectArtifactFormats.map((format) => (
              <ForgeButton
                aria-pressed={artifactFormatFilter === format}
                variant="secondary"
                key={format}
                onClick={() => setArtifactFormatFilter(format)}
                type="button"
              >
                {getArtifactFormatDisplayName(format)}
              </ForgeButton>
            ))}
          </div>
        ) : null}
      </div>
      <div
        className="project-artifact-list"
        ref={listRef}
        aria-label={t.workspace.projectArtifactsLabel}
      >
        {showNoProjectEmpty ? (
          <MascotEmptyState
            body={t.workspace.noProjectForArtifactsBody}
            title={
              hasProjects
                ? t.workspace.selectProjectForArtifactsTitle
                : t.workspace.noProjectsForArtifactsTitle
            }
            variant="guide"
          >
            {onProjectAction ? (
              <ForgeButton
                variant={hasProjects ? "secondary" : "ember"}
                onClick={() => onProjectAction(hasProjects ? "projects" : "project")}
                type="button"
              >
                {hasProjects ? t.workbench.manageAllProjects : t.workbench.newProject}
              </ForgeButton>
            ) : null}
          </MascotEmptyState>
        ) : visibleProjectArtifacts.length === 0 ? (
          projectArtifacts.length > 0 && artifactFormatFilter !== "all" ? (
            <div className="project-artifact-empty">
              <MascotLaneEmpty variant="search">
                {t.workspace.projectArtifactsFilterEmpty}
              </MascotLaneEmpty>
              <ForgeButton
                onClick={() => setArtifactFormatFilter("all")}
                size="sm"
                type="button"
                variant="secondary"
              >
                {t.workspace.projectArtifactsFilterAll}
              </ForgeButton>
            </div>
          ) : (
            <MascotLaneEmpty variant="sleep">
              {t.workspace.projectArtifactsEmpty}
            </MascotLaneEmpty>
          )
        ) : (
          visibleProjectArtifacts.map((artifact) => (
            <article className="project-artifact-row" key={artifact.id}>
              <div className="project-artifact-main">
                <ForgeButton variant="custom"
                  aria-label={`${t.workspace.previewTaskOutput} ${artifact.label}`}
                  className="artifact-file-button project-artifact-file"
                  onClick={() =>
                    setArtifactPreviewDialog({
                      content: artifact.output,
                      format: artifact.format,
                      label: artifact.label,
                      requirementTitle: artifact.requirementTitle,
                      taskTitle: artifact.taskTitle,
                      updatedAt: artifact.updatedAt
                    })
                  }
                  type="button"
                >
                  <span className="artifact-file-extension" data-forge-hint={getArtifactFormatDisplayName(artifact.format)}>
                    {getArtifactFileBadge(artifact.format, artifact.label)}
                  </span>
                  <span className="artifact-file-name" data-forge-hint={artifact.label}>{artifact.label}</span>
                </ForgeButton>
                <div className="project-artifact-meta">
                  <span>
                    {t.workspace.projectArtifactRequirementLabel}:{" "}
                    {artifact.requirementTitle}
                  </span>
                  <span>
                    {t.workspace.projectArtifactTaskLabel}:{" "}
                    {artifact.taskTitle}
                  </span>
                </div>
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
