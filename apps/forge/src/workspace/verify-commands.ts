import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { normalizeWorkspacePathInput } from "./workspace-discovery.js";

export function detectWorkspaceVerifyCommands(
  workspacePath: string | null | undefined
): string[] {
  const trimmed = normalizeWorkspacePathInput(workspacePath);
  if (!trimmed) {
    return [];
  }
  const root = resolve(trimmed);
  try {
    if (!existsSync(root) || !statSync(root).isDirectory()) {
      return [];
    }
  } catch {
    return [];
  }

  const commands: string[] = [];
  const addCommand = (cmd: string) => {
    if (!commands.includes(cmd)) {
      commands.push(cmd);
    }
  };

  const pkgJsonPath = join(root, "package.json");
  if (existsSync(pkgJsonPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8")) as {
        packageManager?: unknown;
        scripts?: Record<string, unknown>;
      };
      const pmField =
        typeof pkg.packageManager === "string" ? pkg.packageManager : "";
      const runner =
        pmField.startsWith("pnpm") || existsSync(join(root, "pnpm-lock.yaml"))
          ? "pnpm"
          : pmField.startsWith("yarn") || existsSync(join(root, "yarn.lock"))
            ? "yarn"
            : pmField.startsWith("bun") ||
                existsSync(join(root, "bun.lockb")) ||
                existsSync(join(root, "bun.lock"))
              ? "bun"
              : "npm";
      const scripts =
        pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {};
      const preferredScripts = ["typecheck", "test", "lint", "check", "build"];

      for (const scriptName of preferredScripts) {
        if (typeof scripts[scriptName] === "string" && scripts[scriptName].trim()) {
          if (runner === "npm") {
            addCommand(scriptName === "test" ? "npm test" : `npm run ${scriptName}`);
          } else if (runner === "bun") {
            addCommand(scriptName === "test" ? "bun test" : `bun run ${scriptName}`);
          } else {
            addCommand(`${runner} ${scriptName}`);
          }
        }
      }
    } catch {
      // Ignore malformed package.json
    }
  }

  if (existsSync(join(root, "Cargo.toml"))) {
    addCommand("cargo check");
    addCommand("cargo test");
  }

  if (existsSync(join(root, "go.mod"))) {
    addCommand("go test ./...");
    addCommand("go vet ./...");
  }

  if (
    existsSync(join(root, "pyproject.toml")) ||
    existsSync(join(root, "pytest.ini"))
  ) {
    addCommand("pytest");
  }

  const makefilePath = join(root, "Makefile");
  if (existsSync(makefilePath)) {
    try {
      const content = readFileSync(makefilePath, "utf8");
      for (const target of ["test", "check", "lint"]) {
        if (new RegExp(`^${target}\\s*:`, "m").test(content)) {
          addCommand(`make ${target}`);
        }
      }
    } catch {
      // Ignore unreadable Makefile
    }
  }

  return commands.slice(0, 6);
}
