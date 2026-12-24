import { useEffect, useState } from "react";
import { getAnalytics, type AnalyticsData, type Project } from "@forge/sdk";
import { ForgeAlert, ForgeButton, ForgeField, ForgeSelect, SegmentedControl, SurfacePanel } from "@forge/ui";
import { getMessages, type Locale } from "../../i18n";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";
import { summarize } from "./analytics";

export function AnalyticsPanel({ projects, locale }: { projects: Project[]; locale: Locale }) {
  const messages = getMessages(locale);
  const t = messages.analytics;
  const [data, setData] = useState<AnalyticsData | null>();
  const [reload, setReload] = useState(0);
  const [project, setProject] = useState("");
  const [days, setDays] = useState("7");
  const [metric, setMetric] = useState<string>();
  const [hover, setHover] = useState<number>();
  useEffect(() => {
    let active = true;
    getAnalytics().then(result => { if (active) setData(result); },
      () => { if (active) setData(null); });
    return () => { active = false; };
  }, [reload]);

  if (data === undefined) return <p role="status">{t.loading}</p>;
  if (!data) return <ForgeAlert tone="danger" action={<ForgeButton onClick={() => {
    setData(undefined);
    setReload(reload + 1);
  }}>{t.retry}</ForgeButton>}>{t.error}</ForgeAlert>;

  const summary = summarize(data, Number(days), project);
  const { totals, daily, models, statuses, delivery } = summary;
  const { accepted, settled, timed, costUsd } = delivery;
  const tokens = (metric ?? (totals.tokens === null ? "work" : "tokens")) === "tokens";
  const peak = Math.max(1, ...daily.map(day => tokens ? day.tokens ?? 0 : Math.max(day.requirements, day.tasks)));
  const number = (n: number | null) => n === null ? t.missing : n.toLocaleString(locale);
  const date = (d: Date) => d.toLocaleDateString(locale, { month: "numeric", day: "numeric" });
  const percent = (value: number, total: number) => total ? (value / total).toLocaleString(locale, {
    style: "percent", maximumFractionDigits: 1
  }) : "—";
  const selected = daily[hover ?? -1] ?? daily[daily.length - 1]!;
  const names = new Map(projects.map(p => [p.id, p.name]));
  const metrics = [
    ["tokens", t.tokens, number(totals.tokens)],
    ["requirements", t.requirements, number(totals.requirements)],
    ["checklist", t.tasks, number(totals.tasks)],
    ["done", t.rate, percent(totals.completed, totals.tasks)]
  ] as const;

  return <section id="settings-analytics" className="analytics" aria-label={t.title}>
    <header>
      <h3>{t.title}</h3>
      <ForgeField label={t.project} htmlFor="analytics-project">
        <ForgeSelect id="analytics-project" value={project} onChange={e => setProject(e.target.value)}>
          <option value="">{t.all}</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </ForgeSelect>
      </ForgeField>
      <ForgeField label={t.period}>
        <SegmentedControl aria-label={t.period} value={days} onChange={setDays}
          options={[{ value: "7", label: t.week }, { value: "30", label: t.month }]} />
      </ForgeField>
    </header>
    <SurfacePanel className="analytics-metrics">
      {metrics.map(([icon, label, value]) => <div key={icon}>
        <span><WorkspaceIcon name={icon} />{label}</span>
        <strong>{value}</strong>
      </div>)}
    </SurfacePanel>
    {!summary.projects.length ? <ForgeAlert>{t.noActivity}</ForgeAlert> : <>
      {settled > 0 && <section aria-label={t.delivery}>
        <h4>{t.delivery} · {accepted} / {settled}</h4>
        <SurfacePanel className="analytics-metrics">
          <div><span>{t.perAccepted}</span><strong>{number(accepted && delivery.tokens !== null
            ? Math.round(delivery.tokens / accepted) : null)}</strong></div>
          <div><span>{t.perCost}</span><strong>{accepted && costUsd !== null
            ? "$" + (costUsd / accepted).toFixed(4) : t.missing}</strong></div>
          <div><span>{t.meanTime}</span><strong>{timed
            ? number(Math.round(delivery.elapsed / timed / 100) / 10) + " s" : t.missing}</strong></div>
          <div><span>{t.firstPass}</span><strong>{percent(delivery.first, settled)}</strong></div>
        </SurfacePanel>
        <p>{t.deliveryNote}</p>
      </section>}
      <div className="analytics-grid">
        <SurfacePanel>
          <header>
            <h4><WorkspaceIcon name="trend" />{t.trend}</h4>
            <SegmentedControl aria-label={t.metric} size="sm" value={tokens ? "tokens" : "work"}
              onChange={setMetric} options={[{ value: "tokens", label: t.usage }, { value: "work", label: t.work }]} />
          </header>
          {tokens && totals.tokens === null ? <p>{t.noUsage}</p> : <>
            <div className="analytics-key">
              {date(selected.date)}
              <span>{tokens ? t.usage : t.requirements} <b>{number(tokens ? selected.tokens : selected.requirements)}</b></span>
              {!tokens && <span>{t.tasks} <b>{selected.tasks}</b></span>}
            </div>
            <div className="analytics-plot">
              <div className="analytics-scale" aria-hidden="true"><span>{number(peak)}</span><span>0</span></div>
              <div className="analytics-chart" onMouseLeave={() => setHover(undefined)} onBlur={() => setHover(undefined)}>
              {daily.map((day, index) => {
                const label = date(day.date) + " · " + (tokens ? t.usage + " " + number(day.tokens)
                  : t.requirements + " " + day.requirements + " · " + t.tasks + " " + day.tasks);
                return <div key={index} tabIndex={0} role="img" aria-label={label}
                  onFocus={() => setHover(index)} onMouseEnter={() => setHover(index)}
                  onClick={() => setHover(index)}>
                  {(tokens ? [day.tokens] : [day.requirements, day.tasks]).map((value, i) =>
                    <i key={i} style={{ height: ((value ?? 0) / peak * 100) + "%" }} />)}
                </div>;
              })}
              </div>
              <div className="analytics-axis">
                {[daily[0]!, daily[Math.floor(daily.length / 2)]!, daily[daily.length - 1]!].map(day =>
                  <span key={day.date.getTime()}>{date(day.date)}</span>)}
              </div>
            </div>
          </>}
        </SurfacePanel>
        <SurfacePanel>
          <h4><WorkspaceIcon name="checklist" />{t.status}</h4>
          {!statuses.size && <p>—</p>}
          {[...statuses].sort((a, b) => b[1] - a[1]).map(([status, count]) =>
            <div className="analytics-row" key={status} data-status={status}>
              <span>{messages.taskStatus[status]}</span>
              <b><small>{percent(count, totals.tasks)}</small>{number(count)}</b>
              <div><i style={{ width: count / totals.tasks * 100 + "%" }} /></div>
            </div>)}
        </SurfacePanel>
      </div>
      <div className="analytics-grid">
        <SurfacePanel>
          <h4><WorkspaceIcon name="folder" />{t.ranking}</h4>
          <div className="analytics-table"><table>
            <thead><tr>{[t.project, t.requirements, t.tasks, t.completed, t.rate, t.usage].map(label =>
              <th key={label}>{label}</th>)}</tr></thead>
            <tbody>{summary.projects.map(([id, row]) => <tr key={id ?? ""}>
              <th scope="row">{id && names.get(id) || t.unassigned}</th>
              <td data-label={t.requirements}>{row.requirements}</td>
              <td data-label={t.tasks}>{row.tasks}</td>
              <td data-label={t.completed}>{row.completed}</td>
              <td data-label={t.rate}>
                <span className="analytics-completion">
                  {percent(row.completed, row.tasks)}
                  {row.tasks > 0 && <span aria-hidden="true">
                    <i style={{ width: row.completed / row.tasks * 100 + "%" }} />
                  </span>}
                </span>
              </td>
              <td data-label={t.usage}>{number(row.tokens)}</td>
            </tr>)}</tbody>
          </table></div>
        </SurfacePanel>
        <SurfacePanel>
          <h4><WorkspaceIcon name="artifacts" />{t.models}</h4>
          {!models.length && <p>{t.noUsage}</p>}
          {models.map(([model, count]) => <div className="analytics-row" key={model ?? ""}>
            <span>{model || t.unknown}</span>
            <b>{!!totals.tokens && <small>{percent(count, totals.tokens)}</small>}{number(count)}</b>
            <div><i style={{ width: count / (totals.tokens || 1) * 100 + "%" }} /></div>
          </div>)}
        </SurfacePanel>
      </div>
    </>}
    <small>{t.note}</small>
  </section>;
}
