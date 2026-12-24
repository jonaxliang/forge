import { createHash } from "node:crypto";
import { stripVTControlCharacters } from "node:util";

export function diagnoseFailure(message: string, review = false) {
  const clean = stripVTControlCharacters(message);
  const normalized = clean
    .replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\b/g, "<iso>")
    .replace(/\b\d{2}:\d{2}:\d{2}(?:\.\d+)?\b/g, "<clock>")
    .replace(/\b\d+(?:\.\d+)?\s*(?:ms|seconds?|secs|s)\b/gi, "<time>")
    .replace(/\s+/g, " ")
    .trim();
  const fingerprint = createHash("sha256").update(normalized).digest("hex");
  if (/permission denied|\b(?:EACCES|EPERM|MISSING_CREDENTIAL)\b|401 unauthorized|invalid api key|权限不足|select a Local CLI with read-only support/i.test(clean)) {
    return { fingerprint, cause: "permission", stop: true, instruction: "Check access and credentials before retrying." };
  }
  if (/command not found|spawn .+ ENOENT|^exit 127 /im.test(clean)) {
    return { fingerprint, cause: "environment", stop: true, instruction: "Check the workspace, executable and PATH before retrying." };
  }
  if (/rate limit|too many requests|\bHTTP 429\b|ECONNRESET|EAI_AGAIN/i.test(clean)) {
    return { fingerprint, cause: "transient", stop: false, instruction: "Check existing progress before resuming. Do not replay completed side effects." };
  }
  const cause = review ? "review" : /\bTS\d{4,5}\b|typecheck|type error/i.test(clean)
    ? "types" : /assertion|expected|test failed|\bFAIL\b/i.test(clean) ? "test" : "execution";
  const instructions = {
    types: "Fix the reported type mismatch at its source without suppressing checks.",
    test: "Compare expected and actual behavior. Fix the failing case without weakening tests.",
    review: "Address the failed criteria and provide evidence for each correction.",
    execution: "Inspect the reported failure and make only the required correction."
  };
  return { fingerprint, cause, stop: false, instruction: instructions[cause] };
}
