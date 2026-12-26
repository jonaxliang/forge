import type { ComponentPropsWithoutRef } from "react";
import { ForgeSelect } from "@forge/ui";
import { ModelLogo } from "./ModelLogo";
import { WorkspaceIcon } from "./WorkspaceIcon";

type SelectOption = {
  label: string;
  value: string;
  executorType?: "local-cli" | "model-api";
  brand?: string;
};

export function ExecutorSelect({
  options,
  value,
  emptyLabel,
  ...props
}: Pick<ComponentPropsWithoutRef<"select">, "onChange" | "onInput" | "disabled" | "aria-label"> & {
  options: SelectOption[];
  value: string;
  emptyLabel?: string;
}) {
  const selected = options.find((option) => option.value === value) ?? options[0];

  function renderIcon(optionValue: string) {
    const option = options.find((item) => item.value === optionValue);
    if (option) {
      return (
        <ModelLogo
          brand={option.brand}
          fallback={
            <WorkspaceIcon
              name={option.executorType === "model-api" ? "plug" : "terminal"}
            />
          }
        />
      );
    }
    if (optionValue === "model-api") {
      return <WorkspaceIcon name="plug" />;
    }
    return (
      <ModelLogo
        brand={optionValue.split(":")[1]}
        fallback={<WorkspaceIcon name="terminal" />}
      />
    );
  }

  return (
    <span className="executor-select">
      <ForgeSelect
        {...props}
        disabled={props.disabled || options.length === 0}
        value={selected?.value ?? ""}
        renderOptionIcon={renderIcon}
      >
        {options.length > 0 ? (
          options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))
        ) : (
          <option value="">{emptyLabel ?? "—"}</option>
        )}
      </ForgeSelect>
      {selected ? renderIcon(selected.value) : <WorkspaceIcon name="plug" />}
    </span>
  );
}
