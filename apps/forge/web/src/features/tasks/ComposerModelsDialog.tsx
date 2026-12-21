import { useState } from "react";
import { createPortal } from "react-dom";
import type { TaskCollaborationMode, TaskStrategy } from "@forge/sdk";
import { ForgeAlert, ForgeButton, ForgeDialog, SegmentedControl } from "@forge/ui";
import { getMessages } from "../../i18n";
import { AgentTeam } from "./AgentTeam";
import { TaskModelIcon } from "./TaskModelIcon";
import type { ModelChoice } from "./task-models";

type Selection = {
  strategy: TaskStrategy;
  collaborationMode: TaskCollaborationMode;
  selectedModelIds: string[];
  roles: Record<string, string>;
};

function readyTeam(ids: string[], choices: ModelChoice[]) {
  const ready = ids.filter(id => choices.some(choice => choice.id === id && choice.ready));
  return [...ready, ...choices.filter(choice => choice.ready && !ready.includes(choice.id))
    .map(choice => choice.id)].slice(0, 2);
}

export function ComposerModelsDialog({
  initial, locale, modelChoices, onApply, onClose, onOpenSettings
}: {
  initial: Selection;
  locale: "zh" | "en";
  modelChoices: ModelChoice[];
  onApply: (value: Selection) => void;
  onClose: () => void;
  onOpenSettings: () => void;
}) {
  const isZh = locale === "zh";
  const views = getMessages(locale).taskViews;
  const [strategy, setStrategy] = useState(initial.strategy);
  const [collaborationMode, setCollaborationMode] = useState(initial.collaborationMode);
  const [roles, setRoles] = useState(initial.roles);
  const [selectedModelIds, setSelectedModelIds] = useState(() =>
    strategy === "pair" ? readyTeam(initial.selectedModelIds, modelChoices) : initial.selectedModelIds);
  const selectedModels = selectedModelIds
    .map((id) => modelChoices.find((choice) => choice.id === id))
    .filter((choice): choice is ModelChoice => Boolean(choice));
  const invalidPair = strategy === "pair" && selectedModels.length !== 2;
  const teamError = invalidPair
    ? isZh ? "配对评审需要两位 Agent" : "Paired review requires two agents"
    : collaborationMode !== "single" && (selectedModels.length < 2 || selectedModels.some(model => !model.ready))
      ? isZh ? "请选择至少两位可用的 Agent" : "Select at least two available agents"
      : null;

  function handleSwitchComposerMode(nextMode: TaskCollaborationMode) {
    setCollaborationMode(nextMode);
    if (nextMode !== "sequential" && strategy === "pair") setStrategy("quick");
    if (nextMode === "single") {
      setSelectedModelIds((current) =>
        current.length > 0 ? [current[0]!] : modelChoices[0] ? [modelChoices[0].id] : []
      );
      return;
    }

    setSelectedModelIds(current => current.length >= 2 ? current : readyTeam(current, modelChoices));
  }

  function handleToggleComposerModel(choiceId: string) {
    if (collaborationMode === "single") {
      setSelectedModelIds([choiceId]);
      return;
    }

    setSelectedModelIds((current) => {
      if (current.includes(choiceId)) {
        if (current.length <= 1) {
          return current;
        }
        return current.filter((id) => id !== choiceId);
      }
      return [...current, choiceId];
    });
  }

  function handleMoveComposerModel(index: number, direction: -1 | 1) {
    setSelectedModelIds((current) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= current.length) {
        return current;
      }
      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved!);
      return next;
    });
  }


  return createPortal(
    <ForgeDialog open title={isZh ? "模型与协作" : "Models and collaboration"}
      closeLabel={isZh ? "关闭模型选择" : "Close model selection"} onClose={onClose}
      footer={<>
        <ForgeButton onClick={onClose}>{views.cancel}</ForgeButton>
        <ForgeButton variant="ember" disabled={!!teamError || !selectedModels.length}
          onClick={() => onApply({ strategy, collaborationMode, selectedModelIds, roles })}>
          {views.apply}
        </ForgeButton>
      </>}>
      <div className="codex-model-section">
        <div className="codex-model-section-header">
          <SegmentedControl
            aria-label={isZh ? "Agent 协作方式" : "Agent collaboration"}
            size="sm" tone="ember"
            options={[
              { label: isZh ? "单 Agent" : "Solo", value: "single" as const },
              { label: isZh ? "接力" : "Handoff", value: "sequential" as const },
              { label: isZh ? "并行" : "Parallel", value: "parallel" as const }
            ]}
            value={collaborationMode}
            onChange={handleSwitchComposerMode}
          />
          {modelChoices.filter(choice => choice.ready).length < (collaborationMode === "single" ? 1 : 2) ? (
            <ForgeButton variant="custom"
              className="codex-link-btn"
              onClick={onOpenSettings}
              type="button"
            >
              {isZh ? "配置模型" : "Configure"}
            </ForgeButton>
          ) : null}
        </div>

        <div
          className="codex-model-pills"
          role="group"
          aria-label={isZh ? "选择参与模型" : "Select Models"}
        >
          {modelChoices.map((choice) => {
            const selectedIndex = selectedModelIds.indexOf(choice.id);
            const isSelected = selectedIndex !== -1;
            return (
              <ForgeButton variant="custom"
                aria-pressed={isSelected}
                disabled={!choice.ready && !isSelected && collaborationMode !== "single"}
                className={`codex-model-pill${
                  isSelected ? " is-selected" : ""
                }${!choice.ready ? " is-unconfigured" : ""}`}
                key={choice.id}
                onClick={() => handleToggleComposerModel(choice.id)}
                type="button"
              >
                <TaskModelIcon choice={choice}
                  order={isSelected && collaborationMode !== "single" ? selectedIndex + 1 : undefined} />
                <span>{choice.label}</span>
              </ForgeButton>
            );
          })}
        </div>

        {collaborationMode !== "single" && selectedModels.length > 1 && (
          <AgentTeam models={selectedModels} mode={collaborationMode} pair={strategy === "pair"}
            isZh={isZh} roles={roles} onMove={handleMoveComposerModel}
            onRole={(id, role) => setRoles(current => ({ ...current, [id]: role }))} />
        )}
      </div>
      {teamError && <ForgeAlert tone="info">{teamError}</ForgeAlert>}
    </ForgeDialog>, document.body
  );
}
