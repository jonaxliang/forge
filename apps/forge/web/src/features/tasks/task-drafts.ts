import { useState } from "react";

export function readLocal<T>(key: string, fallback: T): T {
  try { return JSON.parse(window.localStorage.getItem(key) ?? "null") ?? fallback; }
  catch { return fallback; }
}

export function saveLocal(key: string, value: unknown) {
  try { window.localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { return false; }
}

export function useDraft(key: string, fallback = "") {
  const [values, setValues] = useState<Record<string, string>>({});
  const value = values[key] ?? readLocal(key, fallback);
  return [value, (next: string) => {
    saveLocal(key, next);
    setValues(current => ({ ...current, [key]: next }));
  }] as const;
}
