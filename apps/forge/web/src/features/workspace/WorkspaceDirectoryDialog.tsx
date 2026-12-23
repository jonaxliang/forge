import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { createWorkspaceDirectory } from "@forge/sdk";
import { ForgeAlert, ForgeButton, ForgeDialog, ForgeForm, ForgeInput } from "@forge/ui";
import { WorkspaceDirectoryPicker } from "./WorkspaceDirectoryPicker";
import { userError } from "../../shared/user-error";
import { getMessages } from "../../i18n";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";
import { clearRecentDirectories, recentDirectories } from "./recentDirectories";

export function WorkspaceDirectoryDialog({ locale, value, onSelect, onClose, save = false, creating = false, defaultSelected = false }: {
  locale: "zh" | "en";
  value: string;
  onSelect: (path: string, name?: string, createWorkspace?: boolean) => void | Promise<void>;
  defaultSelected?: boolean;
  onClose: () => void;
  save?: boolean;
  creating?: boolean;
}) {
  const zh = locale === "zh";
  const form = useId();
  const [path, setPath] = useState(value);
  const [useDefault, setUseDefault] = useState(defaultSelected || (!value && (creating || save)));
  const [selectedName, setSelectedName] = useState<string>();
  const copy = getMessages(locale).workspace;
  const [recent, setRecent] = useState(recentDirectories);
  const [validated, setValidated] = useState<{ query: string; path: string | null }>();
  const query = path.trim();
  const resolved = validated?.query === query ? validated.path : undefined;
  const [busy, setBusy] = useState(false);
  const disabled = busy || (!useDefault && (query ? !resolved : !save || !value));
  const [error, setError] = useState("");
  const [parent, setParent] = useState("");
  const [folderName, setFolderName] = useState("");
  const [folderRevision, setFolderRevision] = useState(0);
  const name = folderName.trim();
  const invalidName = name === "." || name === ".." || /[\\/]/.test(name);

  async function createFolder() {
    if (busy || !name || invalidName) return;
    setBusy(true);
    setError("");
    try {
      const created = await createWorkspaceDirectory(parent, name);
      setFolderRevision(revision => revision + 1);
      setValidated(undefined);
      setPath(created);
      setSelectedName(name);
      setUseDefault(false);
      setParent("");
    } catch (cause) {
      setError(cause instanceof Error && cause.message === "Directory already exists"
        ? copy.folderExists : userError(cause, locale, copy.folderFailed));
    } finally {
      setBusy(false);
    }
  }

  function edit(next: string, name?: string) {
    if (busy) return;
    setUseDefault(!next.trim() && (creating || (save && !value)));
    setSelectedName(name);
    if (next.trim() !== query) setValidated(undefined);
    setError("");
    setPath(next);
  }

  async function choose(next: string, name?: string) {
    if (busy) return;
    setBusy(true);
    try {
      await onSelect(next.trim(), name, useDefault);
    } catch (cause) {
      setError(userError(cause, locale));
      setBusy(false);
    }
  }

  function cancel() {
    if (busy) return;
    if (parent) {
      setError("");
      setParent("");
    } else onClose();
  }

  return createPortal(
    <div onKeyDown={event => {
      if (event.key === "Escape") {
        event.stopPropagation();
        if (!event.nativeEvent.isComposing) cancel();
      }
    }}>
      <ForgeDialog open title={parent ? copy.newFolder : zh ? "选择工作目录" : "Choose workspace directory"} onClose={cancel}
        closeLabel={zh ? "关闭目录选择" : "Close directory picker"}
        footer={<>
          <ForgeButton disabled={busy} onClick={cancel}>{zh ? "取消" : "Cancel"}</ForgeButton>
          {parent ? <ForgeButton variant="ember" type="submit" form={form + "-new"}
            disabled={busy || !name || invalidName}>
            {busy ? (zh ? "创建中…" : "Creating…") : copy.createAndOpen}
          </ForgeButton> : <ForgeButton variant="ember" type="submit" form={form} disabled={disabled}>
            {busy ? (zh ? "保存中…" : "Saving…") : save && !query
              ? (useDefault ? copy.createDirectory : copy.unlinkDirectory)
              : save ? (zh ? "保存" : "Save") : (zh ? "选用" : "Select")}
          </ForgeButton>}
        </>}>
        {parent && <ForgeForm id={form + "-new"} onSubmit={event => {
          event.preventDefault();
          event.stopPropagation();
          void createFolder();
        }}>
          <label>{copy.folderName}
            <ForgeInput autoFocus disabled={busy} value={folderName} maxLength={255}
              aria-invalid={invalidName} onChange={event => {
                setFolderName(event.target.value);
                setError("");
              }} />
          </label>
          <div className="workspace-path-hint">
            {invalidName ? copy.invalidFolder : <>{copy.folderLocation} <code>{parent}</code></>}
          </div>
        </ForgeForm>}
        <div className="workspace-directory-content" hidden={!!parent}>
          <ForgeForm id={form} onSubmit={event => {
            event.preventDefault();
            event.stopPropagation();
            if (!disabled) void choose(resolved ?? "", selectedName);
          }}>
            <div className="workspace-directory-heading">
              <label htmlFor={form + "-path"}>{zh ? "项目工作目录" : "Project workspace directory"}</label>
              <ForgeButton type="button" size="xs" active={useDefault} aria-pressed={useDefault}
                disabled={busy} onClick={() => {
                  edit("");
                  setUseDefault(true);
                }}>
                <WorkspaceIcon name="folder" />{copy.useDefaultDirectory}
              </ForgeButton>
            </div>
            <ForgeInput id={form + "-path"} className="workspace-directory-input" value={path} disabled={busy}
              aria-describedby={form + "-hint"} aria-invalid={resolved === null}
              placeholder={useDefault ? "~/.forge/workspaces/" : zh ? "输入路径或从下方选择" : "Enter a path or choose below"}
              onChange={event => edit(event.target.value)} />
            <div className="workspace-path-hint" id={form + "-hint"} role="status">
              {resolved === null ? copy.missingDirectory
                : useDefault ? copy.createDirectoryHint
                : !query && save ? copy.unlinkHint
                : copy.directoryHint}
            </div>
          </ForgeForm>
          {recent.length > 0 && <div className="workspace-recent">
            <div className="workspace-recent-heading">
              <WorkspaceIcon name="history" />{copy.recentDirectories}
              <ForgeButton variant="ghost" size="xs" type="button" onClick={() => {
                clearRecentDirectories();
                setRecent([]);
              }}>{copy.clearRecent}</ForgeButton>
            </div>
            {recent.map(item => <ForgeButton key={item} size="xs" type="button" disabled={busy}
              active={item === query} data-forge-hint={item} aria-label={item}
              onClick={() => edit(item, item.split(/[\\/]/).at(-1))}>
              <span>{item.split(/[\\/]/).slice(-2).join("/") || item}</span>
            </ForgeButton>)}
          </div>}
          <WorkspaceDirectoryPicker key={folderRevision} locale={locale} value={path} onSelect={edit}
            onNewFolder={(directory, suggestion) => {
              if (busy) return;
              setError("");
              setFolderName(suggestion);
              setParent(directory);
            }}
            onValidated={(query, path) => setValidated({ query, path })} />
        </div>
        {error && <ForgeAlert tone="danger">{error}</ForgeAlert>}
      </ForgeDialog>
    </div>, document.body
  );
}
