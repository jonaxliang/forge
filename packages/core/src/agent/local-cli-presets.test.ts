import { describe, expect, it } from "vitest";
import {
  buildLocalCliInvocation,
  getLocalCliPreset
} from "../index.js";

describe("local CLI presets", () => {
  it("builds Claude Code headless stdin invocation", () => {
    const invocation = buildLocalCliInvocation({
      presetId: "claude",
      prompt: "Implement calculator",
      binaryPath: "/Users/me/.claude/local/claude",
      model: "claude-sonnet-4",
      permissionMode: "auto-approve",
      cwd: "/tmp/repo"
    });

    expect(invocation).toEqual({
      command: "/Users/me/.claude/local/claude",
      args: [
        "-p",
        "--output-format",
        "text",
        "--dangerously-skip-permissions",
        "--model",
        "claude-sonnet-4"
      ],
      stdin: "Implement calculator\n",
      cwd: "/tmp/repo"
    });
  });

  it("builds Codex exec stdin invocation with workspace and auto-approve sandbox flags", () => {
    const invocation = buildLocalCliInvocation({
      presetId: "codex",
      prompt: "Fix unit test",
      cwd: "/tmp/repo",
      permissionMode: "auto-approve"
    });

    expect(invocation.command).toBe("codex");
    expect(invocation.args).toEqual([
      "exec",
      "--skip-git-repo-check",
      "--sandbox",
      "workspace-write",
      "-c",
      'approval_policy="never"',
      "-C",
      "/tmp/repo",
      "-"
    ]);
    expect(invocation.stdin).toBe("Fix unit test\n");
  });

  it("binds the Antigravity prompt to -p after all options", () => {
    const prompt = "--example 'hello world'\n第二行";
    const invocation = buildLocalCliInvocation({
      presetId: "agy",
      prompt,
      model: "test-model",
      permissionMode: "auto-approve",
      extraArgs: "--effort low"
    });

    expect(invocation.args).toEqual([
      "--output-format", "text", "--dangerously-skip-permissions",
      "--model", "test-model", "--effort", "low", `-p=${prompt}`
    ]);
    expect(invocation.stdin).toBeNull();
  });

  it("builds custom CLI invocation with {prompt} placeholder or stdin fallback", () => {
    const withPlaceholder = buildLocalCliInvocation({
      presetId: "custom",
      commandOverride: 'my-agent run --task "{prompt}"',
      prompt: "Hello world"
    });
    expect(withPlaceholder.command).toBe("my-agent");
    expect(withPlaceholder.args).toEqual(["run", "--task", "Hello world"]);
    expect(withPlaceholder.stdin).toBeNull();

    const withStdin = buildLocalCliInvocation({
      presetId: "custom",
      commandOverride: "my-agent exec",
      prompt: "Hello world"
    });
    expect(withStdin.command).toBe("my-agent");
    expect(withStdin.args).toEqual(["exec"]);
    expect(withStdin.stdin).toBe("Hello world\n");
  });

  it("finds known presets case-insensitively", () => {
    expect(getLocalCliPreset("CLAUDE")?.id).toBe("claude");
    expect(getLocalCliPreset("agy")?.id).toBe("agy");
    expect(getLocalCliPreset("unknown")).toBeNull();
  });

  it("builds Claude and Codex streaming and native resume invocations", () => {
    const claudeResume = buildLocalCliInvocation({
      presetId: "claude",
      prompt: "Add unit tests",
      permissionMode: "auto-approve",
      streamJson: true,
      sessionId: "sess_claude_123"
    });
    expect(claudeResume.args).toEqual([
      "-p",
      "--output-format",
      "stream-json",
      "--verbose",
      "--include-partial-messages",
      "--dangerously-skip-permissions",
      "--resume",
      "sess_claude_123"
    ]);

    const codexStream = buildLocalCliInvocation({
      presetId: "codex",
      prompt: "Fix bug",
      cwd: "/tmp/repo",
      permissionMode: "auto-approve",
      streamJson: true
    });
    expect(codexStream.args).toContain("--json");
    expect(codexStream.args[0]).toBe("exec");

    const codexResume = buildLocalCliInvocation({
      presetId: "codex",
      prompt: "Now add tests",
      cwd: "/tmp/repo",
      permissionMode: "auto-approve",
      streamJson: true,
      sessionId: "019a-codex-thread"
    });
    expect(codexResume.args.slice(0, 4)).toEqual([
      "exec",
      "resume",
      "--json",
      "--skip-git-repo-check"
    ]);
    expect(codexResume.args.slice(-2)).toEqual(["019a-codex-thread", "-"]);
  });
});
