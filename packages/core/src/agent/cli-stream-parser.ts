import type { LocalCliPresetId } from "./local-cli-presets.js";

export type ExecutionTraceKind =
  | "tool_call"
  | "command"
  | "file_change"
  | "reasoning"
  | "status";

export type ExecutionTraceStatus = "running" | "succeeded" | "failed";

export type ExecutionTraceItem = {
  usage?: { total: number; model?: string };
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

const MAX_TRACE_ITEMS = 80;
const MAX_OUTPUT_SNIPPET = 1200;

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
  private readonly presetId: LocalCliPresetId;
  private readonly streamJson: boolean;
  private buffer = "";
  private sessionId: string | null = null;
  private streamedText = "";
  private finalResultText: string | null = null;
  private rawFallbackLines: string[] = [];
  private sawStructuredEvent = false;
  private traceOrder: string[] = [];
  private traceById = new Map<string, ExecutionTraceItem>();
  private claudeStreamingToolIds = new Map<number, string>();
  private reasoningCounter = 0;

  constructor(presetId: LocalCliPresetId, streamJson = true) {
    this.presetId = presetId;
    this.streamJson = streamJson;
  }

  pushChunk(chunk: string): CliStreamSnapshot {
    const prevOutput = this.getOutput();
    let traceChanged = false;

    if (!this.streamJson || (this.presetId !== "claude" && this.presetId !== "codex")) {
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
      if (this.streamJson && (this.presetId === "claude" || this.presetId === "codex")) {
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
    if (this.finalResultText !== null && this.finalResultText.trim()) {
      return this.finalResultText;
    }
    if (this.streamedText) {
      return this.streamedText;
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

    if (this.presetId === "claude") {
      return this.handleClaudeEvent(parsed);
    }
    if (this.presetId === "codex") {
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
          const combined = `${existing?.output ?? ""}${delta.thinking}`;
          traceChanged =
            this.upsertTraceItem({
              id: reasoningId,
              kind: "reasoning",
              title: "Thinking",
              output: truncateSnippet(combined, 600),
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
      const content = Array.isArray(message.content) ? message.content : [];
      const textParts: string[] = [];

      for (const rawBlock of content) {
        if (!rawBlock || typeof rawBlock !== "object") {
          continue;
        }
        const block = rawBlock as Record<string, unknown>;
        if (block.type === "text" && typeof block.text === "string") {
          textParts.push(block.text);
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
    const model = typeof event.model === "string" ? event.model : models.length === 1 ? models[0] : undefined;
    const total = [usage?.input_tokens, usage?.output_tokens, usage?.cache_creation_input_tokens,
      usage?.cache_read_input_tokens].reduce<number>((sum, count) =>
        sum + (typeof count === "number" ? count : 0), 0);
    return this.upsertTraceItem({
      id: "usage", kind: "status", title: "Tokens · " + parts.join(" · "), status: "succeeded",
      usage: typeof usage?.input_tokens === "number" || typeof usage?.output_tokens === "number"
        ? { total, ...(model ? { model } : {}) } : undefined
    });
  }

  private handleCodexEvent(event: Record<string, unknown>): boolean {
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
              title: "Reasoning",
              output: truncateSnippet(text, 600),
              status: isCompleted ? "succeeded" : "running",
              startedAt: now,
              ...(isCompleted ? { finishedAt: now } : {})
            }) || traceChanged;
        }
        return traceChanged;
      }

      if (itemType === "command_execution") {
        const command = typeof item.command === "string" ? item.command : "command";
        const exitCode = typeof item.exit_code === "number" ? item.exit_code : null;
        const rawStatus = typeof item.status === "string" ? item.status : "";
        const failed =
          rawStatus === "failed" || (isCompleted && exitCode !== null && exitCode !== 0);
        traceChanged =
          this.upsertTraceItem({
            id: itemId,
            kind: "command",
            title: `Shell: ${command.slice(0, 96)}`,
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

      if (itemType === "mcp_tool_call" || itemType === "web_search") {
        const toolName =
          typeof item.tool === "string"
            ? item.tool
            : typeof item.name === "string"
              ? item.name
              : itemType;
        const failed = item.status === "failed" || Boolean(item.error);
        traceChanged =
          this.upsertTraceItem({
            id: itemId,
            kind: "tool_call",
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
