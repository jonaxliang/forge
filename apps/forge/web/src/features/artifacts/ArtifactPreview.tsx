import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ForgeButton, SegmentedControl } from "@forge/ui";
import type { Messages } from "../../i18n/messages";
import { MotionModalBackdrop, MotionModalPanel } from "../../shared/components/Motion";
import { formatManagementTimestamp } from "../../shared/time";
import { renderMarkdownPreview } from "./ArtifactMarkdown";
import {
  downloadArtifactContent,
  getArtifactFormatDisplayName,
  getArtifactPreviewContent,
  type ArtifactPreviewDialogState
} from "./artifacts";

const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function ArtifactPreview({ artifact, t, onClose }: {
  artifact: NonNullable<ArtifactPreviewDialogState>;
  t: Messages;
  onClose: () => void;
}) {
  const preview = getArtifactPreviewContent(artifact);
  const [viewMode, setViewMode] = useState<"rendered" | "raw">("rendered");
  const [showText, setShowText] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const title = artifact.label || t.workspace.finalArtifactLabel;
  const formatName = getArtifactFormatDisplayName(artifact.format);
  const canDownload = preview.kind !== "empty";
  const markdownToggle = preview.kind === "markdown" ? (
    <SegmentedControl
      aria-label={t.workspace.artifactPreviewViewLabel}
      onChange={setViewMode}
      options={[
        { value: "rendered", label: t.workspace.artifactPreviewRendered },
        { value: "raw", label: t.workspace.artifactPreviewRaw }
      ]}
      size="sm"
      value={viewMode}
    />
  ) : null;

  useEffect(() => {
    setViewMode("rendered");
    setShowText(false);
    setImageFailed(false);
  }, [artifact.content, artifact.format, artifact.label]);

  useEffect(() => {
    if (typeof document === "undefined") return undefined;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.stopPropagation();
      onClose();
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (typeof document === "undefined") return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useClientLayoutEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [
    artifact.content,
    artifact.format,
    artifact.label,
    imageFailed,
    showText,
    viewMode
  ]);

  const fallbackState = (() => {
    if (preview.kind === "image" && imageFailed) {
      return {
        body: t.workspace.artifactPreviewImageFailedBody,
        canShowText: true,
        title: t.workspace.artifactPreviewImageFailedTitle
      };
    }
    if (preview.kind === "unsupported") {
      return {
        body: preview.canShowText
          ? t.workspace.artifactPreviewUnsupportedBody
          : t.workspace.artifactPreviewBinaryBody,
        canShowText: preview.canShowText,
        title: t.workspace.artifactPreviewUnsupportedTitle
      };
    }
    return null;
  })();

  let bodyContent;

  if (preview.kind === "empty") {
    bodyContent = (
      <div className="artifact-preview-state" role="status">
        <strong>{t.workspace.artifactPreviewEmptyTitle}</strong>
        <p>{t.workspace.artifactPreviewEmptyBody}</p>
      </div>
    );
  } else if (preview.kind === "image" && !imageFailed) {
    bodyContent = (
      <figure className="artifact-preview-image">
        <img
          alt={title}
          decoding="async"
          loading="lazy"
          onError={() => setImageFailed(true)}
          referrerPolicy={preview.src.startsWith("http") ? "no-referrer" : undefined}
          src={preview.src}
        />
      </figure>
    );
  } else if (fallbackState) {
    bodyContent = (
      <div className="artifact-preview-state" role="alert">
        <strong>{fallbackState.title}</strong>
        <p>{fallbackState.body}</p>
        {fallbackState.canShowText ? (
          <ForgeButton
            aria-pressed={showText}
            onClick={() => setShowText((current) => !current)}
            size="sm"
            type="button"
            variant="secondary"
          >
            {showText
              ? t.workspace.artifactPreviewHideText
              : t.workspace.artifactPreviewShowText}
          </ForgeButton>
        ) : null}
        {fallbackState.canShowText && showText ? (
          <pre>
            <code>{artifact.content}</code>
          </pre>
        ) : null}
      </div>
    );
  } else if (preview.kind === "markdown" && viewMode === "rendered") {
    bodyContent = (
      <div className="markdown-preview">
        {renderMarkdownPreview(artifact.content)}
      </div>
    );
  } else {
    bodyContent = (
      <pre className="artifact-preview-text">
        <code>{artifact.content}</code>
      </pre>
    );
  }

  const metaItems = [
    artifact.requirementTitle
      ? {
          key: "requirement",
          label: t.workspace.projectArtifactRequirementLabel,
          value: artifact.requirementTitle
        }
      : null,
    artifact.taskTitle
      ? {
          key: "task",
          label: t.workspace.projectArtifactTaskLabel,
          value: artifact.taskTitle
        }
      : null,
    artifact.updatedAt
      ? {
          key: "updated",
          label: t.workspace.artifactPreviewUpdatedLabel,
          value: (
            <time dateTime={artifact.updatedAt}>
              {formatManagementTimestamp(artifact.updatedAt)}
            </time>
          )
        }
      : null
  ].filter((item): item is NonNullable<typeof item> => item !== null);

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
        <div className="modal-heading-row workflow-run-detail-header artifact-preview-header">
          <div className="artifact-preview-heading">
            <p className="eyebrow">{formatName}</p>
            <h2 data-forge-hint={title} id="artifact-preview-dialog-title">
              {title}
            </h2>
          </div>
          <div className="artifact-preview-actions">
            {canDownload ? (
              <ForgeButton
                onClick={() => downloadArtifactContent(artifact)}
                type="button"
              >
                {t.workspace.artifactPreviewDownload}
              </ForgeButton>
            ) : null}
            <ForgeButton
              className="modal-close"
              onClick={onClose}
              type="button"
              variant="secondary"
            >
              {t.workbench.close}
            </ForgeButton>
          </div>
        </div>
        {metaItems.length > 0 || markdownToggle ? (
          <div className="artifact-preview-toolbar">
            <div className="artifact-preview-meta">
              {metaItems.map((item) => (
                <span className="artifact-preview-meta-item" key={item.key}>
                  <span className="artifact-preview-meta-label">{item.label}</span>
                  <span className="artifact-preview-meta-value">{item.value}</span>
                </span>
              ))}
            </div>
            {markdownToggle}
          </div>
        ) : null}
        <div className="artifact-preview-body" ref={bodyRef}>
          {bodyContent}
        </div>
      </MotionModalPanel>
    </MotionModalBackdrop>
  );
}
