import { describe, expect, it } from "vitest";
import {
  buildExitEvaluationPrompt,
  buildRetryContextBlock,
  parseExitEvaluationResponse
} from "../index.js";

describe("exit evaluator helpers", () => {
  it("shares identical logs per prompt without merging different logs with the same truncated prefix", () => {
    const prefix = "common ".repeat(300);
    const verifyResults = ["a", "b", "c"].map((command, index) => ({
      command, exitCode: index + 1, passed: false, durationMs: 1,
      stdout: index === 1 ? prefix + "x" : "",
      stderr: index === 1 ? "" : prefix + (index ? "y" : "x")
    }));
    const { prompt } = buildExitEvaluationPrompt({
      taskTitle: "test", taskBody: "verify", nodeId: "n", nodeType: "code",
      criteria: ["passes"], output: "done", verifyResults
    });
    expect(JSON.parse(prompt).verifyCommandResults).toEqual([
      expect.objectContaining({ stderr: expect.stringContaining("[truncated]") }),
      expect.objectContaining({ stdout: { ref: "verifyCommandResults[0].stderr" } }),
      expect.objectContaining({ stderr: expect.stringContaining("[truncated]") })
    ]);
    const retry = buildRetryContextBlock({ attempt: 2, maxRetries: 2, verifyResults });
    expect(retry).toContain("stdout: same as #1 stderr");
    expect(retry).toContain("Command: b (exitCode=2)");
    expect(retry.match(/\[truncated\]/g)).toHaveLength(2);
  });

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

  it("preserves trailing stack traces and rescues middle error lines when truncating long verification logs", () => {
    const header = "RUN v2.1.8 /workspace\n";
    const passingBefore = "✓ src/ok-before.test.ts (10 tests)\n".repeat(50);
    const middleFailure = "FAIL src/math.test.ts > divide > throws TypeError: division failed\n";
    const passingAfter = "✓ src/ok-after.test.ts (10 tests)\n".repeat(50);
    const tailStack = "AssertionError: expected 42 to equal 0\n    at src/math.test.ts:88:12\nTest Files 1 failed | 100 passed";
    const longStdout = header + passingBefore + middleFailure + passingAfter + tailStack;

    const retry = buildRetryContextBlock({
      attempt: 2,
      maxRetries: 2,
      verifyResults: [
        {
          command: "pnpm test",
          exitCode: 1,
          passed: false,
          stdout: longStdout,
          stderr: "",
          durationMs: 2500
        }
      ]
    });

    expect(retry).toContain("RUN v2.1.8 /workspace");
    expect(retry).toContain("FAIL src/math.test.ts > divide > throws TypeError: division failed");
    expect(retry).toContain("AssertionError: expected 42 to equal 0");
    expect(retry).toContain("at src/math.test.ts:88:12");
    expect(retry).toContain("...[truncated]");
  });
});
