import { describe, expect, it } from "vitest";
import {
  buildLocalCliInvocation,
  getLocalCliPreset,
  localCliPresetIds,
  localCliPresets
} from "../index.js";

describe("local CLI presets", () => {
  it("resumes only the named Antigravity conversation without treating plan as read-only", () => {
    expect(getLocalCliPreset("agy")?.readOnlyArgs).toBeUndefined();
    expect(buildLocalCliInvocation({ presetId: "agy", streamJson: true, sessionId: "specific",
      permissionMode: "default", prompt: "next" }).args).toEqual([
      "--output-format", "stream-json", "--conversation", "specific", "-p=next"
    ]);
  });
  it("keeps the registry and public preset IDs in sync", () => {
    expect(localCliPresets.map(preset => preset.id).sort()).toEqual([...localCliPresetIds].sort());
  });

  it.each(localCliPresetIds.filter(id => id !== "claude"))(
    "passes both image files to %s without changing permissions", presetId => {
      const imagePaths = ["/tmp/folder one/one.png", "/tmp/two.jpeg"];
      const { args, stdin } = buildLocalCliInvocation({
        presetId, prompt: "Inspect", binaryPath: "tool", imagePaths, permissionMode: "default"
      });
      const prompt = stdin ?? args.join(" ");
      expect(prompt).toContain("Inspect");
      expect(args).not.toContain("--allow-all-tools");
      if (presetId === "trae" || presetId === "codex") {
        expect(args).toEqual(["exec", "--image", imagePaths[0], "--image", imagePaths[1], "--skip-git-repo-check", "-"]);
      } else if (presetId === "opencode") {
        expect(args.slice(-4)).toEqual(["--file", imagePaths[0], "--file", imagePaths[1]]);
      } else if (presetId === "pi") {
        expect(args.slice(-2)).toEqual(imagePaths.map(path => "@" + path));
      } else {
        imagePaths.forEach((path, i) => expect(prompt).toContain("[Image " + (i + 1) + "] " + path));
      }
    }
  );

  it.each([
    ["codex", "--sandbox", "read-only"],
    ["pi", "--tools", "read,grep,find,ls"],
    ["dsh", "--permission-mode", "read-only"],
    ["trae", "--sandbox", "read-only"],
    ["copilot", "--available-tools=view", "--allow-tool=read"]
  ] as const)("restricts %s for read-only tasks", (presetId, flag, value) => {
    const { args } = buildLocalCliInvocation({
      presetId, extraArgs: getLocalCliPreset(presetId)?.readOnlyArgs,
      permissionMode: "default", prompt: "inspect"
    });
    expect(args).toEqual(expect.arrayContaining([flag, value]));
    expect(args.join(" ")).not.toMatch(/workspace-write|allow-all-tools/);
    if (presetId === "codex") {
      expect(args).toEqual(expect.arrayContaining(["-c", "approval_policy=never"]));
    }
  });

  it.each([
    ["pi", ["--print", "--no-session", "--model", "test"]],
    ["trae", ["exec", "--skip-git-repo-check", "--sandbox", "workspace-write", "-c", 'approval_policy="never"', "-C", "/tmp", "-m", "test", "-"]],
    ["copilot", ["--silent", "--allow-all-tools", "--model", "test", "-p", "hello\nworld"]]
  ] as const)("runs %s in plain text mode", (presetId, args) => {
    const invocation = buildLocalCliInvocation({
      presetId, model: "test", prompt: "hello\nworld", cwd: "/tmp",
      streamJson: true, sessionId: "ignored", permissionMode: "auto-approve"
    });
    expect(invocation).toEqual({
      command: presetId === "trae" ? "traecli" : presetId,
      args, cwd: "/tmp", stdin: presetId === "copilot" ? null : "hello\nworld\n"
    });
  });

  it("requests dsh usage and resumes the selected session only when provided", () => {
    const input = { presetId: "dsh" as const, prompt: "task" };
    expect(buildLocalCliInvocation(input).args).toEqual(["headless", "--permission-mode", "workspace-write", "--approval-policy", "never", "-"]);
    expect(buildLocalCliInvocation({ ...input, streamJson: true, sessionId: "s", permissionMode: "default" }).args)
      .toEqual(["headless", "--json", "--session-id", "s", "-"]);
  });

  it.each(["dsh", "trae", "copilot"] as const)("respects default permissions for %s", (presetId) => {
    const { args } = buildLocalCliInvocation({
      presetId, permissionMode: "default", extraArgs: '--flag "a b"', prompt: "task"
    });
    expect(args).toContain("a b");
    expect(args.join(" ")).not.toMatch(/workspace-write|never|allow-all-tools/);
  });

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
