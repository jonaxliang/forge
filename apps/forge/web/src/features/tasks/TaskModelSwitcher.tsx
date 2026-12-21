import { useEffect, useState } from "react";
import { updateDirectTask, type Task, type TaskCollaborationMode } from "@forge/sdk";
import { ForgeAlert, ForgeButton, ForgeDialog, ForgeField, SegmentedControl, StatusBadge, StatusBeacon } from "@forge/ui";
import { userError } from "../../shared/user-error";
import { getCollaboratorIdsFromTask, type useTaskModels } from "./task-models";
import { AgentTeam } from "./AgentTeam";
import type { TaskNotice } from "./TaskComposer";

type ModelSwitcherOptions = {
  selectedTask: Task | null;
  models: ReturnType<typeof useTaskModels>;
  locale: "zh" | "en";
  setTaskBusy: (taskId: string, busy: boolean) => void;
  onTaskUpdated: (task: Task) => void;
  setNotice: (notice: TaskNotice) => void;
};

export function useTaskModelSwitcher({
  selectedTask, models, locale, setTaskBusy, onTaskUpdated, setNotice
}: ModelSwitcherOptions) {
  const isZh = locale === "zh";
  const { modelChoices, buildCollaboratorsPayload } = models;
  const [isEditingTaskModels, setIsEditingTaskModels] = useState(false);
  const [editModelIds, setEditModelIds] = useState<string[]>([]);
  const [editRoles, setEditRoles] = useState<Record<string, string>>({});
  const [editCollaborationMode, setEditCollaborationMode] =
    useState<TaskCollaborationMode>("single");

  const editingPair = selectedTask?.execution?.strategy === "pair";
  const editModels = editModelIds.flatMap(id => modelChoices.filter(model => model.id === id));
  const invalidTeam = editModels.length !== editModelIds.length ||
    (editingPair && editModels.length !== 2) ||
    (editCollaborationMode !== "single" && (editModels.length < 2 || editModels.some(model => !model.ready)));

  useEffect(() => {
    if (!selectedTask?.id) {
      return;
    }
    setIsEditingTaskModels(false);
    setEditModelIds(getCollaboratorIdsFromTask(selectedTask));
    setEditCollaborationMode(selectedTask.collaborationMode ?? "single");
  }, [selectedTask?.id]);

  function openTaskModelDialog(task: Task) {
    setEditModelIds(getCollaboratorIdsFromTask(task).filter(id => modelChoices.some(model => model.id === id)));
    setEditRoles(Object.fromEntries((task.collaborators ?? []).map(member => [member.id, member.role ?? ""])));
    setEditCollaborationMode(task.execution?.strategy === "pair" ? "sequential" : task.collaborationMode ?? "single");
    setIsEditingTaskModels(true);
  }

  function handleMoveEditModel(index: number, direction: -1 | 1) {
    setEditModelIds((current) => {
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

  async function handleSaveTaskModels(task: Task) {
    if (invalidTeam) return;
    const collaborators = buildCollaboratorsPayload(editModelIds,
      editingPair || editCollaborationMode === "single" ? undefined : editRoles);
    if (collaborators.length === 0) {
      return;
    }
    const primary = collaborators[0]!;
    const mode: TaskCollaborationMode =
      collaborators.length <= 1
        ? "single"
        : editCollaborationMode === "parallel"
          ? "parallel"
          : "sequential";

    setTaskBusy(task.id, true);
    try {
      const updated = await updateDirectTask(task.id, {
        collaborationMode: mode,
        collaborators,
        executorType: primary.executorType,
        localCliPreset: primary.localCliPreset ?? null
      });
      onTaskUpdated(updated);
      setIsEditingTaskModels(false);
      setNotice({
        tone: "info",
        text: isZh
          ? `已更新执行模型：${collaborators.map((c) => c.label).join(" + ")}`
          : `Updated models: ${collaborators.map((c) => c.label).join(" + ")}`
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        text: userError(error, locale, isZh ? "更新模型失败" : "Failed to update models")
      });
    } finally {
      setTaskBusy(task.id, false);
    }
  }

  return {
    isZh, modelChoices, editingPair, editModels, invalidTeam, editRoles, setEditRoles,
    isEditingTaskModels, setIsEditingTaskModels, editModelIds, setEditModelIds,
    editCollaborationMode, setEditCollaborationMode, openTaskModelDialog,
    handleMoveEditModel, handleSaveTaskModels
  };
}

export function TaskModelSwitcher({ editor, selectedTask, busy, onOpenSettings }: {
  editor: ReturnType<typeof useTaskModelSwitcher>;
  selectedTask: Task;
  busy: boolean;
  onOpenSettings: () => void;
}) {
  const {
    isZh, modelChoices, editingPair, editModels, invalidTeam, editRoles, setEditRoles,
    isEditingTaskModels, setIsEditingTaskModels, editModelIds, setEditModelIds,
    editCollaborationMode, setEditCollaborationMode, handleMoveEditModel, handleSaveTaskModels
  } = editor;
  return (
    <ForgeDialog
      closeLabel={isZh ? "关闭模型切换弹窗" : "Close model switcher"}
      data-testid="task-model-switcher-dialog"
      description={selectedTask.title}
      eyebrow={isZh ? "HARNESS · 执行器编排" : "HARNESS · MODEL SWITCHER"}
      footer={
        <>
          <ForgeButton
            onClick={() => setIsEditingTaskModels(false)}
            size="md"
            variant="secondary"
          >
            {isZh ? "取消" : "Cancel"}
          </ForgeButton>
          <ForgeButton
            disabled={
              invalidTeam || editModelIds.length === 0 ||
              busy
            }
            onClick={() => void handleSaveTaskModels(selectedTask)}
            size="md"
            variant="ember"
          >
            {busy
              ? isZh
                ? "保存中…"
                : "Saving…"
              : isZh
                ? "保存模型配置"
                : "Save Models"}
          </ForgeButton>
        </>
      }
      onClose={() => setIsEditingTaskModels(false)}
      open={isEditingTaskModels}
      size="md"
      title={isZh ? "切换执行模型" : "Switch Task Models"}
    >
      {!editingPair && <ForgeField
        helperText={
          editCollaborationMode === "single"
            ? isZh
              ? "由单个本机 CLI 或模型 API 独立完成后续对话与执行。"
              : "Run subsequent turns with a single Local CLI or Model API."
            : editCollaborationMode === "parallel"
              ? isZh
                ? "多个模型并行产出独立方案，最终由 1 号模型对比汇总。"
                : "Run multiple models in parallel, synthesized by model #1."
              : isZh
                ? "按顺序将上一步模型产出交接给下一位模型审查完善。"
                : "Pass outputs sequentially across selected models."
        }
        label={isZh ? "协作方式" : "Collaboration Mode"}
      >
        <SegmentedControl
          aria-label={isZh ? "模型协作模式" : "Collaboration Mode"}
          className="codex-mode-tabs"
          fullWidth
          itemClassName="codex-mode-tab"
          onChange={(mode) => {
            setEditCollaborationMode(mode);
            if (mode === "single" && editModelIds.length > 1) {
              setEditModelIds([editModelIds[0]!]);
            } else if (mode !== "single" && editModelIds.length < 2) {
              const nextCandidate =
                modelChoices.find(
                  (c) => c.ready && !editModelIds.includes(c.id)
                ) ??
                modelChoices.find((c) => !editModelIds.includes(c.id));
              if (nextCandidate) {
                setEditModelIds([...editModelIds, nextCandidate.id]);
              }
            }
          }}
          options={[
            {
              label: isZh ? "单模型指定" : "Single",
              value: "single" as const
            },
            {
              label: isZh ? "多模型 · 接力协作" : "Handoff",
              value: "sequential" as const
            },
            {
              label: isZh ? "多模型 · 并行对比" : "Parallel",
              value: "parallel" as const
            }
          ]}
          size="sm"
          value={editCollaborationMode}
        />
      </ForgeField>}

      <ForgeField
        hint={
          <button
            className="codex-link-btn"
            onClick={() => {
              setIsEditingTaskModels(false);
              onOpenSettings();
            }}
            type="button"
          >
            {isZh ? "管理模型配置 ↗" : "Manage models ↗"}
          </button>
        }
        label={
          editCollaborationMode === "single"
            ? isZh
              ? "选择执行器"
              : "Select Executor"
            : isZh
              ? `选择参与模型（已选 ${editModelIds.length} 个）`
              : `Select Collaborators (${editModelIds.length} selected)`
        }
      >
        <div
          aria-label={isZh ? "选择参与模型" : "Select Models"}
          className="forge-model-dialog-grid"
          role="group"
        >
          {modelChoices.map((choice) => {
            const idx = editModelIds.indexOf(choice.id);
            const isSelected = idx !== -1;
            return (
              <button
                aria-pressed={isSelected}
                disabled={!choice.ready && !isSelected && editCollaborationMode !== "single"}
                className={`forge-model-option-card${
                  isSelected ? " is-selected" : ""
                }`}
                key={choice.id}
                onClick={() => {
                  if (editCollaborationMode === "single") {
                    setEditModelIds([choice.id]);
                  } else if (isSelected) {
                    if (editModelIds.length > 1) {
                      setEditModelIds(
                        editModelIds.filter((id) => id !== choice.id)
                      );
                    }
                  } else {
                    setEditModelIds([...editModelIds, choice.id]);
                  }
                }}
                type="button"
              >
                <div className="forge-model-option-card__left">
                  {isSelected && editCollaborationMode !== "single" ? (
                    <span className="codex-order-badge">{idx + 1}</span>
                  ) : (
                    <StatusBeacon
                      size="sm"
                      tone={choice.ready ? "success" : "neutral"}
                    />
                  )}
                  <div className="forge-model-option-card__text">
                    <span className="forge-model-option-card__name">
                      <span className="forge-executor-badge__tag">
                        {choice.executorType === "local-cli"
                          ? "CLI"
                          : "API"}
                      </span>
                      <span>{choice.label}</span>
                    </span>
                    <span className="forge-model-option-card__sub">
                      {choice.sublabel}
                    </span>
                  </div>
                </div>
                <StatusBadge
                  showBeacon={false}
                  tone={
                    isSelected
                      ? "ember"
                      : choice.ready
                        ? "neutral"
                        : "warning"
                  }
                >
                  {isSelected
                    ? editCollaborationMode === "single"
                      ? isZh
                        ? "当前选中"
                        : "Selected"
                      : `#${idx + 1}`
                    : choice.ready
                      ? isZh
                        ? "可用"
                        : "Ready"
                      : isZh
                        ? "待配置"
                        : "Setup"}
                </StatusBadge>
              </button>
            );
          })}
        </div>
      </ForgeField>

      {editCollaborationMode !== "single" && (
        invalidTeam
          ? <ForgeAlert tone="warning">{editingPair
            ? (isZh ? "请选择两位可用的 Agent" : "Select two available agents")
            : (isZh ? "请选择至少两位可用的 Agent" : "Select at least two available agents")}</ForgeAlert>
          : <AgentTeam models={editModels} mode={editCollaborationMode} pair={editingPair}
              isZh={isZh} roles={editRoles} onMove={handleMoveEditModel}
              onRole={(id, role) => setEditRoles(current => ({ ...current, [id]: role }))} />
      )}
    </ForgeDialog>
  );
}
