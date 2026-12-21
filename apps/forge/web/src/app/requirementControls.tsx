import { ForgeButton, ForgeDetails, ForgeSummary } from "@forge/ui";
import { type DecompositionResult, type Requirement } from "@forge/sdk";
import { createEditableDecompositionItems } from "../features/requirements/planning";
import { DecompositionEditor } from "../features/requirements/DecompositionEditor";
import type { Workbench } from "./useWorkbench";

export function requirementControls(
  {
    navigation: { t },
    planning: {
      editedDecompositionSummaries, setEditedDecompositionSummaries, editedDecompositionItems,
      setEditedDecompositionItems, setPendingRequirementAction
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

  function renderRequirementActionsMenu(requirement: Requirement) {
    return (
      <ForgeDetails className="requirement-actions-menu">
        <ForgeSummary marker={false}
          aria-label={t.workspace.moreRequirementActions}
          data-forge-hint={t.workspace.moreRequirementActions}
        >
          ...
        </ForgeSummary>
        <div className="requirement-actions-menu-panel" role="menu">
          <ForgeButton
            variant="secondary"
            onClick={(event) => {
              event.currentTarget.closest("details")?.removeAttribute("open");
              setPendingRequirementAction({
                kind: "reset",
                requirementId: requirement.id
              });
            }}
            role="menuitem"
            data-forge-hint={t.workspace.resetRequirementConfirmTitle}
            type="button"
          >
            {t.workspace.resetRequirement}
          </ForgeButton>
          <ForgeButton
            variant="danger"
            onClick={(event) => {
              event.currentTarget.closest("details")?.removeAttribute("open");
              setPendingRequirementAction({
                kind: "delete",
                requirementId: requirement.id
              });
            }}
            role="menuitem"
            data-forge-hint={t.workspace.deleteRequirementConfirmTitle}
            type="button"
          >
            {t.workspace.deleteRequirementAction}
          </ForgeButton>
        </div>
      </ForgeDetails>
    );
  }

  return {
    renderDecompositionResultEditor, renderRequirementActionsMenu
  };
}
