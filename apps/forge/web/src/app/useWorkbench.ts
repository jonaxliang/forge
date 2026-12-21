import { useWorkbenchState, type AppProps } from "./useWorkbenchState";
import { useWorkbenchSync } from "./useWorkbenchSync";
import { projectActions } from "./projectActions";
import { requirementActions } from "./requirementActions";
import { workflowActions } from "./workflowActions";

export type { AppProps };
export type Workbench = ReturnType<typeof useWorkbench>;

export function useWorkbench(props: AppProps) {
  const state = useWorkbenchState(props);
  const sync = useWorkbenchSync(state);
  return {
    ...state,
    sync,
    projectActions: projectActions(state),
    requirementActions: requirementActions(state, sync.refreshWorkspaceAfterIntegration),
    workflowActions: workflowActions(state, sync.refreshAttentionInbox)
  };
}
