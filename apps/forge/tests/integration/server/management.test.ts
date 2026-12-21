import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const entry = resolve(import.meta.dirname, "../../../../../forge.sh");

describe("Forge management", () => {
  it("shows commands without blocking a non-interactive caller", () => {
    const result = spawnSync(entry, [], { encoding: "utf8", timeout: 3000 });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("restart");
    expect(result.stdout).toContain("bootstrap");
  });

  it("rejects invalid commands and ports before touching an instance", () => {
    expect(spawnSync(entry, ["bootstrap", "remove"]).status).toBe(1);
    expect(spawnSync(entry, ["status"], { env: { ...process.env, PORT: "0" } }).status).toBe(1);
  });
});
