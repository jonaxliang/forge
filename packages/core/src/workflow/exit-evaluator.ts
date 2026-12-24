import { z } from "zod";

export const verifyCommandResultSchema = z.object({
  command: z.string(),
  exitCode: z.number().int(),
  passed: z.boolean(),
  stdout: z.string(),
  stderr: z.string(),
  durationMs: z.number().int().min(0)
});

export type VerifyCommandResult = z.infer<typeof verifyCommandResultSchema>;

export const exitEvaluationResultSchema = z.object({
  passed: z.boolean(),
  summary: z.string(),
  failedCriteria: z.array(z.string()).default([]),
  feedback: z.string().default("")
});

export type ExitEvaluationResult = z.infer<typeof exitEvaluationResultSchema>;

export type NodeVerificationRecord = {
  attempt: number;
  verifyCommands: VerifyCommandResult[];
  evaluation: ExitEvaluationResult | null;
  checkedAt: string;
};

const DIAGNOSTIC_LINE_PATTERN =
  /\b(?:error|fail(?:ed|ure)?|err!|exception|assert(?:ion)?(?:error)?|expected|received|TS\d{4,5}|syntaxerror|typeerror|referenceerror|cannot find)\b|^\s*(?:FAIL|ERR!|✕|×)\b/i;

export function excerptVerificationLog(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }

  const headBudget = Math.max(40, Math.floor(maxLength * 0.25));
  const tailBudget = Math.max(60, Math.floor(maxLength * 0.6));
  if (headBudget + tailBudget >= value.length) {
    const split = Math.max(1, Math.floor(maxLength * 0.35));
    return `${value.slice(0, split)}\n...[truncated]\n${value.slice(-(maxLength - split))}`;
  }

  const diagBudget = Math.max(0, maxLength - headBudget - tailBudget);
  const middle = value.slice(headBudget, value.length - tailBudget);
  const rescued: string[] = [];
  if (diagBudget > 0) {
    const seen = new Set<string>();
    let used = 0;
    for (const rawLine of middle.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed || !DIAGNOSTIC_LINE_PATTERN.test(trimmed)) continue;
      const line = trimmed.length > 240 ? `${trimmed.slice(0, 240)}...` : trimmed;
      if (seen.has(line)) continue;
      const cost = (rescued.length ? 1 : 0) + line.length;
      if (used + cost > diagBudget) break;
      seen.add(line);
      rescued.push(line);
      used += cost;
    }
  }

  const head = value.slice(0, headBudget);
  const tail = value.slice(-tailBudget);
  return [head, ...(rescued.length ? [rescued.join("\n")] : []), "...[truncated]", tail].join("\n");
}

function verificationLogs(limit: number) {
  const sources = new Map<string, string>();
  return (value: string, path: string) => {
    const ref = sources.get(value);
    if (ref) return { ref };
    if (value.length >= 64) sources.set(value, path);
    return excerptVerificationLog(value, limit);
  };
}

export function buildExitEvaluationPrompt(input: {
  taskTitle: string;
  taskBody: string;
  nodeId: string;
  nodeType: string;
  nodeDescription?: string;
  criteria: string[];
  output: string;
  verifyResults: VerifyCommandResult[];
}): { system: string; prompt: string } {
  const system = [
    "You are an independent Forge Workflow Evaluator.",
    "Evaluate whether the Workflow Node output satisfies ALL exit criteria and verification results.",
    "Be strict and factual. Do not invent missing evidence.",
    'Return ONLY valid JSON matching: {"passed": boolean, "summary": string, "failedCriteria": string[], "feedback": string}.'
  ].join(" ");

  const log = verificationLogs(2000);
  const prompt = JSON.stringify(
    {
      task: {
        title: input.taskTitle,
        body: input.taskBody
      },
      node: {
        id: input.nodeId,
        type: input.nodeType,
        description: input.nodeDescription ?? ""
      },
      exitCriteria: input.criteria,
      verifyCommandResults: input.verifyResults.map((result, index) => ({
        command: result.command,
        exitCode: result.exitCode,
        passed: result.passed,
        stdout: log(result.stdout, `verifyCommandResults[${index}].stdout`),
        stderr: log(result.stderr, `verifyCommandResults[${index}].stderr`)
      })),
      nodeOutput: truncateText(input.output, 12000)
    }
  );

  return { system, prompt };
}

export function parseExitEvaluationResponse(rawText: string): ExitEvaluationResult {
  const candidate = extractJsonObject(rawText);

  if (!candidate) {
    return {
      passed: false,
      summary: "Evaluator did not return valid JSON verdict",
      failedCriteria: ["Evaluator response could not be parsed"],
      feedback: truncateText(rawText.trim(), 1000)
    };
  }

  try {
    const parsed = JSON.parse(candidate);
    const validated = exitEvaluationResultSchema.safeParse(parsed);

    if (validated.success) {
      return validated.data;
    }

    return {
      passed: false,
      summary: "Evaluator JSON missed required fields",
      failedCriteria: [validated.error.issues[0]?.message ?? "Invalid evaluator verdict"],
      feedback: truncateText(rawText.trim(), 1000)
    };
  } catch {
    return {
      passed: false,
      summary: "Evaluator returned malformed JSON",
      failedCriteria: ["Malformed evaluator JSON"],
      feedback: truncateText(rawText.trim(), 1000)
    };
  }
}

export function buildRetryContextBlock(input: {
  attempt: number;
  maxRetries: number;
  retryInstruction?: string;
  verifyResults?: VerifyCommandResult[];
  evaluation?: ExitEvaluationResult | null;
  humanFeedback?: string | null;
  errorMessage?: string | null;
}): string {
  const lines: string[] = [
    `[Retry Context — Attempt ${input.attempt} of ${input.maxRetries + 1}]`
  ];

  if (input.retryInstruction?.trim()) {
    lines.push(`Retry Instruction: ${input.retryInstruction.trim()}`);
  }

  if (input.errorMessage?.trim()) {
    lines.push(`Previous Execution Error: ${input.errorMessage.trim()}`);
  }

  if (input.humanFeedback?.trim()) {
    lines.push(`Human Review Feedback: ${input.humanFeedback.trim()}`);
  }

  const failedChecks = (input.verifyResults ?? []).filter((result) => !result.passed);
  if (failedChecks.length > 0) {
    lines.push("Failed Deterministic Verification Commands:");
    const log = verificationLogs(1200);
    for (const [index, check] of failedChecks.entries()) {
      lines.push(`- Command: ${check.command} (exitCode=${check.exitCode}) [#${index + 1}]`);
      for (const stream of ["stderr", "stdout"] as const) {
        if (!check[stream].trim()) continue;
        const content = log(check[stream], `#${index + 1} ${stream}`);
        lines.push(`  ${stream}: ${typeof content === "string" ? content : "same as " + content.ref}`);
      }
    }
  }

  if (input.evaluation && !input.evaluation.passed) {
    lines.push(`Evaluator Summary: ${input.evaluation.summary}`);
    if (input.evaluation.failedCriteria.length > 0) {
      lines.push(
        `Failed Exit Criteria:\n${input.evaluation.failedCriteria
          .map((criterion) => `- ${criterion}`)
          .join("\n")}`
      );
    }
    if (input.evaluation.feedback.trim()) {
      lines.push(`Evaluator Feedback: ${input.evaluation.feedback.trim()}`);
    }
  }

  lines.push("Fix all issues listed above and produce the updated complete deliverable.");

  return lines.join("\n");
}

function extractJsonObject(text: string): string | null {
  const trimmed = text.trim();

  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    return trimmed;
  }

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    const inner = fenced[1].trim();
    if (inner.startsWith("{") && inner.endsWith("}")) {
      return inner;
    }
  }

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");

  if (start !== -1 && end > start) {
    return trimmed.slice(start, end + 1);
  }

  return null;
}

function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, maxLength)}\n...[truncated]`;
}
