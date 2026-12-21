import { describe, expect, it } from "vitest";
import {
  buildExitEvaluationPrompt,
  buildRetryContextBlock,
  parseExitEvaluationResponse
} from "../index.js";

describe("exit evaluator helpers", () => {
  it("parses fenced JSON verdict", () => {
    const verdict = parseExitEvaluationResponse(
      'Here is my review:\n```json\n{"passed": false, "summary": "Tests failed", "failedCriteria": ["All tests pass"], "feedback": "Fix division by zero"}\n```'
    );

    expect(verdict).toEqual({
      passed: false,
      summary: "Tests failed",
      failedCriteria: ["All tests pass"],
      feedback: "Fix division by zero"
    });
  });

  it("builds evaluation prompt and retry context block", () => {
    const prompt = buildExitEvaluationPrompt({
      taskTitle: "Add divide",
      taskBody: "Support division",
      nodeId: "implement",
      nodeType: "code",
      criteria: ["All tests pass"],
      output: "Implemented divide",
      verifyResults: [
        {
          command: "pnpm test",
          exitCode: 1,
          passed: false,
          stdout: "",
          stderr: "Expected 2, received NaN",
          durationMs: 120
        }
      ]
    });

    expect(prompt.prompt).toContain("pnpm test");

    const retry = buildRetryContextBlock({
      attempt: 2,
      maxRetries: 2,
      retryInstruction: "Fix failing tests",
      verifyResults: [
        {
          command: "pnpm test",
          exitCode: 1,
          passed: false,
          stdout: "",
          stderr: "Expected 2, received NaN",
          durationMs: 120
        }
      ],
      evaluation: {
        passed: false,
        summary: "Test assertion failed",
        failedCriteria: ["All tests pass"],
        feedback: "Handle zero divisor"
      }
    });

    expect(retry).toContain("Attempt 2 of 3");
    expect(retry).toContain("Expected 2, received NaN");
    expect(retry).toContain("Handle zero divisor");
  });
});
