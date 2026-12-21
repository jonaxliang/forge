import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { ForgeAlert, ForgeButton, ForgeDialog, ForgeForm, ForgeInput } from "@forge/ui";
import { WorkspaceDirectoryPicker } from "./WorkspaceDirectoryPicker";
import { userError } from "../../shared/user-error";

export function WorkspaceDirectoryDialog({ locale, value, onSelect, onClose, save = false }: {
  locale: "zh" | "en";
  value: string;
  onSelect: (path: string, name?: string) => void | Promise<void>;
  onClose: () => void;
  save?: boolean;
}) {
  const zh = locale === "zh";
  const form = useId();
  const [path, setPath] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function choose(next: string, name?: string) {
    if (busy) return;
    setBusy(true);
    try {
      await onSelect(next.trim(), name);
    } catch (cause) {
      setError(userError(cause, locale));
      setBusy(false);
    }
  }

  function cancel() {
    if (!busy) onClose();
  }

  return createPortal(
    <div onKeyDown={event => {
      if (event.key === "Escape") {
        event.stopPropagation();
        if (!event.nativeEvent.isComposing) cancel();
      }
    }}>
      <ForgeDialog open title={zh ? "选择工作目录" : "Choose workspace directory"} onClose={cancel}
        closeLabel={zh ? "关闭目录选择" : "Close directory picker"}
        footer={<>
          <ForgeButton disabled={busy} onClick={cancel}>{zh ? "取消" : "Cancel"}</ForgeButton>
          <ForgeButton variant="ember" type="submit" form={form} disabled={busy || (!save && !path.trim())}>
            {busy ? (zh ? "保存中…" : "Saving…") : save ? (zh ? "保存" : "Save") : (zh ? "选用" : "Select")}
          </ForgeButton>
        </>}>
        <ForgeForm id={form} onSubmit={event => {
          event.preventDefault();
          event.stopPropagation();
          void choose(path);
        }}>
          <label>{zh ? "项目本地工作目录" : "Project workspace directory"}
            <ForgeInput value={path} disabled={busy} placeholder="/path/to/repo"
              onChange={event => setPath(event.target.value)} />
          </label>
        </ForgeForm>
        <WorkspaceDirectoryPicker locale={locale} value={path} onNavigate={setPath} onSelect={choose} />
        {error && <ForgeAlert tone="danger">{error}</ForgeAlert>}
      </ForgeDialog>
    </div>, document.body
  );
}
