import type { ButtonHTMLAttributes, ReactNode } from "react";
import { StatusBeacon, type StatusBadgeTone } from "./status-badge.js";

export type ExecutorProtocolKind =
  | "local-cli"
  | "model-api"
  | "handoff"
  | "parallel";

export type ExecutorBadgeProps = {
  label: string;
  icon?: ReactNode;
  kind?: ExecutorProtocolKind;
  protocolTag?: string;
  ready?: boolean;
  running?: boolean;
  size?: "sm" | "md";
  appearance?: "chip" | "inline";
  showBeacon?: boolean;
  active?: boolean;
  showChevron?: boolean;
  className?: string;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children">;

function defaultProtocolTag(kind: ExecutorProtocolKind): string {
  switch (kind) {
    case "local-cli":
      return "CLI";
    case "model-api":
      return "API";
    case "handoff":
      return "CHAIN";
    case "parallel":
      return "SYNC";
  }
}

export function ExecutorBadge({
  label,
  icon,
  kind = "local-cli",
  protocolTag,
  ready = true,
  running = false,
  size = "sm",
  appearance = "chip",
  showBeacon,
  active = false,
  showChevron = false,
  className = "",
  onClick,
  disabled,
  type = "button",
  ...rest
}: ExecutorBadgeProps) {
  const tone: StatusBadgeTone = running
    ? "info"
    : ready
      ? "success"
      : "neutral";
  const resolvedTag = protocolTag ?? defaultProtocolTag(kind);
  const classes = [
    "forge-executor-badge",
    `forge-executor-badge--${appearance}`,
    `forge-executor-badge--${size}`,
    active ? "is-active" : "",
    onClick ? "is-interactive" : "",
    className
  ]
    .filter(Boolean)
    .join(" ");

  const shouldShowBeacon = showBeacon ?? appearance === "chip";
  const content = (
    <>
      {shouldShowBeacon ? (
        <StatusBeacon pulse={running} size="sm" tone={tone} />
      ) : null}
      {icon ?? (resolvedTag ? (
        <span aria-hidden="true" className="forge-executor-badge__tag">
          {resolvedTag}
        </span>
      ) : null)}
      <span className="forge-executor-badge__label">{label}</span>
      {showChevron ? (
        <span aria-hidden="true" className="forge-executor-badge__chevron">
          ▾
        </span>
      ) : null}
    </>
  );

  if (onClick) {
    return (
      <button
        className={classes}
        disabled={disabled}
        onClick={onClick}
        type={type}
        {...rest}
      >
        {content}
      </button>
    );
  }

  return <span className={classes}>{content}</span>;
}
