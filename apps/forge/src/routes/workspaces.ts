import { mkdir } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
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
import {
  listProjectWorkspaceFiles,
  readProjectWorkspaceFile,
  WorkspaceFileError,
  writeProjectWorkspaceFile
} from "../workspace/workspace-files.js";

const saveWorkspaceFileSchema = z.object({
  path: z.string().trim().min(1),
  content: z.string(),
  expectedMtimeMs: z.number().finite().optional()
});

const newFolderSchema = z.object({
  parent: z.string().refine(isAbsolute),
  name: z.string().trim().min(1).max(255).refine(name =>
    name !== "." && name !== ".." && !/[\\/]/.test(name) && !name.includes("\0")
  )
});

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

  api.get("/projects/:id/files", async (c) => {
    const projectId = c.req.param("id");
    const project = (await projects.listProjects()).find(
      (candidate) => candidate.id === projectId
    );

    if (!project) {
      return c.json({ error: `Project not found: ${projectId}` }, 404);
    }

    const dirPath = c.req.query("path") || undefined;
    const includeHidden = c.req.query("includeHidden") === "true" || c.req.query("includeHidden") === "1";

    try {
      const listing = listProjectWorkspaceFiles(project.workspacePath, dirPath, {
        includeHidden
      });
      return c.json(listing);
    } catch (error) {
      if (error instanceof WorkspaceFileError) {
        return c.json({ code: error.code, error: error.message }, error.status as 400 | 403 | 404 | 409 | 413);
      }
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  api.get("/projects/:id/files/content", async (c) => {
    const projectId = c.req.param("id");
    const project = (await projects.listProjects()).find(
      (candidate) => candidate.id === projectId
    );

    if (!project) {
      return c.json({ error: `Project not found: ${projectId}` }, 404);
    }

    const filePath = c.req.query("path") ?? "";
    try {
      const file = readProjectWorkspaceFile(project.workspacePath, filePath);
      return c.json(file);
    } catch (error) {
      if (error instanceof WorkspaceFileError) {
        return c.json({ code: error.code, error: error.message }, error.status as 400 | 403 | 404 | 409 | 413);
      }
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  api.put("/projects/:id/files/content", async (c) => {
    const projectId = c.req.param("id");
    const project = (await projects.listProjects()).find(
      (candidate) => candidate.id === projectId
    );

    if (!project) {
      return c.json({ error: `Project not found: ${projectId}` }, 404);
    }

    const parsed = saveWorkspaceFileSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: "File path and content are required" }, 400);
    }

    try {
      const saved = await writeProjectWorkspaceFile(project.workspacePath, parsed.data.path, {
        content: parsed.data.content,
        expectedMtimeMs: parsed.data.expectedMtimeMs
      });
      return c.json(saved);
    } catch (error) {
      if (error instanceof WorkspaceFileError) {
        return c.json({ code: error.code, error: error.message }, error.status as 400 | 403 | 404 | 409 | 413);
      }
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  api.post("/workspaces/directories", async c => {
    const input = newFolderSchema.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: "Invalid directory name or parent" }, 400);
    const path = join(input.data.parent, input.data.name);
    try {
      await mkdir(path, { mode: 0o700 });
      return c.json({ path }, 201);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        return c.json({ error: "Directory already exists" }, 409);
      }
      return c.json({ error: "Cannot create directory" }, 400);
    }
  });

  api.get("/workspaces", (c) => {
    const browsePath = c.req.query("path") || undefined;
    return c.json(discoverLocalWorkspaces({ browsePath }));
  });
}
