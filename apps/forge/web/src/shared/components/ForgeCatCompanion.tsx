import { ForgeButton } from "@forge/ui";
import { useState } from "react";
import type { TaskCollaborationMode } from "@forge/sdk";

type ForgeCatCompanionProps = {
  collaborationMode: TaskCollaborationMode;
  isFocused: boolean;
  isSubmitting: boolean;
  isZh: boolean;
  modelCount: number;
  promptLength: number;
};

export function ForgeCatCompanion({
  collaborationMode,
  isFocused,
  isSubmitting,
  isZh,
  modelCount,
  promptLength
}: ForgeCatCompanionProps) {
  const [isPurring, setIsPurring] = useState(false);

  const isMultiModel = collaborationMode !== "single" && modelCount >= 2;
  const isListening = isFocused || promptLength > 0;
  const mood: "dispatching" | "purring" | "listening" | "collab" | "idle" =
    isSubmitting
      ? "dispatching"
      : isPurring
        ? "purring"
        : isListening
          ? "listening"
          : isMultiModel
            ? "collab"
            : "idle";

  const statusText = (() => {
    if (isSubmitting) {
      return isZh ? "开炉锻造中..." : "Forging task...";
    }
    if (isPurring) {
      return isZh ? "喵~ 随时待命" : "Purr~ Ready to forge";
    }
    if (isMultiModel) {
      if (collaborationMode === "smart") return isZh ? "智能分配" : "Smart routing";
      if (collaborationMode === "development") return isZh ? "并行开发" : "Parallel development";
      return collaborationMode === "parallel"
        ? isZh
          ? `${modelCount} 只黑猫工匠已就位 · 并行出方案`
          : `${modelCount} cats ready · parallel mode`
        : isZh
          ? `${modelCount} 只黑猫工匠已就位 · 接力打磨`
          : `${modelCount} cats ready · handoff mode`;
    }
    if (isListening) {
      return isZh ? "正在认真听你的任务..." : "Listening closely...";
    }
    return isZh ? "轻点黑猫打个招呼" : "Click the Forge cat";
  })();

  const sideCatCount = isMultiModel ? Math.min(modelCount - 1, 2) : 0;

  return (
    <div
      className={`forge-cat-stage mood-${mood}`}
      data-testid="forge-cat-companion"
    >
      {/* Floating ambient ember sparks */}
      <div className="forge-ember-field" aria-hidden="true">
        <span className="forge-spark spark-1" />
        <span className="forge-spark spark-2" />
        <span className="forge-spark spark-3" />
        <span className="forge-spark spark-4" />
        <span className="forge-spark spark-5" />
      </div>

      {/* Interactive speech pill */}
      <div className={`forge-cat-bubble${isPurring || isSubmitting || isMultiModel ? " is-visible" : ""}`}>
        <span className="forge-cat-bubble-dot" />
        <span>{statusText}</span>
      </div>

      {/* Black Cat Workshop Row */}
      <div className="forge-cat-row">
        {sideCatCount >= 1 ? (
          <div
            className="forge-mini-cat is-left"
            aria-hidden="true"
            data-forge-hint={isZh ? "协作黑猫伙伴" : "Collaborating Cat"}
          >
            <BlackCatMark />
          </div>
        ) : null}

        {sideCatCount >= 1 ? (
          <span
            className={`forge-cat-link-beam${
              collaborationMode === "parallel" ? " is-parallel" : ""
            }`}
            aria-hidden="true"
          />
        ) : null}

        <ForgeButton variant="custom"
          aria-label={
            isZh ? "Forge 熔炉黑猫助手（点击互动）" : "Forge Black Cat companion"
          }
          className="forge-cat-avatar-btn"
          onClick={() => {
            setIsPurring(true);
            window.setTimeout(() => setIsPurring(false), 1800);
          }}
          type="button"
        >
          <span className="forge-cat-aura" aria-hidden="true" />
          <BlackCatMark purring={isPurring} />
        </ForgeButton>

        {sideCatCount >= 2 ? (
          <span
            className={`forge-cat-link-beam${
              collaborationMode === "parallel" ? " is-parallel" : ""
            }`}
            aria-hidden="true"
          />
        ) : null}

        {sideCatCount >= 2 ? (
          <div
            className="forge-mini-cat is-right"
            aria-hidden="true"
            data-forge-hint={isZh ? "协作黑猫伙伴" : "Collaborating Cat"}
          >
            <BlackCatMark />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function BlackCatMark({ purring = false }: { purring?: boolean }) {
  return (
    <svg aria-hidden="true" className="forge-cat-svg" viewBox="0 0 120 92">
      <g className="forge-cat-body-group">
        <path
          fill="#000"
          stroke="#55555c"
          strokeWidth="1.25"
          d="M17 34 19 10Q19 6 23 9L37 19Q44 17 52 19L66 9Q70 6 70 11L71 34
             Q71 47 60 54Q69 63 69 76H76C102 76 106 43 91 43
             C83 43 82 54 90 54A5 5 0 0 1 90 64C68 64 69 32 91 32
             C121 32 116 87 76 87H19Q13 87 14 81Q15 67 28 54Q17 47 17 34Z"
        />
        <path
          className="forge-cat-eyes"
          fill="#ffad58"
          d={purring
            ? "M29 38Q34 29 39 38Q34 35 29 38M49 38Q54 29 59 38Q54 35 49 38"
            : "M29 33Q39 32 39 40Q29 41 29 33M59 33Q49 32 49 40Q59 41 59 33"}
        />
      </g>
    </svg>
  );
}
