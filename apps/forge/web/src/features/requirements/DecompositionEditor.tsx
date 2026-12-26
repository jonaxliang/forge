import { ExecutorSelect } from "../../shared/components/ExecutorSelect";
import { ForgeButton, ForgeForm, ForgeInput, ForgeSelect, ForgeTextarea } from "@forge/ui";
import type { getMessages } from "../../i18n";
import { readExecutorOptionValue, type ExecutorOption } from "../settings";
import type { EditableDecompositionItem } from "./planning";

export function DecompositionEditor({
  t, busy, defaultLocalCliPreset, executorOptions, summary, items,
  onChangeSummary, onChangeItems, onSave
}: {
  t: ReturnType<typeof getMessages>;
  busy: boolean;
  defaultLocalCliPreset: string;
  executorOptions: ExecutorOption[];
  summary: string;
  items: EditableDecompositionItem[];
  onChangeSummary: (value: string) => void;
  onChangeItems: (items: EditableDecompositionItem[]) => void;
  onSave: () => void;
}) {
  function updateItem(index: number, change: Partial<EditableDecompositionItem>) {
    onChangeItems(items.map((item, i) => i === index ? { ...item, ...change } : item));
  }

  return (
    <ForgeForm
      className="decomposition-editor"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <div className="decomposition-editor-header">
        <div>
          <strong>{t.workspace.decompositionResultTitle}</strong>
          <span>{t.workspace.decompositionResultHelp}</span>
        </div>
        <ForgeButton variant="secondary" disabled={busy} type="submit">
          {t.workspace.saveDecompositionResult}
        </ForgeButton>
      </div>
      <label className="decomposition-summary-field">
        {t.workspace.decompositionSummaryLabel}
        <ForgeTextarea
          onChange={(event) => onChangeSummary(event.target.value)}
          disabled={busy}
          rows={2}
          value={summary}
        />
      </label>
      <div className="decomposition-item-list">
        {items.map((item, index) => (
          <fieldset disabled={busy} className="decomposition-item-editor" key={index}>
            <legend>
              {t.workspace.decompositionItemLabel} {index + 1}
            </legend>
            <label className="decomposition-item-title-field">
              {t.workspace.decompositionItemTitleLabel}
              <ForgeInput
                minLength={1}
                onChange={(event) => updateItem(index, { title: event.target.value })}
                required
                value={item.title}
              />
            </label>
            <label className="decomposition-item-body-field">
              {t.workspace.decompositionItemBodyLabel}
              <ForgeTextarea
                minLength={1}
                onChange={(event) => updateItem(index, { body: event.target.value })}
                required
                rows={3}
                value={item.body}
              />
            </label>
            {items.length > 1 && <label className="decomposition-item-dependency-field">
              {t.workspace.decompositionItemDependenciesLabel}
              <ForgeSelect
                multiple
                onChange={(event) => {
                  const dependsOn = Array.from(event.target.selectedOptions, option => option.value);
                  updateItem(index, { dependsOn, orderOnly: item.orderOnly?.filter(id => dependsOn.includes(id)) });
                }}
                value={item.dependsOn}
              >
                {items
                  .filter((candidate) => candidate.id !== item.id)
                  .map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.title}{item.orderOnly?.includes(candidate.id) ? t.workspace.orderOnlySuffix : ""}
                    </option>
                  ))}
              </ForgeSelect>
              <span className="form-helper">
                {t.workspace.decompositionItemDependenciesHelp}
              </span>
            </label>}
            <label className="decomposition-item-executor-field">
              {t.workspace.executorLabel}
              <ExecutorSelect options={executorOptions}
                emptyLabel={t.settings.modelMissing}
                onChange={(event) => {
                  const value = event.target.value;
                  const selected = executorOptions.find((option) => option.value === value);
                  updateItem(index, {
                    executorLabel: selected?.label ?? t.workspace.modelApiExecutorLabel,
                    executorType: readExecutorOptionValue(value, executorOptions).executorType
                  });
                }}
                value={
                  executorOptions.find(option => option.label === item.executorLabel)?.value ??
                  executorOptions.find(
                    option =>
                      option.executorType === item.executorType &&
                      (item.executorType !== "local-cli" ||
                        !defaultLocalCliPreset ||
                        option.localCliPreset === defaultLocalCliPreset)
                  )?.value ??
                  executorOptions.find(option => option.executorType === item.executorType)?.value ??
                  ""
                }
              />
            </label>
          </fieldset>
        ))}
      </div>
    </ForgeForm>
  );
}
