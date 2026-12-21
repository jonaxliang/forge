import { join } from "node:path";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { resolveForgeSqlitePath } from "./sqlite-path.js";

describe("resolveForgeSqlitePath", () => {
  it("uses the user's workspace independently of the port or checkout, unless overridden", () => {
    const home = mkdtempSync(join(tmpdir(), "forge-path-"));
    try {
      const file = join(home, "storage.sqlite");
      mkdirSync(join(home, ".forge"));
      writeFileSync(file, "");
      symlinkSync(file, join(home, ".forge/workspace.sqlite"));
      for (const currentDirectory of ["/checkout/src", "/installed/dist"]) {
        expect(resolveForgeSqlitePath({ home, currentDirectory })).toBe(realpathSync(file));
        expect(resolveForgeSqlitePath({ home, currentDirectory, configuredPath: "isolated.sqlite" })).toBe("isolated.sqlite");
      }
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("uses the configured sqlite path when present", () => {
    expect(
      resolveForgeSqlitePath({
        configuredPath: "/tmp/custom-forge.sqlite",
        currentDirectory: "/repo/apps/forge/dist"
      })
    ).toBe("/tmp/custom-forge.sqlite");
  });

  it("uses the same package-local sqlite file from dev and build entrypoints", () => {
    const repositoryRoot = "/repo";
    const expectedPath = join(repositoryRoot, "apps/forge/.forge/forge.sqlite");

    expect(
      resolveForgeSqlitePath({
        currentDirectory: join(repositoryRoot, "apps/forge/src"), home: "/repo"
      })
    ).toBe(expectedPath);
    expect(
      resolveForgeSqlitePath({
        currentDirectory: join(repositoryRoot, "apps/forge/dist"), home: "/repo"
      })
    ).toBe(expectedPath);
  });
});
