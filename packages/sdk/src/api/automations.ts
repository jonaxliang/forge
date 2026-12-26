import type { Automation, AutomationConfig, AutomationRun } from "../types/index.js";
import { apiUrl } from "./http.js";

export type AutomationEntry = Automation & {
  runs: AutomationRun[];
  unread: number;
  running?: boolean;
};
export type AutomationCommand =
  | { op: "save"; config: AutomationConfig; id?: string; authorize?: string }
  | { op: "enable"; id: string; enabled: boolean }
  | { op: "delete" | "read" | "run"; id: string }
  | { op: "decide"; id: string; runId: string; key: string;
      decision: "task" | "requirement" | "dismiss"; workflowFileId?: string };

function path(projectId: string) {
  return "/projects/" + encodeURIComponent(projectId) + "/automations";
}

export async function listAutomations(projectId: string, history = false, baseUrl = ""): Promise<AutomationEntry[]> {
  const response = await fetch(apiUrl(baseUrl, path(projectId) + (history ? "?history=1" : "")));
  if (!response.ok) throw new Error("Unable to load automations");
  return response.json();
}

export async function changeAutomation(projectId: string, command: AutomationCommand, baseUrl = ""): Promise<{ id: string }> {
  const response = await fetch(apiUrl(baseUrl, path(projectId)), {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(command)
  });
  if (!response.ok) throw new Error((await response.json()).error ?? "Automation failed");
  return response.json();
}
