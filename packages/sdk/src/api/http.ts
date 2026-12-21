export function apiUrl(baseUrl: string, path: string) {
  return `${baseUrl.replace(/\/$/, "")}/api${path}`;
}
