import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type ForgeCliAgent = {
  name: string;
  connector: "cli" | "mcp";
  command: string;
  preset?: string;
  model?: string;
  permissionMode?: "default" | "auto-approve";
  tool?: string;
};

export type ForgeCliState = {
  agents: ForgeCliAgent[];
};

export type ForgeCliEnvironment = {
  FORGECLI_HOME?: string;
  HOME?: string;
  XDG_CONFIG_HOME?: string;
  XDG_STATE_HOME?: string;
};

export type ForgeCliStateOptions = {
  env?: ForgeCliEnvironment;
};

export function createDefaultForgeCliState(): ForgeCliState {
  return {
    agents: []
  };
}

export function resolveForgeCliPaths({ env = process.env }: ForgeCliStateOptions = {}) {
  if (env.FORGECLI_HOME?.trim()) {
    return {
      configFile: join(env.FORGECLI_HOME, "state.json")
    };
  }

  const home = env.HOME?.trim() || homedir();
  const configHome = env.XDG_CONFIG_HOME?.trim() || join(home, ".config");

  return {
    configFile: join(configHome, "forgecli", "state.json")
  };
}

export async function loadForgeCliState(
  options: ForgeCliStateOptions = {}
): Promise<ForgeCliState> {
  const paths = resolveForgeCliPaths(options);

  try {
    const parsed = JSON.parse(await readFile(paths.configFile, "utf8")) as Partial<ForgeCliState>;

    return {
      agents: Array.isArray(parsed.agents) ? parsed.agents.map(normalizeAgent) : []
    };
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return createDefaultForgeCliState();
    }

    throw error;
  }
}

export async function saveForgeCliState(
  state: ForgeCliState,
  options: ForgeCliStateOptions = {}
) {
  const paths = resolveForgeCliPaths(options);
  const normalized: ForgeCliState = {
    agents: state.agents.map(normalizeAgent)
  };
  const temporaryFile = `${paths.configFile}.${process.pid}.tmp`;

  await mkdir(dirname(paths.configFile), { mode: 0o700, recursive: true });
  await writeFile(temporaryFile, `${JSON.stringify(normalized, null, 2)}\n`, {
    mode: 0o600
  });
  await rename(temporaryFile, paths.configFile);
  await chmod(paths.configFile, 0o600);
}

function normalizeAgent(agent: ForgeCliAgent): ForgeCliAgent {
  return {
    ...(agent.tool?.trim() ? { tool: agent.tool.trim() } : {}),
    ...(agent.preset?.trim() ? { preset: agent.preset.trim() } : {}),
    ...(agent.model?.trim() ? { model: agent.model.trim() } : {}),
    ...(agent.permissionMode ? { permissionMode: agent.permissionMode } : {}),
    command: agent.command.trim(),
    connector: agent.connector,
    name: agent.name.trim()
  };
}
