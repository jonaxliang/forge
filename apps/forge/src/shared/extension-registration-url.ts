const sensitiveKeyPattern =
  /^(?:access[_-]?token|api[_-]?key|apikey|auth|authorization|bearer|credential|credentials|key|password|passwd|pwd|secret|session|sig|signature|token)$/i;
const sensitiveFragmentPattern =
  /(?:^|[?&#;=])(?:access[_-]?token|api[_-]?key|apikey|auth|authorization|bearer|credential|credentials|key|password|passwd|pwd|secret|session|sig|signature|token)=/i;

export function sanitizeSourceUrl(sourceUrl: string | null | undefined): string | null {
  const trimmed = sourceUrl?.trim();

  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

export function validateExtensionRegistrationUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let url: URL;

  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("URL is invalid");
  }

  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("URL must use HTTP or HTTPS");
  }
  if (url.username || url.password) {
    throw new Error("URL must not include credentials");
  }
  for (const key of url.searchParams.keys()) {
    if (sensitiveKeyPattern.test(key)) {
      throw new Error("URL must not include credentials");
    }
  }
  if (url.hash && sensitiveFragmentPattern.test(url.hash)) {
    throw new Error("URL must not include credentials");
  }

  return url.toString();
}
