import { ForgeButton, ForgeInput } from "@forge/ui";
import type { TaskCollaborationMode } from "@forge/sdk";
import type { ModelChoice } from "./task-models";
import { ModelLogo } from "../../shared/components/ModelLogo";

export function AgentTeam({
  models, mode, pair, isZh, roles, onRole, onMove
}: {
  models: ModelChoice[];
  mode: TaskCollaborationMode;
  pair: boolean;
  isZh: boolean;
  roles: Record<string, string>;
  onRole: (id: string, role: string) => void;
  onMove: (index: number, direction: -1 | 1) => void;
}) {
  const parallel = mode === "parallel";
  const hint = pair
    ? isZh ? "第一位执行，第二位独立评审。" : "The first agent implements. The second reviews."
    : parallel
      ? isZh ? "各自提出方案，由第一位 Agent 对比汇总。" : "Agents propose independently. The first compares and synthesizes."
      : isZh ? "依次交接成果，最后一位负责审查并交付。" : "Each agent builds on the previous output. The last reviews and delivers.";
  return (
    <div className="agent-team">
      <p>{hint}</p>
      {models.map((model, index) => {
        const duty = parallel
          ? index === 0 ? (isZh ? "提案并汇总" : "Propose & synthesize") : (isZh ? "独立提案" : "Propose")
          : index === 0 ? (isZh ? "执行" : "Execute")
            : index === models.length - 1 ? (isZh ? "评审" : "Review") : (isZh ? "完善" : "Refine");
        return (
          <div className="agent-member" key={model.id}>
            <span><strong><ModelLogo brand={model.localCliPreset ?? model.modelProvider} />{index + 1}. {model.label}</strong> · {duty}</span>
            {!pair && <ForgeInput
              aria-label={isZh ? `${model.label} 的分工` : `Focus for ${model.label}`}
              placeholder={isZh ? "指定关注点（可选）" : "Focus (optional)"}
              value={roles[model.id] ?? ""}
              onChange={event => onRole(model.id, event.target.value)}
              onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }}
            />}
            <div>
              {([-1, 1] as const).map(direction => (
                <ForgeButton key={direction} size="xs" variant="ghost"
                  aria-label={`${direction === -1 ? (isZh ? "上移" : "Move up") : (isZh ? "下移" : "Move down")} ${model.label}`}
                  disabled={index + direction < 0 || index + direction >= models.length}
                  onClick={() => onMove(index, direction)} type="button">
                  {direction === -1 ? "↑" : "↓"}
                </ForgeButton>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
