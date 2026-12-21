import { describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.js";
import { configureModel, createPlanningApp, createDecompositionResultForRequirement } from "./planning-fixtures.js";

describe("Decomposition Result API", () => {
  async function createResult(
    app: ReturnType<typeof createApp>,
    title = "Generate this task"
  ) {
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
        body: "Turn this into tasks.",
        title,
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

    return createDecompositionResultForRequirement(
      app,
      requirementBody.requirement.id
    );
  }

  it("edits a decomposition result and generates init tasks once", async () => {
    const app = createPlanningApp();
    await configureModel(app);
    const created = await createResult(app);

    const updateResponse = await app.request(
      `/api/decomposition-results/${created.decompositionResult.id}`,
      {
        body: JSON.stringify({
          summary: "Updated split",
          tasks: [
            {
              body: "Updated body",
              title: "Updated title"
            },
            {
              body: "Second body",
              title: "Second task"
            }
          ]
        }),
        headers: {
          "content-type": "application/json"
        },
        method: "PATCH"
      }
    );

    expect(updateResponse.status).toBe(200);
    await expect(updateResponse.json()).resolves.toMatchObject({
      decompositionResult: {
        items: [
          {
            body: "Updated body",
            sortOrder: 0,
            title: "Updated title"
          },
          {
            body: "Second body",
            sortOrder: 1,
            title: "Second task"
          }
        ],
        summary: "Updated split"
      }
    });

    const generate = () => app.request(
      `/api/decomposition-results/${created.decompositionResult.id}/generate-tasks`,
      { method: "POST" }
    );
    const responses = await Promise.all([generate(), generate()]);
    expect(responses.map(response => response.status).sort()).toEqual([201, 409]);
    const generateResponse = responses.find(response => response.status === 201)!;
    const listed = await (await app.request("/api/tasks")).json();
    expect(listed.tasks).toHaveLength(2);

    expect(generateResponse.status).toBe(201);
    await expect(generateResponse.json()).resolves.toMatchObject({
      requirement: {
        status: "tasks_generated"
      },
      tasks: [
        {
          requirementId: created.decompositionResult.requirementId,
          status: "init",
          title: "Updated title"
        },
        {
          requirementId: created.decompositionResult.requirementId,
          status: "init",
          title: "Second task"
        }
      ]
    });

    const duplicateResponse = await app.request(
      `/api/decomposition-results/${created.decompositionResult.id}/generate-tasks`,
      {
        method: "POST"
      }
    );

    expect(duplicateResponse.status).toBe(409);
  });
});
