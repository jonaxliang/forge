import { StatusBeacon } from "@forge/ui";
import { ModelLogo } from "../../shared/components/ModelLogo";
import type { ModelChoice } from "./task-models";

export function TaskModelIcon({ choice, order }: { choice: ModelChoice; order?: number }) {
  return <>
    {order && <span className="codex-order-badge">{order}</span>}
    <ModelLogo brand={choice.localCliPreset ?? choice.modelProvider}
      fallback={!order && choice.ready && <StatusBeacon size="sm" tone="success" />} />
    {!order && !choice.ready && <StatusBeacon size="sm" tone="neutral" />}
  </>;
}
