import type { ProjectRepository } from "@forge/db";
import type { Hono } from "hono";
import { z } from "zod";
import { getErrorMessage } from "../shared/errors.js";
import {
  checkoutProjectGitBranch,
  commitProjectGitChanges,
  discoverLocalWorkspaces,
  inspectProjectGitStatus,
  readProjectGitDiff,
  revertProjectGitChanges
} from "../workspace/git-workspace.js";

export function registerWorkspaceRoutes(api: Hono, projects: ProjectRepository) {
  api.get("/projects/:id/git/status", async (c) => {
    const projectId = c.req.param("id");
    const project = (await projects.listProjects()).find(
      (candidate) => candidate.id === projectId
    );

    if (!project) {
      return c.json({ error: `Project not found: ${projectId}` }, 404);
    }

    const status = await inspectProjectGitStatus(project.workspacePath);
    return c.json(status);
  });

  api.get("/projects/:id/git/diff", async (c) => {
    const projectId = c.req.param("id");
    const project = (await projects.listProjects()).find(
      (candidate) => candidate.id === projectId
    );

    if (!project) {
      return c.json({ error: `Project not found: ${projectId}` }, 404);
    }

    try {
      const filePath = c.req.query("path") || undefined;
      const diff = await readProjectGitDiff(project.workspacePath, filePath);
      return c.json(diff);
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  api.post("/projects/:id/git/revert", async (c) => {
    const projectId = c.req.param("id");
    const project = (await projects.listProjects()).find(
      (candidate) => candidate.id === projectId
    );

    if (!project) {
      return c.json({ error: `Project not found: ${projectId}` }, 404);
    }

    const body = (await c.req.json().catch(() => ({}))) as { path?: unknown };
    const filePath =
      typeof body?.path === "string" && body.path.trim()
        ? body.path.trim()
        : undefined;

    try {
      const status = await revertProjectGitChanges(project.workspacePath, filePath);
      return c.json(status);
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  api.post("/projects/:id/git/branch", async (c) => {
    const projectId = c.req.param("id");
    const project = (await projects.listProjects()).find(
      (candidate) => candidate.id === projectId
    );

    if (!project) {
      return c.json({ error: `Project not found: ${projectId}` }, 404);
    }

    const payload = z
      .object({
        branch: z.string().trim().min(1),
        create: z.boolean().optional()
      })
      .safeParse(await c.req.json().catch(() => null));

    if (!payload.success) {
      return c.json({ error: "Branch name is required" }, 400);
    }

    try {
      const status = await checkoutProjectGitBranch(
        project.workspacePath,
        payload.data
      );
      return c.json(status);
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  api.post("/projects/:id/git/commit", async (c) => {
    const projectId = c.req.param("id");
    const project = (await projects.listProjects()).find(
      (candidate) => candidate.id === projectId
    );

    if (!project) {
      return c.json({ error: `Project not found: ${projectId}` }, 404);
    }

    const payload = z
      .object({
        message: z.string().trim().min(1),
        paths: z.array(z.string().trim().min(1)).optional()
      })
      .safeParse(await c.req.json().catch(() => null));

    if (!payload.success) {
      return c.json({ error: "Commit message is required" }, 400);
    }

    try {
      const result = await commitProjectGitChanges(
        project.workspacePath,
        payload.data
      );
      return c.json(result);
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  api.get("/workspaces", (c) => {
    const browsePath = c.req.query("path") || undefined;
    return c.json(discoverLocalWorkspaces({ browsePath }));
  });
}
