import type { ReactNode } from "react";

export type SegmentedOption<T extends string = string> = {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
  disabled?: boolean;
};

export type SegmentedControlProps<T extends string = string> = {
  options: readonly SegmentedOption<T>[];
  value: T | null;
  onChange: (next: T) => void;
  "aria-label": string;
  size?: "sm" | "md";
  tone?: "ember" | "neutral";
  fullWidth?: boolean;
  selectionAttr?: "aria-pressed" | "aria-current";
  className?: string;
  itemClassName?: string;
  hidden?: boolean;
};

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  "aria-label": ariaLabel,
  size = "md",
  tone = "neutral",
  fullWidth = false,
  selectionAttr = "aria-pressed",
  className = "",
  itemClassName = "",
  hidden
}: SegmentedControlProps<T>) {
  const trackClasses = [
    "forge-segmented",
    `forge-segmented--${size}`,
    `forge-segmented--${tone}`,
    fullWidth ? "forge-segmented--full" : "",
    className
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      aria-label={ariaLabel}
      className={trackClasses}
      hidden={hidden}
      role="group"
    >
      {options.map((option) => {
        const isActive = value === option.value;
        const btnClasses = [
          "forge-segmented__item",
          itemClassName,
          isActive ? "is-active" : ""
        ]
          .filter(Boolean)
          .join(" ");

        return (
          <button
            aria-current={
              selectionAttr === "aria-current"
                ? isActive
                  ? "page"
                  : undefined
                : undefined
            }
            aria-pressed={
              selectionAttr === "aria-pressed" ? isActive : undefined
            }
            className={btnClasses}
            disabled={option.disabled}
            key={option.value}
            onClick={() => onChange(option.value)}
            type="button"
          >
            {option.icon ? (
              <span aria-hidden="true" className="forge-segmented__icon">
                {option.icon}
              </span>
            ) : null}
            <span className="forge-segmented__label">{option.label}</span>
            {option.badge !== undefined && option.badge !== null ? (
              <span className="forge-segmented__badge">{option.badge}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
