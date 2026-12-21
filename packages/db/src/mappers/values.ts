import type { ExecutorType } from "../domain.js";

export function normalizeExecutorType(
  value: string | null | undefined,
  localCliPreset?: string | null
): ExecutorType {
  if (value === "local-cli" || value === "model-api") {
    return value;
  }
  return localCliPreset?.trim() ? "local-cli" : "model-api";
}

export function parseStringList(value: string) {
  try {
    const parsed = JSON.parse(value) as unknown;

    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}
