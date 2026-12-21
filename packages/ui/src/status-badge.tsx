import type { ReactNode } from "react";

export type StatusBadgeTone =
  | "neutral"
  | "success"
  | "info"
  | "warning"
  | "danger"
  | "ember";

export type StatusBeaconProps = {
  tone?: StatusBadgeTone;
  pulse?: boolean;
  size?: "sm" | "md";
  className?: string;
};

export function StatusBeacon({
  tone = "neutral",
  pulse = false,
  size = "md",
  className = ""
}: StatusBeaconProps) {
  return (
    <span
      aria-hidden="true"
      className={`forge-beacon forge-beacon--${tone} forge-beacon--${size}${
        pulse ? " is-pulsing" : ""
      }${className ? ` ${className}` : ""}`}
    >
      <span className="forge-beacon__core" />
    </span>
  );
}

export type StatusBadgeProps = {
  children: ReactNode;
  tone?: StatusBadgeTone;
  pulse?: boolean;
  showBeacon?: boolean;
  className?: string;
};

export function StatusBadge({
  children,
  tone = "neutral",
  pulse = false,
  showBeacon = true,
  className = ""
}: StatusBadgeProps) {
  return (
    <span
      className={`forge-status-badge forge-status-badge--${tone}${
        className ? ` ${className}` : ""
      }`}
    >
      {showBeacon ? (
        <StatusBeacon pulse={pulse || tone === "info"} size="sm" tone={tone} />
      ) : null}
      <span className="forge-status-badge__label">{children}</span>
    </span>
  );
}
