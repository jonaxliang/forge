import type Database from "better-sqlite3";
import { and, count, desc, eq, lte } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { initializeSqliteSchema } from "../migrations/sqlite.js";
import { automations, automationRuns } from "../schema/index.js";
import type { Automation, AutomationRun } from "../contracts.js";

export function createAutomationRepository(sqlite: Database.Database) {
  const db = drizzle(sqlite);
  initializeSqliteSchema(db, sqlite);
  const running = eq(automationRuns.status, "running");
  return {
    list(projectId: string) {
      return db.select().from(automations).where(eq(automations.projectId, projectId)).all();
    },
    due(now: string) {
      return db.select().from(automations).where(and(eq(automations.enabled, true), lte(automations.nextAt, now))).all();
    },
    save(item: Automation) {
      db.insert(automations).values(item).onConflictDoUpdate({ target: automations.id, set: item }).run();
    },
    remove(id: string) {
      db.delete(automations).where(eq(automations.id, id)).run();
    },
    unread(id: string) {
      return db.select({ count: count() }).from(automationRuns)
        .where(and(eq(automationRuns.automationId, id), eq(automationRuns.unread, true))).get()?.count ?? 0;
    },
    isRunning(id: string) {
      return !!db.select({ id: automationRuns.id }).from(automationRuns)
        .where(and(eq(automationRuns.automationId, id), running)).get();
    },
    history(id: string) {
      return db.select().from(automationRuns).where(eq(automationRuns.automationId, id))
        .orderBy(desc(automationRuns.startedAt)).all();
    },
    start(run: AutomationRun, nextAt?: string) {
      return sqlite.transaction(() => {
        if (nextAt && !db.update(automations).set({ nextAt }).where(and(
          eq(automations.id, run.automationId), eq(automations.enabled, true),
          lte(automations.nextAt, run.startedAt)
        )).run().changes) return false;
        return db.insert(automationRuns).values(run).onConflictDoNothing().run().changes === 1;
      }).immediate();
    },
    update(run: AutomationRun) {
      db.update(automationRuns).set(run).where(eq(automationRuns.id, run.id)).run();
    },
    recover(shouldRecover: (id: string) => boolean = () => true) {
      for (const run of db.select().from(automationRuns).where(running).all()) {
        if (!shouldRecover(run.automationId)) continue;
        const item = db.select().from(automations).where(eq(automations.id, run.automationId)).get();
        if (run.result.mode === "execute") {
          db.update(automations).set({ enabled: false }).where(eq(automations.id, run.automationId)).run();
        }
        db.update(automationRuns).set({
          finishedAt: new Date().toISOString(), status: "failed", unread: item?.config.notify !== "never",
          result: { ...run.result, summary: "Server stopped during execution. Check before retrying." }
        }).where(eq(automationRuns.id, run.id)).run();
      }
    }
  };
}
