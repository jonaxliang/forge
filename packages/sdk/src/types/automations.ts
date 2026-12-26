import type { AutomationSchedule } from "@forge/core";

export type { AutomationSchedule };

export type AutomationConfig = {
  executorType?: "local-cli" | "model-api";
  localCliPreset?: string | null;
  authorizedWorkspace?: string;
  name: string;
  goal: string;
  intervalMinutes: number;
  schedule?: AutomationSchedule;
  modelConfigId: string | null;
  mode: "report" | "review" | "execute";
  notify: "changes" | "always" | "never";
};

export type Automation = {
  id: string;
  projectId: string;
  config: AutomationConfig;
  enabled: boolean;
  nextAt: string;
};

export type AutomationFinding = {
  key: string;
  title: string;
  action: string;
  decision?: "dismiss" | "task" | "requirement";
  targetId?: string;
};

export type AutomationRun = {
  id: string;
  automationId: string;
  startedAt: string;
  finishedAt: string | null;
  status: "running" | "succeeded" | "failed";
  unread: boolean;
  result: {
    summary: string;
    findings: AutomationFinding[];
    mode: AutomationConfig["mode"];
    executor?: string;
  };
};
