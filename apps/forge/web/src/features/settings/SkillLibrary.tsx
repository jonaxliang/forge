import {
  ForgeButton,
  ForgeDialog,
  ForgeFileInput,
  ForgeForm,
  ForgeInput,
  SegmentedControl
} from "@forge/ui";
import {
  deleteSkill,
  updateSkillFromSource,
  uploadSkill,
  type ExtensionRegistration,
  type ExtensionRegistrationKind,
  type Skill
} from "@forge/sdk";
import {
  useRef,
  useState,
  type ChangeEvent,
  type Dispatch,
  type FormEvent,
  type SetStateAction
} from "react";
import type { Messages } from "../../i18n/messages";
import {
  StatusMascotMessage,
  errorStatus,
  isIdleStatus,
  type StatusMessage
} from "../../shared/components/Feedback";

import { ExtensionRegistry } from "./ExtensionRegistry";
import { formatManagementTimestamp } from "../../shared/time";

type SkillUploadArchive = {
  contentBase64: string;
  name: string;
  size: number;
};
export type SkillUploadMode = "url" | "zip";
export type ExtensionLibraryTab = "skill" | ExtensionRegistrationKind;

async function readFileAsBase64(file: File) {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.addEventListener("error", () => reject(reader.error));
    reader.addEventListener("load", () => resolve(String(reader.result ?? "")));
    reader.readAsDataURL(file);
  });

  return dataUrl.split(",")[1] ?? "";
}

type Props = {
  t: Messages;
  selectedProjectId: string;
  hasProjects?: boolean;
  onProjectAction?: (action: "project" | "projects") => void;
  skills: Skill[];
  setSkills: Dispatch<SetStateAction<Skill[]>>;
  settingsStatus: StatusMessage;
  setSettingsStatus: (status: StatusMessage) => void;
  initialSelectedSkillId: string;
  initialSkillContentDialogOpen: boolean;
  initialSkillUploadDialogOpen: boolean;
  initialSkillUploadMode: SkillUploadMode;
  initialExtensionTab?: ExtensionLibraryTab;
  initialExtensions?: ExtensionRegistration[];
};

export function SkillLibrary({
  t, selectedProjectId, hasProjects = false, onProjectAction, skills, setSkills, settingsStatus, setSettingsStatus,
  initialSelectedSkillId, initialSkillContentDialogOpen, initialSkillUploadDialogOpen, initialSkillUploadMode,
  initialExtensionTab = "skill", initialExtensions
}: Props) {
  const [activeTab, setActiveTab] = useState<ExtensionLibraryTab>(initialExtensionTab);
  const [skillUploadArchive, setSkillUploadArchive] =
    useState<SkillUploadArchive | null>(null);
  const [skillSourceUrl, setSkillSourceUrl] = useState("");
  const [skillUploadMode, setSkillUploadMode] =
    useState<SkillUploadMode>(initialSkillUploadMode);
  const [selectedSkillId, setSelectedSkillId] = useState(initialSelectedSkillId);
  const [selectedSkillFilePath, setSelectedSkillFilePath] = useState("");
  const [isSkillContentDialogOpen, setIsSkillContentDialogOpen] = useState(
    initialSkillContentDialogOpen
  );
  const [isSkillUploadDialogOpen, setIsSkillUploadDialogOpen] = useState(
    initialSkillUploadDialogOpen
  );
  const [copiedSkillId, setCopiedSkillId] = useState("");
  const [copyFailedSkillId, setCopyFailedSkillId] = useState("");

  const [pendingDelete, setPendingDelete] = useState<Skill | null>(null);
  const readId = useRef(0);
  const busy = settingsStatus.kind === "status" &&
    ["savingSkill", "deletingSkill", "updatingSkill"].includes(settingsStatus.key);
  const selectedSkill =
    skills.find((skill) => skill.id === selectedSkillId) ?? null;
  const selectedSkillPreviewFile = selectedSkill
    ? selectedSkill.files.find((file) => file.path === selectedSkillFilePath) ??
      null
    : null;

  function handleOpenSkillUploadDialog(mode: SkillUploadMode) {
    setSettingsStatus({ kind: "status", key: "settingsIdle" });
    setSkillUploadMode(mode);
    setSkillUploadArchive(null);
    setSkillSourceUrl("");
    setIsSkillUploadDialogOpen(true);
  }

  async function handleSaveSkill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setSettingsStatus({ kind: "status", key: "savingSkill" });

    try {
      const trimmedSourceUrl = skillSourceUrl.trim();
      const skill = await uploadSkill(
        skillUploadMode === "zip"
          ? {
              archive: {
                contentBase64: skillUploadArchive?.contentBase64 ?? "",
                name: skillUploadArchive?.name ?? ""
              },
              projectId: selectedProjectId || null
            }
          : {
              projectId: selectedProjectId || null,
              sourceUrl: trimmedSourceUrl
            }
      );

      setSkills((currentSkills) => [...currentSkills.filter(item => item.id !== skill.id), skill]);
      setSkillUploadArchive(null);
      setSkillSourceUrl("");
      setIsSkillUploadDialogOpen(false);
      setSelectedSkillId(skill.id);
      setSelectedSkillFilePath("");
      setIsSkillContentDialogOpen(false);
      setSettingsStatus({ kind: "status", key: "skillSaved" });
    } catch (error) {
      setSettingsStatus(errorStatus(error, "skillUpdateFailed"));
    }
  }

  async function handleSkillFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];

    const id = ++readId.current;
    setSkillUploadArchive(null);
    setSettingsStatus({ kind: "status", key: "settingsIdle" });
    if (!file) return;
    try {
      const contentBase64 = await readFileAsBase64(file);
      if (id === readId.current) {
        setSkillUploadArchive({ contentBase64, name: file.name, size: file.size });
      }
    } catch {
      if (id === readId.current) {
        setSettingsStatus({ kind: "error", message: t.settings.skillReadFailed });
      }
    }
  }

  async function handleDeleteSkill(skillId: string) {
    setSettingsStatus({ kind: "status", key: "deletingSkill" });

    try {
      await deleteSkill(skillId);
      setSkills((currentSkills) =>
        currentSkills.filter((skill) => skill.id !== skillId)
      );
      setSelectedSkillId((currentSkillId) =>
        currentSkillId === skillId ? "" : currentSkillId
      );
      setSelectedSkillFilePath((currentPath) =>
        selectedSkillId === skillId ? "" : currentPath
      );
      if (selectedSkillId === skillId) {
        setIsSkillContentDialogOpen(false);
      }
      setSettingsStatus({ kind: "status", key: "skillDeleted" });
    } catch (error) {
      setSettingsStatus(errorStatus(error, "skillDeletionFailed"));
    }
  }

  async function handleUpdateSkillFromSource(skillId: string) {
    setSettingsStatus({ kind: "status", key: "updatingSkill" });

    try {
      const skill = await updateSkillFromSource(skillId);

      setSkills((currentSkills) =>
        currentSkills.map((currentSkill) =>
          currentSkill.id === skill.id ? skill : currentSkill
        )
      );
      setSettingsStatus({ kind: "status", key: "skillUpdated" });
    } catch (error) {
      setSettingsStatus(errorStatus(error, "skillUpdateFailed"));
    }
  }

  async function handleCopySourceUrl(skill: Skill) {
    if (!skill.sourceUrl) return;
    try {
      await navigator.clipboard.writeText(skill.sourceUrl);
      setCopiedSkillId(skill.id);
      setCopyFailedSkillId("");
      window.setTimeout(() => {
        setCopiedSkillId((current) => (current === skill.id ? "" : current));
      }, 2000);
    } catch {
      setCopiedSkillId("");
      setCopyFailedSkillId(skill.id);
    }
  }

  return (
    <div className="settings-form">
      <section
        className="settings-section"
        id="settings-skills"
        aria-labelledby="settings-skills-heading"
      >
        <div className="section-heading">
          <h3 id="settings-skills-heading">
            {t.settings.skillSectionTitle}
          </h3>
          <p>{t.settings.skillSectionDescription}</p>
        </div>
        <SegmentedControl<ExtensionLibraryTab>
          aria-label={t.settings.extensionTabsLabel}
          className="extension-library-tabs"
          fullWidth
          onChange={(tab) => {
            setSettingsStatus({ kind: "status", key: "settingsIdle" });
            setActiveTab(tab);
          }}
          options={[
            { value: "skill", label: t.settings.extensionTabSkill },
            { value: "mcp", label: t.settings.extensionTabMcp },
            { value: "plugin", label: t.settings.extensionTabPlugin }
          ]}
          tone="ember"
          value={activeTab}
        />
        {activeTab === "skill" ? (
          <>
            <div className="skill-library-toolbar">
              <div>
                <strong>{t.settings.skillLibraryTitle}</strong>
                <span>{t.settings.skillLibraryDescription}</span>
              </div>
              <div className="skill-library-actions">
                <ForgeButton disabled={busy} onClick={() => handleOpenSkillUploadDialog("url")}>
                  {t.settings.importSkillFromLink}
                </ForgeButton>
                <ForgeButton variant="ember" disabled={busy} onClick={() => handleOpenSkillUploadDialog("zip")}>
                  {t.settings.uploadSkillZip}
                </ForgeButton>
              </div>
            </div>
            <div className="skill-library-layout">
              <section
                className="settings-subsection skill-library-panel"
                aria-label={t.settings.skillLibraryLabel}
              >
                {skills.length > 0 ? (
                  <div className="skill-list">
                    {skills.map((skill) => (
                      <article
                        className="skill-record skill-record-row"
                        key={skill.id}
                      >
                        <div className="skill-record-main">
                          <strong>{skill.name}</strong>
                          <span>{skill.ref}</span>
                          {skill.description ? (
                            <p>{skill.description}</p>
                          ) : null}
                          <dl className="skill-metadata">
                            <div className="skill-metadata-item skill-metadata-source">
                              <dt>{t.settings.skillSourceLabel}</dt>
                              <dd>
                                {skill.origin === "workspace" ? (
                                  <span className="skill-source-summary">
                                    <span>{t.settings.skillSourceWorkspace}</span>
                                    {skill.sourcePath ? (
                                      <code>{skill.sourcePath}</code>
                                    ) : null}
                                  </span>
                                ) : skill.sourceConfigured ? (
                                  <span className="skill-source-summary">
                                    <span>{t.settings.linkedSkillSource}</span>
                                    {skill.sourceUrl ? (
                                      <>
                                        <code>{skill.sourceUrl}</code>
                                        <ForgeButton
                                          size="sm"
                                          variant="secondary"
                                          onClick={() => void handleCopySourceUrl(skill)}
                                          type="button"
                                        >
                                          {copiedSkillId === skill.id
                                            ? t.settings.copiedSourceUrl
                                            : copyFailedSkillId === skill.id
                                              ? t.settings.copySourceUrlFailed
                                              : t.settings.copySourceUrl}
                                        </ForgeButton>
                                      </>
                                    ) : (
                                      <span>{t.settings.skillSourceUnavailable}</span>
                                    )}
                                  </span>
                                ) : (
                                  <span>{t.settings.skillSourceZip}</span>
                                )}
                              </dd>
                            </div>
                            <div className="skill-metadata-item">
                              <dt>{t.settings.skillScopeFieldLabel}</dt>
                              <dd>
                                {skill.origin === "workspace"
                                  ? t.settings.skillScopeWorkspace
                                  : skill.projectId
                                    ? t.settings.skillScopeProject
                                    : t.settings.skillScopeGlobal}
                              </dd>
                            </div>
                            <div className="skill-metadata-item">
                              <dt>{t.settings.skillFilesLabel}</dt>
                              <dd>{t.settings.skillFileCount(skill.files.length)}</dd>
                            </div>
                            <div className="skill-metadata-item">
                              <dt>{t.settings.skillUpdatedAtLabel}</dt>
                              <dd>{formatManagementTimestamp(skill.updatedAt)}</dd>
                            </div>
                          </dl>
                        </div>
                        <div className="skill-record-actions">
                          <ForgeButton
                            variant="secondary"
                            onClick={() => {
                              setSelectedSkillId(skill.id);
                              setSelectedSkillFilePath("");
                              setIsSkillContentDialogOpen(true);
                            }}
                            type="button"
                          >
                            {t.settings.viewSkill}
                          </ForgeButton>
                          {skill.origin !== "workspace" && skill.sourceConfigured ? (
                            <ForgeButton
                              variant="secondary"
                              disabled={busy}
                              onClick={() =>
                                handleUpdateSkillFromSource(skill.id)
                              }
                              type="button"
                            >
                              {t.settings.updateSkillFromSource}
                            </ForgeButton>
                          ) : null}
                          {skill.origin !== "workspace" ? (
                            <ForgeButton
                              variant="danger"
                              disabled={busy}
                              onClick={() => setPendingDelete(skill)}
                              type="button"
                            >
                              {t.settings.deleteSkill}
                            </ForgeButton>
                          ) : null}
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="form-helper">
                    {t.settings.noSkills}
                  </p>
                )}
              </section>
            </div>
          </>
        ) : (
          <ExtensionRegistry key={activeTab} kind={activeTab} t={t}
            selectedProjectId={selectedProjectId} hasProjects={hasProjects}
            onProjectAction={onProjectAction} initialExtensions={initialExtensions} />
        )}
      </section>
      {pendingDelete && (
        <ForgeDialog open size="sm" title={t.settings.deleteSkill}
          closeLabel={t.workbench.close} onClose={() => setPendingDelete(null)}
          footer={<>
            <ForgeButton onClick={() => setPendingDelete(null)}>{t.workspace.cancelRequirementAction}</ForgeButton>
            <ForgeButton variant="danger" disabled={busy} onClick={() => {
              setPendingDelete(null);
              void handleDeleteSkill(pendingDelete.id);
            }}>{t.settings.deleteSkill}</ForgeButton>
          </>}
        >
          {t.settings.deleteSkillConfirm(pendingDelete.name)}
        </ForgeDialog>
      )}
      {isSkillUploadDialogOpen && (
        <ForgeDialog open size="md" className="skill-upload-modal"
          eyebrow={t.settings.skillPlaneLabel}
          title={skillUploadMode === "zip" ? t.settings.skillUploadTitle : t.settings.importSkillFromLink}
          description={t.settings.skillUploadDescription}
          closeLabel={t.workbench.close}
          onClose={() => {
            ++readId.current;
            setIsSkillUploadDialogOpen(false);
            if (!busy) setSettingsStatus({ kind: "status", key: "settingsIdle" });
          }}
          footer={<>
            <ForgeButton
              variant="secondary"
              disabled={busy}
              onClick={() => {
                ++readId.current;
                setIsSkillUploadDialogOpen(false);
                if (!busy) setSettingsStatus({ kind: "status", key: "settingsIdle" });
              }}
              type="button"
            >
              {t.workspace.cancelRequirementAction}
            </ForgeButton>
            <ForgeButton variant="ember"
              disabled={busy || (
                skillUploadMode === "zip"
                  ? !skillUploadArchive
                  : !skillSourceUrl.trim()
              )}
              form="skill-upload-dialog-form"
              type="submit"
            >
              {busy ? t.status.savingSkill : skillUploadMode === "zip"
                ? t.settings.confirmSkillUpload
                : t.settings.importSkillFromLink}
            </ForgeButton>
          </>}
        >
          <ForgeForm
            id="skill-upload-dialog-form"
            className="forge-dialog-form"
            onSubmit={handleSaveSkill}
          >
            {skillUploadMode === "zip" ? (
              <div className="forge-form-primary">
                <span className="skill-upload-label">
                  {t.settings.skillFileLabel}
                </span>
                <label className="skill-upload-dropzone">
                  <ForgeFileInput
                    disabled={busy}
                    accept=".zip,application/zip,application/x-zip-compressed"
                    className="skill-file-input"
                    onChange={handleSkillFileUpload}
                  />
                  <span className="skill-upload-dropzone-copy">
                    <strong>
                      {skillUploadArchive
                        ? t.settings.skillUploadSelectedTitle
                        : t.settings.skillUploadNoFileTitle}
                    </strong>
                    <span>
                      {skillUploadArchive
                        ? skillUploadArchive.name
                        : t.settings.skillUploadNoFileDescription}
                    </span>
                  </span>
                  <span className="skill-upload-button">
                    {t.settings.skillUploadChooseFiles}
                  </span>
                </label>
                <p className="forge-form-primary-help">
                  {skillUploadArchive
                    ? t.settings.skillUploadFileCount(1)
                    : t.settings.skillUploadValidationHelp}
                </p>
              </div>
            ) : (
              <div className="forge-form-primary">
                <label className="forge-form-primary-field skill-source-url-field">
                  <span>{t.settings.skillSourceUrlLabel}</span>
                  <ForgeInput
                    autoFocus
                    disabled={busy}
                    onChange={(event) =>
                      setSkillSourceUrl(event.target.value)
                    }
                    placeholder={t.settings.skillSourceUrlPlaceholder}
                    type="url"
                    value={skillSourceUrl}
                  />
                  <span className="forge-form-primary-help">
                    {t.settings.skillSourceUrlHelp}
                  </span>
                </label>
              </div>
            )}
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
      {selectedSkill && isSkillContentDialogOpen && (
        <ForgeDialog open size="lg" className="skill-file-tree-modal"
          title={selectedSkill.name} description={selectedSkill.ref}
          closeLabel={t.workbench.close}
          onClose={() => setIsSkillContentDialogOpen(false)}
        >
            <div className="skill-file-tree-modal-layout">
              <div className="skill-file-tree skill-file-tree-only">
                <strong>{t.settings.skillFileTreeTitle}</strong>
                <div className="skill-file-directory">
                  {selectedSkill.files.map((file) => (
                    <ForgeButton variant="custom"
                      aria-pressed={
                        file.path === selectedSkillPreviewFile?.path
                      }
                      className="skill-file-node"
                      key={file.path}
                      onClick={() =>
                        setSelectedSkillFilePath(file.path)
                      }
                      data-forge-hint={file.path}
                      type="button"
                    >
                      {file.path}
                    </ForgeButton>
                  ))}
                </div>
              </div>
              {selectedSkillPreviewFile ? (
                <div className="skill-content-preview skill-content-preview-modal">
                  <strong>{selectedSkillPreviewFile.path}</strong>
                  <pre>{selectedSkillPreviewFile.content}</pre>
                </div>
              ) : (
                <div className="skill-preview-empty">
                  {t.settings.skillPreviewTitle}
                </div>
              )}
            </div>
        </ForgeDialog>
      )}
      {!isSkillUploadDialogOpen && !isIdleStatus(settingsStatus) && (
        <StatusMascotMessage className="live-note" status={settingsStatus} t={t} />
      )}
    </div>
  );
}
