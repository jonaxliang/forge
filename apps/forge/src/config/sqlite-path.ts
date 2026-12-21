import { join } from "node:path";
import { lstatSync, realpathSync } from "node:fs";
import { homedir } from "node:os";

type ResolveForgeSqlitePathInput = {
  configuredPath?: string;
  currentDirectory: string;
  home?: string;
};

export function resolveForgeSqlitePath({
  configuredPath,
  currentDirectory,
  home = homedir()
}: ResolveForgeSqlitePathInput) {
  if (configuredPath?.trim()) {
    return configuredPath;
  }

  const shared = join(home, ".forge/workspace.sqlite");
  if (lstatSync(shared, { throwIfNoEntry: false })) return realpathSync(shared);
  return join(currentDirectory, "..", ".forge", "forge.sqlite");
}
