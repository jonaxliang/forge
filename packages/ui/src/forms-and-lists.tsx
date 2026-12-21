import type { HTMLAttributes, KeyboardEvent, ReactNode } from "react";
import { CloseIcon } from "./dialog.js";
import { IconButton } from "./controls.js";
import { StatusBeacon, type StatusBadgeTone } from "./status-badge.js";

/* --- 1. ForgeField (Primer-style FormControl wrapper) --- */

export type ForgeFieldProps = {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  helperText?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
};

export function ForgeField({
  label,
  htmlFor,
  hint,
  helperText,
  error,
  children,
  className = ""
}: ForgeFieldProps) {
  return (
    <div
      className={`forge-field${error ? " is-error" : ""}${
        className ? ` ${className}` : ""
      }`}
    >
      <div className="forge-field__label-row">
        {htmlFor ? (
          <label className="forge-field__label" htmlFor={htmlFor}>
            {label}
          </label>
        ) : (
          <span className="forge-field__label">{label}</span>
        )}
        {hint ? <span className="forge-field__hint">{hint}</span> : null}
      </div>
      {children}
      {error ? (
        <p className="forge-field__error" role="alert">
          {error}
        </p>
      ) : helperText ? (
        <p className="forge-field__helper">{helperText}</p>
      ) : null}
    </div>
  );
}

/* --- 2. ForgeAlert (Contextual Inline Banner) --- */

export type ForgeAlertTone = "info" | "success" | "warning" | "danger";

export type ForgeAlertProps = {
  tone?: ForgeAlertTone;
  title?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
  className?: string;
};

export function ForgeAlert({
  tone = "info",
  title,
  children,
  action,
  onDismiss,
  dismissLabel = "Dismiss",
  className = ""
}: ForgeAlertProps) {
  const beaconTone: StatusBadgeTone = tone;
  return (
    <div
      className={`forge-alert forge-alert--${tone}${
        className ? ` ${className}` : ""
      }`}
      role={tone === "danger" || tone === "warning" ? "alert" : "status"}
    >
      <StatusBeacon size="sm" tone={beaconTone} />
      <div className="forge-alert__content">
        {title ? <strong className="forge-alert__title">{title}</strong> : null}
        <div className="forge-alert__text">{children}</div>
      </div>
      {action ? <div className="forge-alert__action">{action}</div> : null}
      {onDismiss ? (
        <IconButton
          aria-label={dismissLabel}
          className="forge-alert__dismiss"
          onClick={onDismiss}
          size="sm"
          variant="ghost"
        >
          <CloseIcon />
        </IconButton>
      ) : null}
    </div>
  );
}

/* --- 3. ForgeList & ForgeListItem (Session / Record List Primitives) --- */

export type ForgeListProps = HTMLAttributes<HTMLDivElement> & {
  variant?: "nav" | "divided";
};

export function ForgeList({
  variant = "nav",
  className = "",
  children,
  ...rest
}: ForgeListProps) {
  return (
    <div
      className={`forge-list forge-list--${variant}${
        className ? ` ${className}` : ""
      }`}
      {...rest}
    >
      {children}
    </div>
  );
}

export type ForgeListItemProps = {
  title: ReactNode;
  titleTooltip?: string;
  leading?: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  selected?: boolean;
  onSelect?: () => void;
  className?: string;
};

export function ForgeListItem({
  title,
  titleTooltip,
  leading,
  subtitle,
  trailing,
  selected = false,
  onSelect,
  className = ""
}: ForgeListItemProps) {
  const interactive = Boolean(onSelect);
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onSelect) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect();
    }
  };

  return (
    <div
      aria-current={selected ? "true" : undefined}
      data-forge-hint={titleTooltip}
      className={`forge-list-item${interactive ? " is-interactive" : ""}${
        selected ? " is-selected" : ""
      }${className ? ` ${className}` : ""}`}
      onClick={onSelect}
      onKeyDown={interactive ? handleKeyDown : undefined}
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
    >
      <div className="forge-list-item__top">
        {leading ? (
          <span className="forge-list-item__leading">{leading}</span>
        ) : null}
        <strong className="forge-list-item__title">{title}</strong>
      </div>
      {subtitle || trailing ? (
        <div className="forge-list-item__meta">
          <div className="forge-list-item__subtitle">{subtitle}</div>
          {trailing ? (
            <div className="forge-list-item__trailing">{trailing}</div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
