import { z } from "zod";

const limit = z.coerce.number().int().positive().catch(16000);

export function contextChars() {
  return limit.parse(process.env.FORGE_CONTEXT_CHARS);
}

export function excerpt(text: string, size: number) {
  if (text.length <= size) return text;
  const marker = "\n...[truncated]...\n";
  if (size <= marker.length) return size ? text.slice(0, size - 1) + "…" : "";
  const head = Math.ceil((size - marker.length) / 2);
  return text.slice(0, head) + marker + text.slice(text.length - (size - marker.length - head));
}

export function allocateContext(values: string[], remaining = contextChars()) {
  const unique = [...new Set(values)].sort((a, b) => a.length - b.length);
  const result = new Map<string, string>();
  for (const [i, value] of unique.entries()) {
    const share = Math.ceil(remaining / (unique.length - i));
    const content = excerpt(value, share);
    result.set(value, content);
    remaining -= content.length;
  }
  return result;
}
