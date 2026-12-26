import type { AutomationEntry, Task } from "@forge/sdk";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { TaskList, useTaskList } from "./TaskList";

it("reads task bodies only for nonempty searches within the selected status", () => {
  const readBody = vi.fn((id: string) => "Forge " + id);
  const tasks = (["running", "completed"] as const).map((status): Task => ({
    id: status, projectId: "p", requirementId: "r", sourceItemId: status,
    title: "Build", get body() { return readBody(status); },
    dependsOn: [], executorType: "local-cli", executorLabel: "CLI", mode: "direct",
    status, deletedAt: null, createdAt: "2026-01-01", updatedAt: "2026-01-01"
  }));
  const results: string[][] = [];
  function Probe() {
    const list = useTaskList(tasks);
    results.push(list.filteredTasks.map(task => task.id));
    if (results.length === 1) {
      list.setFilter("active");
      list.setSearch("   ");
    }
    if (results.length === 2) list.setSearch("  fOrGe ");
    return null;
  }
  renderToStaticMarkup(<Probe />);
  expect(results).toEqual([["running", "completed"], ["running"], ["running"]]);
  expect(readBody.mock.calls).toEqual([["running"]]);
});

it("finds a task by its number, translated state, or displayed model", () => {
  const task: Task = {
    id: "first", taskNumber: 1234567890, projectId: "p", requirementId: "r", sourceItemId: "first",
    title: "Build", body: "", dependsOn: [], executorType: "model-api", executorLabel: "API",
    collaborators: ["Alpha", "Beta"].map(label => ({
      id: label, label, executorType: "model-api" as const, role: null
    })),
    status: "pending_acceptance", deletedAt: null, createdAt: "2026-01-01", updatedAt: "2026-01-01"
  };
  for (const [locale, query] of [["zh", "待确认"], ["en", "Awaiting confirmation"],
    ["zh", "1234567890"], ["en", "beta"]] as const) {
    function Probe() {
      const list = useTaskList([task], locale);
      if (!list.search) list.setSearch(query);
      return <span>{list.filteredTasks.length}</span>;
    }
    expect(renderToStaticMarkup(<Probe />)).toBe("<span>1</span>");
  }
});

it("limits batch execution to visible queued tasks without rescanning modes", () => {
  const readMode = vi.fn(() => "direct" as const);
  const first: Task = {
    id: "first", projectId: "p", requirementId: "r", sourceItemId: "first",
    title: "Build", body: "", dependsOn: [], executorType: "local-cli", executorLabel: "CLI",
    status: "init", deletedAt: null, createdAt: "2026-01-01", updatedAt: "2026-01-01",
    get mode() { return readMode(); }
  };
  const second: Task = { ...first, id: "second", title: "测试", updatedAt: "2026-01-02" };
  const tasks: Task[] = [first, second, { ...second, id: "workflow", mode: "workflow" }];
  const updated: Task[] = [first, { ...second, status: "completed" }];
  readMode.mockClear();
  const queues: string[][] = [];

  function Probe() {
    const list = useTaskList(queues.length === 3 ? updated : tasks);
    queues.push(list.readyInitTasks.map(task => task.id));
    if (queues.length === 1) list.setSearch("测试");
    if (queues.length === 2) list.setFilter("completed");
    if (queues.length === 3) list.setSearch("");
    return <span>{list.filteredTasks.map(task => task.id).join(",")}</span>;
  }

  expect(renderToStaticMarkup(<Probe />)).toBe("<span>second</span>");
  expect(queues).toEqual([["second", "first"], ["second"], [], []]);
  expect(readMode).toHaveBeenCalledTimes(2);
});

it("shows running automations in the left task list even without direct tasks", () => {
  const runningAutomation: AutomationEntry = {
    id: "auto-1",
    projectId: "p",
    enabled: true,
    nextAt: "2026-12-28T01:00:00.000Z",
    unread: 0,
    running: true,
    runs: [],
    config: {
      name: "早间巡检",
      goal: "检查构建状态",
      intervalMinutes: 60,
      modelConfigId: null,
      mode: "review",
      notify: "changes"
    }
  };
  function Harness() {
    const list = useTaskList([], "zh");
    return (
      <TaskList
        busyTaskIds={new Set()}
        isComposingNew
        isZh
        list={list}
        modelChoices={[]}
        onDelete={async () => {}}
        onNew={() => {}}
        onRunAll={() => {}}
        onSelect={() => {}}
        runningAutomations={[runningAutomation]}
        selectedTask={null}
      />
    );
  }
  const html = renderToStaticMarkup(<Harness />);
  expect(html).toContain("进行中");
  expect(html).toContain("早间巡检");
  expect(html).toContain("定时执行中");
});
