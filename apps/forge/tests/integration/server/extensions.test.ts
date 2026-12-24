import { describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.js";

async function jsonRequest(app: ReturnType<typeof createApp>, path: string, method: string, body?: unknown) {
  return app.request(path, {
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    method
  });
}

describe("Extension registration API", () => {
  it("persists project-level MCP and Plugin registrations without executing them", async () => {
    const app = createApp();
    const createdMcp = await jsonRequest(app, "/api/extensions", "POST", {
      projectId: "proj_test",
      kind: "mcp",
      name: "Docs MCP",
      url: "https://mcp.example.com/server",
      description: "Search docs"
    });
    expect(createdMcp.status).toBe(201);
    const { extension: mcp } = await createdMcp.json() as { extension: { id: string; url: string } };
    expect(mcp.url).toBe("https://mcp.example.com/server");

    const createdPlugin = await jsonRequest(app, "/api/extensions", "POST", {
      projectId: "proj_test",
      kind: "plugin",
      name: "Lint Plugin",
      url: "https://plugins.example.com/lint.zip"
    });
    expect(createdPlugin.status).toBe(201);

    await jsonRequest(app, "/api/extensions", "POST", {
      projectId: "proj_other",
      kind: "mcp",
      name: "Other MCP",
      url: "https://other.example.com/mcp"
    });

    const listed = await app.request("/api/extensions?projectId=proj_test&kind=mcp");
    expect(listed.status).toBe(200);
    await expect(listed.json()).resolves.toMatchObject({
      extensions: [{ kind: "mcp", name: "Docs MCP", projectId: "proj_test", description: "Search docs" }]
    });

    const updated = await jsonRequest(app, `/api/extensions/${mcp.id}`, "PATCH", {
      name: "Docs MCP v2",
      url: "https://mcp.example.com/v2",
      description: "Updated"
    });
    expect(updated.status).toBe(200);
    await expect(updated.json()).resolves.toMatchObject({
      extension: { name: "Docs MCP v2", url: "https://mcp.example.com/v2", description: "Updated" }
    });

    const deleted = await app.request(`/api/extensions/${mcp.id}`, { method: "DELETE" });
    expect(deleted.status).toBe(204);
    const afterDelete = await app.request("/api/extensions?projectId=proj_test");
    await expect(afterDelete.json()).resolves.toMatchObject({
      extensions: [{ kind: "plugin", name: "Lint Plugin" }]
    });
  });

  it("rejects URLs with credentials and invalid payloads", async () => {
    const app = createApp();
    const invalidUrls = [
      "https://user:pass@mcp.example.com/server",
      "https://mcp.example.com/server?token=secret",
      "https://mcp.example.com/server?api_key=secret",
      "https://mcp.example.com/server#access_token=secret",
      "ftp://mcp.example.com/server"
    ];

    for (const url of invalidUrls) {
      const response = await jsonRequest(app, "/api/extensions", "POST", {
        projectId: "proj_test",
        kind: "mcp",
        name: "Bad MCP",
        url
      });
      expect(response.status).toBe(400);
    }

    const missingProject = await app.request("/api/extensions?kind=mcp");
    expect(missingProject.status).toBe(400);
    const invalidKind = await app.request("/api/extensions?projectId=proj_test&kind=other");
    expect(invalidKind.status).toBe(400);
  });
});
