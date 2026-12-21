import { ForgeButton, ForgeForm, ForgeInput, ForgeSelect, ForgeTextarea } from "@forge/ui";
import type { getMessages } from "../../i18n";
import { getExecutorOptionValue, readExecutorOptionValue } from "../settings";
import type { EditableDecompositionItem } from "./planning";

export function DecompositionEditor({
  t, defaultLocalCliPreset, executorOptions, summary, items,
  onChangeSummary, onChangeItems, onSave
}: {
  t: ReturnType<typeof getMessages>;
  defaultLocalCliPreset: string;
  executorOptions: { label: string; value: string }[];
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
        <ForgeButton variant="secondary" type="submit">
          {t.workspace.saveDecompositionResult}
        </ForgeButton>
      </div>
      <label className="decomposition-summary-field">
        {t.workspace.decompositionSummaryLabel}
        <ForgeTextarea
          onChange={(event) => onChangeSummary(event.target.value)}
          rows={2}
          value={summary}
        />
      </label>
      <div className="decomposition-item-list">
        {items.map((item, index) => (
          <fieldset className="decomposition-item-editor" key={index}>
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
            <label className="decomposition-item-dependency-field">
              {t.workspace.decompositionItemDependenciesLabel}
              <ForgeSelect
                multiple
                onChange={(event) => updateItem(index, {
                  dependsOn: Array.from(event.target.selectedOptions, (option) => option.value)
                })}
                value={item.dependsOn}
              >
                {items
                  .filter((candidate) => candidate.id !== item.id)
                  .map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.title}
                    </option>
                  ))}
              </ForgeSelect>
              <span className="form-helper">
                {t.workspace.decompositionItemDependenciesHelp}
              </span>
            </label>
            <label className="decomposition-item-executor-field">
              {t.workspace.executorLabel}
              <ForgeSelect
                onChange={(event) => {
                  const value = event.target.value;
                  const selected = executorOptions.find((option) => option.value === value);
                  updateItem(index, {
                    executorLabel: selected?.label ?? t.workspace.modelApiExecutorLabel,
                    executorType: readExecutorOptionValue(value).executorType
                  });
                }}
                value={getExecutorOptionValue(
                  item.executorType,
                  item.executorType === "local-cli" ? defaultLocalCliPreset : null
                )}
              >
                {executorOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </ForgeSelect>
            </label>
          </fieldset>
        ))}
      </div>
    </ForgeForm>
  );
}
