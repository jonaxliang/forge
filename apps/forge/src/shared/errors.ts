import { recordFailure } from "./diagnostics.js";

export function getErrorMessage(error: unknown) {
  recordFailure("operation.error", error);
  return error instanceof Error ? error.message : String(error);
}
