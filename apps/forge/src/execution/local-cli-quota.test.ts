import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseCodexAppServerQuota, probeCodexPlanQuota } from "./local-cli-quota.js";

describe("Codex plan quota parser and probe", () => {
  it("parses a ChatGPT Pro plan with weekly window and credits", () => {
    const quota = parseCodexAppServerQuota(
      { account: { type: "chatgpt", planType: "pro", email: "user@example.com" } },
      {
        rateLimits: {
          planType: "pro",
          primary: { usedPercent: 2, windowDurationMins: 10080, resetsAt: 1798855237 },
          secondary: null,
          credits: { hasCredits: true, unlimited: false, balance: "25795.8484300000" }
        }
      },
      "2026-12-26T00:00:00.000Z"
    );

    expect(quota).toEqual({
      presetId: "codex",
      planType: "pro",
      windows: [
        {
          windowDurationMins: 10080,
          usedPercent: 2,
          remainingPercent: 98,
          resetsAt: 1798855237
        }
      ],
      credits: {
        hasCredits: true,
        unlimited: false,
        balance: "25795.8484300000"
      },
      fetchedAt: "2026-12-26T00:00:00.000Z"
    });
  });

  it("parses a ChatGPT Plus plan with both 5-hour and weekly windows", () => {
    const quota = parseCodexAppServerQuota(
      { account: { type: "chatgpt", planType: "plus" } },
      {
        rateLimits: {
          planType: "plus",
          primary: { usedPercent: 35, windowDurationMins: 300, resetsAt: 1798860000 },
          secondary: { usedPercent: 12, windowDurationMins: 10080, resetsAt: 1799200000 },
          credits: { hasCredits: false, unlimited: false, balance: null }
        }
      },
      "2026-12-26T00:00:00.000Z"
    );

    expect(quota).toEqual({
      presetId: "codex",
      planType: "plus",
      windows: [
        { windowDurationMins: 300, usedPercent: 35, remainingPercent: 65, resetsAt: 1798860000 },
        { windowDurationMins: 10080, usedPercent: 12, remainingPercent: 88, resetsAt: 1799200000 }
      ],
      credits: null,
      fetchedAt: "2026-12-26T00:00:00.000Z"
    });
  });

  it("returns null for non-plan accounts (API key, unauthenticated, unknown plan, or empty limits)", () => {
    expect(
      parseCodexAppServerQuota(
        { account: { type: "apiKey" } },
        { rateLimits: { planType: "pro", primary: { usedPercent: 5, windowDurationMins: 300 } } }
      )
    ).toBeNull();

    expect(
      parseCodexAppServerQuota(
        { account: null },
        { rateLimits: { planType: "pro", primary: { usedPercent: 5, windowDurationMins: 300 } } }
      )
    ).toBeNull();

    expect(
      parseCodexAppServerQuota(
        { account: { type: "chatgpt", planType: "unknown" } },
        { rateLimits: { planType: "unknown", primary: { usedPercent: 5, windowDurationMins: 300 } } }
      )
    ).toBeNull();

    expect(
      parseCodexAppServerQuota(
        { account: { type: "chatgpt", planType: "plus" } },
        { rateLimits: { planType: "plus", primary: null, secondary: null, credits: null } }
      )
    ).toBeNull();
  });

  it("probes a Codex app-server process over stdio JSON-RPC", async () => {
    const dir = await mkdtemp(join(tmpdir(), "forge-codex-quota-"));
    try {
      const fakePlanBin = join(dir, "fake-codex-plan");
      await writeFile(
        fakePlanBin,
        `#!/usr/bin/env node
const readline = require("node:readline");
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.id === 1) {
    process.stdout.write(JSON.stringify({ id: 1, result: { userAgent: "codex-test" } }) + "\\n");
  } else if (msg.id === 2) {
    process.stdout.write(JSON.stringify({ id: 2, result: { account: { type: "chatgpt", planType: "pro" } } }) + "\\n");
  } else if (msg.id === 3) {
    process.stdout.write(JSON.stringify({
      id: 3,
      result: {
        rateLimits: {
          planType: "pro",
          primary: { usedPercent: 18, windowDurationMins: 10080, resetsAt: 1798855237 },
          secondary: null,
          credits: null
        }
      }
    }) + "\\n");
  }
});
`,
        "utf8"
      );
      await chmod(fakePlanBin, 0o755);

      const quota = await probeCodexPlanQuota(fakePlanBin, process.env, 3_000);
      expect(quota).toMatchObject({
        presetId: "codex",
        planType: "pro",
        windows: [{ windowDurationMins: 10080, usedPercent: 18, remainingPercent: 82, resetsAt: 1798855237 }],
        credits: null
      });

      const fakeApiKeyBin = join(dir, "fake-codex-apikey");
      await writeFile(
        fakeApiKeyBin,
        `#!/usr/bin/env node
const readline = require("node:readline");
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.id === 1) {
    process.stdout.write(JSON.stringify({ id: 1, result: {} }) + "\\n");
  } else if (msg.id === 2) {
    process.stdout.write(JSON.stringify({ id: 2, result: { account: { type: "apiKey" } } }) + "\\n");
  }
});
`,
        "utf8"
      );
      await chmod(fakeApiKeyBin, 0o755);

      expect(await probeCodexPlanQuota(fakeApiKeyBin, process.env, 3_000)).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
