import { useState } from "react";
import { listDeletedDirectTasks, restoreDirectTask, type Task } from "@forge/sdk";
import { ForgeButton } from "@forge/ui";
import { getMessages, type Locale } from "../../i18n";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";

export function TaskTrash({ projectId, locale, onRestore }: {
  projectId: string;
  locale: Locale;
  onRestore: (task: Task) => void;
}) {
  const copy = getMessages(locale).taskViews;
  const [items, setItems] = useState<Awaited<ReturnType<typeof listDeletedDirectTasks>>>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<"restored" | "trashError" | "restoreError">();

  async function toggle() {
    setMessage(undefined);
    if (items) return setItems(undefined);
    setBusy(true);
    try {
      setItems(await listDeletedDirectTasks(projectId));
    } catch {
      setMessage("trashError");
    } finally {
      setBusy(false);
    }
  }

  async function restore(id: string) {
    setBusy(true);
    setMessage(undefined);
    try {
      onRestore(await restoreDirectTask(projectId, id));
      setItems(current => current?.filter(item => item.id !== id));
      setMessage("restored");
    } catch {
      setMessage("restoreError");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="preference-row task-trash">
      <div className="preference-copy">
        <WorkspaceIcon name="trash" />
        <strong>{copy.trash}</strong>
        <p>{copy.trashHelp}</p>
      </div>
      <ForgeButton aria-expanded={Boolean(items)} disabled={busy} onClick={toggle}>
        {busy && !items ? copy.loadingTrash : items ? copy.hideTrash : copy.showTrash}
      </ForgeButton>
      {message && <span role="status">{copy[message]}</span>}
      {items?.length === 0 && <span>{copy.emptyTrash}</span>}
      {items?.map(item => (
        <div className="trash-entry" key={item.id}>
          <strong>{item.title}</strong>
          {item.deletedAt && <time dateTime={item.deletedAt}>{new Date(item.deletedAt).toLocaleString(locale)}</time>}
          <ForgeButton size="sm" disabled={busy} onClick={() => restore(item.id)}
            aria-label={`${copy.restore} · ${item.title}`}>{copy.restore}</ForgeButton>
        </div>
      ))}
    </div>
  );
}
