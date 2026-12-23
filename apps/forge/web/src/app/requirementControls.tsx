import { ForgeButton } from "@forge/ui";
import { type DecompositionResult, type Requirement, type Task } from "@forge/sdk";
import { createEditableDecompositionItems } from "../features/requirements/planning";
import { DecompositionEditor } from "../features/requirements/DecompositionEditor";
import type { Workbench } from "./useWorkbench";

export function requirementControls(
  {
    navigation: { t },
    planning: {
      editedDecompositionSummaries, setEditedDecompositionSummaries, editedDecompositionItems,
      setEditedDecompositionItems, setPendingRequirementAction, autoLoopBusyRequirementIds
    },
    settings: { defaultLocalCliPreset, executorOptions },
    requirementActions: { handleSaveDecompositionResult }
  }: Pick<Workbench, "navigation" | "planning" | "settings" | "requirementActions">
) {
  function renderDecompositionResultEditor(
    decompositionResult: DecompositionResult
  ) {
    const { id } = decompositionResult;
    return (
      <DecompositionEditor
        t={t}
        busy={autoLoopBusyRequirementIds.has(decompositionResult.requirementId)}
        defaultLocalCliPreset={defaultLocalCliPreset}
        executorOptions={executorOptions}
        summary={editedDecompositionSummaries[id] ?? decompositionResult.summary}
        items={editedDecompositionItems[id] ?? createEditableDecompositionItems(decompositionResult)}
        onChangeSummary={(summary) =>
          setEditedDecompositionSummaries((prev) => ({ ...prev, [id]: summary }))
        }
        onChangeItems={(items) =>
          setEditedDecompositionItems((prev) => ({ ...prev, [id]: items }))
        }
        onSave={() => handleSaveDecompositionResult(decompositionResult)}
      />
    );
  }

  function renderRequirementActions(requirement: Requirement, linkedTasks: Task[]) {
    const busy = autoLoopBusyRequirementIds.has(requirement.id) || requirement.status === "decomposing" || requirement.loopStatus === "running" ||
      requirement.loopStatus === "waiting_human" || linkedTasks.some(task => task.status === "running");
    return (
      <>
        {requirement.status !== "init" && (
          <ForgeButton variant="secondary" disabled={busy}
            data-forge-hint={busy ? t.workspace.requirementBusy : t.workspace.resetRequirementConfirmTitle}
            onClick={() => setPendingRequirementAction({ kind: "reset", requirementId: requirement.id })}>
            {t.workspace.resetRequirement}
          </ForgeButton>
        )}
        <ForgeButton variant="danger" disabled={busy}
          data-forge-hint={busy ? t.workspace.requirementBusy : t.workspace.deleteRequirementConfirmTitle}
          onClick={() => setPendingRequirementAction({ kind: "delete", requirementId: requirement.id })}>
          {t.workspace.deleteRequirementAction}
        </ForgeButton>
      </>
    );
  }

  return {
    renderDecompositionResultEditor, renderRequirementActions
  };
}
