import { describe, expect, it } from "vitest";
import {
  detectInstalledLocalClis,
  executeLocalCliPrompt
} from "./local-cli-runner.js";
import { runVerifyCommands } from "./verify-runner.js";

describe("local-cli-runner", () => {
  it("lists all built-in CLI presets including custom", async () => {
    const clis = await detectInstalledLocalClis({ includeVersion: false });
    const ids = clis.map((cli) => cli.id);

    expect(ids).toEqual([
      "claude",
      "codex",
      "opencode",
      "agy",
      "gemini",
      "cursor",
      "custom"
    ]);
  });

  it("executes a custom local CLI prompt via stdin and returns stdout", async () => {
    const result = await executeLocalCliPrompt({
      presetId: "custom",
      commandOverride: `${process.execPath} -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>process.stdout.write('ECHO:'+d.trim()))"`,
      prompt: "hello forge"
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("ECHO:hello forge");
  });

  it("streams incremental progress callbacks while local CLI process runs", async () => {
    const snapshots: string[] = [];
    const result = await executeLocalCliPrompt({
      presetId: "custom",
      commandOverride: `${process.execPath} -e "process.stdout.write('part1 '); setTimeout(() => process.stdout.write('part2'), 40)"`,
      prompt: "stream test",
      onProgress: (snapshot) => {
        snapshots.push(snapshot.output);
      }
    });

    expect(result.stdout).toBe("part1 part2");
    expect(snapshots.length).toBeGreaterThanOrEqual(2);
    expect(snapshots[0]).toContain("part1");
  });

  it("enforces timeout guardrails on runaway local CLI processes", async () => {
    await expect(
      executeLocalCliPrompt({
        presetId: "custom",
        commandOverride: `${process.execPath} -e "setTimeout(() => {}, 10000)"`,
        prompt: "hang",
        timeoutMs: 120
      })
    ).rejects.toThrow(/timed out/i);
  });
});

describe("verify-runner", () => {
  it("runs deterministic shell commands and records pass/fail results", async () => {
    const results = await runVerifyCommands({
      commands: ["echo verify-ok", "exit 2"]
    });

    expect(results).toHaveLength(2);
    expect(results[0].passed).toBe(true);
    expect(results[0].stdout.trim()).toBe("verify-ok");
    expect(results[1].passed).toBe(false);
    expect(results[1].exitCode).toBe(2);
  });
});
