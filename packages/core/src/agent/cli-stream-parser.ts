import { z } from "zod";
import { getLocalCliPreset, type LocalCliPreset, type LocalCliPresetId } from "./local-cli-presets.js";

const dshStepUsage = z.object({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  totalTokens: z.number().int().nonnegative()
});
const dshFinal = z.object({ sessionId: z.string().min(1), text: z.string() });
const agyUsage = z.object({
  input_tokens: z.number().nonnegative().optional(),
  output_tokens: z.number().nonnegative().optional(),
  thinking_tokens: z.number().nonnegative().optional(),
  cache_read_tokens: z.number().nonnegative().optional(),
  total_tokens: z.number().nonnegative().optional()
});
const agyToolInfo = z.object({
  name: z.string().optional(),
  parameters: z.record(z.string(), z.unknown()).optional(),
  output: z.unknown().optional()
});
const agyEvent = z.object({
  event: z.string(),
  model: z.string().optional(),
  conversation_id: z.string().optional(),
  step_update: z.object({
    step_index: z.number().int(), state: z.string(), step_type: z.string(),
    tool_name: z.string().optional(), tool_info: agyToolInfo.optional(),
    text_delta: z.string().optional(),
    thinking_delta: z.string().optional(), thought_delta: z.string().optional(),
    thinking: z.string().optional(), thought: z.string().optional(),
    duration_seconds: z.number().nonnegative().optional(),
    usage: agyUsage.optional()
  }).optional(),
  result: z.object({
    num_turns: z.number().int().optional(), error: z.string().optional(),
    status: z.string(), response: z.string().optional(), conversation_id: z.string().optional(),
    model: z.string().optional(),
    duration_seconds: z.number().nonnegative().optional(),
    usage: agyUsage.optional()
  }).optional()
});

export type ExecutionTraceKind =
  | "tool_call"
  | "command"
  | "file_change"
  | "reasoning"
  | "status";

export type ExecutionTraceStatus = "running" | "succeeded" | "failed";

export type ExecutionTraceItem = {
  usage?: { total: number; model?: string; costUsd?: number };
  id: string;
  kind: ExecutionTraceKind;
  title: string;
  detail?: string;
  output?: string;
  status: ExecutionTraceStatus;
  startedAt?: string;
  finishedAt?: string;
};

export type CliStreamSnapshot = {
  output: string;
  trace: ExecutionTraceItem[];
  sessionId: string | null;
  traceChanged: boolean;
  outputChanged: boolean;
};

const MAX_TRACE_ITEMS = 160;
const MAX_OUTPUT_SNIPPET = 1200;
const MAX_REASONING_SNIPPET = 4000;

function truncateSnippet(value: unknown, maxLen = MAX_OUTPUT_SNIPPET): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen)}…` : trimmed;
}

function summarizeReasoningTitle(text: string, fallback: string): string {
  const firstLine = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[#>*\-\s`]+/, "").replace(/[*_`]+$/g, "").trim())
    .find(Boolean);
  if (!firstLine) {
    return fallback;
  }
  return firstLine.length > 88 ? `${firstLine.slice(0, 88)}…` : firstLine;
}

function stripShellWrapper(command: string): string {
  const trimmed = command.trim();
  const match = /^(?:\/[\w./-]+\/)?(?:ba|z|da)?sh\s+-(?:l?c|cl)\s+(["'])([\s\S]*)\1$/.exec(trimmed);
  if (match?.[2]) {
    return match[2].trim();
  }
  return trimmed;
}

function formatAgyThinkingTitle(thinkingTokens: number, durationSeconds?: number): string {
  const parts = [`Thinking · ${thinkingTokens.toLocaleString()} tokens`];
  if (typeof durationSeconds === "number" && Number.isFinite(durationSeconds) && durationSeconds > 0) {
    parts.push(`${durationSeconds.toFixed(1)}s`);
  }
  return parts.join(" · ");
}

function summarizeAgyTool(
  name: string,
  parameters?: Record<string, unknown>
): { kind: ExecutionTraceKind; title: string; detail?: string } {
  const normalized = name.toLowerCase();
  const pickString = (...keys: string[]) => {
    if (!parameters) return undefined;
    for (const key of keys) {
      const val = parameters[key];
      if (typeof val === "string" && val.trim()) return val.trim();
    }
    return undefined;
  };
  const command = pickString("CommandLine", "command", "Command", "Input");
  const path = pickString(
    "TargetFile",
    "Path",
    "AbsolutePath",
    "DirectoryPath",
    "SearchPath",
    "file_path",
    "path",
    "NotebookPath"
  );
  const query = pickString("Query", "Pattern", "query", "pattern", "Url", "url");

  if (
    normalized === "run_command" ||
    normalized === "send_command_input" ||
    normalized === "command_status" ||
    normalized.includes("shell") ||
    normalized.includes("terminal") ||
    normalized.includes("bash")
  ) {
    return {
      kind: "command",
      title: command ? `${name}: ${command.slice(0, 96)}` : name,
      detail: truncateSnippet(command, 320)
    };
  }

  if (
    normalized === "write_to_file" ||
    normalized === "write_file" ||
    normalized === "edit_file" ||
    normalized === "replace_file_content" ||
    normalized === "multi_replace_file_content" ||
    normalized === "sed_file" ||
    normalized === "notebook_edit"
  ) {
    return {
      kind: "file_change",
      title: path ? `${name}: ${path}` : name,
      detail: path
    };
  }

  const target = path || query || command;
  return {
    kind: "tool_call",
    title: target ? `${name}: ${target.slice(0, 96)}` : name,
    detail: target
  };
}

function serializeToolOutput(output: unknown): string | undefined {
  if (typeof output === "string") {
    return truncateSnippet(output);
  }
  if (output !== undefined && output !== null) {
    try {
      return truncateSnippet(JSON.stringify(output));
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function summarizeClaudeToolTitle(name: string, input: Record<string, unknown> | undefined): {
  kind: ExecutionTraceKind;
  title: string;
  detail?: string;
} {
  const normalized = name.toLowerCase();
  const filePath =
    typeof input?.file_path === "string"
      ? input.file_path
      : typeof input?.path === "string"
        ? input.path
        : undefined;
  const command =
    typeof input?.command === "string" ? input.command : undefined;
  const pattern =
    typeof input?.pattern === "string" ? input.pattern : undefined;
  const query =
    typeof input?.query === "string" ? input.query : undefined;

  if (normalized === "bash" || normalized.includes("shell") || normalized.includes("command")) {
    return {
      kind: "command",
      title: command ? `Bash: ${command.slice(0, 96)}` : name,
      detail: truncateSnippet(command, 320)
    };
  }

  if (
    normalized === "edit" ||
    normalized === "write" ||
    normalized === "multiedit" ||
    normalized === "notebookedit"
  ) {
    return {
      kind: "file_change",
      title: filePath ? `${name}: ${filePath}` : name,
      detail: filePath
    };
  }

  if (normalized === "read" || normalized === "glob" || normalized === "grep") {
    const target = filePath || pattern || query;
    return {
      kind: "tool_call",
      title: target ? `${name}: ${target.slice(0, 96)}` : name,
      detail: target
    };
  }

  const fallbackDetail =
    filePath || command || pattern || query ||
    (input && Object.keys(input).length > 0
      ? truncateSnippet(JSON.stringify(input), 240)
      : undefined);

  return {
    kind: "tool_call",
    title: fallbackDetail ? `${name}: ${fallbackDetail.slice(0, 80)}` : name,
    detail: fallbackDetail
  };
}

function extractTextFromContent(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return "";
  }
  const parts: string[] = [];
  for (const block of content) {
    if (block && typeof block === "object" && (block as { type?: unknown }).type === "text") {
      const text = (block as { text?: unknown }).text;
      if (typeof text === "string" && text) {
        parts.push(text);
      }
    }
  }
  return parts.join("");
}

export class CliStreamAccumulator {
  dshFinished = false;
  dshStarted = false;
  private dshTotals = { input_tokens: 0, output_tokens: 0, total_tokens: 0 };
  private dshIncomplete = false;
  agySucceeded = false;
  missingConversation?: string;
  private agyStarted = false;
  private readonly protocol: LocalCliPreset["streamProtocol"];
  private buffer = "";
  private sessionId: string | null = null;
  private streamedText = "";
  private finalResultText: string | null = null;
  private codexCommentaryFallback: string | null = null;
  private rawFallbackLines: string[] = [];
  private sawStructuredEvent = false;
  private traceOrder: string[] = [];
  private traceById = new Map<string, ExecutionTraceItem>();
  private reasoningRawById = new Map<string, string>();
  private claudeStreamingToolIds = new Map<number, string>();
  private reasoningCounter = 0;
  private observedModels = new Set<string>();

  private noteModel(value: unknown) {
    if (typeof value === "string" && value.trim()) {
      this.observedModels.add(value.trim());
    }
  }

  constructor(presetId: LocalCliPresetId, streamJson = true) {
    this.protocol = streamJson ? getLocalCliPreset(presetId)?.streamProtocol : undefined;
  }

  pushChunk(chunk: string): CliStreamSnapshot {
    const prevOutput = this.getOutput();
    let traceChanged = false;

    if (!this.protocol) {
      this.streamedText += chunk;
      return {
        output: this.getOutput(),
        trace: this.getTrace(),
        sessionId: this.sessionId,
        traceChanged: false,
        outputChanged: this.getOutput() !== prevOutput
      };
    }

    this.buffer += chunk;
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() ?? "";

    for (const line of lines) {
      if (this.processJsonLine(line)) {
        traceChanged = true;
      }
    }

    const nextOutput = this.getOutput();
    return {
      output: nextOutput,
      trace: this.getTrace(),
      sessionId: this.sessionId,
      traceChanged,
      outputChanged: nextOutput !== prevOutput
    };
  }

  flush(): CliStreamSnapshot {
    const prevOutput = this.getOutput();
    let traceChanged = false;

    if (this.buffer.trim()) {
      if (this.protocol) {
        if (this.processJsonLine(this.buffer)) {
          traceChanged = true;
        }
      } else {
        this.streamedText += this.buffer;
      }
      this.buffer = "";
    }

    // Mark any still-running trace items as succeeded once stream closes cleanly
    const now = new Date().toISOString();
    for (const item of this.traceById.values()) {
      if (item.status === "running") {
        item.status = "succeeded";
        item.finishedAt = now;
        traceChanged = true;
      }
    }

    const nextOutput = this.getOutput();
    return {
      output: nextOutput,
      trace: this.getTrace(),
      sessionId: this.sessionId,
      traceChanged,
      outputChanged: nextOutput !== prevOutput
    };
  }

  getOutput(): string {
    if (this.protocol === "dsh") return this.finalResultText ?? this.streamedText;
    if (this.finalResultText !== null && this.finalResultText.trim()) {
      return this.finalResultText;
    }
    if (this.streamedText) {
      return this.streamedText;
    }
    if (this.codexCommentaryFallback && this.codexCommentaryFallback.trim()) {
      return this.codexCommentaryFallback;
    }
    if (!this.sawStructuredEvent && this.rawFallbackLines.length > 0) {
      return this.rawFallbackLines.join("\n");
    }
    return "";
  }

  getTrace(): ExecutionTraceItem[] {
    return this.traceOrder
      .map((id) => this.traceById.get(id))
      .filter((item): item is ExecutionTraceItem => Boolean(item))
      .map((item) => ({ ...item }));
  }

  getSessionId(): string | null {
    return this.sessionId;
  }

  private upsertTraceItem(item: ExecutionTraceItem): boolean {
    const existing = this.traceById.get(item.id);
    if (!existing) {
      this.traceOrder.push(item.id);
      if (this.traceOrder.length > MAX_TRACE_ITEMS) {
        const dropped = this.traceOrder.shift();
        if (dropped) {
          this.traceById.delete(dropped);
          this.reasoningRawById.delete(dropped);
        }
      }
      this.traceById.set(item.id, item);
      return true;
    }

    const merged: ExecutionTraceItem = {
      ...existing,
      ...item,
      startedAt: existing.startedAt ?? item.startedAt,
      detail: item.detail ?? existing.detail,
      output: item.output ?? existing.output
    };
    const changed =
      existing.kind !== merged.kind ||
      existing.title !== merged.title ||
      existing.detail !== merged.detail ||
      existing.output !== merged.output ||
      existing.status !== merged.status ||
      existing.finishedAt !== merged.finishedAt ||
      existing.usage?.total !== merged.usage?.total ||
      existing.usage?.model !== merged.usage?.model ||
      existing.usage?.costUsd !== merged.usage?.costUsd;
    if (!changed) {
      return false;
    }
    this.traceById.set(item.id, merged);
    return true;
  }

  private processJsonLine(rawLine: string): boolean {
    const line = rawLine.trim();
    if (!line) {
      return false;
    }

    let parsed: Record<string, unknown>;
    try {
      const value = JSON.parse(line);
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        this.rawFallbackLines.push(rawLine);
        return false;
      }
      parsed = value as Record<string, unknown>;
    } catch {
      this.rawFallbackLines.push(rawLine);
      return false;
    }

    this.sawStructuredEvent = true;

    if (this.protocol === "dsh") {
      this.noteModel(parsed.model);
      if (parsed.usage && typeof parsed.usage === "object") {
        this.noteModel((parsed.usage as { model?: unknown }).model);
      }
      if (parsed.type !== "session") this.dshStarted = true;
      if (parsed.type === "text" && typeof parsed.text === "string") this.streamedText += parsed.text;
      if (parsed.type === "status" && parsed.phase === "step_end") {
        const usage = dshStepUsage.safeParse(parsed.usage);
        if (!usage.success) this.dshIncomplete = true;
        else {
          this.dshTotals.input_tokens += usage.data.inputTokens;
          this.dshTotals.output_tokens += usage.data.outputTokens;
          this.dshTotals.total_tokens += usage.data.totalTokens;
        }
      }
      if (parsed.type !== "final") return false;
      const final = dshFinal.safeParse(parsed);
      if (!final.success) return false;
      this.dshFinished = true;
      this.sessionId = final.data.sessionId;
      this.finalResultText = final.data.text;
      return !this.dshIncomplete && this.dshTotals.total_tokens > 0 && this.recordUsage({ usage: this.dshTotals });
    }
    if (this.protocol === "agy") {
      const event = agyEvent.safeParse(parsed);
      if (!event.success) return false;
      const { event: kind, model, conversation_id, result, step_update: step } = event.data;
      const now = new Date().toISOString();
      this.noteModel(model);
      if (kind === "init" || kind === "step_update") this.agyStarted = true;
      if (kind === "init" && conversation_id) this.sessionId = conversation_id;
      if (kind === "result" && result) {
        this.noteModel(result.model);
        this.agySucceeded = result.status === "SUCCESS";
        if (!this.agyStarted && result.status === "ERROR" && result.num_turns === 0 &&
            result.error === 'conversation "' + result.conversation_id + '" not found') {
          this.missingConversation = result.conversation_id;
        }
        this.sessionId = result.conversation_id || this.sessionId;
        this.finalResultText = result.response ?? null;
        return this.recordUsage(result);
      }
      if (kind !== "step_update" || !step) return false;
      const status: ExecutionTraceStatus =
        step.state === "ACTIVE" ? "running" : step.state === "DONE" ? "succeeded" : "failed";
      const thinkingId = `thinking-${step.step_index}`;
      const thinkingDelta = step.thinking_delta ?? step.thought_delta;
      const fullThinking = step.thinking ?? step.thought;
      const isThinkingStep =
        step.step_type === "thinking" ||
        step.step_type === "thought" ||
        step.step_type === "reasoning";

      let traceChanged = false;
      if (thinkingDelta || fullThinking || isThinkingStep) {
        const nextRaw = fullThinking ?? `${this.reasoningRawById.get(thinkingId) ?? ""}${thinkingDelta ?? ""}`;
        if (nextRaw.trim()) {
          this.reasoningRawById.set(thinkingId, nextRaw);
          traceChanged =
            this.upsertTraceItem({
              id: thinkingId,
              kind: "reasoning",
              title: summarizeReasoningTitle(nextRaw, "Thinking"),
              output: truncateSnippet(nextRaw, MAX_REASONING_SNIPPET),
              status,
              startedAt: now,
              ...(status !== "running" ? { finishedAt: now } : {})
            }) || traceChanged;
        } else if (isThinkingStep && status === "running") {
          traceChanged =
            this.upsertTraceItem({
              id: thinkingId,
              kind: "reasoning",
              title: "Thinking",
              status: "running",
              startedAt: now
            }) || traceChanged;
        }
        if (isThinkingStep) return traceChanged;
      }

      if (step.step_type === "agent_response") {
        if (step.text_delta) {
          this.streamedText += step.text_delta;
          const activeThinking = this.traceById.get(thinkingId);
          if (activeThinking && activeThinking.status === "running") {
            traceChanged =
              this.upsertTraceItem({
                ...activeThinking,
                status: "succeeded",
                finishedAt: now
              }) || traceChanged;
          }
        } else if (status === "running" && !this.traceById.has(thinkingId)) {
          traceChanged =
            this.upsertTraceItem({
              id: thinkingId,
              kind: "reasoning",
              title: "Thinking",
              status: "running",
              startedAt: now
            }) || traceChanged;
        }
        const thinkingTokens = step.usage?.thinking_tokens ?? 0;
        if (status !== "running" && thinkingTokens > 0) {
          const existingThinking = this.traceById.get(thinkingId);
          const hasText = Boolean(existingThinking?.output?.trim());
          traceChanged =
            this.upsertTraceItem({
              id: thinkingId,
              kind: "reasoning",
              title: hasText
                ? existingThinking!.title
                : formatAgyThinkingTitle(thinkingTokens, step.duration_seconds),
              output: existingThinking?.output,
              status,
              startedAt: existingThinking?.startedAt ?? now,
              finishedAt: now
            }) || traceChanged;
        }
        return traceChanged;
      }

      if (step.step_type !== "tool") return traceChanged;
      const toolName = step.tool_name || step.tool_info?.name || "Tool";
      const summary = summarizeAgyTool(toolName, step.tool_info?.parameters);
      const output = serializeToolOutput(step.tool_info?.output);
      return (
        this.upsertTraceItem({
          id: "tool-" + step.step_index,
          kind: summary.kind,
          title: summary.title,
          detail: summary.detail,
          output,
          status,
          startedAt: now,
          ...(status !== "running" ? { finishedAt: now } : {})
        }) || traceChanged
      );
    }

    if (this.protocol === "claude") {
      return this.handleClaudeEvent(parsed);
    }
    if (this.protocol === "codex") {
      return this.handleCodexEvent(parsed);
    }
    return false;
  }

  private handleClaudeEvent(event: Record<string, unknown>): boolean {
    const now = new Date().toISOString();
    const type = typeof event.type === "string" ? event.type : "";
    let traceChanged = false;

    if (typeof event.session_id === "string" && event.session_id.trim()) {
      this.sessionId = event.session_id.trim();
    }
    this.noteModel(event.model);

    if (type === "stream_event" && event.event && typeof event.event === "object") {
      const inner = event.event as Record<string, unknown>;
      const innerType = typeof inner.type === "string" ? inner.type : "";

      if (innerType === "content_block_start" && inner.content_block && typeof inner.content_block === "object") {
        const block = inner.content_block as Record<string, unknown>;
        const index = typeof inner.index === "number" ? inner.index : -1;
        if (block.type === "tool_use") {
          const toolId =
            typeof block.id === "string" && block.id
              ? block.id
              : `tool-${this.traceOrder.length + 1}`;
          const name = typeof block.name === "string" ? block.name : "Tool";
          const summary = summarizeClaudeToolTitle(
            name,
            block.input && typeof block.input === "object"
              ? (block.input as Record<string, unknown>)
              : undefined
          );
          if (index >= 0) {
            this.claudeStreamingToolIds.set(index, toolId);
          }
          traceChanged =
            this.upsertTraceItem({
              id: toolId,
              kind: summary.kind,
              title: summary.title,
              detail: summary.detail,
              status: "running",
              startedAt: now
            }) || traceChanged;
        }
      } else if (innerType === "content_block_delta" && inner.delta && typeof inner.delta === "object") {
        const delta = inner.delta as Record<string, unknown>;
        if (delta.type === "text_delta" && typeof delta.text === "string") {
          this.streamedText += delta.text;
        } else if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
          const reasoningId = `thinking-${this.reasoningCounter}`;
          const existing = this.traceById.get(reasoningId);
          const combined = `${this.reasoningRawById.get(reasoningId) ?? ""}${delta.thinking}`;
          this.reasoningRawById.set(reasoningId, combined);
          traceChanged =
            this.upsertTraceItem({
              id: reasoningId,
              kind: "reasoning",
              title: summarizeReasoningTitle(combined, "Thinking"),
              output: truncateSnippet(combined, MAX_REASONING_SNIPPET),
              status: "running",
              startedAt: existing?.startedAt ?? now
            }) || traceChanged;
        }
      } else if (innerType === "content_block_stop") {
        const thinkingId = `thinking-${this.reasoningCounter}`;
        const existingThinking = this.traceById.get(thinkingId);
        if (existingThinking && existingThinking.status === "running") {
          existingThinking.status = "succeeded";
          existingThinking.finishedAt = now;
          this.reasoningCounter += 1;
          traceChanged = true;
        }
      }

      return traceChanged;
    }

    if (type === "assistant" && event.message && typeof event.message === "object") {
      const message = event.message as Record<string, unknown>;
      this.noteModel(message.model);
      const content = Array.isArray(message.content) ? message.content : [];
      const textParts: string[] = [];

      for (const rawBlock of content) {
        if (!rawBlock || typeof rawBlock !== "object") {
          continue;
        }
        const block = rawBlock as Record<string, unknown>;
        if (block.type === "text" && typeof block.text === "string") {
          textParts.push(block.text);
        } else if (block.type === "thinking" && typeof block.thinking === "string" && block.thinking.trim()) {
          const trimmed = block.thinking.trim();
          const alreadyTracked = [...this.traceById.values()].some(
            (entry) => entry.kind === "reasoning" && entry.output?.startsWith(trimmed.slice(0, 120))
          );
          if (!alreadyTracked) {
            const reasoningId = `thinking-${this.reasoningCounter}`;
            this.reasoningCounter += 1;
            this.reasoningRawById.set(reasoningId, trimmed);
            traceChanged =
              this.upsertTraceItem({
                id: reasoningId,
                kind: "reasoning",
                title: summarizeReasoningTitle(trimmed, "Thinking"),
                output: truncateSnippet(trimmed, MAX_REASONING_SNIPPET),
                status: "succeeded",
                startedAt: now,
                finishedAt: now
              }) || traceChanged;
          }
        } else if (block.type === "tool_use") {
          const toolId =
            typeof block.id === "string" && block.id
              ? block.id
              : `tool-${this.traceOrder.length + 1}`;
          const name = typeof block.name === "string" ? block.name : "Tool";
          const summary = summarizeClaudeToolTitle(
            name,
            block.input && typeof block.input === "object"
              ? (block.input as Record<string, unknown>)
              : undefined
          );
          const existing = this.traceById.get(toolId);
          traceChanged =
            this.upsertTraceItem({
              id: toolId,
              kind: summary.kind,
              title: summary.title,
              detail: summary.detail,
              status: existing?.status === "succeeded" || existing?.status === "failed" ? existing.status : "running",
              startedAt: existing?.startedAt ?? now
            }) || traceChanged;
        }
      }

      if (textParts.length > 0) {
        const joined = textParts.join("");
        if (!this.streamedText || joined.length >= this.streamedText.length) {
          this.streamedText = joined;
        }
      }
      return traceChanged;
    }

    if (type === "user" && event.message && typeof event.message === "object") {
      const message = event.message as Record<string, unknown>;
      const content = Array.isArray(message.content) ? message.content : [];
      for (const rawBlock of content) {
        if (!rawBlock || typeof rawBlock !== "object") {
          continue;
        }
        const block = rawBlock as Record<string, unknown>;
        if (block.type === "tool_result" && typeof block.tool_use_id === "string") {
          const existing = this.traceById.get(block.tool_use_id);
          const resultText =
            typeof block.content === "string"
              ? block.content
              : extractTextFromContent(block.content);
          const failed = Boolean(block.is_error);
          traceChanged =
            this.upsertTraceItem({
              id: block.tool_use_id,
              kind: existing?.kind ?? "tool_call",
              title: existing?.title ?? "Tool",
              detail: existing?.detail,
              output: truncateSnippet(resultText),
              status: failed ? "failed" : "succeeded",
              startedAt: existing?.startedAt ?? now,
              finishedAt: now
            }) || traceChanged;
        }
      }
      return traceChanged;
    }

    if (type === "result") {
      traceChanged = this.recordUsage(event) || traceChanged;
      if (typeof event.result === "string" && event.result.trim()) {
        this.finalResultText = event.result;
      }
      return traceChanged;
    }

    return traceChanged;
  }

  private recordUsage(event: Record<string, unknown>) {
    const usage = event.usage as Record<string, unknown> | undefined;
    const parts: string[] = [];
    if (typeof usage?.input_tokens === "number") parts.push("↑ " + usage.input_tokens);
    if (typeof usage?.output_tokens === "number") parts.push("↓ " + usage.output_tokens);
    if (typeof event.total_cost_usd === "number") parts.push("$" + event.total_cost_usd.toFixed(4));
    if (!parts.length) return false;
    const models = event.modelUsage && typeof event.modelUsage === "object" ? Object.keys(event.modelUsage) : [];
    const directModel = typeof event.model === "string" && event.model.trim() ? event.model.trim() : undefined;
    const model = directModel ?? (models.length === 1 ? models[0]
      : !models.length && this.observedModels.size === 1 ? [...this.observedModels][0] : undefined);
    const total = typeof usage?.total_tokens === "number" ? usage.total_tokens :
      [usage?.input_tokens, usage?.output_tokens, usage?.cache_creation_input_tokens,
      usage?.cache_read_input_tokens].reduce<number>((sum, count) =>
        sum + (typeof count === "number" ? count : 0), 0);
    return this.upsertTraceItem({
      id: "usage", kind: "status", title: "Tokens · " + parts.join(" · "), status: "succeeded",
      usage: typeof usage?.input_tokens === "number" || typeof usage?.output_tokens === "number"
        ? { total, ...(model ? { model } : {}),
          ...(typeof event.total_cost_usd === "number" && event.total_cost_usd >= 0 &&
            Number.isFinite(event.total_cost_usd) ? { costUsd: event.total_cost_usd } : {}) } : undefined
    });
  }

  private handleCodexEvent(event: Record<string, unknown>): boolean {
    this.noteModel(event.model);
    if (event.type === "turn.completed") return this.recordUsage(event);
    const now = new Date().toISOString();
    const type = typeof event.type === "string" ? event.type : "";
    let traceChanged = false;

    if (type === "thread.started" && typeof event.thread_id === "string" && event.thread_id.trim()) {
      this.sessionId = event.thread_id.trim();
      return false;
    }

    if (
      (type === "item.started" || type === "item.updated" || type === "item.completed") &&
      event.item &&
      typeof event.item === "object"
    ) {
      const item = event.item as Record<string, unknown>;
      const itemType = typeof item.type === "string" ? item.type : "";
      const itemId =
        typeof item.id === "string" && item.id
          ? item.id
          : `codex-${this.traceOrder.length + 1}`;
      const isCompleted = type === "item.completed";

      if (itemType === "agent_message") {
        const text = typeof item.text === "string" ? item.text : "";
        const phase = typeof item.phase === "string" ? item.phase : "";
        if (phase === "commentary") {
          if (text.trim()) {
            this.codexCommentaryFallback = text;
            traceChanged =
              this.upsertTraceItem({
                id: itemId,
                kind: "reasoning",
                title: summarizeReasoningTitle(text, "Reasoning"),
                output: truncateSnippet(text, MAX_REASONING_SNIPPET),
                status: isCompleted ? "succeeded" : "running",
                startedAt: now,
                ...(isCompleted ? { finishedAt: now } : {})
              }) || traceChanged;
          }
          return traceChanged;
        }
        if (text) {
          this.streamedText = text;
          if (isCompleted) {
            this.finalResultText = text;
          }
        }
        return false;
      }

      if (itemType === "reasoning") {
        const text = typeof item.text === "string" ? item.text : "";
        if (text) {
          traceChanged =
            this.upsertTraceItem({
              id: itemId,
              kind: "reasoning",
              title: summarizeReasoningTitle(text, "Reasoning"),
              output: truncateSnippet(text, MAX_REASONING_SNIPPET),
              status: isCompleted ? "succeeded" : "running",
              startedAt: now,
              ...(isCompleted ? { finishedAt: now } : {})
            }) || traceChanged;
        }
        return traceChanged;
      }

      if (itemType === "command_execution") {
        const command = typeof item.command === "string" ? item.command : "command";
        const displayCommand = stripShellWrapper(command);
        const exitCode = typeof item.exit_code === "number" ? item.exit_code : null;
        const rawStatus = typeof item.status === "string" ? item.status : "";
        const failed =
          rawStatus === "failed" || (isCompleted && exitCode !== null && exitCode !== 0);
        traceChanged =
          this.upsertTraceItem({
            id: itemId,
            kind: "command",
            title: `Shell: ${displayCommand.slice(0, 96)}`,
            detail: truncateSnippet(command, 320),
            output: truncateSnippet(item.aggregated_output),
            status: isCompleted ? (failed ? "failed" : "succeeded") : "running",
            startedAt: now,
            ...(isCompleted ? { finishedAt: now } : {})
          }) || traceChanged;
        return traceChanged;
      }

      if (itemType === "file_change") {
        const changes = Array.isArray(item.changes) ? item.changes : [];
        const paths = changes
          .map((entry) =>
            entry && typeof entry === "object" && typeof (entry as { path?: unknown }).path === "string"
              ? `${(entry as { kind?: unknown }).kind ? `${String((entry as { kind?: unknown }).kind)} ` : ""}${(entry as { path: string }).path}`
              : null
          )
          .filter((value): value is string => Boolean(value));
        const failed = item.status === "failed";
        traceChanged =
          this.upsertTraceItem({
            id: itemId,
            kind: "file_change",
            title:
              paths.length === 1
                ? `Edit: ${paths[0]}`
                : paths.length > 1
                  ? `Edit ${paths.length} files`
                  : "File changes",
            detail: paths.join(", ") || undefined,
            status: isCompleted ? (failed ? "failed" : "succeeded") : "running",
            startedAt: now,
            ...(isCompleted ? { finishedAt: now } : {})
          }) || traceChanged;
        return traceChanged;
      }

      if (itemType === "mcp_tool_call" || itemType === "web_search" || itemType === "tool_call") {
        const toolName =
          typeof item.tool === "string"
            ? item.tool
            : typeof item.name === "string"
              ? item.name
              : itemType;
        if (itemType === "tool_call" && toolName === "exec") {
          return false;
        }
        const failed = item.status === "failed" || Boolean(item.error);
        const kind: ExecutionTraceKind =
          toolName === "apply_patch" || toolName === "edit_file" || toolName === "write_file"
            ? "file_change"
            : "tool_call";
        traceChanged =
          this.upsertTraceItem({
            id: itemId,
            kind,
            title:
              typeof item.query === "string"
                ? `${toolName}: ${item.query.slice(0, 80)}`
                : toolName,
            output: truncateSnippet(
              typeof item.result === "string"
                ? item.result
                : typeof item.error === "string"
                  ? item.error
                  : undefined
            ),
            status: isCompleted ? (failed ? "failed" : "succeeded") : "running",
            startedAt: now,
            ...(isCompleted ? { finishedAt: now } : {})
          }) || traceChanged;
        return traceChanged;
      }
    }

    return traceChanged;
  }
}

export function createCliStreamAccumulator(
  presetId: LocalCliPresetId,
  streamJson = true
): CliStreamAccumulator {
  return new CliStreamAccumulator(presetId, streamJson);
}
