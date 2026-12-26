import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import { taskImageBytes, taskImageLimit, taskImageRef, taskImageTypes, uploadTaskImage } from "@forge/sdk";
import { ForgeAlert, ForgeButton, IconButton, ForgeInput } from "@forge/ui";
import { getMessages } from "../../i18n";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";

export function useTaskImages(scope: string) {
  const [drafts, setDrafts] = useState<Record<string, { files: File[]; invalid: boolean }>>({});
  const { files, invalid } = drafts[scope] ?? { files: [], invalid: false };
  function update(next: File[], error = false) {
    setDrafts(current => ({ ...current, [scope]: { files: next, invalid: error } }));
  }
  function add(next: File[]) {
    if (files.length + next.length > taskImageLimit ||
      next.some(file => !taskImageTypes.includes(file.type) || file.size > taskImageBytes || !file.size)) {
      update(files, true);
    } else update([...files, ...next]);
  }
  function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const transfer = event.clipboardData;
    const incoming = Array.from(transfer.files ?? []);
    if (!incoming.length) {
      for (const item of Array.from(transfer.items ?? [])) {
        const file = item.kind === "file" && item.getAsFile();
        if (file) incoming.push(file);
      }
    }
    const images = incoming.filter(file => file.type.startsWith("image/"));
    if (!images.length) return;
    event.preventDefault();
    add(images);
  }
  async function attach(projectId: string, text: string, filesToUpload: File[] = files) {
    const ids = await Promise.all(filesToUpload.map(file => uploadTaskImage(projectId, file)));
    return [text, ...ids.map(taskImageRef)].filter(Boolean).join("\n");
  }
  return { files, invalid, update, add, paste, attach };
}

function Thumbnail({ file }: { file: File }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return <img src={url} alt={file.name} />;
}

export function TaskImageTrigger({ draft, disabled, isZh, compact = false }: {
  draft: ReturnType<typeof useTaskImages>; disabled: boolean; isZh: boolean; compact?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const copy = getMessages(isZh ? "zh" : "en").workspace;
  return (
    <>
      <ForgeInput hidden multiple type="file" ref={input} accept={taskImageTypes.join(",")}
        onChange={event => {
          draft.add(Array.from(event.target.files ?? []));
          event.target.value = "";
        }} />
      <ForgeButton
        type="button"
        variant="custom"
        className={`composer-image-trigger${compact ? " is-compact" : ""}`}
        disabled={disabled}
        aria-label={copy.addImage}
        data-forge-hint={`${copy.addImage} · ${copy.imageHint}`}
        onClick={() => input.current?.click()}
      >
        <WorkspaceIcon name="image" />
        {!compact && draft.files.length > 0 ? <span className="composer-image-count">{draft.files.length}</span> : null}
      </ForgeButton>
    </>
  );
}

export function TaskImages({ draft, disabled, isZh, showTrigger = true }: {
  draft: ReturnType<typeof useTaskImages>; disabled: boolean; isZh: boolean; showTrigger?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const copy = getMessages(isZh ? "zh" : "en").workspace;
  if (!showTrigger && draft.files.length === 0 && !draft.invalid) {
    return null;
  }
  return <div className="task-images">
    {showTrigger ? (
      <>
        <ForgeInput hidden multiple type="file" ref={input} accept={taskImageTypes.join(",")}
          onChange={event => {
            draft.add(Array.from(event.target.files ?? []));
            event.target.value = "";
          }} />
        <ForgeButton type="button" variant="secondary" size="sm" disabled={disabled}
          data-forge-hint={copy.imageHint} onClick={() => input.current?.click()}>
          <WorkspaceIcon name="plus" />{copy.addImage}
        </ForgeButton>
      </>
    ) : null}
    {draft.files.map((file, index) => <span className="task-thumbnail" key={index}>
      <Thumbnail file={file} />
      <IconButton type="button" disabled={disabled}
        aria-label={copy.removeImage + " " + (index + 1)}
        onClick={() => draft.update(draft.files.filter((_, i) => i !== index))}>×</IconButton>
    </span>)}
    {draft.invalid && <ForgeAlert tone="danger" onDismiss={() => draft.update(draft.files)}
      dismissLabel={isZh ? "关闭" : "Dismiss"}>{copy.imageHint}</ForgeAlert>}
  </div>;
}
