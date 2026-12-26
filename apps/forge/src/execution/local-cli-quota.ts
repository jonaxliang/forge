import { getLocalCliPreset, type LocalCliPresetId } from "@forge/core";
import { spawn } from "node:child_process";
import { z } from "zod";
import { cliEnvironment, resolveExecutablePath } from "./local-cli-runner.js";

export type LocalCliQuotaWindow = {
  windowDurationMins: number | null;
  usedPercent: number;
  remainingPercent: number;
  resetsAt: number | null;
};

export type LocalCliQuotaCredits = {
  hasCredits: boolean;
  unlimited: boolean;
  balance: string | null;
};

export type LocalCliQuota = {
  presetId: LocalCliPresetId;
  planType: string;
  windows: LocalCliQuotaWindow[];
  credits: LocalCliQuotaCredits | null;
  fetchedAt: string;
};

export type LocalCliQuotaMap = Partial<Record<LocalCliPresetId, LocalCliQuota>>;

export type LocalCliQuotaReadOptions = {
  presetId?: LocalCliPresetId;
  refresh?: boolean;
  timeoutMs?: number;
};

const QUOTA_SUPPORTED_PRESETS: readonly LocalCliPresetId[] = ["codex"];
const POSITIVE_CACHE_TTL_MS = 60_000;
const NEGATIVE_CACHE_TTL_MS = 30_000;
const DEFAULT_PROBE_TIMEOUT_MS = 6_000;

const codexWindowSchema = z.object({
  usedPercent: z.number().finite(),
  windowDurationMins: z.number().int().positive().nullable().optional(),
  resetsAt: z.number().int().positive().nullable().optional()
});

const codexCreditsSchema = z.object({
  hasCredits: z.boolean(),
  unlimited: z.boolean(),
  balance: z.string().nullable().optional()
});

const codexAccountResultSchema = z.object({
  account: z
    .object({
      type: z.string(),
      planType: z.string().nullable().optional()
    })
    .nullable()
    .optional()
});

const codexRateLimitsResultSchema = z.object({
  rateLimits: z
    .object({
      planType: z.string().nullable().optional(),
      primary: codexWindowSchema.nullable().optional(),
      secondary: codexWindowSchema.nullable().optional(),
      credits: codexCreditsSchema.nullable().optional()
    })
    .nullable()
    .optional()
});

function normalizeWindow(raw: z.infer<typeof codexWindowSchema>): LocalCliQuotaWindow {
  const usedPercent = Math.max(0, Math.min(100, Math.round(raw.usedPercent)));
  return {
    windowDurationMins: raw.windowDurationMins ?? null,
    usedPercent,
    remainingPercent: Math.max(0, Math.min(100, 100 - usedPercent)),
    resetsAt: raw.resetsAt ?? null
  };
}

export function parseCodexAppServerQuota(
  accountResult: unknown,
  rateLimitsResult: unknown,
  fetchedAt = new Date().toISOString()
): LocalCliQuota | null {
  const parsedAccount = codexAccountResultSchema.safeParse(accountResult);
  if (!parsedAccount.success || parsedAccount.data.account?.type !== "chatgpt") {
    return null;
  }

  const parsedLimits = codexRateLimitsResultSchema.safeParse(rateLimitsResult);
  const snapshot = parsedLimits.success ? parsedLimits.data.rateLimits : null;
  if (!snapshot) {
    return null;
  }

  const planType = (snapshot.planType ?? parsedAccount.data.account.planType ?? "").trim();
  if (!planType || planType.toLowerCase() === "unknown") {
    return null;
  }

  const windows: LocalCliQuotaWindow[] = [];
  if (snapshot.primary) windows.push(normalizeWindow(snapshot.primary));
  if (snapshot.secondary) windows.push(normalizeWindow(snapshot.secondary));

  const credits: LocalCliQuotaCredits | null = snapshot.credits?.hasCredits
    ? {
        hasCredits: true,
        unlimited: snapshot.credits.unlimited,
        balance: snapshot.credits.balance?.trim() || null
      }
    : null;

  if (!windows.length && !credits) {
    return null;
  }

  return {
    presetId: "codex",
    planType,
    windows,
    credits,
    fetchedAt
  };
}

export async function probeCodexPlanQuota(
  binaryPath: string,
  env: NodeJS.ProcessEnv = process.env,
  timeoutMs = DEFAULT_PROBE_TIMEOUT_MS
): Promise<LocalCliQuota | null> {
  return new Promise((resolve) => {
    let settled = false;
    let buffer = "";
    let accountResult: unknown;
    let rateLimitsResult: unknown;
    let hasAccount = false;
    let hasRateLimits = false;

    const child = spawn(binaryPath, ["-s", "read-only", "-a", "never", "app-server"], {
      env: cliEnvironment(binaryPath, env),
      stdio: ["pipe", "pipe", "pipe"]
    });

    const finish = (value: LocalCliQuota | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.stdin?.end();
      } catch {
        // Ignore stream shutdown errors.
      }
      if (!child.killed) {
        child.kill("SIGTERM");
      }
      resolve(value);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);

    const writeFrame = (frame: Record<string, unknown>) => {
      if (settled || !child.stdin?.writable) return;
      try {
        child.stdin.write(`${JSON.stringify(frame)}\n`);
      } catch {
        finish(null);
      }
    };

    child.stdin?.on("error", () => {
      // Ignore EPIPE when the child closes early.
    });
    child.on("error", () => finish(null));
    child.on("close", () => finish(null));

    child.stdout?.on("data", (chunk: Buffer | string) => {
      if (settled) return;
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        let msg: Record<string, unknown>;
        try {
          const parsed = JSON.parse(line);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
          msg = parsed as Record<string, unknown>;
        } catch {
          continue;
        }

        if (msg.id === 1) {
          if (msg.error) {
            finish(null);
            return;
          }
          writeFrame({ method: "initialized" });
          writeFrame({ id: 2, method: "account/read", params: { refreshToken: false } });
          writeFrame({ id: 3, method: "account/rateLimits/read" });
        } else if (msg.id === 2) {
          if (msg.error) {
            finish(null);
            return;
          }
          accountResult = msg.result;
          hasAccount = true;
          const quickCheck = codexAccountResultSchema.safeParse(accountResult);
          if (!quickCheck.success || quickCheck.data.account?.type !== "chatgpt") {
            finish(null);
            return;
          }
        } else if (msg.id === 3) {
          if (msg.error) {
            finish(null);
            return;
          }
          rateLimitsResult = msg.result;
          hasRateLimits = true;
        }

        if (hasAccount && hasRateLimits) {
          finish(parseCodexAppServerQuota(accountResult, rateLimitsResult));
          return;
        }
      }
    });

    writeFrame({
      id: 1,
      method: "initialize",
      params: { clientInfo: { name: "forge", version: "0.1.0" } }
    });
  });
}

type QuotaCacheEntry = {
  path: string;
  expires: number;
  result: Promise<LocalCliQuota | null>;
};

export type LocalCliQuotaReader = (options?: LocalCliQuotaReadOptions) => Promise<LocalCliQuotaMap>;

export function createLocalCliQuotaReader(env: NodeJS.ProcessEnv = process.env): LocalCliQuotaReader {
  const cache = new Map<LocalCliPresetId, QuotaCacheEntry>();

  return async (options: LocalCliQuotaReadOptions = {}): Promise<LocalCliQuotaMap> => {
    const targets = options.presetId
      ? QUOTA_SUPPORTED_PRESETS.filter((id) => id === options.presetId)
      : [...QUOTA_SUPPORTED_PRESETS];

    if (!targets.length) {
      return {};
    }

    const entries = await Promise.all(
      targets.map(async (presetId): Promise<[LocalCliPresetId, LocalCliQuota | null]> => {
        const preset = getLocalCliPreset(presetId);
        if (!preset || preset.id === "custom") {
          return [presetId, null];
        }

        const resolvedPath = resolveExecutablePath(
          preset.binary,
          preset.candidatePaths,
          env,
          preset.aliases
        );
        if (!resolvedPath) {
          cache.delete(presetId);
          return [presetId, null];
        }

        let entry = cache.get(presetId);
        if (options.refresh || entry?.path !== resolvedPath || entry.expires <= Date.now()) {
          const result = probeCodexPlanQuota(resolvedPath, env, options.timeoutMs);
          entry = {
            path: resolvedPath,
            expires: Date.now() + POSITIVE_CACHE_TTL_MS,
            result
          };
          cache.set(presetId, entry);
          const resolved = await result;
          if (!resolved && cache.get(presetId) === entry) {
            entry.expires = Date.now() + NEGATIVE_CACHE_TTL_MS;
          }
          return [presetId, resolved];
        }

        return [presetId, await entry.result];
      })
    );

    const quotas: LocalCliQuotaMap = {};
    for (const [presetId, quota] of entries) {
      if (quota) {
        quotas[presetId] = quota;
      }
    }
    return quotas;
  };
}
