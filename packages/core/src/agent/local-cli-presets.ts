export function nvmCliDirectories(
  root: string,
  versions: string[],
  activeBin?: string
): string[] {
  const bins = versions
    .filter(version => /^v\d+\.\d+\.\d+$/.test(version))
    .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))
    .map(version => `${root}/${version}/bin`);
  return activeBin ? [activeBin, ...bins] : bins;
}

export const localCliPresetIds = [
  "claude",
  "codex",
  "opencode",
  "agy",
  "gemini",
  "cursor",
  "dsh",
  "pi",
  "trae",
  "copilot",
  "custom"
] as const;

export type LocalCliPresetId = (typeof localCliPresetIds)[number];

export const localCliPermissionModes = ["default", "auto-approve"] as const;
export type LocalCliPermissionMode = (typeof localCliPermissionModes)[number];

export type LocalCliPreset = {
  id: LocalCliPresetId;
  name: string;
  description: string;
  binary: string;
  aliases?: string[];
  candidatePaths: string[];
  versionArgs: string[];
  promptTransport: "stdin" | "arg";
  imageTransport: "--image" | "--file" | "@file" | "content-blocks" | "prompt-path";
  effortArgPrefix?: string;
  supportsModelFlag: boolean;
  supportsAutoApprove: boolean;
  readOnlyArgs?: string;
  streamProtocol?: "claude" | "codex" | "agy" | "dsh";
  supportsSessionResume?: boolean;
  docsHint: string;
};

function standardPaths(...names: string[]) {
  return ["~/.local/bin", "/opt/homebrew/bin", "/usr/local/bin"].flatMap(
    (dir) => names.map((name) => `${dir}/${name}`)
  );
}

const traeAliases = ["traex", "trae-cli", "trae-agent"];

export const localCliPresets: readonly LocalCliPreset[] = [
  {
    id: "claude",
    imageTransport: "content-blocks",
    effortArgPrefix: "--effort ",
    readOnlyArgs: "--tools Read,Grep,Glob",
    name: "Claude Code",
    description: "Anthropic Claude Code CLI (claude -p)",
    binary: "claude",
    candidatePaths: [
      "~/.claude/local/claude",
      "~/.local/bin/claude",
      "/opt/homebrew/bin/claude",
      "/usr/local/bin/claude"
    ],
    versionArgs: ["--version"],
    promptTransport: "stdin",
    supportsModelFlag: true,
    supportsAutoApprove: true,
    streamProtocol: "claude",
    supportsSessionResume: true,
    docsHint: "claude -p --output-format stream-json --verbose"
  },
  {
    id: "codex",
    imageTransport: "--image",
    effortArgPrefix: "-c model_reasoning_effort=",
    readOnlyArgs: "--sandbox read-only",
    name: "Codex CLI",
    description: "OpenAI Codex CLI (codex exec)",
    binary: "codex",
    candidatePaths: [
      "~/.local/bin/codex",
      "/opt/homebrew/bin/codex",
      "/usr/local/bin/codex"
    ],
    versionArgs: ["--version"],
    promptTransport: "stdin",
    supportsModelFlag: true,
    supportsAutoApprove: true,
    streamProtocol: "codex",
    supportsSessionResume: true,
    docsHint: "codex exec --json --skip-git-repo-check -"
  },
  {
    id: "opencode",
    imageTransport: "--file",
    name: "OpenCode",
    description: "OpenCode CLI (opencode run)",
    binary: "opencode",
    candidatePaths: [
      "~/.opencode/bin/opencode",
      "~/.local/bin/opencode",
      "/opt/homebrew/bin/opencode",
      "/usr/local/bin/opencode"
    ],
    versionArgs: ["--version"],
    promptTransport: "arg",
    supportsModelFlag: true,
    supportsAutoApprove: false,
    docsHint: "opencode run <prompt>"
  },
  {
    id: "agy",
    streamProtocol: "agy",
    supportsSessionResume: true,
    effortArgPrefix: "--effort ",
    imageTransport: "prompt-path",
    name: "Antigravity CLI",
    description: "Google Antigravity CLI (agy -p)",
    binary: "agy",
    candidatePaths: [
      "~/.local/bin/agy",
      "/opt/homebrew/bin/agy",
      "/usr/local/bin/agy"
    ],
    versionArgs: ["--version"],
    promptTransport: "arg",
    supportsModelFlag: true,
    supportsAutoApprove: true,
    docsHint: "agy --output-format stream-json -p='<prompt>'"
  },
  {
    id: "gemini",
    imageTransport: "prompt-path",
    name: "Gemini CLI",
    description: "Google Gemini CLI (gemini -p)",
    binary: "gemini",
    candidatePaths: [
      "~/.local/bin/gemini",
      "/opt/homebrew/bin/gemini",
      "/usr/local/bin/gemini"
    ],
    versionArgs: ["--version"],
    promptTransport: "arg",
    supportsModelFlag: true,
    supportsAutoApprove: true,
    docsHint: "gemini -p <prompt>"
  },
  {
    id: "cursor",
    imageTransport: "prompt-path",
    name: "Cursor Agent",
    description: "Cursor CLI Agent (cursor agent -p)",
    binary: "cursor",
    candidatePaths: [
      "~/.local/bin/cursor",
      "/opt/homebrew/bin/cursor",
      "/usr/local/bin/cursor"
    ],
    versionArgs: ["agent", "--version"],
    promptTransport: "arg",
    supportsModelFlag: false,
    supportsAutoApprove: true,
    docsHint: "cursor agent -p <prompt>"
  },
  {
    id: "dsh",
    streamProtocol: "dsh",
    supportsSessionResume: true,
    imageTransport: "prompt-path",
    readOnlyArgs: "--permission-mode read-only --approval-policy never",
    name: "DeepSeek Harness (dsh)",
    description: "DeepSeek Harness headless profile",
    binary: "dsh",
    candidatePaths: standardPaths("dsh"),
    versionArgs: ["--version"],
    promptTransport: "stdin",
    supportsModelFlag: false,
    supportsAutoApprove: true,
    docsHint: "dsh headless -"
  },
  {
    id: "pi",
    imageTransport: "@file",
    readOnlyArgs: "--no-extensions --tools read,grep,find,ls",
    name: "Pi Coding Agent",
    description: "Pi CLI (pi --print)",
    binary: "pi",
    candidatePaths: standardPaths("pi"),
    versionArgs: ["--version"],
    promptTransport: "stdin",
    supportsModelFlag: true,
    supportsAutoApprove: false,
    docsHint: "pi --print --no-session"
  },
  {
    id: "trae",
    effortArgPrefix: "-c model_reasoning_effort=",
    imageTransport: "--image",
    readOnlyArgs: "--sandbox read-only",
    name: "TRAE CLI",
    description: "TRAE CLI (traecli exec)",
    binary: "traecli",
    aliases: traeAliases,
    candidatePaths: standardPaths("traecli", ...traeAliases),
    versionArgs: ["--version"],
    promptTransport: "stdin",
    supportsModelFlag: true,
    supportsAutoApprove: true,
    docsHint: "traecli exec --skip-git-repo-check -"
  },
  {
    id: "copilot",
    imageTransport: "prompt-path",
    readOnlyArgs: "--available-tools=view --allow-tool=read",
    name: "GitHub Copilot CLI",
    description: "GitHub Copilot CLI (copilot -p)",
    binary: "copilot",
    candidatePaths: standardPaths("copilot"),
    versionArgs: ["--version"],
    promptTransport: "arg",
    supportsModelFlag: true,
    supportsAutoApprove: true,
    docsHint: "copilot --silent -p <prompt>"
  },
  {
    id: "custom",
    imageTransport: "prompt-path",
    name: "Custom Local CLI",
    description: "Custom executable or command template (supports {prompt} or stdin)",
    binary: "",
    candidatePaths: [],
    versionArgs: [],
    promptTransport: "stdin",
    supportsModelFlag: false,
    supportsAutoApprove: false,
    docsHint: "my-cli --prompt {prompt}"
  }
] as const;

export function getLocalCliPreset(
  presetId: string | null | undefined
): LocalCliPreset | null {
  if (!presetId) {
    return null;
  }

  return (
    localCliPresets.find((preset) => preset.id === presetId.trim().toLowerCase()) ??
    null
  );
}

export function isLocalCliPresetId(value: string): value is LocalCliPresetId {
  return localCliPresets.some((preset) => preset.id === value);
}

export type LocalCliInvocationInput = {
  imagePaths?: string[];
  presetId: LocalCliPresetId;
  prompt: string;
  binaryPath?: string;
  commandOverride?: string;
  cwd?: string;
  extraArgs?: string;
  model?: string;
  permissionMode?: LocalCliPermissionMode;
  streamJson?: boolean;
  sessionId?: string | null;
};

export type LocalCliInvocation = {
  command: string;
  args: string[];
  stdin: string | null;
  cwd?: string;
};

export function buildLocalCliInvocation(
  input: LocalCliInvocationInput
): LocalCliInvocation {
  const preset = getLocalCliPreset(input.presetId);
  if (!preset) throw new Error(`Unknown Local CLI preset: ${input.presetId}`);
  const paths = input.imagePaths ?? [];
  const transport = preset.imageTransport;
  const imageArgs = transport === "@file" ? paths.map(path => "@" + path)
    : transport === "--image" || transport === "--file" ? paths.flatMap(path => [transport, path]) : [];
  const prompt = !paths.length || transport !== "prompt-path" ? input.prompt : [
    input.prompt,
    "Read the following image files with your image viewer before answering. If access or vision is unavailable, say so explicitly.",
    ...paths.map((path, index) => "[Image " + (index + 1) + "] " + path)
  ].join("\n");
  const extraArgs = splitShellArgs(input.extraArgs ?? "");
  const model = input.model?.trim() ?? "";
  const permissionMode = input.permissionMode ?? "auto-approve";
  const cwd = input.cwd?.trim() || undefined;
  const streamJson = Boolean(input.streamJson);
  const sessionId = input.sessionId?.trim() || undefined;

  if (input.presetId === "custom") {
    const template = input.commandOverride?.trim() || input.binaryPath?.trim() || "";
    const parts = splitShellArgs(template);

    if (parts.length === 0) {
      throw new Error("Custom Local CLI requires a command template or binary path");
    }

    const hasPlaceholder = parts.some((part) => part.includes("{prompt}"));
    const expanded = parts.map((part) =>
      part.includes("{prompt}") ? part.replaceAll("{prompt}", prompt) : part
    );

    return {
      command: expanded[0],
      args: [...expanded.slice(1), ...extraArgs],
      stdin: hasPlaceholder ? null : `${prompt}\n`,
      ...(cwd ? { cwd } : {})
    };
  }

  const command =
    input.commandOverride?.trim() || input.binaryPath?.trim() || preset.binary;

  switch (preset.id) {
    case "claude": {
      const args = streamJson
        ? [
            "-p",
            "--output-format",
            "stream-json",
            "--verbose",
            "--include-partial-messages"
          ]
        : ["-p", "--output-format", "text"];

      if (permissionMode === "auto-approve") {
        args.push("--dangerously-skip-permissions");
      }
      if (sessionId) {
        args.push("--resume", sessionId);
      }
      if (model) {
        args.push("--model", model);
      }
      args.push(...extraArgs);

      return {
        command,
        args,
        stdin: `${prompt}\n`,
        ...(cwd ? { cwd } : {})
      };
    }

    case "pi":
    case "dsh": {
      const args = preset.id === "pi" ? ["--print", "--no-session"] : ["headless"];
      if (preset.id === "dsh") {
        if (streamJson && !extraArgs.includes("--json")) args.push("--json");
        if (sessionId) args.push("--session-id", sessionId);
      }
      if (preset.id === "pi" && model) {
        args.push("--model", model);
      }
      if (preset.id === "dsh" && permissionMode === "auto-approve") {
        args.push("--permission-mode", "workspace-write", "--approval-policy", "never");
      }
      args.push(...extraArgs);
      if (preset.id === "dsh") {
        args.push("-");
      } else {
        args.push(...imageArgs);
      }
      return { command, args, stdin: `${prompt}\n`, ...(cwd ? { cwd } : {}) };
    }

    case "copilot": {
      const args = ["--silent"];
      if (permissionMode === "auto-approve") {
        args.push("--allow-all-tools");
      }
      if (model) {
        args.push("--model", model);
      }
      args.push(...extraArgs, "-p", prompt);
      return { command, args, stdin: null, ...(cwd ? { cwd } : {}) };
    }

    case "trae":
    case "codex": {
      if (sessionId && preset.supportsSessionResume) {
        const args = ["exec", "resume"];

        if (streamJson) {
          args.push("--json");
        }
        args.push("--skip-git-repo-check");

        if (permissionMode === "auto-approve") {
          args.push(
            "-c",
            'sandbox_mode="workspace-write"',
            "-c",
            'approval_policy="never"'
          );
        }
        if (model) {
          args.push("-m", model);
        }
        args.push(...extraArgs, ...imageArgs, sessionId, "-");

        return {
          command,
          args,
          stdin: `${prompt}\n`,
          ...(cwd ? { cwd } : {})
        };
      }

      const args = ["exec", ...imageArgs];

      if (streamJson && preset.streamProtocol) {
        args.push("--json");
      }
      args.push("--skip-git-repo-check");

      if (permissionMode === "auto-approve") {
        args.push("--sandbox", "workspace-write", "-c", 'approval_policy="never"');
      }
      if (cwd) {
        args.push("-C", cwd);
      }
      if (model) {
        args.push("-m", model);
      }
      args.push(...extraArgs, "-");

      return {
        command,
        args,
        stdin: `${prompt}\n`,
        ...(cwd ? { cwd } : {})
      };
    }

    case "opencode": {
      const args = ["run"];

      if (cwd) {
        args.push("--dir", cwd);
      }
      if (model) {
        args.push("-m", model);
      }
      args.push(...extraArgs, prompt, ...imageArgs);

      return {
        command,
        args,
        stdin: null,
        ...(cwd ? { cwd } : {})
      };
    }

    case "agy": {
      const args = ["--output-format", streamJson ? "stream-json" : "text"];
      if (sessionId) args.push("--conversation", sessionId);

      if (permissionMode === "auto-approve") {
        args.push("--dangerously-skip-permissions");
      }
      if (model) {
        args.push("--model", model);
      }
      args.push(...extraArgs, `-p=${prompt}`);

      return {
        command,
        args,
        stdin: null,
        ...(cwd ? { cwd } : {})
      };
    }

    case "gemini": {
      const args = ["-p", prompt];

      if (permissionMode === "auto-approve") {
        args.push("--yolo");
      }
      if (model) {
        args.push("-m", model);
      }
      args.push(...extraArgs);

      return {
        command,
        args,
        stdin: null,
        ...(cwd ? { cwd } : {})
      };
    }

    case "cursor": {
      const args = ["agent", "-p", prompt];

      if (permissionMode === "auto-approve") {
        args.push("--force");
      }
      args.push(...extraArgs);

      return {
        command,
        args,
        stdin: null,
        ...(cwd ? { cwd } : {})
      };
    }

    default: {
      throw new Error(`Unsupported Local CLI preset: ${preset.id}`);
    }
  }
}

export function splitShellArgs(input: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let escaping = false;

  for (const char of input.trim()) {
    if (escaping) {
      current += char;
      escaping = false;
      continue;
    }

    if (char === "\\") {
      escaping = true;
      continue;
    }

    if (quote) {
      if (char === quote) {
        quote = null;
      } else {
        current += char;
      }
      continue;
    }

    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }

    if (/\s/.test(char)) {
      if (current) {
        parts.push(current);
        current = "";
      }
      continue;
    }

    current += char;
  }

  if (quote) {
    throw new Error("Command arguments contain an unterminated quote");
  }

  if (escaping) {
    current += "\\";
  }

  if (current) {
    parts.push(current);
  }

  return parts;
}
