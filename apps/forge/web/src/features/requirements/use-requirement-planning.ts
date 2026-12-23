import { listRequirements, listDecompositionResults, type Requirement, type DecompositionResult } from "@forge/sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StatusMessage } from "../../shared/components/Feedback";
import type { EditableDecompositionItem } from "./planning";

export function mergePlanningSnapshot<T extends { id: string; updatedAt: string }>(
  baseline: T[], current: T[], incoming: T[]
): T[] {
  const before = new Map(baseline.map(item => [item.id, item]));
  const pending = new Map(incoming.map(item => [item.id, item]));
  const result: T[] = [];
  for (const item of current) {
    const next = pending.get(item.id);
    pending.delete(item.id);
    if (next && next.updatedAt > item.updatedAt) result.push(next);
    else if (next || before.get(item.id) !== item) result.push(item);
  }
  for (const item of pending.values()) {
    if (!before.has(item.id)) result.push(item);
  }
  return result;
}

export function useRequirementPlanning(
  initialRequirements: Requirement[],
  initialDecompositionResults: DecompositionResult[]
) {
  const [requirements, setRequirements] = useState(initialRequirements);
  const [decompositionResults, setDecompositionResults] = useState(initialDecompositionResults);
  const [editedDecompositionSummaries, setEditedDecompositionSummaries] = useState<Record<string, string>>({});
  const [editedDecompositionItems, setEditedDecompositionItems] = useState<Record<string, EditableDecompositionItem[]>>({});
  const [editedRequirementTitles, setEditedRequirementTitles] = useState<Record<string, string>>({});
  const [editedRequirementBodies, setEditedRequirementBodies] = useState<Record<string, string>>({});

  const latest = useRef({ requirements, decompositionResults });
  useEffect(() => {
    latest.current = { requirements, decompositionResults };
  }, [requirements, decompositionResults]);

  const request = useRef(0);
  const refreshPlanning = useCallback(async () => {
    const id = ++request.current;
    const baseline = latest.current;
    const [nextRequirements, nextResults] = await Promise.all([
      listRequirements(),
      listDecompositionResults()
    ]);
    if (request.current !== id) return;
    setRequirements(current => mergePlanningSnapshot(baseline.requirements, current, nextRequirements));
    setDecompositionResults(current => mergePlanningSnapshot(baseline.decompositionResults, current, nextResults));
    return mergePlanningSnapshot(baseline.requirements, latest.current.requirements, nextRequirements);
  }, []);

  return {
    requirements, setRequirements,
    decompositionResults, setDecompositionResults,
    editedDecompositionSummaries, setEditedDecompositionSummaries,
    editedDecompositionItems, setEditedDecompositionItems,
    editedRequirementTitles, setEditedRequirementTitles,
    editedRequirementBodies, setEditedRequirementBodies,
    refreshPlanning
  };
}

type DecompositionDialogState = {
  estimatedSeconds: number;
  executorLabel: string;
  mode: "select" | "execute" | "running";
  requirementId: string;
} | null;

export function useRequirementSync({ refreshPlanning, refreshTasks, reconnectVersion }: {
  refreshPlanning: () => Promise<Requirement[] | undefined>;
  refreshTasks: () => Promise<void>;
  reconnectVersion: number;
}) {
  const [requirementStatus, setRequirementStatus] = useState<StatusMessage>({
    kind: "status",
    key: "requirementIdle"
  });
  const [decompositionDialog, setDecompositionDialog] =
    useState<DecompositionDialogState>(null);

  useEffect(() => {
    void refreshPlanning().catch(() => {
      // Keep drafts available while disconnected.
    });
  }, [refreshPlanning, reconnectVersion]);

  useEffect(() => {
    if (decompositionDialog?.mode !== "running") {
      return;
    }

    let cancelled = false;
    let polling = false;
    const interval = window.setInterval(() => {
      if (polling) return;
      polling = true;
      void Promise.all([refreshPlanning(), refreshTasks()])
        .then(([nextRequirements]) => {
          if (!nextRequirements || cancelled || decompositionDialog.mode !== "running") {
            return;
          }

          const requirement = nextRequirements.find(
            (item) => item.id === decompositionDialog.requirementId
          );

          if (!requirement) {
            setDecompositionDialog(null);
            return;
          }

          if (requirement.status === "decomposition_failed") {
            setDecompositionDialog(null);
            setRequirementStatus(
              requirement.errorMessage
                ? { kind: "error", message: requirement.errorMessage }
                : { kind: "status", key: "requirementCreationFailed" }
            );
            return;
          }

          if (requirement.status === "ready_to_generate_tasks") {
            setDecompositionDialog(null);
            setRequirementStatus({ kind: "status", key: "decompositionReady" });
          }
        })
        .catch(() => {
          if (!cancelled) {
            setRequirementStatus({
              kind: "status",
              key: "requirementResourcesUnavailable"
            });
          }
        })
        .finally(() => { polling = false; });
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [decompositionDialog, refreshPlanning, refreshTasks]);

  return { requirementStatus, setRequirementStatus, decompositionDialog, setDecompositionDialog };
}
