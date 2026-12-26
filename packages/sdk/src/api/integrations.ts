import { apiUrl } from "./http.js";
import type {
  Requirement,
  DetectedLocalCli,
  LocalCliPresetId,
  LocalCliQuotaMap,
  TestLocalCliRequest,
  AttentionInboxItem,
  ProjectTrigger,
  CreateTriggerRequest,
  ProjectPublisher,
  CreatePublisherRequest
} from "../types/index.js";

export async function listLocalClis(baseUrl = "", options: {
  presetId?: LocalCliPresetId; includeVersion?: boolean; refresh?: boolean;
} = {}): Promise<DetectedLocalCli[]> {
  const query = new URLSearchParams();
  if (options.presetId) query.set("presetId", options.presetId);
  if (options.includeVersion === false) query.set("includeVersion", "false");
  if (options.refresh) query.set("refresh", "true");
  const response = await fetch(apiUrl(baseUrl, "/local-clis" + (query.size ? "?" + query : "")));

  if (!response.ok) {
    throw new Error(`Local CLI detection failed with status ${response.status}`);
  }

  const body = (await response.json()) as { localClis: DetectedLocalCli[] };
  return body.localClis;
}

export async function listLocalCliQuotas(baseUrl = "", options: {
  presetId?: LocalCliPresetId; refresh?: boolean;
} = {}): Promise<LocalCliQuotaMap> {
  const query = new URLSearchParams();
  if (options.presetId) query.set("presetId", options.presetId);
  if (options.refresh) query.set("refresh", "true");
  const response = await fetch(apiUrl(baseUrl, "/local-clis/quota" + (query.size ? "?" + query : "")));

  if (!response.ok) {
    throw new Error(`Local CLI quota check failed with status ${response.status}`);
  }

  const body = (await response.json()) as { quotas: LocalCliQuotaMap };
  return body.quotas ?? {};
}

export async function testLocalCli(
  input: TestLocalCliRequest,
  baseUrl = ""
): Promise<{ ok: true; output: string; durationMs: number }> {
  const response = await fetch(apiUrl(baseUrl, "/local-clis/test"), {
    body: JSON.stringify(input),
    headers: { "content-type": "application/json" },
    method: "POST"
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Local CLI test failed");
  }

  return response.json() as Promise<{ ok: true; output: string; durationMs: number }>;
}

export async function listAttentionInbox(
  projectId?: string | null,
  baseUrl = ""
): Promise<AttentionInboxItem[]> {
  const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
  const response = await fetch(apiUrl(baseUrl, `/attention-inbox${query}`));

  if (!response.ok) {
    throw new Error(`Attention Inbox failed with status ${response.status}`);
  }

  const body = (await response.json()) as { items: AttentionInboxItem[] };
  return body.items;
}

export async function listProjectTriggers(
  projectId: string,
  baseUrl = ""
): Promise<ProjectTrigger[]> {
  const response = await fetch(
    apiUrl(baseUrl, `/projects/${projectId}/triggers`)
  );

  if (!response.ok) {
    throw new Error(`Trigger list failed with status ${response.status}`);
  }

  const body = (await response.json()) as { triggers: ProjectTrigger[] };
  return body.triggers;
}

export async function createProjectTrigger(
  projectId: string,
  input: CreateTriggerRequest,
  baseUrl = ""
): Promise<ProjectTrigger> {
  const response = await fetch(
    apiUrl(baseUrl, `/projects/${projectId}/triggers`),
    {
      body: JSON.stringify(input),
      headers: { "content-type": "application/json" },
      method: "POST"
    }
  );

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Trigger creation failed");
  }

  const body = (await response.json()) as { trigger: ProjectTrigger };
  return body.trigger;
}

export async function deleteProjectTrigger(
  triggerId: string,
  baseUrl = ""
): Promise<void> {
  const response = await fetch(apiUrl(baseUrl, `/triggers/${triggerId}`), {
    method: "DELETE"
  });

  if (!response.ok) {
    throw new Error(`Trigger deletion failed with status ${response.status}`);
  }
}

export async function fireProjectTrigger(
  triggerId: string,
  payload: Record<string, unknown> = {},
  baseUrl = ""
): Promise<{ requirement: Requirement; trigger: ProjectTrigger }> {
  const response = await fetch(apiUrl(baseUrl, `/triggers/${triggerId}/fire`), {
    body: JSON.stringify(payload),
    headers: { "content-type": "application/json" },
    method: "POST"
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Trigger fire failed");
  }

  return response.json() as Promise<{
    requirement: Requirement;
    trigger: ProjectTrigger;
  }>;
}

export async function listProjectPublishers(
  projectId: string,
  baseUrl = ""
): Promise<ProjectPublisher[]> {
  const response = await fetch(
    apiUrl(baseUrl, `/projects/${projectId}/publishers`)
  );

  if (!response.ok) {
    throw new Error(`Publisher list failed with status ${response.status}`);
  }

  const body = (await response.json()) as { publishers: ProjectPublisher[] };
  return body.publishers;
}

export async function createProjectPublisher(
  projectId: string,
  input: CreatePublisherRequest,
  baseUrl = ""
): Promise<ProjectPublisher> {
  const response = await fetch(
    apiUrl(baseUrl, `/projects/${projectId}/publishers`),
    {
      body: JSON.stringify(input),
      headers: { "content-type": "application/json" },
      method: "POST"
    }
  );

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Publisher creation failed");
  }

  const body = (await response.json()) as { publisher: ProjectPublisher };
  return body.publisher;
}

export async function deleteProjectPublisher(
  publisherId: string,
  baseUrl = ""
): Promise<void> {
  const response = await fetch(apiUrl(baseUrl, `/publishers/${publisherId}`), {
    method: "DELETE"
  });

  if (!response.ok) {
    throw new Error(`Publisher deletion failed with status ${response.status}`);
  }
}

export async function testProjectPublisher(
  publisherId: string,
  baseUrl = ""
): Promise<{ ok: true; result: string; publisher: ProjectPublisher }> {
  const response = await fetch(apiUrl(baseUrl, `/publishers/${publisherId}/test`), {
    method: "POST"
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Publisher test failed");
  }

  return response.json() as Promise<{
    ok: true;
    result: string;
    publisher: ProjectPublisher;
  }>;
}
