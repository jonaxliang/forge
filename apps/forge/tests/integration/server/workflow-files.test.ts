import { describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.js";

describe("Workflow file API", () => {
  it("imports a valid workflow file and stores metadata", async () => {
    const app = createApp();

    const response = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: Coding workflow
scope: task
version: "1.1"
nodes:
  - id: analyze
    type: requirement-analysis
    outputs:
      - kind: file
        ref: analysis.md
    exit:
      maxRetries: 2
  - id: implement
    type: coding
    dependsOn: analyze
    outputs:
      - kind: file
        ref: diff.patch
    exit:
      maxRetries: 1
`
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      workflow: {
        name: "Coding workflow",
        nodes: [
          {
            id: "analyze"
          },
          {
            id: "implement",
            dependsOn: ["analyze"]
          }
        ]
      },
      workflowFile: {
        name: "Coding workflow",
        nodeCount: 2,
      }
    });

    const listResponse = await app.request("/api/workflow-files");

    expect(listResponse.status).toBe(200);
    await expect(listResponse.json()).resolves.toMatchObject({
      workflowFiles: [
        {
          name: "Coding workflow",
          nodeCount: 2,
        }
      ]
    });
  });

  it("imports and persists normalized v1.1 workflow files", async () => {
    const app = createApp();

    const response = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: Rich workflow
scope: task
version: "1.1"
inputs:
  - id: task
    type: task
    required: true
skills:
  - id: planning
    ref: skill:implementation-planning
agents:
  - id: planner
    role: implementation-planner
artifacts:
  - id: plan
    type: markdown
    path: plan.md
nodes:
  - id: plan
    type: implementation-plan
    uses:
      - skill:planning
    inputs:
      - task
    instruction:
      text: Write a scoped implementation plan.
    outputs:
      - artifact: plan
    exit:
      maxRetries: 1
      review: human
      criteria:
        - Plan is scoped to the Task.
      retryInstruction: Revise the plan to close missing scope gaps.
    humanReview:
      required: true
      reason: Confirm the plan before execution.
`
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(response.status).toBe(201);
    const body = await response.json();

    expect(body.workflow).toMatchObject({
      agents: [{ id: "planner", role: "implementation-planner" }],
      artifacts: [{ id: "plan", path: "plan.md", type: "markdown" }],
      inputs: [{ id: "task", required: true, type: "task" }],
      name: "Rich workflow",
      skills: [{ id: "planning", ref: "skill:implementation-planning" }],
      version: "1.1",
      nodes: [
        {
          exit: {
            criteria: ["Plan is scoped to the Task."],
            maxRetries: 1,
            retryInstruction: "Revise the plan to close missing scope gaps.",
            review: "human"
          },
          humanReview: {
            reason: "Confirm the plan before execution.",
            required: true
          },
          id: "plan",
          inputs: ["task"],
          instruction: { text: "Write a scoped implementation plan." },
          outputs: [{ artifact: "plan" }],
          uses: ["skill:planning"]
        }
      ]
    });
    expect(body.workflowFile).toMatchObject({
      name: "Rich workflow",
      nodeCount: 1,
    });
    expect(JSON.parse(body.workflowFile.definition)).toMatchObject({
      version: "1.1",
      nodes: [
        {
          outputs: [{ artifact: "plan" }]
        }
      ]
    });
  });

  it("deduplicates workflow names when importing repeated workflow files", async () => {
    const app = createApp();
    const source = `
name: Coding workflow
scope: task
version: "1.1"
nodes:
  - id: implement
    type: coding
    outputs:
      - kind: file
        ref: diff.patch
    exit:
      maxRetries: 1
`;

    const firstResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({ source }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const secondResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({ source }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(firstResponse.status).toBe(201);
    expect(secondResponse.status).toBe(201);
    await expect(firstResponse.json()).resolves.toMatchObject({
      workflow: { name: "Coding workflow" },
      workflowFile: { name: "Coding workflow" }
    });
    await expect(secondResponse.json()).resolves.toMatchObject({
      workflow: { name: "Coding workflow 2" },
      workflowFile: { name: "Coding workflow 2" }
    });
  });

  it("renames workflow files and deduplicates conflicting names", async () => {
    const app = createApp();
    const source = (name: string) => `
name: ${name}
scope: task
version: "1.1"
nodes:
  - id: implement
    type: coding
    outputs:
      - kind: file
        ref: diff.patch
    exit:
      maxRetries: 1
`;
    const firstResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({ source: source("Code workflow") }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const secondResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({ source: source("Review workflow") }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const firstBody = (await firstResponse.json()) as {
      workflowFile: { id: string };
    };
    const secondBody = (await secondResponse.json()) as {
      workflowFile: { id: string };
    };

    const renameResponse = await app.request(
      `/api/workflow-files/${firstBody.workflowFile.id}`,
      {
        body: JSON.stringify({ name: "Review workflow" }),
        headers: {
          "content-type": "application/json"
        },
        method: "PATCH"
      }
    );

    expect(renameResponse.status).toBe(200);
    await expect(renameResponse.json()).resolves.toMatchObject({
      workflowFile: {
        id: firstBody.workflowFile.id,
        name: "Review workflow 2"
      }
    });
    await expect((await app.request("/api/workflow-files")).json()).resolves.toMatchObject({
      workflowFiles: expect.arrayContaining([
        expect.objectContaining({
          id: firstBody.workflowFile.id,
          name: "Review workflow 2"
        }),
        expect.objectContaining({
          id: secondBody.workflowFile.id,
          name: "Review workflow"
        })
      ])
    });
  });

  it("deletes duplicate known base Workflow templates by semantic meaning", async () => {
    const app = createApp();
    const source = (name: string, nodeIds: string[]) => `
name: ${name}
scope: task
version: "1.1"
nodes:
${nodeIds
  .map(
    (nodeId, index) => `  - id: ${nodeId}
    type: ${index === 0 ? "implementation-plan" : "code-change"}
    ${index === 0 ? "" : `dependsOn: ${nodeIds[index - 1]}\n    `}outputs:
      - kind: file
        ref: ${nodeId}.md
    exit:
      maxRetries: 1`
  )
  .join("\n")}
`;

    await app.request("/api/workflow-files/import", {
      body: JSON.stringify({ source: source("Code Implementation", ["plan"]) }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: source("Software Change Task", [
          "intake",
          "decompose",
          "risk-review",
          "package"
        ])
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: source("Software Change Task", ["split-again"])
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });

    const listResponse = await app.request("/api/workflow-files");
    const listBody = (await listResponse.json()) as {
      workflowFiles: Array<{
        name: string;
        nodeCount: number;
        templateType: string;
      }>;
    };

    expect(listResponse.status).toBe(200);
    expect(listBody.workflowFiles).toHaveLength(1);
    expect(listBody.workflowFiles[0]).toMatchObject({
      name: "代码编写模板",
      nodeCount: 4,
      templateType: "builtin"
    });

    const secondListBody = (await (
      await app.request("/api/workflow-files")
    ).json()) as {
      workflowFiles: Array<{ name: string }>;
    };

    expect(secondListBody.workflowFiles).toHaveLength(1);
  });

  it("marks imported Workflow templates as custom unless the caller selects a built-in template", async () => {
    const app = createApp();
    const source = `
name: Custom writing flow
scope: task
version: "1.1"
nodes:
  - id: draft
    type: writing
    outputs:
      - kind: file
        ref: draft.md
    exit:
      maxRetries: 1
`;

    const customResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({ source }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    const builtinResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({ source, templateType: "builtin" }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });

    await expect(customResponse.json()).resolves.toMatchObject({
      workflowFile: { templateType: "custom" }
    });
    await expect(builtinResponse.json()).resolves.toMatchObject({
      workflowFile: { templateType: "builtin" }
    });
  });

  it("upgrades the autonomous travel guide test Workflow template into a prompted guide workflow", async () => {
    const app = createApp();

    await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: 自主测试任务完成
scope: task
version: "1.1"
nodes:
  - id: write_travel_guide
    type: coding
    outputs:
      - kind: file
        ref: travel-guide.md
    exit:
      maxRetries: 1
`
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });

    const listResponse = await app.request("/api/workflow-files");
    const listBody = (await listResponse.json()) as {
      workflowFiles: Array<{ definition: string; name: string; nodeCount: number }>;
    };

    expect(listResponse.status).toBe(200);
    expect(listBody.workflowFiles).toHaveLength(1);
    expect(listBody.workflowFiles[0]).toMatchObject({
      name: "旅行攻略模板",
      nodeCount: 4
    });
    expect(JSON.parse(listBody.workflowFiles[0].definition)).toMatchObject({
      name: "旅行攻略模板",
      nodes: [
        expect.objectContaining({
          id: "clarify-trip",
          instruction: expect.objectContaining({
            text: expect.stringContaining("目的地")
          })
        }),
        expect.objectContaining({
          id: "design-itinerary",
          instruction: expect.objectContaining({
            text: expect.stringContaining("每日行程")
          })
        }),
        expect.objectContaining({
          id: "localize-guide",
          instruction: expect.objectContaining({
            text: expect.stringContaining("交通")
          })
        }),
        expect.objectContaining({
          id: "polish-guide",
          instruction: expect.objectContaining({
            text: expect.stringContaining("旅行攻略")
          })
        })
      ],
    });
  });

  it("upgrades one-node travel guide Workflow templates that already use the current name", async () => {
    const app = createApp();

    await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: 旅行攻略模板
scope: task
version: "1.1"
nodes:
  - id: write_travel_guide
    type: coding
    outputs:
      - kind: file
        ref: travel-guide.md
    exit:
      maxRetries: 1
`
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });

    const listBody = (await (
      await app.request("/api/workflow-files")
    ).json()) as {
      workflowFiles: Array<{ definition: string; name: string; nodeCount: number }>;
    };

    expect(listBody.workflowFiles[0]).toMatchObject({
      name: "旅行攻略模板",
      nodeCount: 4
    });
    expect(JSON.parse(listBody.workflowFiles[0].definition).nodes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "clarify-trip" }),
        expect.objectContaining({ id: "design-itinerary" }),
        expect.objectContaining({ id: "localize-guide" }),
        expect.objectContaining({ id: "polish-guide" })
      ])
    );
  });

  it("returns a clear validation error for invalid workflow files", async () => {
    const app = createApp();

    const response = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: Bad workflow
scope: task
version: "1.1"
nodes:
  - id: implement
    type: coding
    dependsOn: missing
    exit:
      maxRetries: 1
`
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringMatching(/unknown dependency/i)
    });
  });
});
