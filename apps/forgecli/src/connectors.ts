import { buildLocalCliInvocation, localCliPresets, nvmCliDirectories, type LocalCliInvocation } from "@forge/core";
import { spawn } from "node:child_process";
import { accessSync, constants, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import type { ForgeCliAgent } from "./state.js";

export const cliPresetSpecs = localCliPresets
  .filter((preset) => preset.id !== "custom")
  .map(({ id, name, binary, candidatePaths, aliases = [] }) => ({
    id, label: name, binary, candidatePaths, aliases
  }));

export function discoverLocalCliPresets(env: NodeJS.ProcessEnv = process.env) {
  const home = env.HOME?.trim() || homedir();
  const pathDirs = (env.PATH ?? "")
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);

  const root = join(env.NVM_DIR || join(home, ".nvm"), "versions", "node");
  let versions: string[] = [];
  try {
    versions = readdirSync(root);
  } catch {
    // NVM is optional.
  }
  pathDirs.push(...nvmCliDirectories(root, versions, env.NVM_BIN));

  return cliPresetSpecs.map((spec) => {
    const candidates = [
      ...spec.candidatePaths.map((entry) =>
        entry.startsWith("~/") ? join(home, entry.slice(2)) : entry
      ),
      ...pathDirs.flatMap((dir) => [spec.binary, ...spec.aliases].map((name) => join(dir, name)))
    ];
    let resolvedPath: string | null = null;

    for (const candidate of candidates) {
      try {
        accessSync(candidate, constants.X_OK);
        if (!statSync(candidate).isFile()) continue;
        resolvedPath = candidate;
        break;
      } catch {
        continue;
      }
    }

    return {
      ...spec,
      installed: Boolean(resolvedPath),
      resolvedPath
    };
  });
}

export type BridgeJobPayload = {
  id: string;
  prompt?: string;
  nodeRun?: unknown;
  task?: unknown;
  workspace?: {
    worktreePath?: string;
  };
  workflowFile?: unknown;
  workflowRun?: unknown;
};

export type AgentExecutionResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

export async function executeAgent(
  agent: ForgeCliAgent,
  payload: BridgeJobPayload
): Promise<AgentExecutionResult> {
  if (agent.connector === "mcp") {
    return executeMcpAgent(agent, payload);
  }

  return executeCliAgent(agent, payload);
}

export async function executeCliAgent(
  agent: Pick<
    ForgeCliAgent,
    "command" | "connector" | "model" | "name" | "permissionMode" | "preset"
  >,
  payload: BridgeJobPayload
): Promise<AgentExecutionResult> {
  const cwd = resolveJobWorktreePath(payload);

  if (agent.preset) {
    const preset = cliPresetSpecs.find((spec) => spec.id === agent.preset);
    if (!preset) {
      throw new Error(`Unsupported CLI preset: ${agent.preset}`);
    }
    return runCliInvocation(buildLocalCliInvocation({
      presetId: preset.id,
      binaryPath: agent.command,
      prompt: buildPromptFromBridgePayload(payload),
      model: agent.model,
      permissionMode: agent.permissionMode,
      cwd
    }));
  }

  const [command, ...args] = splitCommand(agent.command);
  if (!command) {
    throw new Error(`Agent ${agent.name} has an empty command`);
  }

  return runCliInvocation({ command, args, cwd, stdin: `${JSON.stringify(payload)}\n` });
}

function runCliInvocation({
  command, args, cwd, stdin
}: LocalCliInvocation): Promise<AgentExecutionResult> {
  return new Promise((resolve, reject) => {
    const bin = dirname(command);
    const useNvm = /\/versions\/node\/v\d+\.\d+\.\d+\/bin$/.test(bin) || bin === process.env.NVM_BIN;
    const child = spawn(command, args, {
      env: useNvm ? { ...process.env, PATH: [bin, process.env.PATH].filter(Boolean).join(delimiter) } : process.env,
      ...(cwd ? { cwd } : {}),
      stdio: ["pipe", "pipe", "pipe"]
    });
    const stdout: string[] = [];
    const stderr: string[] = [];

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({
        exitCode: code ?? 1,
        stderr: stderr.join(""),
        stdout: stdout.join("")
      });
    });

    child.stdin.end(stdin ?? undefined);
  });
}

function buildPromptFromBridgePayload(payload: BridgeJobPayload): string {
  const promptField = payload.prompt;
  if (typeof promptField === "string" && promptField.trim()) {
    return promptField.trim();
  }

  return `Execute this Forge workflow job and output only the deliverable:\n\n${JSON.stringify(payload, null, 2)}`;
}

function resolveJobWorktreePath(payload: BridgeJobPayload) {
  const worktreePath = payload.workspace?.worktreePath?.trim();

  return worktreePath || undefined;
}

export async function executeMcpAgent(
  agent: ForgeCliAgent,
  payload: BridgeJobPayload
): Promise<AgentExecutionResult> {
  const client = createMcpClient(agent.command);

  try {
    await client.request("initialize", {
      capabilities: {},
      clientInfo: {
        name: "forgecli",
        version: "0.0.0"
      },
      protocolVersion: "2025-11-25"
    });
    client.notify("notifications/initialized", {});
    const toolsResponse = await client.request("tools/list", {});
    const tools = readMcpTools(toolsResponse);
    const toolName = agent.tool ?? tools[0]?.name;

    if (!toolName) {
      throw new Error(`MCP agent ${agent.name} did not expose any tools`);
    }

    const result = await client.request("tools/call", {
      arguments: payload,
      name: toolName
    });

    return {
      exitCode: 0,
      stderr: "",
      stdout: JSON.stringify(result)
    };
  } finally {
    client.close();
  }
}

export function splitCommand(command: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: "'" | "\"" | null = null;
  let escaping = false;

  for (const char of command.trim()) {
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

    if (char === "'" || char === "\"") {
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
    throw new Error("Command contains an unterminated quote");
  }

  if (escaping) {
    current += "\\";
  }

  if (current) {
    parts.push(current);
  }

  return parts;
}

type JsonRpcMessage = {
  id?: number;
  result?: unknown;
  error?: {
    code: number;
    message: string;
  };
};

function createMcpClient(commandLine: string) {
  const command = splitCommand(commandLine);

  if (command.length === 0) {
    throw new Error("MCP command is empty");
  }

  const child = spawn(command[0], command.slice(1), {
    stdio: ["pipe", "pipe", "pipe"]
  });
  let nextId = 1;
  let buffer = "";
  const pending = new Map<
    number,
    {
      reject(error: Error): void;
      resolve(value: unknown): void;
    }
  >();

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      if (!line.trim()) {
        continue;
      }

      const message = JSON.parse(line) as JsonRpcMessage;

      if (typeof message.id !== "number") {
        continue;
      }

      const waiter = pending.get(message.id);

      if (!waiter) {
        continue;
      }

      pending.delete(message.id);

      if (message.error) {
        waiter.reject(new Error(message.error.message));
      } else {
        waiter.resolve(message.result);
      }
    }
  });
  child.on("error", (error) => {
    for (const waiter of pending.values()) {
      waiter.reject(error);
    }
    pending.clear();
  });

  return {
    close() {
      child.kill("SIGTERM");
    },
    notify(method: string, params: unknown) {
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
    },
    request(method: string, params: unknown) {
      const id = nextId++;

      child.stdin.write(
        `${JSON.stringify({ id, jsonrpc: "2.0", method, params })}\n`
      );

      return new Promise<unknown>((resolve, reject) => {
        const timeout = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`MCP request timed out: ${method}`));
        }, 15000);

        pending.set(id, {
          reject(error) {
            clearTimeout(timeout);
            reject(error);
          },
          resolve(value) {
            clearTimeout(timeout);
            resolve(value);
          }
        });
      });
    }
  };
}

function readMcpTools(response: unknown): Array<{ name: string }> {
  if (
    response &&
    typeof response === "object" &&
    "tools" in response &&
    Array.isArray(response.tools)
  ) {
    return response.tools.filter(
      (tool): tool is { name: string } =>
        Boolean(tool) && typeof tool === "object" && "name" in tool
    );
  }

  return [];
}
