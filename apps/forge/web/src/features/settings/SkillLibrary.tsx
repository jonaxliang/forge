import { ForgeButton, ForgeFileInput, ForgeForm, ForgeInput } from "@forge/ui";
import { deleteSkill, uploadSkill, updateSkillFromSource, type Skill } from "@forge/sdk";
import { AnimatePresence } from "motion/react";
import { useState, type Dispatch, type SetStateAction, type FormEvent, type ChangeEvent } from "react";
import type { Messages } from "../../i18n/messages";
import { MotionModalBackdrop, MotionModalDivPanel } from "../../shared/components/Motion";
import { type StatusMessage, errorStatus, isIdleStatus, StatusMascotMessage } from "../../shared/components/Feedback";

type SkillUploadArchive = {
  contentBase64: string;
  name: string;
  size: number;
};
export type SkillUploadMode = "url" | "zip";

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
  skills: Skill[];
  setSkills: Dispatch<SetStateAction<Skill[]>>;
  settingsStatus: StatusMessage;
  setSettingsStatus: (status: StatusMessage) => void;
  initialSelectedSkillId: string;
  initialSkillContentDialogOpen: boolean;
  initialSkillUploadDialogOpen: boolean;
  initialSkillUploadMode: SkillUploadMode;
};

export function SkillLibrary({
  t, selectedProjectId, skills, setSkills, settingsStatus, setSettingsStatus,
  initialSelectedSkillId, initialSkillContentDialogOpen, initialSkillUploadDialogOpen, initialSkillUploadMode
}: Props) {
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

  const selectedSkill =
    skills.find((skill) => skill.id === selectedSkillId) ?? null;
  const selectedSkillPreviewFile = selectedSkill
    ? selectedSkill.files.find((file) => file.path === selectedSkillFilePath) ??
      null
    : null;

  function handleOpenSkillUploadDialog(mode: SkillUploadMode) {
    setSkillUploadMode(mode);
    setSkillUploadArchive(null);
    setSkillSourceUrl("");
    setIsSkillUploadDialogOpen(true);
  }

  async function handleSaveSkill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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

      setSkills((currentSkills) => [...currentSkills, skill]);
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

    if (!file) {
      setSkillUploadArchive(null);
      return;
    }

    setSkillUploadArchive({
      contentBase64: await readFileAsBase64(file),
      name: file.name,
      size: file.size
    });
    setSkillSourceUrl("");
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
        <div className="skill-library-toolbar">
          <div>
            <strong>{t.settings.skillLibraryTitle}</strong>
            <span>{t.settings.skillLibraryDescription}</span>
          </div>
          <div className="skill-library-actions">
            <ForgeButton onClick={() => handleOpenSkillUploadDialog("url")}>
              {t.settings.importSkillFromLink}
            </ForgeButton>
            <ForgeButton variant="ember" onClick={() => handleOpenSkillUploadDialog("zip")}>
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
                      {skill.sourceUrl ? (
                        <span>{t.settings.linkedSkillSource}</span>
                      ) : null}
                      {skill.description ? (
                        <p>{skill.description}</p>
                      ) : null}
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
                      {skill.sourceUrl ? (
                        <ForgeButton
                          variant="secondary"
                          onClick={() =>
                            handleUpdateSkillFromSource(skill.id)
                          }
                          type="button"
                        >
                          {t.settings.updateSkillFromSource}
                        </ForgeButton>
                      ) : null}
                      <ForgeButton
                        variant="danger"
                        onClick={() => handleDeleteSkill(skill.id)}
                        type="button"
                      >
                        {t.settings.deleteSkill}
                      </ForgeButton>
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
      </section>
      <AnimatePresence>
      {isSkillUploadDialogOpen ? (
        <MotionModalBackdrop
          aria-labelledby="skill-upload-heading"
          role="dialog"
        >
          <MotionModalDivPanel className="modal-panel skill-upload-modal">
            <div className="modal-heading-row">
              <div className="section-heading">
                <p className="studio-label">
                  {t.settings.skillPlaneLabel}
                </p>
                <h3 id="skill-upload-heading">
                  {t.settings.skillUploadTitle}
                </h3>
                <p>{t.settings.skillUploadDescription}</p>
              </div>
              <ForgeButton
                variant="secondary"
                onClick={() => setIsSkillUploadDialogOpen(false)}
                type="button"
              >
                {t.workbench.close}
              </ForgeButton>
            </div>
            <ForgeForm
              className="settings-subsection settings-capability-panel skill-upload-panel"
              onSubmit={handleSaveSkill}
            >
              {skillUploadMode === "zip" ? (
                <>
                  <span className="skill-upload-label">
                    {t.settings.skillFileLabel}
                  </span>
                  <label className="skill-upload-dropzone">
                    <ForgeFileInput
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
                  {skillUploadArchive ? (
                    <ul
                      aria-label={t.settings.skillUploadSelectedTitle}
                      className="skill-upload-file-list"
                    >
                      <li>{skillUploadArchive.name}</li>
                    </ul>
                  ) : null}
                  <p className="form-helper">
                    {skillUploadArchive
                      ? t.settings.skillUploadFileCount(1)
                      : t.settings.skillUploadValidationHelp}
                  </p>
                </>
              ) : (
                <>
                  <label className="settings-field skill-source-url-field">
                    <span>{t.settings.skillSourceUrlLabel}</span>
                    <ForgeInput
                      onChange={(event) =>
                        setSkillSourceUrl(event.target.value)
                      }
                      placeholder={t.settings.skillSourceUrlPlaceholder}
                      type="url"
                      value={skillSourceUrl}
                    />
                  </label>
                  <p className="form-helper">
                    {t.settings.skillSourceUrlHelp}
                  </p>
                </>
              )}
              {settingsStatus.kind === "error" ? (
                <StatusMascotMessage
                  className="skill-upload-status"
                  status={settingsStatus}
                  t={t}
                />
              ) : null}
              <div className="settings-actions settings-actions-end">
                <ForgeButton variant="ember"
                  disabled={
                    skillUploadMode === "zip"
                      ? !skillUploadArchive
                      : !skillSourceUrl.trim()
                  }
                  type="submit"
                >
                  {skillUploadMode === "zip"
                    ? t.settings.confirmSkillUpload
                    : t.settings.importSkillFromLink}
                </ForgeButton>
              </div>
            </ForgeForm>
          </MotionModalDivPanel>
        </MotionModalBackdrop>
      ) : null}
      {selectedSkill && isSkillContentDialogOpen ? (
        <MotionModalBackdrop
          aria-labelledby="skill-file-tree-heading"
          role="dialog"
        >
          <MotionModalDivPanel className="modal-panel skill-file-tree-modal">
            <div className="modal-heading-row">
              <div className="section-heading">
                <p className="studio-label">
                  {t.settings.skillFileTreeTitle}
                </p>
                <h3 id="skill-file-tree-heading">
                  {selectedSkill.name}
                </h3>
                <p>{selectedSkill.ref}</p>
              </div>
              <ForgeButton
                variant="secondary"
                onClick={() => {
                  setIsSkillContentDialogOpen(false);
                  setSelectedSkillFilePath("");
                }}
                type="button"
              >
                {t.workbench.close}
              </ForgeButton>
            </div>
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
          </MotionModalDivPanel>
        </MotionModalBackdrop>
      ) : null}
      </AnimatePresence>
      {!isIdleStatus(settingsStatus) && (
        <StatusMascotMessage className="live-note" status={settingsStatus} t={t} />
      )}
    </div>
  );
}
