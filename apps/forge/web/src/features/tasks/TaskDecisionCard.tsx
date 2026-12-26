import { useState } from "react";
import { ForgeButton, ForgeInput, StatusBadge } from "@forge/ui";
import { getMessages } from "../../i18n";
import {
  buildRecommendedSelections,
  countAnsweredQuestions,
  formatDecisionReply,
  toggleDecisionOption,
  type DecisionNoteMap,
  type DecisionQuestion,
  type DecisionSelectionMap,
  type ParsedDecisionPrompt
} from "./decision-cards";

type TaskDecisionCardProps = {
  prompt: ParsedDecisionPrompt;
  locale: "zh" | "en";
  disabled?: boolean;
  onFillComposer?: (reply: string) => void;
  onSubmit: (reply: string) => void;
};

export function TaskDecisionCard({
  prompt,
  locale,
  disabled = false,
  onFillComposer,
  onSubmit
}: TaskDecisionCardProps) {
  const copy = getMessages(locale).taskDecisions;
  const { questions } = prompt;
  const [selections, setSelections] = useState<DecisionSelectionMap>({});
  const [customNotes, setCustomNotes] = useState<DecisionNoteMap>({});
  const [openCustomIds, setOpenCustomIds] = useState<Record<string, boolean>>({});

  const recommendedSelections = buildRecommendedSelections(questions);
  const hasRecommended = Object.keys(recommendedSelections).length > 0;
  const answeredCount = countAnsweredQuestions(questions, selections, customNotes);
  const allAnswered = answeredCount === questions.length;
  const replyText = formatDecisionReply(questions, selections, customNotes, locale);
  const hasAnyInput = replyText.length > 0;

  function toggleOption(question: DecisionQuestion, key: string) {
    if (disabled) return;
    setSelections((current) => toggleDecisionOption(current, question, key));
  }

  function applyRecommended() {
    if (disabled) return;
    setSelections(recommendedSelections);
  }

  function clearAll() {
    if (disabled) return;
    setSelections({});
    setCustomNotes({});
  }

  return (
    <section
      aria-label={copy.title}
      className="forge-decision-card"
      data-testid="task-decision-card"
    >
      <header className="forge-decision-head">
        <div className="forge-decision-head-left">
          <span className="forge-decision-title">{copy.title}</span>
          <StatusBadge
            showBeacon={false}
            tone={allAnswered ? "success" : answeredCount > 0 ? "info" : "warning"}
          >
            {copy.progress(answeredCount, questions.length)}
          </StatusBadge>
        </div>
        <div className="forge-decision-head-actions">
          {hasRecommended ? (
            <ForgeButton
              disabled={disabled}
              onClick={applyRecommended}
              size="xs"
              type="button"
              variant="secondary"
            >
              {copy.selectRecommended}
            </ForgeButton>
          ) : null}
          {hasAnyInput ? (
            <ForgeButton
              disabled={disabled}
              onClick={clearAll}
              size="xs"
              type="button"
              variant="ghost"
            >
              {copy.clearAll}
            </ForgeButton>
          ) : null}
        </div>
      </header>

      <div className="forge-decision-questions">
        {questions.map((question) => {
          const selectedKeys = selections[question.id] ?? [];
          const noteValue = customNotes[question.id] ?? "";
          const showCustomInput = Boolean(openCustomIds[question.id] || noteValue);

          return (
            <div className="forge-decision-question" key={question.id}>
              <div className="forge-decision-question-head">
                <span className="forge-decision-index">{question.index}</span>
                <span className="forge-decision-question-title">{question.title}</span>
                {question.multiSelect ? (
                  <StatusBadge showBeacon={false} tone="neutral">
                    {copy.multiSelectTag}
                  </StatusBadge>
                ) : null}
              </div>

              {question.context ? (
                <p className="forge-decision-context">{question.context}</p>
              ) : null}

              <div
                aria-label={question.title}
                className="forge-decision-options"
                role="group"
              >
                {question.options.map((option) => {
                  const isSelected = selectedKeys.includes(option.key);
                  return (
                    <ForgeButton
                      aria-pressed={isSelected}
                      className={`forge-decision-option${isSelected ? " is-selected" : ""}${
                        option.recommended ? " is-recommended" : ""
                      }`}
                      disabled={disabled}
                      key={option.key}
                      onClick={() => toggleOption(question, option.key)}
                      type="button"
                      variant="custom"
                    >
                      <span className="forge-decision-option-key">{option.key}</span>
                      <span className="forge-decision-option-body">
                        <span className="forge-decision-option-top">
                          <span className="forge-decision-option-label">{option.label}</span>
                          {option.recommended ? (
                            <span className="forge-decision-rec-tag">
                              {copy.recommendedTag}
                            </span>
                          ) : null}
                        </span>
                        {option.description ? (
                          <span className="forge-decision-option-desc">
                            {option.description}
                          </span>
                        ) : null}
                      </span>
                    </ForgeButton>
                  );
                })}
              </div>

              <div className="forge-decision-custom">
                {showCustomInput ? (
                  <ForgeInput
                    aria-label={`${question.title} - ${copy.customTrigger}`}
                    className="forge-decision-custom-input"
                    disabled={disabled}
                    onChange={(event) =>
                      setCustomNotes((current) => ({
                        ...current,
                        [question.id]: event.target.value
                      }))
                    }
                    placeholder={copy.customPlaceholder}
                    type="text"
                    value={noteValue}
                  />
                ) : (
                  <ForgeButton
                    className="forge-decision-custom-toggle"
                    disabled={disabled}
                    onClick={() =>
                      setOpenCustomIds((current) => ({
                        ...current,
                        [question.id]: true
                      }))
                    }
                    size="xs"
                    type="button"
                    variant="ghost"
                  >
                    + {copy.customTrigger}
                  </ForgeButton>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <footer className="forge-decision-footer">
        <span className="forge-decision-hint">
          {hasAnyInput
            ? copy.readyHint(answeredCount, questions.length)
            : copy.emptyHint}
        </span>
        <div className="forge-decision-footer-actions">
          {onFillComposer ? (
            <ForgeButton
              disabled={disabled || !hasAnyInput}
              onClick={() => {
                if (hasAnyInput) onFillComposer(replyText);
              }}
              size="sm"
              type="button"
              variant="secondary"
            >
              {copy.fillInput}
            </ForgeButton>
          ) : null}
          <ForgeButton
            disabled={disabled || !hasAnyInput}
            onClick={() => {
              if (hasAnyInput) onSubmit(replyText);
            }}
            size="sm"
            type="button"
            variant="ember"
          >
            {copy.submit}
          </ForgeButton>
        </div>
      </footer>
    </section>
  );
}
