import { expect } from "vitest";
import { createApp } from "../../../src/app.js";

export async function configureModel(app: ReturnType<typeof createApp>) {
  await app.request("/api/execution-settings", {
    body: JSON.stringify({
      modelApiKey: "test-key"
    }),
    headers: {
      "content-type": "application/json"
    },
    method: "PATCH"
  });
}

export function createPlanningApp(options: Parameters<typeof createApp>[0] = {}) {
  return createApp({
    requirementPlanner: async ({ requirement }) => ({
      kind: "tasks",
      items: [
        {
          body: `Planned from requirement: ${requirement.body}`,
          sortOrder: 0,
          title: `Task: ${requirement.title}`
        }
      ],
      summary: `Split ${requirement.title} into executable tasks.`
    }),
    ...options
  });
}

export async function createDecompositionResultForRequirement(
  app: ReturnType<typeof createApp>,
  requirementId: string
) {
  const response = await app.request(
    `/api/requirements/${requirementId}/decomposition-result`,
    {
      method: "POST"
    }
  );

  expect(response.status).toBe(202);
  await expect(response.json()).resolves.toMatchObject({
    decompositionResult: null,
    requirement: {
      id: requirementId,
      status: "decomposing"
    }
  });

  return waitForDecompositionResult(app, requirementId);
}

export async function waitForDecompositionResult(
  app: ReturnType<typeof createApp>,
  requirementId: string
) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const resultsBody = (await (
      await app.request("/api/decomposition-results")
    ).json()) as {
      decompositionResults: Array<{ id: string; requirementId: string }>;
    };
    const decompositionResult = resultsBody.decompositionResults.find(
      (result) => result.requirementId === requirementId
    );

    if (decompositionResult) {
      const requirementBody = (await (
        await app.request("/api/requirements")
      ).json()) as {
        requirements: Array<{ id: string; status: string }>;
      };

      return {
        decompositionResult,
        requirement: requirementBody.requirements.find(
          (requirement) => requirement.id === requirementId
        )!
      };
    }

    await new Promise((resolve) => setTimeout(resolve, 5));
  }

  throw new Error(`Timed out waiting for decomposition result: ${requirementId}`);
}

export async function waitForRequirementStatus(
  app: ReturnType<typeof createApp>,
  requirementId: string,
  status: string
) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const body = (await (
      await app.request("/api/requirements")
    ).json()) as {
      requirements: Array<{ errorMessage: string | null; id: string; status: string }>;
    };
    const requirement = body.requirements.find((item) => item.id === requirementId);

    if (requirement?.status === status) {
      return requirement;
    }

    await new Promise((resolve) => setTimeout(resolve, 5));
  }

  throw new Error(`Timed out waiting for Requirement ${status}: ${requirementId}`);
}

export async function waitForTaskWorkflowRun(
  app: ReturnType<typeof createApp>,
  taskId: string,
  predicate: (run: {
    nodeRuns: Array<{ nodeId: string; status: string }>;
    workflowRun: { status: string };
  }) => boolean
) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const body = (await (
      await app.request(`/api/tasks/${taskId}/workflow-runs`)
    ).json()) as {
      workflowRuns: Array<{
        nodeRuns: Array<{ nodeId: string; status: string }>;
        workflowRun: { status: string };
      }>;
    };
    const run = body.workflowRuns[0];

    if (run && predicate(run)) {
      return run;
    }

    await new Promise((resolve) => setTimeout(resolve, 5));
  }

  throw new Error(`Timed out waiting for Task Workflow Run: ${taskId}`);
}

export async function generateTasksFromDecompositionResult(
  app: ReturnType<typeof createApp>,
  decompositionResultId: string
) {
  const response = await app.request(
    `/api/decomposition-results/${decompositionResultId}/generate-tasks`,
    {
      method: "POST"
    }
  );

  return (await response.json()) as {
    tasks: Array<{ id: string; projectId: string | null; requirementId: string }>;
  };
}

export async function createTask(app: ReturnType<typeof createApp>) {
  const workflowResponse = await app.request("/api/workflow-files/import", {
    body: JSON.stringify({
      source: `
name: Requirement split
scope: task
version: "1.1"
nodes:
- id: split
  type: task-drafting
  exit:
    maxRetries: 1
`
    }),
    headers: {
      "content-type": "application/json"
    },
    method: "POST"
  });
  const workflowBody = (await workflowResponse.json()) as {
    workflowFile: { id: string };
  };
  const requirementResponse = await app.request("/api/requirements", {
    body: JSON.stringify({
      body: "Turn this into a task.",
      title: "Run this task",
      workflowFileId: workflowBody.workflowFile.id
    }),
    headers: {
      "content-type": "application/json"
    },
    method: "POST"
  });
  const requirementBody = (await requirementResponse.json()) as {
    requirement: { id: string };
  };
  const decompositionBody = await createDecompositionResultForRequirement(
    app,
    requirementBody.requirement.id
  );
  const generatedBody = await generateTasksFromDecompositionResult(
    app,
    decompositionBody.decompositionResult.id
  );

  return { task: generatedBody.tasks[0] };
}
