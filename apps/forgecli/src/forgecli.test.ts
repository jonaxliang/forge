import { buildLocalCliInvocation, localCliPresets } from "@forge/core";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { executeCliAgent } from "./connectors";
import { loadForgeCliState, resolveForgeCliPaths } from "./state";
import { runForgeCli } from "./index";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { force: true, recursive: true })
    )
  );
});

async function createHome() {
  const directory = await mkdtemp(join(tmpdir(), "forgecli-test-"));
  temporaryDirectories.push(directory);

  return directory;
}

describe("forgecli local state", () => {
  it("discovers Pi in the newest NVM version when PATH is empty", async () => {
    const home = await createHome();
    const env = { HOME: home, NVM_DIR: join(home, "nvm"), PATH: "" };
    await mkdir(join(home, ".local/bin/pi"), { recursive: true });
    for (const version of ["v22.9.0", "v22.22.0"]) {
      const bin = join(env.NVM_DIR, "versions/node", version, "bin");
      await mkdir(bin, { recursive: true });
      await writeFile(join(bin, "pi"), "#!/bin/sh\n", { mode: 0o755 });
    }
    const stdout = vi.fn();
    await runForgeCli(["agent", "discover"], { env, stdout });
    expect(stdout).toHaveBeenCalledWith(`pi\tinstalled\t${env.NVM_DIR}/versions/node/v22.22.0/bin/pi`);
  });

  it.each([
    [["agent", "add"], "forgecli agent add codex --preset codex"],
    [["agent", "add", "demo"], "--connector cli"],
    [["agent", "add", "demo", "--connector", "cli"], "--command"],
    [["agent", "add", "demo", "--preset", "unknown"], "Supported:"],
    [["agent", "oops"], "Unknown agent command"],
    [["oops"], "forgecli --help"]
  ] as const)("reports invalid arguments %j without rejecting", async (args, hint) => {
    const stderr = vi.fn();
    expect(await runForgeCli([...args], { stderr, stdout: vi.fn() })).toBe(1);
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining(hint));
  });

  it.each(["README.md", "README.zh-CN.md", "docs/forge-technical-decisions.md"])(
    "accepts the documented local Agent commands in %s",
    async (file) => {
      const home = await createHome();
      const doc = await readFile(new URL(`../../../${file}`, import.meta.url), "utf8");
      const commands = [...doc.matchAll(/^apps\/forgecli\/dist\/index\.js (.+)$/gm)];
      const output: string[] = [];
      for (const [, args] of commands) {
        expect(await runForgeCli(args.trim().split(/\s+/), {
          env: { FORGECLI_HOME: home },
          stdout: (line) => output.push(line),
          stderr: (line) => { throw new Error(line); }
        })).toBe(0);
      }
      expect(output).toContain("forgecli doctor: ok");
      expect(output.some((line) => /^codex\t(installed|missing)\t/.test(line))).toBe(true);
      expect(output.some((line) => line.startsWith("codex\tcli:codex\t"))).toBe(true);
    }
  );

  it("reports healthy status from doctor", async () => {
    const output: string[] = [];
    const exitCode = await runForgeCli(["doctor"], {
      stderr: (line) => output.push(line),
      stdout: (line) => output.push(line)
    });

    expect(exitCode).toBe(0);
    expect(output.join("\n")).toContain("forgecli doctor: ok");
  });

  it("registers CLI and MCP agents in local state", async () => {
    const home = await createHome();

    const cliExitCode = await runForgeCli(
      ["agent", "add", "coco", "--connector", "cli", "--command", "coco run"],
      {
        env: { FORGECLI_HOME: home },
        stderr: () => undefined,
        stdout: () => undefined
      }
    );
    const mcpExitCode = await runForgeCli(
      [
        "agent",
        "add",
        "codex",
        "--connector",
        "mcp",
        "--command",
        "codex mcp-server",
        "--tool",
        "codex"
      ],
      {
        env: { FORGECLI_HOME: home },
        stderr: () => undefined,
        stdout: () => undefined
      }
    );

    await expect(
      loadForgeCliState({ env: { FORGECLI_HOME: home } })
    ).resolves.toMatchObject({
      agents: [
        {
          command: "coco run",
          connector: "cli",
          name: "coco"
        },
        {
          command: "codex mcp-server",
          connector: "mcp",
          name: "codex",
          tool: "codex"
        }
      ]
    });
    expect(
      (
        await stat(
          resolveForgeCliPaths({
            env: { FORGECLI_HOME: home }
          }).configFile
        )
      ).mode & 0o777
    ).toBe(0o600);
    expect(cliExitCode).toBe(0);
    expect(mcpExitCode).toBe(0);
  });
});

describe("CLI Connector", () => {
  it("passes the job payload on stdin and captures stdout", async () => {
    const home = await createHome();
    const scriptPath = join(home, "agent.mjs");

    await writeFile(
      scriptPath,
      [
        "let input = '';",
        "process.stdin.setEncoding('utf8');",
        "process.stdin.on('data', (chunk) => input += chunk);",
        "process.stdin.on('end', () => {",
        "  const payload = JSON.parse(input);",
        "  process.stdout.write(`handled:${payload.nodeRun.nodeId}`);",
        "});"
      ].join("\n")
    );

    const result = await executeCliAgent(
      {
        command: `${process.execPath} ${scriptPath}`,
        connector: "cli",
        name: "coco"
      },
      {
        id: "job_1",
        nodeRun: {
          id: "ndr_1",
          nodeId: "implement"
        },
        task: {
          body: "Use the local agent.",
          id: "tsk_1",
          title: "Run local agent"
        }
      }
    );

    expect(result).toMatchObject({
      exitCode: 0,
      stderr: "",
      stdout: "handled:implement"
    });
  });

  it.each(localCliPresets.filter((preset) => preset.id !== "custom"))(
    "passes Core's arguments and stdin to $id",
    async ({ id }) => {
      const cwd = await createHome();
      const scriptPath = join(cwd, "agent");
      await writeFile(
        scriptPath,
        [
          "#!/usr/bin/env node",
          "const stdin = require('node:fs').readFileSync(0, 'utf8');",
          "process.stdout.write(JSON.stringify({ args: process.argv.slice(2), stdin }));"
        ].join("\n"),
        { mode: 0o755 }
      );
      const prompt = "hello world\n--example";
      const options = { model: "test-model", permissionMode: "default" } as const;
      const result = await executeCliAgent(
        { command: scriptPath, connector: "cli", name: id, preset: id, ...options },
        { id: "job_1", prompt, workspace: { worktreePath: cwd } }
      );
      const expected = buildLocalCliInvocation({ presetId: id, prompt, cwd, ...options });
      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({
        args: expected.args,
        stdin: expected.stdin ?? ""
      });
    }
  );

  it("reports a failed local command without throwing away stderr", async () => {
    const home = await createHome();
    const scriptPath = join(home, "fail.mjs");

    await writeFile(
      scriptPath,
      "process.stderr.write('agent failed'); process.exit(7);"
    );

    const result = await executeCliAgent(
      {
        command: `${process.execPath} ${scriptPath}`,
        connector: "cli",
        name: "coco"
      },
      {
        id: "job_1",
        nodeRun: {
          id: "ndr_1",
          nodeId: "implement"
        },
        task: {
          body: "Use the local agent.",
          id: "tsk_1",
          title: "Run local agent"
        }
      }
    );

    expect(result).toMatchObject({
      exitCode: 7,
      stderr: "agent failed",
      stdout: ""
    });
  });

  it("runs a local command inside the job worktree when provided", async () => {
    const home = await createHome();
    const worktreePath = join(home, "worktrees", "job_1");
    const scriptPath = join(home, "read-marker.mjs");

    await mkdir(worktreePath, { recursive: true });
    await writeFile(join(worktreePath, "marker.txt"), "isolated worktree");
    await writeFile(
      scriptPath,
      [
        "import { readFileSync } from 'node:fs';",
        "process.stdout.write(readFileSync('marker.txt', 'utf8'));"
      ].join("\n")
    );

    const result = await executeCliAgent(
      {
        command: `${process.execPath} ${scriptPath}`,
        connector: "cli",
        name: "coco"
      },
      {
        id: "job_1",
        nodeRun: {
          id: "ndr_1",
          nodeId: "implement"
        },
        workspace: {
          worktreePath
        }
      }
    );

    expect(result).toMatchObject({
      exitCode: 0,
      stderr: "",
      stdout: "isolated worktree"
    });
  });
});
