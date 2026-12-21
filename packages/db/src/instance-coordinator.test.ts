import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createInstanceCoordinator } from "./instance-coordinator.js";

it("keeps live leases, signals peer changes once and reclaims departed resources", () => {
  const dir = mkdtempSync(join(tmpdir(), "forge-lease-"));
  const file = join(dir, "test.sqlite");
  writeFileSync(file, "");
  const a = createInstanceCoordinator(file, 8666);
  const b = createInstanceCoordinator(file, 18666);
  const c = createInstanceCoordinator(file, 28666);
  try {
    a.heartbeat();
    b.heartbeat();
    expect(a.claim("scheduler")).toBe(true);
    expect(b.claim("scheduler")).toBe(false);
    expect(a.busy()).toBe(false);
    expect(b.enter("task:one")).toBe(true);
    b.leave("task:one", true);
    expect(a.enter("task:one")).toBe(false);
    expect(b.busy()).toBe(true);
    b.changed();
    b.heartbeat();
    expect(a.heartbeat().changed).toBe(true);
    expect(a.heartbeat().changed).toBe(false);
    b.close();
    expect(c.heartbeat().departed).toBe(true);
    expect(a.heartbeat().departed).toBe(true);
    expect(a.claim("task:one")).toBe(true);
    expect(a.heartbeat().departed).toBe(false);
  } finally {
    a.close();
    c.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
