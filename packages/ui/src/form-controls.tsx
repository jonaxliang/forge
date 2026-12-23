import { forwardRef, useRef, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { CloseIcon } from "./dialog.js";
import { ForgeButton } from "./controls.js";
import { SelectFallback } from "./select-fallback.js";

export function ForgeSelect({
  className = "",
  renderOptionIcon,
  ...props
}: ComponentPropsWithoutRef<"select"> & { renderOptionIcon?: (value: string) => ReactNode }) {
  if (!props.multiple && !props.size && (renderOptionIcon ||
    (typeof window !== "undefined" && !window.CSS?.supports?.("appearance", "base-select")))) {
    return <SelectFallback {...props} className={className} renderOptionIcon={renderOptionIcon} />;
  }
  return <select {...props} className={`forge-select ${className}`.trim()} />;
}

type InputProps = Omit<ComponentPropsWithoutRef<"input">, "type">;

export const ForgeForm = forwardRef<HTMLFormElement, ComponentPropsWithoutRef<"form">>(
  function ForgeForm(props, ref) {
    return <form {...props} ref={ref} data-forge-form="" />;
  }
);

export const ForgeInput = forwardRef<HTMLInputElement, ComponentPropsWithoutRef<"input">>(
  function ForgeInput({ className = "", ...props }, ref) {
    return <input {...props} ref={ref} className={`forge-input ${className}`.trim()} />;
  }
);

export const ForgeTextarea = forwardRef<HTMLTextAreaElement, ComponentPropsWithoutRef<"textarea">>(
  function ForgeTextarea({ className = "", ...props }, ref) {
    return <textarea {...props} ref={ref} className={`forge-textarea ${className}`.trim()} />;
  }
);

export function ForgeSearch({
  onClear, clearLabel, ...props
}: InputProps & { onClear: () => void; clearLabel: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <span className="forge-search">
      <ForgeInput {...props} ref={input} type="search" />
      {props.value && !props.disabled && !props.readOnly ? (
        <ForgeButton
          variant="custom"
          className="forge-search__clear"
          aria-label={clearLabel}
          onClick={() => {
            onClear();
            input.current?.focus();
          }}
        >
          <CloseIcon />
        </ForgeButton>
      ) : null}
    </span>
  );
}

export function ForgeProgress(props: ComponentPropsWithoutRef<"progress">) {
  return <progress {...props} className={`forge-progress ${props.className ?? ""}`.trim()} />;
}

export function ForgeDetails(props: ComponentPropsWithoutRef<"details">) {
  return <details {...props} data-forge-details="" />;
}

export function ForgeSummary({
  marker = true, ...props
}: ComponentPropsWithoutRef<"summary"> & { marker?: boolean }) {
  return <summary {...props} data-forge-marker={marker || undefined} />;
}

export function ForgeCheckbox({ className = "", ...props }: InputProps) {
  return <input {...props} type="checkbox" className={`forge-checkbox ${className}`.trim()} />;
}

export function ForgeNumberInput({ className = "", ...props }: InputProps) {
  return <input {...props} type="number" className={`forge-number ${className}`.trim()} />;
}

export function ForgeFileInput({ className = "", ...props }: InputProps) {
  return <input {...props} type="file" className={`forge-file ${className}`.trim()} />;
}
