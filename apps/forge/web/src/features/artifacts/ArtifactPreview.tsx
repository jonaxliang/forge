import { ForgeButton, ForgeDetails, ForgeSummary } from "@forge/ui";
import type { Messages } from "../../i18n/messages";
import { MotionModalBackdrop, MotionModalPanel } from "../../shared/components/Motion";
import { renderMarkdownPreview } from "./ArtifactMarkdown";
import type { ArtifactPreviewDialogState } from "./artifacts";

export function ArtifactPreview({ artifact, t, onClose }: {
  artifact: NonNullable<ArtifactPreviewDialogState>;
  t: Messages;
  onClose: () => void;
}) {
  return (
    <MotionModalBackdrop className="artifact-preview-backdrop" onMouseDown={event => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <MotionModalPanel
        aria-labelledby="artifact-preview-dialog-title"
        onDismiss={onClose}
        aria-modal="true"
        className="modal-panel workflow-run-detail-modal artifact-preview-modal"
        role="dialog"
      >
        <div className="modal-heading-row workflow-run-detail-header">
          <div>
            <p className="eyebrow">{artifact.format}</p>
            <h2 id="artifact-preview-dialog-title">
              {t.workspace.artifactPreviewTitle}
            </h2>
            <p>{artifact.label}</p>
          </div>
          <ForgeButton variant="secondary"
            className="modal-close"
            onClick={onClose}
            type="button"
          >
            {t.workbench.close}
          </ForgeButton>
        </div>
        <div className="artifact-preview-meta">
          {artifact.requirementTitle ? (
            <span>
              {t.workspace.projectArtifactRequirementLabel}:{" "}
              {artifact.requirementTitle}
            </span>
          ) : null}
          {artifact.taskTitle ? (
            <span>
              {t.workspace.projectArtifactTaskLabel}:{" "}
              {artifact.taskTitle}
            </span>
          ) : null}
        </div>
        <div className="artifact-preview-body">
          {artifact.format === "markdown" ? (
            <div className="markdown-preview">
              {renderMarkdownPreview(artifact.content)}
            </div>
          ) : (
            <pre>{artifact.content}</pre>
          )}
        </div>
        {artifact.format === "markdown" ? (
          <ForgeDetails className="artifact-preview-raw">
            <ForgeSummary>{t.workspace.artifactPreviewRawLabel}</ForgeSummary>
            <pre>{artifact.content}</pre>
          </ForgeDetails>
        ) : null}
      </MotionModalPanel>
    </MotionModalBackdrop>
  );
}
