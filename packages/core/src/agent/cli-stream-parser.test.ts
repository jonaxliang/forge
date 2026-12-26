import { describe, expect, it } from "vitest";
import { createCliStreamAccumulator, localCliPresets } from "../index.js";

describe("CLI stream parser", () => {
  it("sums dsh steps once and keeps private events out of the final output", () => {
    const acc = createCliStreamAccumulator("dsh");
    const step = { type: "status", phase: "step_end", usage: { inputTokens: 8, outputTokens: 2, totalTokens: 10 } };
    for (const event of [{ type: "thinking", text: "hidden" }, step, step, { type: "final", sessionId: "s", text: "done" }]) {
      acc.pushChunk(JSON.stringify(event) + "\n");
    }
    expect(acc.flush()).toMatchObject({ output: "done", sessionId: "s", trace: [{ usage: { total: 20 } }] });
    const incomplete = createCliStreamAccumulator("dsh");
    for (const event of [step, { ...step, usage: undefined }, { type: "final", sessionId: "s", text: "ok" }]) {
      incomplete.pushChunk(JSON.stringify(event) + "\n");
    }
    expect(incomplete.flush().trace).toEqual([]);
  });
  it("allows fallback for a missing agy conversation only before any step", () => {
    const error = JSON.stringify({ event: "result", result: { status: "ERROR", conversation_id: "example",
      num_turns: 0, error: 'conversation "example" not found' } }) + "\n";
    const missing = createCliStreamAccumulator("agy");
    missing.pushChunk(error);
    expect(missing.missingConversation).toBe("example");
    const active = createCliStreamAccumulator("agy");
    active.pushChunk('{"event":"init","conversation_id":"example"}\n' + error);
    expect(active.missingConversation).toBeUndefined();
  });
  it("tracks Antigravity conversation, tool progress, response and usage", () => {
    const acc = createCliStreamAccumulator("agy");
    const send = (value: unknown) => acc.pushChunk(JSON.stringify(value) + "\n");
    expect(send({ event: "init", conversation_id: "example" }).sessionId).toBe("example");
    for (const state of ["ACTIVE", "DONE"]) {
      send({ event: "step_update", step_update: { step_index: 1, step_type: "tool", tool_name: "view_file", state } });
    }
    expect(send({ event: "step_update", step_update: {
      step_index: 2, state: "ACTIVE", step_type: "agent_response", text_delta: "A"
    } }).output).toBe("A");
    send({ event: "result", result: { status: "SUCCESS", response: "AB",
      usage: { input_tokens: 8, output_tokens: 2, total_tokens: 10 } } });
    expect(acc.flush()).toMatchObject({ output: "AB", trace: [
      { title: "view_file", status: "succeeded" }, { usage: { total: 10 } }
    ] });
    expect(acc.agySucceeded).toBe(true);
    send({ event: "result", result: { status: "ERROR" } });
    expect(acc.agySucceeded).toBe(false);
  });
  it.each(localCliPresets.filter(preset => !preset.streamProtocol))(
    "preserves JSON-looking text from $name without a configured event parser", ({ id }) => {
      const acc = createCliStreamAccumulator(id, true);
      const text = '{"type":"result","result":"plain user output"}\nAnother line';
      acc.pushChunk(text);
      expect(acc.flush().output).toBe(text);
    }
  );

  it("keeps the model reported by Claude when its usage identifies one model", () => {
    const acc = createCliStreamAccumulator("claude", true);
    acc.pushChunk(JSON.stringify({
      type: "result", usage: { input_tokens: 3, output_tokens: 5 },
      modelUsage: { "resolved-model": { inputTokens: 3, outputTokens: 5 } }
    }) + "\n");
    expect(acc.flush().trace[0]?.usage).toEqual({ total: 8, model: "resolved-model" });
  });

  it("captures an unambiguous model reported earlier in agy, dsh, codex or claude streams", () => {
    const agy = createCliStreamAccumulator("agy");
    agy.pushChunk(JSON.stringify({ event: "init", conversation_id: "c1", model: "gemini-2.5-pro" }) + "\n");
    agy.pushChunk(JSON.stringify({
      event: "result",
      result: { status: "SUCCESS", response: "ok", usage: { input_tokens: 4, output_tokens: 6, total_tokens: 10 } }
    }) + "\n");
    expect(agy.flush().trace[0]?.usage).toEqual({ total: 10, model: "gemini-2.5-pro" });

    const dsh = createCliStreamAccumulator("dsh");
    dsh.pushChunk(JSON.stringify({
      type: "status", phase: "step_end", model: "deepseek-r1",
      usage: { inputTokens: 7, outputTokens: 3, totalTokens: 10 }
    }) + "\n");
    dsh.pushChunk(JSON.stringify({ type: "final", sessionId: "s1", text: "ok" }) + "\n");
    expect(dsh.flush().trace[0]?.usage).toEqual({ total: 10, model: "deepseek-r1" });

    const codex = createCliStreamAccumulator("codex");
    codex.pushChunk(JSON.stringify({ type: "thread.started", thread_id: "t1", model: "gpt-5-codex" }) + "\n");
    codex.pushChunk(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 11, output_tokens: 4 } }) + "\n");
    expect(codex.flush().trace[0]?.usage).toEqual({ total: 15, model: "gpt-5-codex" });
  });

  it("displays only reported CLI token counts and costs", () => {
    for (const id of ["claude", "codex"] as const) {
      const acc = createCliStreamAccumulator(id, true);
      acc.pushChunk(JSON.stringify({
        type: id === "claude" ? "result" : "turn.completed",
        usage: { input_tokens: 42, output_tokens: 9 },
        total_cost_usd: id === "claude" ? 0.25 : undefined
      }) + "\n");
      expect(acc.getTrace()[0]?.usage).toEqual(id === "claude" ? { total: 51, costUsd: 0.25 } : { total: 51 });
      expect(acc.flush().trace[0]?.title).toBe("Tokens · ↑ 42 · ↓ 9" + (id === "claude" ? " · $0.2500" : ""));
    }
  });

  it("parses Claude stream-json and Codex --json events into output, trace, and sessionId", () => {
    const claudeAcc = createCliStreamAccumulator("claude", true);
    claudeAcc.pushChunk(
      `${JSON.stringify({ type: "system", subtype: "init", session_id: "sess_c1" })}\n`
    );
    claudeAcc.pushChunk(
      `${JSON.stringify({
        type: "assistant",
        message: {
          content: [
            {
              type: "tool_use",
              id: "tu_1",
              name: "Bash",
              input: { command: "pnpm test" }
            }
          ]
        }
      })}\n`
    );
    claudeAcc.pushChunk(
      `${JSON.stringify({
        type: "user",
        message: {
          content: [
            {
              type: "tool_result",
              tool_use_id: "tu_1",
              content: "All tests passed"
            }
          ]
        }
      })}\n`
    );
    claudeAcc.pushChunk(
      `${JSON.stringify({
        type: "stream_event",
        event: {
          type: "content_block_delta",
          delta: { type: "text_delta", text: "Done!" }
        }
      })}\n`
    );
    const claudeFinal = claudeAcc.flush();
    expect(claudeFinal.sessionId).toBe("sess_c1");
    expect(claudeFinal.output).toBe("Done!");
    expect(claudeFinal.trace).toHaveLength(1);
    expect(claudeFinal.trace[0]).toMatchObject({
      id: "tu_1",
      kind: "command",
      status: "succeeded",
      output: "All tests passed"
    });

    const codexAcc = createCliStreamAccumulator("codex", true);
    codexAcc.pushChunk(
      `${JSON.stringify({ type: "thread.started", thread_id: "thr_codex_9" })}\n`
    );
    codexAcc.pushChunk(
      `${JSON.stringify({
        type: "item.started",
        item: { id: "cmd_1", type: "command_execution", command: "git status" }
      })}\n`
    );
    codexAcc.pushChunk(
      `${JSON.stringify({
        type: "item.completed",
        item: {
          id: "cmd_1",
          type: "command_execution",
          command: "git status",
          exit_code: 0,
          aggregated_output: "On branch main"
        }
      })}\n`
    );
    codexAcc.pushChunk(
      `${JSON.stringify({
        type: "item.completed",
        item: { id: "msg_1", type: "agent_message", text: "Fixed the issue." }
      })}\n`
    );
    const codexFinal = codexAcc.flush();
    expect(codexFinal.sessionId).toBe("thr_codex_9");
    expect(codexFinal.output).toBe("Fixed the issue.");
    expect(codexFinal.trace[0]).toMatchObject({
      id: "cmd_1",
      kind: "command",
      status: "succeeded",
      output: "On branch main"
    });
  });

  it("captures agy tool details, output, thinking metrics, and streamed thoughts", () => {
    const acc = createCliStreamAccumulator("agy", true);
    const send = (value: unknown) => acc.pushChunk(JSON.stringify(value) + "\n");

    send({ event: "init", conversation_id: "conv-agy-1" });
    send({
      event: "step_update",
      step_update: {
        step_index: 1,
        state: "DONE",
        step_type: "agent_response",
        duration_seconds: 6.36,
        usage: { input_tokens: 1500, output_tokens: 559, thinking_tokens: 514, total_tokens: 2059 }
      }
    });
    send({
      event: "step_update",
      step_update: {
        step_index: 2,
        state: "ACTIVE",
        step_type: "tool",
        tool_name: "run_command",
        tool_info: { name: "run_command", parameters: { CommandLine: "pnpm test" } }
      }
    });
    send({
      event: "step_update",
      step_update: {
        step_index: 2,
        state: "DONE",
        step_type: "tool",
        tool_name: "run_command",
        tool_info: {
          name: "run_command",
          parameters: { CommandLine: "pnpm test" },
          output: "All tests green"
        }
      }
    });
    send({
      event: "step_update",
      step_update: {
        step_index: 3,
        state: "DONE",
        step_type: "tool",
        tool_name: "replace_file_content",
        tool_info: {
          name: "replace_file_content",
          parameters: { TargetFile: "src/app.ts" }
        }
      }
    });
    send({
      event: "step_update",
      step_update: {
        step_index: 4,
        state: "ACTIVE",
        step_type: "thinking",
        thinking_delta: "Checking edge cases "
      }
    });
    send({
      event: "step_update",
      step_update: {
        step_index: 4,
        state: "DONE",
        step_type: "thinking",
        thinking_delta: "before replying."
      }
    });
    send({
      event: "result",
      result: {
        status: "SUCCESS",
        response: "Completed.",
        usage: { input_tokens: 1500, output_tokens: 600, total_tokens: 2100 }
      }
    });

    const final = acc.flush();
    expect(final.output).toBe("Completed.");
    expect(final.trace).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "thinking-1",
          kind: "reasoning",
          title: "Thinking · 514 tokens · 6.4s",
          status: "succeeded"
        }),
        expect.objectContaining({
          id: "tool-2",
          kind: "command",
          title: "run_command: pnpm test",
          detail: "pnpm test",
          output: "All tests green",
          status: "succeeded"
        }),
        expect.objectContaining({
          id: "tool-3",
          kind: "file_change",
          title: "replace_file_content: src/app.ts",
          status: "succeeded"
        }),
        expect.objectContaining({
          id: "thinking-4",
          kind: "reasoning",
          title: "Checking edge cases before replying.",
          output: "Checking edge cases before replying.",
          status: "succeeded"
        })
      ])
    );
  });

  it("preserves Codex commentary, long reasoning, and clean shell command titles", () => {
    const acc = createCliStreamAccumulator("codex", true);
    const send = (value: unknown) => acc.pushChunk(JSON.stringify(value) + "\n");
    const longReasoning = "Inspecting workspace structure.\n" + "detail ".repeat(220);

    send({ type: "thread.started", thread_id: "thr_2" });
    send({
      type: "item.completed",
      item: {
        id: "item_0",
        type: "agent_message",
        phase: "commentary",
        text: "I will inspect the failing tests first."
      }
    });
    send({
      type: "item.completed",
      item: {
        id: "item_r",
        type: "reasoning",
        text: longReasoning
      }
    });
    send({ type: "item.started", item: { id: "item_exec", type: "tool_call", tool: "exec" } });
    send({
      type: "item.completed",
      item: {
        id: "item_cmd",
        type: "command_execution",
        command: '/usr/bin/zsh -lc "rg -n foo src"',
        exit_code: 0,
        aggregated_output: "src/index.ts:1:foo"
      }
    });
    send({
      type: "item.completed",
      item: {
        id: "item_patch",
        type: "tool_call",
        tool: "apply_patch"
      }
    });
    send({
      type: "item.completed",
      item: {
        id: "item_final",
        type: "agent_message",
        phase: "final_answer",
        text: "Final summary."
      }
    });

    const final = acc.flush();
    expect(final.output).toBe("Final summary.");
    expect(final.trace.find((item) => item.id === "item_exec")).toBeUndefined();
    expect(final.trace).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "item_0",
          kind: "reasoning",
          title: "I will inspect the failing tests first.",
          output: "I will inspect the failing tests first.",
          status: "succeeded"
        }),
        expect.objectContaining({
          id: "item_r",
          kind: "reasoning",
          title: "Inspecting workspace structure.",
          output: longReasoning.trim()
        }),
        expect.objectContaining({
          id: "item_cmd",
          kind: "command",
          title: "Shell: rg -n foo src",
          detail: '/usr/bin/zsh -lc "rg -n foo src"'
        }),
        expect.objectContaining({
          id: "item_patch",
          kind: "file_change",
          title: "apply_patch"
        })
      ])
    );

    const commentaryOnly = createCliStreamAccumulator("codex", true);
    commentaryOnly.pushChunk(
      JSON.stringify({
        type: "item.completed",
        item: { id: "c_only", type: "agent_message", phase: "commentary", text: "Only commentary" }
      }) + "\n"
    );
    expect(commentaryOnly.flush().output).toBe("Only commentary");
  });

  it("accumulates long Claude thinking deltas without freezing at 600 characters", () => {
    const acc = createCliStreamAccumulator("claude", true);
    const chunkA = "A".repeat(500);
    const chunkB = "B".repeat(500);
    acc.pushChunk(
      JSON.stringify({
        type: "stream_event",
        event: { type: "content_block_delta", delta: { type: "thinking_delta", thinking: chunkA } }
      }) + "\n"
    );
    acc.pushChunk(
      JSON.stringify({
        type: "stream_event",
        event: { type: "content_block_delta", delta: { type: "thinking_delta", thinking: chunkB } }
      }) + "\n"
    );
    const final = acc.flush();
    expect(final.trace[0]?.output).toBe(chunkA + chunkB);
  });
});
