import Database from "better-sqlite3";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { createExtensionRegistrationRepository } from "./extension-registration-repository.js";
import { createInMemoryExtensionRegistrationRepository } from "../index.js";

describe("ExtensionRegistrationRepository", () => {
  it("persists project registrations across repository instances and migrations", async () => {
    const directory = await mkdtemp(join(tmpdir(), "forge-extensions-"));
    const filename = join(directory, "forge.sqlite");
    const sqlite = new Database(filename);
    const reopened = new Database(filename);
    try {
      const first = createExtensionRegistrationRepository(sqlite);
      const created = await first.createRegistration({
        projectId: "proj_test",
        kind: "mcp",
        name: "Docs MCP",
        url: "https://mcp.example.com/server",
        description: "Search docs"
      });

      const second = createExtensionRegistrationRepository(reopened);
      await expect(second.listRegistrations("proj_test")).resolves.toEqual([created]);
      await expect(second.listRegistrations("proj_other")).resolves.toEqual([]);

      const updated = await second.updateRegistration(created.id, {
        name: "Docs MCP v2",
        description: "Updated"
      });
      expect(updated).toMatchObject({
        id: created.id,
        name: "Docs MCP v2",
        description: "Updated",
        createdAt: created.createdAt
      });
      await second.deleteRegistration(created.id);
      await expect(second.listRegistrations("proj_test")).resolves.toEqual([]);
    } finally {
      sqlite.close();
      reopened.close();
      await rm(directory, { force: true, recursive: true });
    }
  });

  it("supports in-memory repositories and rejects empty names", async () => {
    const repository = createInMemoryExtensionRegistrationRepository();
    await expect(
      repository.createRegistration({
        projectId: "proj_test",
        kind: "plugin",
        name: " ",
        url: "https://plugins.example.com/plugin.zip"
      })
    ).rejects.toThrow("Name is required");

    const plugin = await repository.createRegistration({
      projectId: "proj_test",
      kind: "plugin",
      name: "Lint Plugin",
      url: "https://plugins.example.com/plugin.zip"
    });
    await expect(repository.listRegistrations("proj_test", "plugin")).resolves.toEqual([plugin]);
    await expect(repository.listRegistrations("proj_test", "mcp")).resolves.toEqual([]);
  });
});
