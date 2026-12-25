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
            <BlackCatMark mood="collab" />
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
          <BlackCatMark mood={mood} />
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
            <BlackCatMark mood="collab" />
          </div>
        ) : null}
      </div>
    </div>
  );
}

type CompanionMood = "dispatching" | "purring" | "listening" | "collab" | "idle";

function BlackCatMark({ mood = "idle" }: { mood?: CompanionMood }) {
  const hammerTransform =
    mood === "dispatching"
      ? "rotate(-16 90 52)"
      : mood === "purring"
        ? "rotate(24 90 52)"
        : mood === "listening"
          ? "rotate(6 90 52)"
          : "rotate(14 90 52)";

  return (
    <svg aria-hidden="true" className="forge-cat-svg" viewBox="0 0 120 92">
      <g className="forge-cat-body-group">
        <path
          fill="#101015"
          stroke="#55555c"
          strokeWidth="1.25"
          d="M17 34 19 10Q19 6 23 9L37 19Q44 17 52 19L66 9Q70 6 70 11L71 34
             Q71 47 60 54Q69 63 69 76H76C102 76 106 43 91 43
             C83 43 82 54 90 54A5 5 0 0 1 90 64C68 64 69 32 91 32
             C121 32 116 87 76 87H19Q13 87 14 81Q15 67 28 54Q17 47 17 34Z"
        />
        <g className="forge-cat-hammer" transform={hammerTransform}>
          <rect x="87" y="18" width="6.5" height="40" rx="2.6" fill="#fff0c8" />
          <path
            fill="#101015"
            stroke="#55555c"
            strokeWidth="1.15"
            d="M80 12H100Q103 12 103 15V20Q103 22 101 22H78Q75 22 76 19L78 14Q78.5 12 80 12Z"
          />
        </g>
        <path
          d="M84 51C84 58 91 61 95 55"
          fill="none"
          stroke="#101015"
          strokeLinecap="round"
          strokeWidth="7.5"
        />
        {mood === "purring" ? (
          <path
            className="forge-cat-eyes"
            fill="none"
            stroke="#ffcf70"
            strokeLinecap="round"
            strokeWidth="2.8"
            d="M29 38Q34 31 39 38M49 38Q54 31 59 38"
          />
        ) : mood === "listening" ? (
          <g className="forge-cat-eyes">
            <ellipse cx="34" cy="36.5" rx="4.4" ry="4.9" fill="#ffcf70" />
            <ellipse cx="54" cy="36.5" rx="4.4" ry="4.9" fill="#ffcf70" />
            <circle cx="35.3" cy="34.8" r="1.4" fill="#fff5d6" />
            <circle cx="55.3" cy="34.8" r="1.4" fill="#fff5d6" />
          </g>
        ) : mood === "dispatching" ? (
          <path
            className="forge-cat-eyes"
            fill="#ffcf70"
            d="M28 33.5L39.5 36.2V38.8C39.5 41.5 29 41.5 28 36.5ZM60 33.5L48.5 36.2V38.8C48.5 41.5 59 41.5 60 36.5Z"
          />
        ) : (
          <path
            className="forge-cat-eyes"
            fill="#ffcf70"
            d="M29 33Q39 32 39 40Q29 41 29 33M59 33Q49 32 49 40Q59 41 59 33"
          />
        )}
        <path d="M41.5 43.5h5L44 46.5Z" fill="#ff8940" />
      </g>
    </svg>
  );
}
