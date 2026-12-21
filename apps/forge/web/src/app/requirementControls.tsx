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
      <details className="requirement-actions-menu">
        <summary
          aria-label={t.workspace.moreRequirementActions}
          title={t.workspace.moreRequirementActions}
        >
          ...
        </summary>
        <div className="requirement-actions-menu-panel" role="menu">
          <button
            className="button-secondary"
            onClick={(event) => {
              event.currentTarget.closest("details")?.removeAttribute("open");
              setPendingRequirementAction({
                kind: "reset",
                requirementId: requirement.id
              });
            }}
            role="menuitem"
            title={t.workspace.resetRequirementConfirmTitle}
            type="button"
          >
            {t.workspace.resetRequirement}
          </button>
          <button
            className="button-danger"
            onClick={(event) => {
              event.currentTarget.closest("details")?.removeAttribute("open");
              setPendingRequirementAction({
                kind: "delete",
                requirementId: requirement.id
              });
            }}
            role="menuitem"
            title={t.workspace.deleteRequirementConfirmTitle}
            type="button"
          >
            {t.workspace.deleteRequirementAction}
          </button>
        </div>
      </details>
    );
  }

  return {
    renderDecompositionResultEditor, renderRequirementActionsMenu
  };
}
