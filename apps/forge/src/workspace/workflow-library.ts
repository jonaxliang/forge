import { constants } from "node:fs";
import { link, readFile, lstat, mkdir, open, readdir, realpath, rename, unlink, writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { basename, join } from "node:path";
import { z } from "zod";
import { parseWorkflowFile, readLegacyWorkflowScope } from "@forge/core";
import { retireWorkflowTemplates, type ProjectRepository, type WorkflowFileMetadata, type WorkflowFileRepository } from "@forge/db";
import { parseRunnableWorkflowDefinition } from "../orchestration/workflow-definition.js";

const prefix = "wf_disk_";
const location = z.tuple([z.string().min(1).nullable(), z.string().refine(name =>
  name === basename(name) && !/[\\\0]/.test(name) && name.endsWith(".wf"))]);

function fileId(projectId: string | null, name: string) {
  return prefix + Buffer.from(JSON.stringify([projectId, name])).toString("base64url");
}

async function directory(path: string, create: boolean) {
  if (create) {
    await mkdir(path, { mode: 0o700 }).catch(error => {
      if (error.code !== "EEXIST") throw error;
    });
  }
  const stat = await lstat(path).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (stat && !stat.isDirectory()) throw new Error("Workflow storage must be a directory, not a symbolic link");
  return stat ? path : null;
}

async function load(root: string, filename: string, projectId: string | null): Promise<WorkflowFileMetadata> {
  const path = join(root, filename);
  if (!(await lstat(path)).isFile()) throw new Error("Invalid workflow file");
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat();
    const source = await file.readFile("utf8");
    const scope = readLegacyWorkflowScope(source);
    if (scope !== null && scope !== "task") throw new Error("Unsupported workflow scope");
    const parsed = parseWorkflowFile(source);
    return {
      id: fileId(projectId, filename), name: parsed.name, nodeCount: parsed.nodes.length,
      projectId, filename, templateType: "custom", createdAt: stat.birthtime.toISOString(),
      definition: JSON.stringify({ ...parsed, scope: "task" })
    };
  } finally {
    await file.close();
  }
}

function stemFor(name: string) {
  return Array.from(name.trim().replace(/[^\p{L}\p{N}_-]+/gu, "-")).slice(0, 48).join("") || "workflow";
}

async function publishOnce(root: string, filename: string, content: string) {
  const path = join(root, filename);
  const temp = join(root, "." + randomUUID() + ".tmp");
  await writeFile(temp, content, { flag: "wx", mode: 0o600 });
  try {
    await link(temp, path).catch(error => {
      if (error.code !== "EEXIST") throw error;
    });
    if (!(await lstat(path)).isFile() || await readFile(path, "utf8") !== content) {
      throw new Error("Workflow migration conflict. Existing file was preserved.");
    }
  } finally {
    await unlink(temp);
  }
}

export async function migrateWorkflowTemplates(
  sqlitePath: string, db: WorkflowFileRepository, projects: ProjectRepository, globalRoot: string
) {
  const library = createWorkflowLibrary(db, projects, globalRoot);
  const changes = [];
  for (const original of await db.listWorkflowFileMetadata()) {
    const replacement = await library.exportTemplate(original);
    changes.push({ original, replacement });
  }
  retireWorkflowTemplates(sqlitePath, changes);
  return changes.length;
}

export function createWorkflowLibrary(
  db: WorkflowFileRepository, projects: ProjectRepository, globalRoot: string
): WorkflowFileRepository & {
  exportTemplate(file: WorkflowFileMetadata, archive?: boolean): Promise<string | null>;
} {
  async function rootFor(projectId: string | null, create = false) {
    if (!projectId) {
      if (create) await mkdir(globalRoot, { recursive: true, mode: 0o700 });
      return directory(globalRoot, false);
    }
    const project = (await projects.listProjects()).find(item => item.id === projectId);
    if (!project?.workspacePath) {
      if (create) throw new Error("Bind a project directory before saving project workflows");
      return null;
    }
    const root = await realpath(project.workspacePath);
    const parent = await directory(join(root, ".forge"), create);
    if (!parent) return null;
    const path = join(parent, "workflows");
    if (path === globalRoot) throw new Error("Project and global workflow directories must differ");
    return directory(path, create);
  }

  async function scan(projectId: string | null) {
    const root = await rootFor(projectId).catch(() => null);
    if (!root) return [];
    const files: WorkflowFileMetadata[] = [];
    const entries = await readdir(root, { withFileTypes: true });
    for (const item of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!item.isFile() || !item.name.endsWith(".wf")) continue;
      try {
        files.push(await load(root, item.name, projectId));
      } catch {
        // A malformed file must not hide other templates.
      }
    }
    return files;
  }

  return {
    async exportTemplate(original, archive = false) {
      if (original.templateType === "snapshot") throw new Error("Cannot migrate a run snapshot");
      const projectId = original.projectId ?? null;
      const root = await rootFor(projectId, true);
      if (!root) throw new Error("Workflow directory is unavailable");
      const key = createHash("sha256").update(original.id).update(original.definition).digest("hex").slice(0, 12);
      const filename = stemFor(original.name) + "-" + key + ".wf";
      const scope = readLegacyWorkflowScope(original.definition);
      if (archive || (scope !== null && scope !== "task")) {
        const folder = await directory(join(root, "archive"), true);
        if (!folder) throw new Error("Workflow archive unavailable");
        await publishOnce(folder, filename, original.definition);
        return null;
      }
      const workflow = parseRunnableWorkflowDefinition(original.definition);
      const data = { ...workflow, name: original.name, scope: "task" };
      await publishOnce(root, filename, JSON.stringify(data, null, 2) + "\n");
      return (await load(root, filename, projectId)).id;
    },
    async listWorkflowFileMetadata(projectId) {
      const [global, local] = await Promise.all([scan(null), projectId ? scan(projectId) : []]);
      return [...local, ...global];
    },
    async getWorkflowFileMetadata(id) {
      if (!id.startsWith(prefix)) return db.getWorkflowFileMetadata(id);
      try {
        const [projectId, filename] = location.parse(JSON.parse(Buffer.from(id.slice(prefix.length), "base64url").toString()));
        if (id !== fileId(projectId, filename)) return null;
        const root = await rootFor(projectId);
        return root ? await load(root, filename, projectId) : null;
      } catch {
        return null;
      }
    },
    async createWorkflowFileMetadata(input) {
      if (input.templateType === "builtin") throw new Error("Built-in templates are read-only");
      if (input.templateType === "snapshot") {
        return db.createWorkflowFileMetadata(input);
      }
      const projectId = input.projectId ?? null;
      const root = await rootFor(projectId, true);
      if (!root) throw new Error("Workflow directory is unavailable");
      const stem = stemFor(input.name);
      const content = JSON.stringify({ ...parseWorkflowFile(input.definition ?? ""), scope: "task" }, null, 2) + "\n";
      for (let index = 1; index <= 1000; index++) {
        const filename = stem + (index === 1 ? "" : "-" + index) + ".wf";
        try {
          await writeFile(join(root, filename), content, { flag: "wx", mode: 0o600 });
          return await load(root, filename, projectId);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        }
      }
      throw new Error("Choose a different workflow name");
    },
    async updateWorkflowFileMetadata(input) {
      if (!input.id.startsWith(prefix)) throw new Error("Only file templates can be renamed");
      const current = await this.getWorkflowFileMetadata(input.id);
      if (!current?.filename) throw new Error("Workflow not found");
      const root = await rootFor(current.projectId ?? null);
      if (!root) throw new Error("Workflow directory is unavailable");
      const path = join(root, current.filename);
      const temp = join(root, "." + randomUUID() + ".tmp");
      const data = { ...JSON.parse(current.definition), name: input.name.trim() };
      await writeFile(temp, JSON.stringify(data, null, 2) + "\n", { flag: "wx", mode: 0o600 });
      try {
        await rename(temp, path);
      } finally {
        await unlink(temp).catch(() => {});
      }
      return load(root, current.filename, current.projectId ?? null);
    },
    async deleteWorkflowFileMetadata() {
      throw new Error("Workflow files must be managed on disk");
    }
  };
}
