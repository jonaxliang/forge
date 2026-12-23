import { useState } from "react";
import { listDeletedDirectTasks, listDeletedRequirements, restoreDirectTask, restoreRequirement, type Task } from "@forge/sdk";
import { ForgeButton } from "@forge/ui";
import { getMessages, type Locale } from "../../i18n";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";

export function TaskTrash({ projectId, locale, onRestore }: {
  projectId: string;
  locale: Locale;
  onRestore: (task: Task) => void;
}) {
  return <TrashList locale={locale} load={() => listDeletedDirectTasks(projectId)}
    recover={async id => {
      onRestore(await restoreDirectTask(projectId, id));
      return true;
    }} />;
}

export function RequirementTrash({ projectId, locale, onRestore }: {
  projectId: string;
  locale: Locale;
  onRestore: () => Promise<void>;
}) {
  return <TrashList locale={locale} requirements load={() => listDeletedRequirements(projectId)}
    recover={async id => {
      if (!await restoreRequirement(projectId, id)) return false;
      await onRestore();
      return true;
    }} />;
}

type TrashItem = { id: string; title: string; deletedAt?: string | null };

function TrashList({ locale, requirements, load, recover }: {
  locale: Locale;
  requirements?: boolean;
  load: () => Promise<TrashItem[]>;
  recover: (id: string) => Promise<boolean>;
}) {
  const { taskViews, workspace } = getMessages(locale);
  const copy = requirements ? {
    ...taskViews, trash: workspace.requirementTrash, trashHelp: workspace.requirementTrashHelp,
    showTrash: workspace.showDeletedRequirements, hideTrash: workspace.hideDeletedRequirements,
    emptyTrash: workspace.emptyRequirementsTrash, restored: workspace.requirementRestored,
    trashError: workspace.requirementTrashError
  } : taskViews;
  const [items, setItems] = useState<TrashItem[]>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<"restored" | "trashError" | "restoreError" | "conflict">();

  async function toggle() {
    setMessage(undefined);
    if (items) return setItems(undefined);
    setBusy(true);
    try {
      setItems(await load());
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
      if (!await recover(id)) return setMessage("conflict");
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
      <ForgeButton aria-label={items ? copy.hideTrash : copy.showTrash} aria-expanded={Boolean(items)} disabled={busy} onClick={toggle}>
        {busy && !items && !requirements ? copy.loadingTrash : items ? copy.hideTrash : copy.showTrash}
      </ForgeButton>
      {message && <span role="status">{message === "conflict" ? workspace.requirementConflict : copy[message]}</span>}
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
