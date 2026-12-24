import type { AnalyticsData, TaskStatus } from "@forge/sdk";

function counts() {
  return { requirements: 0, tasks: 0, completed: 0, tokens: null as number | null };
}

export function summarize(data: AnalyticsData, days: number, project: string, today = new Date()) {
  const dates = Array.from({ length: days }, (_, i) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - days + 1 + i));
  const daily = dates.map(date => ({ ...counts(), date }));
  const byDate = new Map(daily.map(day => [day.date.getTime(), day]));
  const projects = new Map<string | null, ReturnType<typeof counts>>();
  const models = new Map<string | undefined, number>();
  const statuses = new Map<TaskStatus, number>();
  const totals = counts();
  const delivery = { settled: 0, accepted: 0, first: 0, elapsed: 0, timed: 0,
    tokens: 0 as number | null, costUsd: 0 as number | null };

  function groups(id: string | null, at: string) {
    if (project && id !== project) return [];
    const day = byDate.get(new Date(at).setHours(0, 0, 0, 0));
    if (!day) return [];
    const row = projects.get(id) ?? counts();
    projects.set(id, row);
    return [totals, row, day];
  }

  for (const item of data.requirements) {
    for (const row of groups(item.projectId, item.createdAt)) row.requirements++;
  }
  for (const task of data.tasks) {
    const rows = groups(task.projectId, task.createdAt);
    if (!rows.length) continue;
    statuses.set(task.status, (statuses.get(task.status) ?? 0) + 1);
    const record = task.delivery;
    if (record && record.attempts && ["completed", "failed", "cancelled"].includes(task.status)) {
      delivery.settled++;
      for (const key of ["tokens", "costUsd"] as const) {
        const value = record[key];
        delivery[key] = delivery[key] === null || value === null ? null : delivery[key] + value;
      }
      if (task.status === "completed") {
        delivery.accepted++;
        if (record.runs === 1 && record.retries === 0 && record.lastFinishedAt) delivery.first++;
        const elapsed = Date.parse(record.lastFinishedAt ?? "") - Date.parse(task.createdAt);
        if (elapsed >= 0) {
          delivery.elapsed += elapsed;
          delivery.timed++;
        }
      }
    }
    for (const row of rows) {
      row.tasks++;
      if (task.status === "completed") row.completed++;
    }
  }
  for (const item of data.usage) {
    const rows = groups(item.projectId, item.at);
    if (!rows.length) continue;
    const model = item.model?.trim() || undefined;
    models.set(model, (models.get(model) ?? 0) + item.total);
    for (const row of rows) row.tokens = (row.tokens ?? 0) + item.total;
  }
  return {
    totals, daily, statuses, delivery,
    models: [...models].sort((a, b) => b[1] - a[1]),
    projects: [...projects].sort(([, a], [, b]) =>
      (b.tokens ?? -1) - (a.tokens ?? -1) || b.tasks - a.tasks || b.requirements - a.requirements)
  };
}
