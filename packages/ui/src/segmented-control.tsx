import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

const useIndicatorEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export type SegmentedOption<T extends string = string> = {
  value: T;
  label: ReactNode;
  hint?: string;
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

/** @internal */
export function animateSegmentSelection(previous: HTMLSpanElement | null, next: HTMLSpanElement | null) {
  if (!previous || previous === next || !previous.isConnected) return;

  const source = previous.firstElementChild;
  const target = next?.firstElementChild;
  const canSlide = typeof target?.animate === "function" &&
    window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches;
  // Sample the in-flight bar before cancelling it on a rapid reversal.
  const from = canSlide && source?.getBoundingClientRect();
  previous.getAnimations?.({ subtree: true }).forEach((animation) => animation.cancel());
  if (!from || !from.width || !next || !target) return;

  const to = target.getBoundingClientRect();
  if (!to.width) return;
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top - to.top;
  const distance = Math.hypot(dx, dy);
  if (distance < 0.5) return;

  const rebound = Math.min(0.05, 4 / distance);
  const pose = (fraction: number, stretch: number) =>
    `translate(${dx * fraction}px, ${dy * fraction}px) scaleX(${stretch})`;
  target.animate([
    { transform: pose(1, from.width / to.width), easing: "ease-in" },
    { transform: pose(0.55, 1 + Math.min(Math.abs(dx) / 90, 1.5)), offset: 0.28, easing: "ease-out" },
    { transform: pose(-rebound, 0.9), offset: 0.7, easing: "ease-in-out" },
    { transform: pose(0, 1) }
  ], 340);

  const rightward = dx < 0 || (dx === 0 && dy < 0);
  next.animate([
    { backgroundPosition: rightward ? "100% 50%" : "0% 50%" },
    { backgroundPosition: rightward ? "0% 50%" : "100% 50%" }
  ], { delay: 60, duration: 320, easing: "ease-out" });
}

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
  const indicator = useRef<HTMLSpanElement>(null);
  const previous = useRef<HTMLSpanElement | null>(null);
  useIndicatorEffect(() => {
    const next = hidden ? null : indicator.current;
    animateSegmentSelection(previous.current, next);
    previous.current = next;
  });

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
            data-forge-hint={option.hint}
            disabled={option.disabled}
            key={option.value}
            onClick={() => onChange(option.value)}
            type="button"
          >
            <span
              aria-hidden="true"
              className="forge-segmented__indicator"
              ref={isActive ? indicator : undefined}
            >
              <span />
            </span>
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
