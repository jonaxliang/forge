import { apiUrl } from "./http.js";
import type {
  Project,
  ModelConfig,
  CreateModelConfigRequest,
  UpdateModelConfigRequest,
  ExecutionSettings,
  UpdateExecutionSettingsRequest,
  TestModelApiRequest
} from "../types/index.js";

export type AnalyticsData = {
  requirements: Array<{ projectId: string | null; createdAt: string }>;
  tasks: Array<{
    projectId: string | null; createdAt: string; status: import("../types/tasks.js").TaskStatus;
    delivery?: {
      runs: number; attempts: number; retries: number; lastFinishedAt: string | null;
      tokens: number | null; costUsd: number | null;
    };
  }>;
  usage: Array<{ projectId: string | null; at: string; model?: string; total: number }>;
};

export async function getAnalytics(baseUrl = ""): Promise<AnalyticsData> {
  const response = await fetch(apiUrl(baseUrl, "/analytics"));
  if (!response.ok) throw new Error(`Analytics load failed with status ${response.status}`);
  return response.json();
}

export async function getExecutionSettings(
  baseUrl = ""
): Promise<ExecutionSettings> {
  const response = await fetch(apiUrl(baseUrl, "/execution-settings"));

  if (!response.ok) {
    throw new Error(`Execution settings load failed with status ${response.status}`);
  }

  const body = (await response.json()) as {
    executionSettings: ExecutionSettings;
  };

  return body.executionSettings;
}

export async function updateExecutionSettings(
  input: UpdateExecutionSettingsRequest,
  baseUrl = ""
): Promise<ExecutionSettings> {
  const response = await fetch(apiUrl(baseUrl, "/execution-settings"), {
    body: JSON.stringify(input),
    headers: {
      "content-type": "application/json"
    },
    method: "PATCH"
  });

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Execution settings update failed");
  }

  const body = (await response.json()) as {
    executionSettings: ExecutionSettings;
  };

  return body.executionSettings;
}

export async function testModelApi(
  input: TestModelApiRequest,
  baseUrl = ""
): Promise<void> {
  const response = await fetch(apiUrl(baseUrl, "/execution-settings/model/test"), {
    body: JSON.stringify(input),
    headers: {
      "content-type": "application/json"
    },
    method: "POST"
  });

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Model API test failed");
  }
}

export async function createModelConfig(
  input: CreateModelConfigRequest,
  baseUrl = ""
): Promise<{ executionSettings: ExecutionSettings; modelConfig: ModelConfig }> {
  const response = await fetch(apiUrl(baseUrl, "/execution-settings/models"), {
    body: JSON.stringify(input),
    headers: {
      "content-type": "application/json"
    },
    method: "POST"
  });

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Model configuration creation failed");
  }

  return (await response.json()) as {
    executionSettings: ExecutionSettings;
    modelConfig: ModelConfig;
  };
}

export async function updateModelConfig(
  id: string,
  input: UpdateModelConfigRequest,
  baseUrl = ""
): Promise<{ executionSettings: ExecutionSettings; modelConfig: ModelConfig }> {
  const response = await fetch(
    apiUrl(baseUrl, `/execution-settings/models/${encodeURIComponent(id)}`),
    {
      body: JSON.stringify(input),
      headers: {
        "content-type": "application/json"
      },
      method: "PATCH"
    }
  );

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Model configuration update failed");
  }

  return (await response.json()) as {
    executionSettings: ExecutionSettings;
    modelConfig: ModelConfig;
  };
}

export async function deleteModelConfig(
  id: string,
  baseUrl = ""
): Promise<ExecutionSettings> {
  const response = await fetch(
    apiUrl(baseUrl, `/execution-settings/models/${encodeURIComponent(id)}`),
    {
      method: "DELETE"
    }
  );

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Model configuration deletion failed");
  }

  const body = (await response.json()) as {
    executionSettings: ExecutionSettings;
  };

  return body.executionSettings;
}

export async function setDefaultModelConfig(
  id: string,
  options: { projectId?: string } = {},
  baseUrl = ""
): Promise<{ executionSettings: ExecutionSettings; project?: Project }> {
  const response = await fetch(
    apiUrl(
      baseUrl,
      `/execution-settings/models/${encodeURIComponent(id)}/default`
    ),
    {
      body: JSON.stringify(options),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    }
  );

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Default model update failed");
  }

  return (await response.json()) as {
    executionSettings: ExecutionSettings;
    project?: Project;
  };
}

export async function testModelConfig(
  id: string,
  baseUrl = ""
): Promise<{ ok: boolean; durationMs: number; output: string }> {
  const response = await fetch(
    apiUrl(baseUrl, `/execution-settings/models/${encodeURIComponent(id)}/test`),
    {
      method: "POST"
    }
  );

  if (!response.ok) {
    const body = (await response.json()) as { error?: string };

    throw new Error(body.error ?? "Model configuration test failed");
  }

  return (await response.json()) as {
    ok: boolean;
    durationMs: number;
    output: string;
  };
}
