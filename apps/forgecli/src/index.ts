#!/usr/bin/env node

import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { cliPresetSpecs, discoverLocalCliPresets } from "./connectors.js";
import {
  loadForgeCliState,
  saveForgeCliState,
  type ForgeCliAgent,
  type ForgeCliEnvironment
} from "./state.js";

type ForgeCliIo = {
  env?: ForgeCliEnvironment;
  stderr: (line: string) => void;
  stdout: (line: string) => void;
};

const defaultIo: ForgeCliIo = {
  env: process.env,
  stderr: (line) => process.stderr.write(`${line}\n`),
  stdout: (line) => process.stdout.write(`${line}\n`)
};

export async function runForgeCli(
  argv = process.argv.slice(2),
  io: ForgeCliIo = defaultIo
) {
  try {
    const [group = "help", command = ""] = argv;

    if (group === "doctor") {
      io.stdout("forgecli doctor: ok");
      return 0;
    }

    if (group === "agent") {
      return await runAgentCommand(command, argv.slice(2), io);
    }

    const help = group === "help" || group === "--help" || group === "-h";
    if (!help) io.stderr(`Unknown command "${group}". Run forgecli --help for available commands.`);
    printUsage(io);
    return help ? 0 : 1;
  } catch (error) {
    io.stderr(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function runAgentCommand(command: string, args: string[], io: ForgeCliIo) {
  if (command === "discover") {
    const discovered = discoverLocalCliPresets(io.env as NodeJS.ProcessEnv);

    for (const cli of discovered) {
      io.stdout(
        `${cli.id}\t${cli.installed ? "installed" : "missing"}\t${cli.resolvedPath ?? "-"}`
      );
    }

    return 0;
  }

  if (command === "add") {
    const parsed = parseArgs({
      allowPositionals: true,
      args,
      options: {
        command: {
          type: "string"
        },
        connector: {
          type: "string"
        },
        model: {
          type: "string"
        },
        "permission-mode": {
          type: "string"
        },
        preset: {
          type: "string"
        },
        tool: {
          type: "string"
        }
      },
      strict: true
    });
    const [name] = parsed.positionals;
    const presetId = parsed.values.preset?.trim().toLowerCase();
    const matchedPreset = presetId
      ? cliPresetSpecs.find((spec) => spec.id === presetId)
      : undefined;

    if (presetId && !matchedPreset) {
      throw new Error(
        `Unknown preset "${presetId}". Supported: ${cliPresetSpecs.map((s) => s.id).join(", ")}`
      );
    }

    const connector = parsed.values.connector ?? (matchedPreset ? "cli" : undefined);
    let agentCommand = parsed.values.command?.trim();

    if (!agentCommand && matchedPreset) {
      const detected = discoverLocalCliPresets(io.env as NodeJS.ProcessEnv).find(
        (item) => item.id === matchedPreset.id
      );
      agentCommand = detected?.resolvedPath ?? matchedPreset.binary;
    }

    if (!name?.trim()) {
      throw new Error("Missing agent name. Example: forgecli agent add codex --preset codex");
    }

    if (connector !== "cli" && connector !== "mcp") {
      throw new Error("Use --connector cli or --connector mcp, or choose a preset with --preset.");
    }

    if (!agentCommand) {
      throw new Error('Missing --command. Example: forgecli agent add codex --connector mcp --command "codex mcp-server"');
    }

    const permissionMode =
      parsed.values["permission-mode"] === "default"
        ? "default"
        : parsed.values["permission-mode"] === "auto-approve"
          ? "auto-approve"
          : undefined;

    const state = await loadForgeCliState({ env: io.env });
    const agent: ForgeCliAgent = {
      ...(parsed.values.tool?.trim() ? { tool: parsed.values.tool.trim() } : {}),
      ...(matchedPreset ? { preset: matchedPreset.id } : {}),
      ...(parsed.values.model?.trim() ? { model: parsed.values.model.trim() } : {}),
      ...(permissionMode ? { permissionMode } : {}),
      command: agentCommand,
      connector,
      name: name.trim()
    };
    const agents = [
      ...state.agents.filter((candidate) => candidate.name !== agent.name),
      agent
    ];

    await saveForgeCliState(
      {
        ...state,
        agents
      },
      { env: io.env }
    );
    io.stdout(
      `forgecli agent ${agent.name} registered with ${agent.preset ? `preset:${agent.preset}` : agent.connector}`
    );
    return 0;
  }

  if (command === "list") {
    const state = await loadForgeCliState({ env: io.env });

    if (state.agents.length === 0) {
      io.stdout("No local agents registered. Run forgecli agent discover to find installed CLIs.");
      return 0;
    }

    for (const agent of state.agents) {
      const mode = agent.preset ? `${agent.connector}:${agent.preset}` : agent.connector;
      io.stdout(`${agent.name}\t${mode}\t${agent.command}`);
    }

    return 0;
  }

  io.stderr(command ? `Unknown agent command "${command}".` : "Choose an agent command: discover, add or list.");
  printUsage(io);
  return 1;
}

function printUsage(io: ForgeCliIo) {
  io.stdout("Usage:");
  io.stdout("  forgecli doctor");
  io.stdout("  forgecli agent discover");
  io.stdout(`  forgecli agent add <name> --preset <${cliPresetSpecs.map((spec) => spec.id).join("|")}> [--model <model>]`);
  io.stdout("  forgecli agent add <name> --connector <cli|mcp> --command <command>");
  io.stdout("  forgecli agent list");
}

if (isDirectRun()) {
  runForgeCli().then((exitCode) => {
    process.exitCode = exitCode;
  });
}

function isDirectRun() {
  return process.argv[1] === fileURLToPath(import.meta.url);
}
