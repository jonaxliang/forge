import { StatusBadge, ForgeButton, ForgeCheckbox, ForgeForm, ForgeInput } from "@forge/ui";
import type { DetectedLocalCli } from "@forge/sdk";
import { getCliPresetLabel, getProviderLabel } from "./model-config";
import type { useModelEditor } from "./use-model-editor";
import { LocalCliFields, ModelApiFields } from "./ModelConfigFields";

type ModelConfigEditorProps = {
  editor: ReturnType<typeof useModelEditor>;
  isZh: boolean;
  effectiveLocalClis: DetectedLocalCli[];
  detectingLocalClis: boolean;
  cliScanFailed?: boolean;
  onRefreshLocalClis: (id?: DetectedLocalCli["id"]) => Promise<void>;
};

export function ModelConfigEditor({
  editor, isZh, effectiveLocalClis, detectingLocalClis, onRefreshLocalClis, cliScanFailed
}: ModelConfigEditorProps) {
  const {
    editorDraft, setEditorDraft, editorAlert, setEditorAlert, editorBusy,
    closeEditor, handleTestEditorDraft, handleSubmitEditor
  } = editor;
  if (!editorDraft) return null;

  return (
    <div
      aria-labelledby="model-config-modal-heading"
      className="modal-backdrop"
      role="dialog"
    >
      <div className="modal-panel model-config-modal">
        <div className="modal-heading-row">
          <div className="section-heading">
            <p className="studio-label">
              {isZh ? "模型配置" : "Model configuration"}
            </p>
            <h3 id="model-config-modal-heading">
              {editorDraft.editingId
                ? isZh
                  ? "编辑模型配置"
                  : "Edit model configuration"
                : isZh
                  ? "新增模型配置"
                  : "Add model configuration"}
            </h3>
            <p>
              {isZh
                ? "选择通过本机 CLI（免 Key）或模型 API（API Key）接入模型。"
                : "Connect a model via an installed Local CLI or a Model API endpoint."}
            </p>
          </div>
          <ForgeButton
            variant="secondary"
            disabled={Boolean(editorBusy)}
            onClick={closeEditor}
            type="button"
          >
            {isZh ? "关闭" : "Close"}
          </ForgeButton>
        </div>

        <ForgeForm
          className="model-config-editor-form"
          onSubmit={handleSubmitEditor}
        >
          {/* Kind Switcher */}
          {!editorDraft.editingId ? (
            <div
              className="model-config-kind-switcher"
              role="radiogroup"
              aria-label={isZh ? "模型连接方式" : "Model connection type"}
            >
              <ForgeButton variant="custom"
                disabled={Boolean(editorBusy)}
                aria-checked={editorDraft.kind === "local-cli"}
                className={`model-config-kind-option${
                  editorDraft.kind === "local-cli" ? " is-selected" : ""
                }`}
                onClick={() => {
                  setEditorAlert(null);
                  setEditorDraft((current) => {
                    if (!current || current.kind === "local-cli") {
                      return current;
                    }
                    return {
                      ...current,
                      kind: "local-cli",
                      name: current.nameManuallyEdited
                        ? current.name
                        : getCliPresetLabel(
                            current.localCliPreset,
                            effectiveLocalClis
                          )
                    };
                  });
                }}
                role="radio"
                type="button"
              >
                <strong>{isZh ? "本机 CLI（免 API Key）" : "Local CLI (No Key)"}</strong>
                <span>
                  {isZh
                    ? "检测本机已安装的 CLI 或填写自定义命令"
                    : "Detect installed CLIs or enter a custom command"}
                </span>
              </ForgeButton>
              <ForgeButton variant="custom"
                disabled={Boolean(editorBusy)}
                aria-checked={editorDraft.kind === "model-api"}
                className={`model-config-kind-option${
                  editorDraft.kind === "model-api" ? " is-selected" : ""
                }`}
                onClick={() => {
                  setEditorAlert(null);
                  setEditorDraft((current) => {
                    if (!current || current.kind === "model-api") {
                      return current;
                    }
                    return {
                      ...current,
                      kind: "model-api",
                      name: current.nameManuallyEdited
                        ? current.name
                        : `${getProviderLabel(current.modelProvider)} · ${current.modelName}`
                    };
                  });
                }}
                role="radio"
                type="button"
              >
                <strong>{isZh ? "模型 API（API Key）" : "Model API (API Key)"}</strong>
                <span>
                  {isZh
                    ? "配置 DeepSeek、OpenAI、Anthropic、Gemini、Ollama 或自定义兼容接口"
                    : "Connect DeepSeek, OpenAI, Anthropic, Gemini, Ollama, or OpenAI-compatible APIs"}
                </span>
              </ForgeButton>
            </div>
          ) : (
            <div className="model-config-editing-kind">
              <StatusBadge showBeacon={false}>
                {editorDraft.kind === "local-cli"
                  ? isZh
                    ? "本机 CLI（免 Key）"
                    : "Local CLI"
                  : isZh
                    ? "模型 API（API Key）"
                    : "Model API"}
              </StatusBadge>
            </div>
          )}

          {/* Common Display Name */}
          <div className="model-config-name-row">
            <label>
              {isZh ? "配置名称" : "Configuration name"}
              <ForgeInput
                onChange={(event) =>
                  setEditorDraft((current) =>
                    current
                      ? {
                          ...current,
                          name: event.target.value,
                          nameManuallyEdited: true
                        }
                      : current
                  )
                }
                placeholder={
                  editorDraft.kind === "local-cli"
                    ? "Claude Code"
                    : "DeepSeek · deepseek-chat"
                }
                required
                type="text"
                value={editorDraft.name}
              />
            </label>
          </div>

          {editorDraft.kind === "local-cli" ? (
            <LocalCliFields
              busy={Boolean(editorBusy)}
              cliScanFailed={cliScanFailed}
              lastTest={editor.lastTest}
              editorDraft={editorDraft}
              setEditorDraft={update => { setEditorAlert(null); setEditorDraft(update); }}
              isZh={isZh}
              effectiveLocalClis={effectiveLocalClis}
              detectingLocalClis={detectingLocalClis}
              onRefreshLocalClis={onRefreshLocalClis}
            />
          ) : (
            <ModelApiFields editorDraft={editorDraft} setEditorDraft={setEditorDraft} isZh={isZh} />
          )}

          <label className="model-config-default-checkbox">
            <ForgeCheckbox
              checked={editorDraft.setAsDefault}
              onChange={(event) =>
                setEditorDraft((current) =>
                  current
                    ? { ...current, setAsDefault: event.target.checked }
                    : current
                )
              }
            />
            <span>
              {isZh
                ? "保存后设为默认模型（用于需求拆解、任务与工作流默认执行）"
                : "Set as default model after saving"}
            </span>
          </label>

          {editorAlert ? (
            <div className={`loop-inline-alert tone-${editorAlert.tone}`}>
              {editorAlert.text}
            </div>
          ) : null}

          <div className="settings-actions model-config-modal-actions">
            <ForgeButton
              variant="secondary"
              disabled={Boolean(editorBusy)}
              onClick={() => void handleTestEditorDraft()}
              type="button"
            >
              {editorBusy === "testing"
                ? isZh
                  ? "测试中..."
                  : "Testing..."
                : isZh
                  ? "测试连接"
                  : "Test connection"}
            </ForgeButton>
            <div className="settings-action-buttons">
              <ForgeButton
                variant="secondary"
                disabled={Boolean(editorBusy)}
                onClick={closeEditor}
                type="button"
              >
                {isZh ? "取消" : "Cancel"}
              </ForgeButton>
              <ForgeButton variant="ember" disabled={Boolean(editorBusy)} type="submit">
                {editorBusy === "saving"
                  ? isZh
                    ? "保存中..."
                    : "Saving..."
                  : isZh
                    ? "保存配置"
                    : "Save configuration"}
              </ForgeButton>
            </div>
          </div>
        </ForgeForm>
      </div>
    </div>
  );
}
