import { apiUrl } from "./http.js";
import type { ServerHealth } from "../types/realtime.js";

export function createRealtimeEventSource(baseUrl = "") {
  return new EventSource(apiUrl(baseUrl, "/events"));
}

export async function getServerHealth(baseUrl = ""): Promise<ServerHealth> {
  const response = await fetch(apiUrl(baseUrl, "/health"));

  if (!response.ok) {
    throw new Error(`Health check failed with status ${response.status}`);
  }

  return response.json() as Promise<ServerHealth>;
}
