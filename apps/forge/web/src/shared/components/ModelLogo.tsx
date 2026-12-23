import type { ReactNode } from "react";

const modelLogos = new Map([
  ["dsh", "deepseek"],
  ["pi", "pi"], ["trae", "trae"], ["copilot", "githubcopilot"],
  ["codex", "codex"], ["claude", "claude"], ["opencode", "opencode"],
  ["agy", "antigravity"], ["gemini", "gemini"], ["cursor", "cursor"],
  ["anthropic", "claude"], ["google", "gemini"], ["deepseek", "deepseek"],
  ["openai", "openai"], ["mistral", "mistral"], ["groq", "groq"],
  ["ollama", "ollama"], ["lmstudio", "lmstudio"], ["openrouter", "openrouter"]
]);

export function getModelLogo(brand?: string | null) {
  const logo = modelLogos.get(brand ?? "");
  return logo
    ? <img className="model-logo" src={`/brand/models/${logo}.svg`} alt="" width={16} height={16} />
    : null;
}

export function ModelLogo({ brand, fallback = null }: {
  brand?: string | null;
  fallback?: ReactNode;
}) {
  return getModelLogo(brand) ?? fallback;
}
