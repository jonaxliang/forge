export type TriggerKind = "webhook" | "github" | "feishu" | "cron";
export type PublisherKind = "webhook" | "feishu-webhook" | "github-pr";
export type PublisherEvent =
  | "automation.notification"
  | "task.completed"
  | "task.accepted"
  | "requirement.completed"
  | "node.reviewing"
  | "node.blocked"
  | "run.failed";

export type ProjectTrigger = {
  id: string;
  projectId: string;
  name: string;
  kind: TriggerKind;
  enabled: boolean;
  secret: string;
  cronExpression: string | null;
  workflowFileId: string;
  requirementTitleTemplate: string;
  requirementBodyTemplate: string;
  autoLoop: boolean;
  lastTriggeredAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateTriggerRequest = {
  name: string;
  kind: TriggerKind;
  enabled?: boolean;
  secret?: string;
  cronExpression?: string | null;
  workflowFileId: string;
  requirementTitleTemplate?: string;
  requirementBodyTemplate?: string;
  autoLoop?: boolean;
};

export type PublisherConfig = {
  webhookUrl?: string;
  secret?: string;
  githubRepo?: string;
  baseBranch?: string;
  draftPr?: boolean;
  githubToken?: string;
};

export type ProjectPublisher = {
  id: string;
  projectId: string;
  name: string;
  kind: PublisherKind;
  enabled: boolean;
  events: PublisherEvent[];
  config: PublisherConfig;
  lastPublishedAt: string | null;
  lastResult: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreatePublisherRequest = {
  name: string;
  kind: PublisherKind;
  enabled?: boolean;
  events: PublisherEvent[];
  config: PublisherConfig;
};
