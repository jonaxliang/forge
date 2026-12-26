import { ForgeButton, ForgeDialog, ForgeForm, ForgeInput, ForgeTextarea } from "@forge/ui";
import {
  createExtension, deleteExtension, listExtensions, updateExtension,
  type ExtensionRegistration, type ExtensionRegistrationKind
} from "@forge/sdk";
import { useEffect, useState, type FormEvent } from "react";
import type { Messages } from "../../i18n/messages";
import { formatManagementTimestamp } from "../../shared/time";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";
import { StatusMascotMessage, errorStatus, isIdleStatus, type StatusMessage } from "../../shared/components/Feedback";

const sensitiveKeyPattern =
  /^(?:access[_-]?token|api[_-]?key|apikey|auth|authorization|bearer|credential|credentials|key|password|passwd|pwd|secret|session|sig|signature|token)$/i;
const sensitiveFragmentPattern =
  /(?:^|[?&#;=])(?:access[_-]?token|api[_-]?key|apikey|auth|authorization|bearer|credential|credentials|key|password|passwd|pwd|secret|session|sig|signature|token)=/i;

function validateRegistrationUrl(value: string, message: string) {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(message);
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error(message);
  if (url.username || url.password) throw new Error(message);
  for (const key of url.searchParams.keys()) {
    if (sensitiveKeyPattern.test(key)) throw new Error(message);
  }
  if (url.hash && sensitiveFragmentPattern.test(url.hash)) throw new Error(message);
}

type Props = {
  t: Messages;
  selectedProjectId: string;
  hasProjects?: boolean;
  onProjectAction?: (action: "project" | "projects") => void;
  kind: ExtensionRegistrationKind;
  initialExtensions?: ExtensionRegistration[];
};

export function ExtensionRegistry({
  t, selectedProjectId, hasProjects = false, onProjectAction, kind, initialExtensions
}: Props) {
  const [settingsStatus, setSettingsStatus] = useState<StatusMessage>({ kind: "status", key: "settingsIdle" });
  const busy = settingsStatus.kind === "status" &&
    (settingsStatus.key === "savingExtension" || settingsStatus.key === "deletingExtension");
  const [extensions, setExtensions] = useState<ExtensionRegistration[]>(
    initialExtensions ?? []
  );
  const [loadState, setLoadState] = useState(initialExtensions ? "ready" : "loading");
  const [extensionDialog, setExtensionDialog] = useState<{
    kind: ExtensionRegistrationKind;
    extension: ExtensionRegistration | null;
  } | null>(null);
  const [extensionName, setExtensionName] = useState("");
  const [extensionUrl, setExtensionUrl] = useState("");
  const [extensionDescription, setExtensionDescription] = useState("");
  const [pendingDeleteExtension, setPendingDeleteExtension] =
    useState<ExtensionRegistration | null>(null);
  const visibleExtensions = extensions.filter(
    (extension) => extension.kind === kind
  );

  useEffect(() => {
    if (initialExtensions !== undefined || !selectedProjectId) return;
    let active = true;
    listExtensions(selectedProjectId, kind)
      .then((next) => {
        if (!active) return;
        setExtensions(next);
        setLoadState("ready");
      })
      .catch(() => {
        if (active) setLoadState("error");
      });
    return () => {
      active = false;
    };
  }, [initialExtensions, selectedProjectId, kind]);

  function openExtensionDialog(
    kind: ExtensionRegistrationKind,
    extension: ExtensionRegistration | null = null
  ) {
    setSettingsStatus({ kind: "status", key: "settingsIdle" });
    setExtensionDialog({ kind, extension });
    setExtensionName(extension?.name ?? "");
    setExtensionUrl(extension?.url ?? "");
    setExtensionDescription(extension?.description ?? "");
  }

  function closeExtensionDialog() {
    setExtensionDialog(null);
    if (!busy) setSettingsStatus({ kind: "status", key: "settingsIdle" });
  }

  async function handleSaveExtension(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !extensionDialog || !selectedProjectId) return;
    const name = extensionName.trim();
    const url = extensionUrl.trim();
    const description = extensionDescription.trim();
    if (!name || !url) return;
    try {
      validateRegistrationUrl(url, t.settings.extensionUrlHelp);
    } catch (error) {
      setSettingsStatus(errorStatus(error, "extensionUpdateFailed"));
      return;
    }
    setSettingsStatus({ kind: "status", key: "savingExtension" });
    try {
      const saved = extensionDialog.extension
        ? await updateExtension(extensionDialog.extension.id, { name, url, description })
        : await createExtension({
            projectId: selectedProjectId,
            kind: extensionDialog.kind,
            name,
            url,
            description
          });
      setExtensions((current) =>
        current.some((item) => item.id === saved.id)
          ? current.map((item) => (item.id === saved.id ? saved : item))
          : [...current, saved]
      );
      setExtensionDialog(null);
      setSettingsStatus({ kind: "status", key: "extensionSaved" });
    } catch (error) {
      setSettingsStatus(errorStatus(error, "extensionUpdateFailed"));
    }
  }

  async function handleDeleteExtension(id: string) {
    setSettingsStatus({ kind: "status", key: "deletingExtension" });
    try {
      await deleteExtension(id);
      setExtensions((current) => current.filter((item) => item.id !== id));
      setSettingsStatus({ kind: "status", key: "extensionDeleted" });
    } catch (error) {
      setSettingsStatus(errorStatus(error, "extensionUpdateFailed"));
    }
  }

  return (
    <>
      <div className="skill-library-toolbar extension-library-toolbar">
        <div className="skill-library-toolbar-copy">
          <div className="skill-library-toolbar-title">
            <strong>
              {kind === "mcp"
                ? t.settings.mcpLibraryTitle
                : t.settings.pluginLibraryTitle}
            </strong>
            {visibleExtensions.length > 0 ? (
              <span className="skill-count-pill">
                {t.settings.skillCount(visibleExtensions.length)}
              </span>
            ) : null}
          </div>
          <span>
            {kind === "mcp"
              ? t.settings.mcpLibraryDescription
              : t.settings.pluginLibraryDescription}
          </span>
        </div>
        {selectedProjectId ? (
          <div className="skill-library-actions">
            <ForgeButton
              size="sm"
              disabled={busy || loadState !== "ready"}
              onClick={() => openExtensionDialog(kind)}
              variant="ember"
            >
              {kind === "mcp"
                ? t.settings.addMcp
                : t.settings.addPlugin}
            </ForgeButton>
          </div>
        ) : null}
      </div>
      <section
        className="settings-subsection skill-library-panel extension-registration-panel"
        aria-label={
          kind === "mcp"
            ? t.settings.mcpLibraryTitle
            : t.settings.pluginLibraryTitle
        }
      >
        {!selectedProjectId ? (
          <>
            <p className="form-helper">
              {hasProjects ? t.settings.extensionProjectRequired : t.settings.extensionNoProjects}
            </p>
            {onProjectAction ? (
              <ForgeButton
                variant={hasProjects ? "secondary" : "ember"}
                onClick={() => onProjectAction(hasProjects ? "projects" : "project")}
                type="button"
              >
                {hasProjects ? t.workbench.manageAllProjects : t.workbench.newProject}
              </ForgeButton>
            ) : null}
          </>
        ) : loadState === "loading" ? (
          <p className="form-helper" role="status">{t.settings.loadingExtensions}</p>
        ) : loadState === "error" ? (
          <p className="form-helper" role="status">
            {t.status.extensionListUnavailable}
          </p>
        ) : visibleExtensions.length > 0 ? (
          <div className="skill-list">
            {visibleExtensions.map((extension) => (
              <article
                className="skill-record skill-record-row"
                key={extension.id}
              >
                <div className="skill-record-icon" aria-hidden="true">
                  <WorkspaceIcon name={kind === "mcp" ? "plug" : "layers"} />
                </div>
                <div className="skill-record-body">
                  <div className="skill-record-header">
                    <div className="skill-record-title-group">
                      <strong>{extension.name}</strong>
                    </div>
                    <div className="skill-record-actions">
                      <ForgeButton
                        size="sm"
                        disabled={busy}
                        onClick={() => openExtensionDialog(kind, extension)}
                        type="button"
                        variant="secondary"
                      >
                        {t.settings.editExtension}
                      </ForgeButton>
                      <ForgeButton
                        size="sm"
                        disabled={busy}
                        onClick={() => setPendingDeleteExtension(extension)}
                        type="button"
                        variant="danger"
                      >
                        {t.settings.deleteExtension}
                      </ForgeButton>
                    </div>
                  </div>
                  {extension.description ? (
                    <p className="skill-record-desc">{extension.description}</p>
                  ) : null}
                  <div className="skill-record-meta">
                    <span className="skill-meta-source">
                      <code className="skill-source-code extension-registration-url">
                        {extension.url}
                      </code>
                    </span>
                    <span className="skill-meta-time extension-registration-meta">
                      {t.settings.extensionUpdatedAt(
                        formatManagementTimestamp(extension.updatedAt)
                      )}
                    </span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="form-helper">
            {kind === "mcp"
              ? t.settings.noMcp
              : t.settings.noPlugins}
          </p>
        )}
      </section>
      {pendingDeleteExtension && (
        <ForgeDialog open size="sm" title={t.settings.confirmExtensionDelete}
          closeLabel={t.workbench.close}
          onClose={() => setPendingDeleteExtension(null)}
          footer={<>
            <ForgeButton onClick={() => setPendingDeleteExtension(null)}>
              {t.workspace.cancelRequirementAction}
            </ForgeButton>
            <ForgeButton variant="danger-confirm" disabled={busy} onClick={() => {
              const extension = pendingDeleteExtension;
              setPendingDeleteExtension(null);
              void handleDeleteExtension(extension.id);
            }}>
              {t.settings.deleteExtension}
            </ForgeButton>
          </>}
        >
          {t.settings.deleteExtensionConfirm(pendingDeleteExtension.name)}
        </ForgeDialog>
      )}
      {extensionDialog && (
        <ForgeDialog open size="md" className="skill-upload-modal"
          eyebrow={
            extensionDialog.kind === "mcp"
              ? t.settings.extensionTabMcp
              : t.settings.extensionTabPlugin
          }
          title={
            extensionDialog.extension
              ? t.settings.editExtension
              : extensionDialog.kind === "mcp"
                ? t.settings.addMcp
                : t.settings.addPlugin
          }
          description={t.settings.extensionDialogDescription}
          closeLabel={t.workbench.close}
          onClose={closeExtensionDialog}
          footer={<>
            <ForgeButton disabled={busy} onClick={closeExtensionDialog} type="button">
              {t.workspace.cancelRequirementAction}
            </ForgeButton>
            <ForgeButton
              variant="ember"
              disabled={
                busy ||
                !selectedProjectId ||
                !extensionName.trim() ||
                !extensionUrl.trim()
              }
              form="extension-registration-form"
              type="submit"
            >
              {busy ? t.status.savingExtension : t.settings.saveExtension}
            </ForgeButton>
          </>}
        >
          <ForgeForm
            id="extension-registration-form"
            className="forge-dialog-form extension-registration-panel"
            onSubmit={handleSaveExtension}
          >
            <div className="forge-form-primary">
              <label className="forge-form-primary-field settings-field">
                <span>{t.settings.extensionNameLabel}</span>
                <ForgeInput
                  autoFocus
                  disabled={busy}
                  maxLength={120}
                  onChange={(event) => setExtensionName(event.target.value)}
                  required
                  type="text"
                  value={extensionName}
                />
              </label>
              <label className="forge-form-primary-field settings-field">
                <span>{t.settings.extensionUrlLabel}</span>
                <ForgeInput
                  disabled={busy}
                  maxLength={2048}
                  onChange={(event) => setExtensionUrl(event.target.value)}
                  placeholder={t.settings.extensionUrlPlaceholder}
                  required
                  type="url"
                  value={extensionUrl}
                />
                <span className="forge-form-primary-help">{t.settings.extensionUrlHelp}</span>
              </label>
            </div>
            <div className="forge-form-secondary">
              <div className="forge-form-section-head">
                <span className="forge-form-section-title">{t.settings.extensionDescriptionLabel}</span>
                <span className="forge-form-section-tag">
                  {t.locale === "zh" ? "可选" : "Optional"}
                </span>
              </div>
              <label className="settings-field">
                <ForgeTextarea
                  aria-label={t.settings.extensionDescriptionLabel}
                  disabled={busy}
                  maxLength={2000}
                  onChange={(event) =>
                    setExtensionDescription(event.target.value)
                  }
                  rows={3}
                  value={extensionDescription}
                />
              </label>
            </div>
            {settingsStatus.kind === "error" ? (
              <StatusMascotMessage
                className="skill-upload-status"
                status={settingsStatus}
                t={t}
              />
            ) : null}
          </ForgeForm>
        </ForgeDialog>
      )}
      {!extensionDialog && !isIdleStatus(settingsStatus) && (
        <StatusMascotMessage className="live-note" status={settingsStatus} t={t} />
      )}
    </>
  );
}
