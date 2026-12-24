import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { initializeSqliteSchema } from "../migrations/sqlite.js";
import { nextTimestamp } from "../timestamp.js";
import { extensionRegistrations } from "../schema/index.js";
import type {
  ExtensionRegistration,
  ExtensionRegistrationRepository
} from "../contracts.js";

export function createExtensionRegistrationRepository(
  sqlite: Database.Database
): ExtensionRegistrationRepository {
  const db = drizzle(sqlite);
  initializeSqliteSchema(db, sqlite);

  return {
    async createRegistration(input) {
      const projectId = input.projectId.trim();
      const name = input.name.trim();
      const url = input.url.trim();

      if (!projectId) throw new Error("Project id is required");
      if (!name) throw new Error("Name is required");
      if (!url) throw new Error("URL is required");

      const now = new Date().toISOString();
      const registration: ExtensionRegistration = {
        id: `ext_${randomUUID()}`,
        projectId,
        kind: input.kind,
        name,
        url,
        description: input.description?.trim() ?? "",
        createdAt: now,
        updatedAt: now
      };

      await db.insert(extensionRegistrations).values(registration).run();
      return registration;
    },

    async deleteRegistration(id) {
      const result = await db
        .delete(extensionRegistrations)
        .where(eq(extensionRegistrations.id, id))
        .run();

      if (result.changes === 0) {
        throw new Error(`Extension registration not found: ${id}`);
      }
    },

    async listRegistrations(projectId, kind) {
      const normalizedProjectId = projectId.trim();
      const rows = await db
        .select()
        .from(extensionRegistrations)
        .where(
          kind
            ? and(
                eq(extensionRegistrations.projectId, normalizedProjectId),
                eq(extensionRegistrations.kind, kind)
              )
            : eq(extensionRegistrations.projectId, normalizedProjectId)
        )
        .orderBy(asc(extensionRegistrations.createdAt));

      return rows.map((row) => ({
        ...row,
        kind: row.kind as ExtensionRegistration["kind"]
      }));
    },

    async updateRegistration(id, input) {
      const current = await db
        .select()
        .from(extensionRegistrations)
        .where(eq(extensionRegistrations.id, id))
        .get();

      if (!current) {
        throw new Error(`Extension registration not found: ${id}`);
      }

      const name = input.name?.trim() ?? current.name;
      const url = input.url?.trim() ?? current.url;

      if (!name) throw new Error("Name is required");
      if (!url) throw new Error("URL is required");

      const updated: ExtensionRegistration = {
        ...current,
        kind: current.kind as ExtensionRegistration["kind"],
        name,
        url,
        description: input.description?.trim() ?? current.description,
        updatedAt: nextTimestamp(current.updatedAt)
      };

      await db
        .update(extensionRegistrations)
        .set({
          name: updated.name,
          url: updated.url,
          description: updated.description,
          updatedAt: updated.updatedAt
        })
        .where(eq(extensionRegistrations.id, id))
        .run();

      return updated;
    }
  };
}
