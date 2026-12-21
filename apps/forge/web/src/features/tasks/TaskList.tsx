import { useMemo, useState } from "react";
import type { Task } from "@forge/sdk";
import {
  ExecutorBadge,
  ForgeButton,
  ForgeList,
  ForgeListItem,
  ForgeSearch,
  SegmentedControl,
  StatusBadge,
  StatusBeacon
} from "@forge/ui";
import { getStatusTone, getStatusText, getTaskProtocolKind, renderTaskModelSummary } from "./task-presentation";
import { getMessages } from "../../i18n";

type TaskFilter = "all" | "active" | "completed";

function threadGroup(task: Task) {
  if (task.status === "running") return "running";
  if (task.status === "completed" || task.status === "cancelled") return "history";
  return "attention";
}

export function useTaskList(tasks: Task[]) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<TaskFilter>("all");
  const sortedTasks = useMemo(
    () => [...tasks].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [tasks]
  );

  const filteredTasks = useMemo(() => {
    return sortedTasks.filter((task) => {
      if (![task.title, task.body, task.executorLabel, task.status, task.id].join(" ").toLowerCase().includes(search.trim().toLowerCase())) return false;
      if (filter === "all") return true;
      return (filter === "completed") === (threadGroup(task) === "history");
    });
  }, [filter, sortedTasks, search]);
  const readyInitTasks = sortedTasks.filter((task) => task.status === "init" && task.mode === "direct");
  return { search, setSearch, filter, setFilter, sortedTasks, filteredTasks, readyInitTasks };
}

export function TaskList({
  automations,
  isZh, list, isComposingNew, selectedTask, onNew, onSelect, onRunAll
}: {
  automations?: React.ReactNode;
  isZh: boolean;
  list: ReturnType<typeof useTaskList>;
  isComposingNew: boolean;
  selectedTask: Task | null;
  onNew: () => void;
  onSelect: (taskId: string) => void;
  onRunAll: () => void;
}) {
  const { search, setSearch, filter, setFilter, sortedTasks, filteredTasks, readyInitTasks } = list;
  const labels = getMessages(isZh ? "zh" : "en").taskViews;
  const groups = (["attention", "running", "history"] as const)
    .map(key => ({ key, items: filteredTasks.filter(task => threadGroup(task) === key) }))
    .filter(group => group.items.length > 0);
  return (
    <aside
      className="codex-sidebar"
      aria-label={isZh ? "任务列表" : "Task Threads"}
    >
      <div className="codex-sidebar-top">
        <div className="rail-heading"><strong>{isZh ? "任务" : "Tasks"}</strong><span>{sortedTasks.length}</span></div>
        <ForgeButton variant="custom"
          className={`codex-new-task-btn${isComposingNew ? " is-active" : ""}`}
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
            { label: isZh ? "全部" : "All", value: "all" as const },
            { label: isZh ? "活跃" : "Active", value: "active" as const },
            { label: labels.history, value: "completed" as const }
          ]}
          size="sm"
          value={filter}
        />

        {readyInitTasks.length > 1 ? (
          <ForgeButton variant="custom"
            className="button-secondary codex-batch-run-btn"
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
        {filteredTasks.length === 0 ? (
          <div className="codex-thread-empty">
            <p>
              {search.trim()
                ? (isZh ? "没有匹配的任务，请更换关键词或清空搜索。" : "No matching tasks. Try another keyword or clear the search.")
                : filter !== "all"
                  ? (isZh ? "此分类下没有任务。选择「全部」查看所有任务。" : "No tasks in this view. Select All to see every task.")
                  : (isZh ? "还没有任务。点击「新建任务」开始。" : "No tasks yet. Select New Task to begin.")}
            </p>
          </div>
        ) : (
          groups.flatMap(({ key, items }) => [
            <h3 className="thread-group-heading" key={key}>
              {labels[key]}<span>{items.length}</span>
            </h3>,
            ...items.map((task) => {
              const isSelected = !isComposingNew && selectedTask?.id === task.id;
              const isCollab = (task.collaborators?.length ?? 1) > 1;
              return (
                <ForgeListItem
                  className="codex-thread-item"
                  key={task.id}
                  leading={
                    <StatusBeacon
                      pulse={task.status === "running"}
                      size="sm"
                      tone={getStatusTone(task.status)}
                    />
                  }
                  onSelect={() => onSelect(task.id)}
                  selected={isSelected}
                  subtitle={
                    <ExecutorBadge
                      appearance="inline"
                      className={`codex-thread-model${isCollab ? " is-collab" : ""}`}
                      kind={getTaskProtocolKind(task)}
                      label={renderTaskModelSummary(task)}
                    />
                  }
                  title={task.title}
                  titleTooltip={task.title}
                  trailing={
                    <StatusBadge tone={getStatusTone(task.status)}>
                      {getStatusText(task.status, isZh)}
                    </StatusBadge>
                  }
                />
              );
            })
          ])
        )}
      </ForgeList>
    </aside>
  );
}
