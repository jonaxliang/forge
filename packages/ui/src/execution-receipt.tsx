import type { ReactNode } from "react";
import { ForgeHint, useHint } from "./hint.js";
import { StatusBeacon, type StatusBadgeTone } from "./status-badge.js";

export type DiagnosticCalloutProps = {
  title?: ReactNode;
  message: string;
  tone?: "danger" | "warning";
  action?: ReactNode;
  className?: string;
};

export function DiagnosticCallout({
  title,
  message,
  tone = "danger",
  action,
  className = ""
}: DiagnosticCalloutProps) {
  return (
    <div
      className={`forge-diagnostic forge-diagnostic--${tone}${
        className ? ` ${className}` : ""
      }`}
      role="alert"
    >
      <div className="forge-diagnostic__header">
        <div className="forge-diagnostic__title">
          <StatusBeacon size="sm" tone={tone} />
          <span>{title}</span>
        </div>
        {action ? <div className="forge-diagnostic__action">{action}</div> : null}
      </div>
      <pre className="forge-diagnostic__code">{message}</pre>
    </div>
  );
}

export type ReceiptMetric = {
  label: string;
  hint?: string;
  value: ReactNode;
  mono?: boolean;
};

function Metric({ label, hint, value, mono }: ReceiptMetric) {
  const { trigger, tooltip } = useHint(hint);
  return (
    <div className="forge-receipt__metric" {...trigger}>
      <dt>{label}</dt>
      <dd className={mono ? "is-mono" : undefined}>{value}{tooltip}</dd>
    </div>
  );
}

export type ExecutionReceiptProps = {
  "aria-label"?: string;
  eyebrow?: string;
  strategyLabel?: string;
  strategyHint?: string;
  tone?: StatusBadgeTone;
  running?: boolean;
  metrics?: ReceiptMetric[];
  badge?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
};

export function ExecutionReceipt({
  "aria-label": ariaLabel,
  eyebrow = "EXECUTION RECEIPT",
  strategyLabel,
  strategyHint,
  tone = "neutral",
  running = false,
  metrics = [],
  badge,
  actions,
  children,
  className = ""
}: ExecutionReceiptProps) {
  return (
    <section
      aria-label={ariaLabel}
      className={`forge-receipt forge-receipt--${tone}${
        className ? ` ${className}` : ""
      }`}
    >
      <header className="forge-receipt__header">
        <div className="forge-receipt__identity">
          <StatusBeacon pulse={running} size="sm" tone={tone} />
          <span className="forge-receipt__eyebrow">{eyebrow}</span>
          {strategyLabel ? (
            <ForgeHint className="forge-receipt__strategy" hint={strategyHint}>{strategyLabel}</ForgeHint>
          ) : null}
        </div>
        {metrics.length > 0 ? (
          <dl className="forge-receipt__metrics">
            {metrics.map((metric, idx) => (
              <Metric key={`${metric.label}-${idx}`} {...metric} />
            ))}
          </dl>
        ) : null}
        {badge ? <div className="forge-receipt__badge">{badge}</div> : null}
      </header>

      {children ? <div className="forge-receipt__body">{children}</div> : null}

      {actions ? <footer className="forge-receipt__actions">{actions}</footer> : null}
    </section>
  );
}
