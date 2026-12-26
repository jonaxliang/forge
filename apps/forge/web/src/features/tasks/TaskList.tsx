import { useMemo, useState } from "react";
import type { AutomationEntry, LocalCliQuotaMap, Task } from "@forge/sdk";
import {
  IconButton,
  ForgeButton,
  ForgeList,
  ForgeListItem,
  ForgeSearch,
  SegmentedControl,
  StatusBeacon
} from "@forge/ui";
import { getStatusTone, renderTaskModelSummary } from "./task-presentation";
import { choiceId, getChoiceIdFromTask, type ModelChoice } from "./task-models";
import { ModelLogo } from "../../shared/components/ModelLogo";
import { MascotCue } from "../../shared/components/Feedback";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";
import { getMessages } from "../../i18n";
import { TaskQuotaDock } from "./TaskQuotaDock";

type TaskFilter = "all" | "active" | "completed";

function threadGroup(task: Task) {
  if (task.status === "running") return "running";
  if (task.status === "completed" || task.status === "cancelled") return task.status;
  return "attention";
}

export function useTaskList(tasks: Task[], locale: "en" | "zh" = "en") {
  const { taskStatus, taskViews } = getMessages(locale);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<TaskFilter>("all");
  const sortedTasks = useMemo(
    () => [...tasks].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [tasks]
  );

  const query = search.trim().toLowerCase();
  const filteredTasks = useMemo(() => {
    if (!query && filter === "all") return sortedTasks;
    return sortedTasks.filter((task) => {
      if (filter === "completed" && task.status !== "completed") return false;
      if (filter === "active" && task.status !== "running") return false;
      if (!query) return true;
      const status = task.status;
      return [task.title, task.executorLabel, renderTaskModelSummary(task), task.id, String(task.taskNumber ?? ""),
        status, taskStatus[status], taskViews.summary[status], status === "running" ? (locale === "zh" ? "进行中" : "In progress") : ""]
        .some(value => value.toLowerCase().includes(query)) || task.body.toLowerCase().includes(query);
    });
  }, [filter, sortedTasks, query, taskStatus, taskViews, locale]);
  const readyInitTasks = useMemo(
    () => sortedTasks.filter((task) => task.status === "init" && task.mode === "direct"),
    [sortedTasks]
  );
  const visibleQueue = useMemo(() => {
    if (filteredTasks === sortedTasks) return readyInitTasks;
    const visible = new Set(filteredTasks);
    return readyInitTasks.filter(task => visible.has(task));
  }, [filteredTasks, sortedTasks, readyInitTasks]);
  return { search, setSearch, filter, setFilter, sortedTasks, filteredTasks, readyInitTasks: visibleQueue };
}

export function TaskList({
  automations, runningAutomations = [], onSelectAutomation, modelChoices, selectedModelIds = [], localCliQuotas, refreshingLocalCliQuotas,
  onQuickSelectModel, onRefreshLocalCliQuotas, onDelete, busyTaskIds,
  isZh, list, isComposingNew, selectedTask, onNew, onSelect, onRunAll
}: {
  automations?: React.ReactNode;
  runningAutomations?: AutomationEntry[];
  onSelectAutomation?: (automationId: string) => void;
  modelChoices: ModelChoice[];
  selectedModelIds?: string[];
  localCliQuotas?: LocalCliQuotaMap;
  refreshingLocalCliQuotas?: boolean;
  onQuickSelectModel?: (choiceId: string) => void;
  onRefreshLocalCliQuotas?: () => void;
  onDelete: (task: Task) => Promise<void>;
  busyTaskIds: ReadonlySet<string>;
  isZh: boolean;
  list: ReturnType<typeof useTaskList>;
  isComposingNew: boolean;
  selectedTask: Task | null;
  onNew: () => void;
  onSelect: (taskId: string) => void;
  onRunAll: () => void;
}) {
  const { search, setSearch, filter, setFilter, sortedTasks, filteredTasks, readyInitTasks } = list;
  const { taskViews: labels, taskStatus, taskHints } = getMessages(isZh ? "zh" : "en");
  const statuses = { ...taskStatus, init: labels.summary.init, pending_acceptance: labels.reviewStatus };
  const choices = new Map(modelChoices.map(choice => [choice.id, choice]));
  const groupLabels = {
    attention: labels.attention, running: isZh ? "进行中" : "In progress",
    completed: taskStatus.completed, cancelled: taskStatus.cancelled
  };
  const visibleRunningAutomations = useMemo(() => {
    if (filter === "completed") return [];
    const query = search.trim().toLowerCase();
    if (!query) return runningAutomations;
    return runningAutomations.filter((item) =>
      [
        item.config.name,
        item.config.goal,
        isZh ? "定时 自动化 执行中 进行中" : "scheduled automation running in progress"
      ].some((value) => value.toLowerCase().includes(query))
    );
  }, [filter, search, runningAutomations, isZh]);

  const groups = (["attention", "running", "completed", "cancelled"] as const)
    .map(key => ({
      key,
      items: filteredTasks.filter(task => threadGroup(task) === key),
      automations: key === "running" ? visibleRunningAutomations : []
    }))
    .filter(group => group.items.length > 0 || group.automations.length > 0);
  const totalCount = sortedTasks.length + runningAutomations.length;
  const visibleCount = filteredTasks.length + visibleRunningAutomations.length;
  return (
    <aside
      className={`codex-sidebar${totalCount === 0 ? " is-empty" : ""}`}
      aria-label={isZh ? "任务列表" : "Task Threads"}
    >
      <div className="codex-sidebar-top">
        <div className="rail-heading"><strong>{isZh ? "任务" : "Tasks"}</strong><span>{totalCount}</span></div>
        <ForgeButton
          variant={isComposingNew ? "secondary" : "ember"}
          active={isComposingNew}
          aria-current={isComposingNew ? "page" : undefined}
          className={`codex-new-task-btn${isComposingNew ? " is-composing" : ""}`}
          data-testid="new-task-button"
          onClick={onNew}
          type="button"
        >
          <span aria-hidden="true" className="codex-plus-icon">
            +
          </span>
          <span>{isZh ? "新建任务" : "New Task"}</span>
        </ForgeButton>

        {automations}
        <div className={`codex-sidebar-filters${totalCount === 0 ? " is-empty" : ""}`}>
          <ForgeSearch
            aria-label={isZh ? "搜索任务" : "Search tasks"}
            className="task-search"
            clearLabel={isZh ? "清空搜索" : "Clear search"}
            onChange={event => setSearch(event.target.value)}
            onClear={() => setSearch("")}
            placeholder={isZh ? "搜索任务、模型或状态" : "Search tasks, models or status"}
            value={search}
          />
          <SegmentedControl
            aria-label={isZh ? "筛选对话" : "Filter tasks"}
            className="codex-filter-segmented"
            fullWidth
            itemClassName="codex-filter-tab"
            onChange={(nextFilter) => setFilter(nextFilter)}
            options={[
              { label: isZh ? "全部" : "All", hint: taskHints.all, value: "all" as const },
              { label: groupLabels.running, hint: taskHints.running, value: "active" as const },
              { label: taskStatus.completed, hint: taskHints.completed, value: "completed" as const }
            ]}
            size="sm"
            value={filter}
          />
        </div>

        {readyInitTasks.length > 1 ? (
          <ForgeButton variant="secondary" size="sm"
            className="codex-batch-run-btn"
            disabled={readyInitTasks.some(task => busyTaskIds.has(task.id))}
            onClick={() => void onRunAll()}
            type="button"
          >
            {isZh
              ? `并行执行 ${readyInitTasks.length} 个待办`
              : `Run ${readyInitTasks.length} Queued`}
          </ForgeButton>
        ) : null}
      </div>

      <ForgeList className="codex-thread-list" variant="nav">
        {visibleCount === 0 ? (
          <div className="codex-thread-empty">
            {search.trim() || filter !== "all" ? <MascotCue variant="search" /> : null}
            <p>
              {search.trim()
                ? (isZh ? "没有匹配的任务，请更换关键词或清空搜索。" : "No matching tasks. Try another keyword or clear the search.")
                : filter !== "all"
                  ? (isZh ? "此分类下没有任务。选择「全部」查看所有任务。" : "No tasks in this view. Select All to see every task.")
                  : isComposingNew
                    ? (isZh ? "还没有任务，在右侧输入目标即可开始。" : "No tasks yet. Describe a goal on the right to start.")
                    : (isZh ? "还没有任务。点击「新建任务」开始。" : "No tasks yet. Select New Task to begin.")}
            </p>
          </div>
        ) : (
          groups.flatMap(({ key, items, automations: groupAutomations }) => [
            <h3 className="thread-group-heading" key={key}>
              {groupLabels[key]}<span>{items.length + groupAutomations.length}</span>
            </h3>,
            ...groupAutomations.map((automation) => (
              <div className="thread-row" key={`automation:${automation.id}`}>
                <ForgeListItem
                  className="codex-thread-item codex-thread-item--automation"
                  onSelect={() => onSelectAutomation?.(automation.id)}
                  selected={false}
                  leading={
                    <span
                      className="thread-harness thread-harness--automation"
                      role="img"
                      aria-label={isZh ? "自动化任务" : "Automation"}
                    >
                      <WorkspaceIcon name="history" />
                    </span>
                  }
                  title={automation.config.name}
                  titleTooltip={`${automation.config.name} · ${isZh ? "定时任务执行中" : "Scheduled automation running"}`}
                  trailing={
                    <span className="thread-state">
                      <StatusBeacon size="sm" pulse tone="info" />
                      {isZh ? "定时执行中" : "Scheduled"}
                    </span>
                  }
                />
              </div>
            )),
            ...items.map((task) => {
              const isSelected = !isComposingNew && selectedTask?.id === task.id;
              const primary = task.collaborators?.[0];
              const model = choices.get(primary ? choiceId(primary) : getChoiceIdFromTask(task));
              const brand = task.localCliPreset || primary?.localCliPreset || model?.localCliPreset || model?.modelProvider;
              const summary = renderTaskModelSummary(task);
              return (
                <div className="thread-row" key={task.id}>
                  <ForgeListItem
                    className="codex-thread-item"
                    onSelect={() => onSelect(task.id)}
                    selected={isSelected}
                    leading={
                      <span className="thread-harness" role="img" aria-label={summary}>
                        <ModelLogo brand={brand} fallback={<WorkspaceIcon name={task.executorType === "local-cli" ? "terminal" : "globe"} />} />
                      </span>
                    }
                    title={task.title}
                    titleTooltip={`${task.title} · ${summary}`}
                    trailing={
                      <span className="thread-state">
                        <StatusBeacon size="sm" pulse={task.status === "running"} tone={getStatusTone(task.status)} />
                        {statuses[task.status]}
                      </span>
                    }
                  />
                  {task.mode === "direct" && task.status !== "running" && (
                    <IconButton className="thread-delete" variant="danger" disabled={busyTaskIds.has(task.id)}
                      aria-label={`${labels.remove} · ${task.title}`} data-forge-hint={`${labels.remove} · ${labels.removeHint}`}
                      onClick={() => void onDelete(task)}>
                      <WorkspaceIcon name="trash" />
                    </IconButton>
                  )}
                </div>
              );
            })
          ])
        )}
      </ForgeList>
      {visibleCount > 0 && (
        <div className="thread-summary" role="status" aria-label={labels.statusSummary}>
          {(["running", "failed", "pending_acceptance", "init", "completed", "cancelled"] as const).map(status => {
            const count =
              filteredTasks.filter(task => task.status === status).length +
              (status === "running" ? visibleRunningAutomations.length : 0);
            return count > 0 && (
              <span key={status}><StatusBeacon size="sm" tone={getStatusTone(status)} />{labels.summary[status]} {count}</span>
            );
          })}
        </div>
      )}
      {onQuickSelectModel ? (
        <TaskQuotaDock
          isZh={isZh}
          modelChoices={modelChoices}
          selectedModelIds={selectedModelIds}
          quotas={localCliQuotas}
          refreshing={refreshingLocalCliQuotas}
          onQuickSelect={onQuickSelectModel}
          onRefresh={onRefreshLocalCliQuotas}
        />
      ) : null}
    </aside>
  );
}
