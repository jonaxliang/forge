import { useEffect, useState } from "react";
import { updateDirectTask, type Task } from "@forge/sdk";
import { userError } from "../../shared/user-error";
import { getChoiceIdFromTask, type useTaskModels } from "./task-models";
import { ComposerModelsDialog, type Selection } from "./ComposerModelsDialog";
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

  useEffect(() => {
    setIsEditingTaskModels(false);
  }, [selectedTask?.id]);

  function openTaskModelDialog(task: Task) {
    if (task.id === selectedTask?.id) setIsEditingTaskModels(true);
  }

  async function handleSaveTaskModels(task: Task, { members: collaborators, collaborationMode: mode }: Selection) {
    const primary = collaborators[0]!;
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


  return { locale, modelChoices, buildCollaboratorsPayload, isEditingTaskModels, setIsEditingTaskModels,
    openTaskModelDialog, handleSaveTaskModels };
}

export function TaskModelSwitcher({ editor, selectedTask, busy, onOpenSettings }: {
  editor: ReturnType<typeof useTaskModelSwitcher>;
  selectedTask: Task;
  busy: boolean;
  onOpenSettings: () => void;
}) {

  if (!editor.isEditingTaskModels) return null;
  const strategy = selectedTask.execution?.strategy ?? "quick";
  return <ComposerModelsDialog editing busy={busy} locale={editor.locale} modelChoices={editor.modelChoices} goal={selectedTask.body}
    checks={selectedTask.verifyCommands?.join("\n")} initial={{
      strategy,
      members: selectedTask.collaborators?.length ? selectedTask.collaborators :
        editor.buildCollaboratorsPayload([getChoiceIdFromTask(selectedTask)]),
      collaborationMode: strategy === "pair" ? "sequential" : selectedTask.collaborationMode ?? "single"
    }}
    onApply={value => void editor.handleSaveTaskModels(selectedTask, value)}
    onClose={() => editor.setIsEditingTaskModels(false)}
    onOpenSettings={() => { editor.setIsEditingTaskModels(false); onOpenSettings(); }} />;
}
