import { describe, expect, it, vi } from "vitest";
import {
  ensurePortAvailable,
  isForgeServerProcess,
  resolvePortConflictMode
} from "./port-guard.js";

describe("port-guard", () => {
  it("resolves port conflict mode from env and cli flags", () => {
    expect(resolvePortConflictMode({}, [])).toBe("prompt");
    expect(resolvePortConflictMode({ FORGE_AUTO_KILL_PORT: "1" }, [])).toBe("auto");
    expect(resolvePortConflictMode({}, ["--kill-port"])).toBe("auto");
    expect(resolvePortConflictMode({ FORGE_PORT_CONFLICT: "fail" }, [])).toBe("fail");
  });

  it("identifies stale Forge server processes", () => {
    expect(
      isForgeServerProcess({
        args: "node /repo/apps/forge/dist/index.js",
        command: "node",
        pid: 100
      })
    ).toBe(true);
    expect(
      isForgeServerProcess({
        args: "python3 -m http.server 3001",
        command: "python3",
        pid: 101
      })
    ).toBe(false);
  });

  it("prompts in interactive mode and kills occupant when confirmed", async () => {
    let freed = false;
    const killed: Array<[number, NodeJS.Signals | 0]> = [];
    const result = await ensurePortAvailable({
      findOccupants: () => [{ args: "node other-app.js", command: "node", pid: 4242 }],
      isInteractive: true,
      isPortFree: async () => freed,
      killProcess: (pid, signal) => {
        killed.push([pid, signal]);
        freed = true;
      },
      log: vi.fn(),
      mode: "prompt",
      port: 3001,
      promptConfirm: async () => true,
      sleep: async () => {}
    });

    expect(result).toEqual({ killedPids: [4242], ready: true });
    expect(killed).toEqual([[4242, "SIGTERM"]]);
  });

  it("does not kill occupant when user declines prompt", async () => {
    const killMock = vi.fn();
    const result = await ensurePortAvailable({
      findOccupants: () => [{ args: "node other-app.js", command: "node", pid: 4242 }],
      isInteractive: true,
      isPortFree: async () => false,
      killProcess: killMock,
      log: vi.fn(),
      mode: "prompt",
      port: 3001,
      promptConfirm: async () => false,
      sleep: async () => {}
    });

    expect(result.ready).toBe(false);
    expect(result.reason).toBe("user_declined");
    expect(killMock).not.toHaveBeenCalled();
  });

  it("auto-kills stale Forge process in non-interactive mode, but refuses unknown process", async () => {
    let freed = false;
    const forgeResult = await ensurePortAvailable({
      findOccupants: () => [
        { args: "node apps/forge/dist/index.js", command: "node", pid: 5001 }
      ],
      isInteractive: false,
      isPortFree: async () => freed,
      killProcess: () => {
        freed = true;
      },
      log: vi.fn(),
      mode: "prompt",
      port: 3001,
      sleep: async () => {}
    });
    expect(forgeResult.ready).toBe(true);

    const otherKill = vi.fn();
    const otherResult = await ensurePortAvailable({
      errorLog: vi.fn(),
      findOccupants: () => [
        { args: "postgres -p 3001", command: "postgres", pid: 5002 }
      ],
      isInteractive: false,
      isPortFree: async () => false,
      killProcess: otherKill,
      mode: "prompt",
      port: 3001,
      sleep: async () => {}
    });
    expect(otherResult.ready).toBe(false);
    expect(otherKill).not.toHaveBeenCalled();
  });
});
