import type { ComponentPropsWithoutRef } from "react";
import { ForgeSelect } from "@forge/ui";
import { ModelLogo } from "./ModelLogo";
import { WorkspaceIcon } from "./WorkspaceIcon";

function executorIcon(value: string) {
  if (value === "model-api") return <WorkspaceIcon name="plug" />;
  return <ModelLogo brand={value.split(":")[1]} fallback={<WorkspaceIcon name="terminal" />} />;
}

export function ExecutorSelect({ options, value, ...props }: Pick<ComponentPropsWithoutRef<"select">, "onChange" | "onInput"> & {
  options: { label: string; value: string }[];
  value: string;
}) {
  const selected = options.find(option => option.value === value) ?? options[0];
  return (
    <span className="executor-select">
      <ForgeSelect {...props} value={value} renderOptionIcon={executorIcon}>
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </ForgeSelect>
      {selected && executorIcon(selected.value)}
    </span>
  );
}
