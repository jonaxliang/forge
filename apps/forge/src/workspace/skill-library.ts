import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { ProjectRepository, Skill, SkillRepository } from "@forge/db";
import { parseWorkspaceSkillMarkdown } from "../integrations/skill-source.js";

const WORKSPACE_SKILL_ID_PREFIX = "skl_ws_";
const WORKSPACE_SKILL_ROOTS = [".forge/skills", ".agents/skills", ".claude/skills"] as const;
const IGNORED_DIRECTORY_NAMES = new Set([".git", "node_modules", ".DS_Store"]);
const MAX_SKILL_FILE_BYTES = 256 * 1024;
const MAX_FILES_PER_SKILL = 64;

export function isWorkspaceSkillId(id: string): boolean {
  return id.startsWith(WORKSPACE_SKILL_ID_PREFIX);
}

function createWorkspaceSkillId(projectId: string | null, relativePath: string): string {
  return (
    WORKSPACE_SKILL_ID_PREFIX +
    Buffer.from(JSON.stringify([projectId ?? "", relativePath])).toString("base64url")
  );
}

function isInsideRoot(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(root + sep);
}

async function resolveSafeDirectory(root: string, targetPath: string): Promise<string | null> {
  const stat = await lstat(targetPath).catch(() => null);
  if (!stat?.isDirectory()) {
    return null;
  }
  const resolved = await realpath(targetPath).catch(() => null);
  if (!resolved || !isInsideRoot(root, resolved)) {
    return null;
  }
  return resolved;
}

async function readSafeUtf8File(
  root: string,
  filePath: string
): Promise<{ content: string; birthtime: Date; mtime: Date } | null> {
  const stat = await lstat(filePath).catch(() => null);
  if (!stat?.isFile() || stat.size > MAX_SKILL_FILE_BYTES) {
    return null;
  }
  const resolved = await realpath(filePath).catch(() => null);
  if (!resolved || !isInsideRoot(root, resolved)) {
    return null;
  }
  const buffer = await readFile(resolved).catch(() => null);
  if (!buffer || buffer.includes(0)) {
    return null;
  }
  return {
    birthtime: stat.birthtime,
    content: buffer.toString("utf8"),
    mtime: stat.mtime
  };
}

async function collectSkillFiles(
  workspaceRoot: string,
  skillRoot: string
): Promise<Array<{ path: string; content: string }>> {
  const collected: Array<{ path: string; content: string }> = [];

  async function walk(currentDir: string) {
    if (collected.length >= MAX_FILES_PER_SKILL) {
      return;
    }
    const entries = await readdir(currentDir, { withFileTypes: true }).catch(() => []);
    entries.sort((left, right) => left.name.localeCompare(right.name));

    for (const entry of entries) {
      if (collected.length >= MAX_FILES_PER_SKILL) {
        return;
      }
      if (IGNORED_DIRECTORY_NAMES.has(entry.name)) {
        continue;
      }
      const fullPath = join(currentDir, entry.name);
      if (entry.isDirectory()) {
        const safeDir = await resolveSafeDirectory(workspaceRoot, fullPath);
        if (safeDir) {
          await walk(safeDir);
        }
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      const file = await readSafeUtf8File(workspaceRoot, fullPath);
      if (!file) {
        continue;
      }
      const relPath = relative(skillRoot, fullPath).split("\\").join("/");
      if (!relPath || relPath.startsWith("..")) {
        continue;
      }
      collected.push({ content: file.content, path: relPath });
    }
  }

  await walk(skillRoot);
  collected.sort((left, right) => {
    if (left.path === "SKILL.md") return -1;
    if (right.path === "SKILL.md") return 1;
    return left.path.localeCompare(right.path);
  });
  return collected;
}

export async function discoverWorkspaceSkills(
  workspacePath: string | null | undefined,
  projectId: string | null = null
): Promise<Skill[]> {
  const trimmedPath = workspacePath?.trim();
  if (!trimmedPath) {
    return [];
  }

  const workspaceRoot = await realpath(trimmedPath).catch(() => null);
  if (!workspaceRoot) {
    return [];
  }
  const rootStat = await lstat(workspaceRoot).catch(() => null);
  if (!rootStat?.isDirectory()) {
    return [];
  }

  const discoveredByRef = new Map<string, Skill>();

  for (const relativeRoot of WORKSPACE_SKILL_ROOTS) {
    const candidateRoot = await resolveSafeDirectory(
      workspaceRoot,
      join(workspaceRoot, relativeRoot)
    );
    if (!candidateRoot) {
      continue;
    }

    const entries = await readdir(candidateRoot, { withFileTypes: true }).catch(() => []);
    entries.sort((left, right) => left.name.localeCompare(right.name));

    for (const entry of entries) {
      if (!entry.isDirectory() || IGNORED_DIRECTORY_NAMES.has(entry.name)) {
        continue;
      }
      const skillDir = await resolveSafeDirectory(
        workspaceRoot,
        join(candidateRoot, entry.name)
      );
      if (!skillDir) {
        continue;
      }

      const skillMarkdown = await readSafeUtf8File(workspaceRoot, join(skillDir, "SKILL.md"));
      if (!skillMarkdown) {
        continue;
      }

      const parsed = parseWorkspaceSkillMarkdown(skillMarkdown.content, entry.name);
      if (!parsed) {
        continue;
      }

      const ref = `skill:${parsed.name}`;
      if (discoveredByRef.has(ref)) {
        continue;
      }

      const files = await collectSkillFiles(workspaceRoot, skillDir);
      if (!files.some((file) => file.path === "SKILL.md")) {
        continue;
      }

      const sourcePath = `${relativeRoot}/${entry.name}`;
      const createdAt = (
        Number.isFinite(skillMarkdown.birthtime.getTime()) && skillMarkdown.birthtime.getTime() > 0
          ? skillMarkdown.birthtime
          : skillMarkdown.mtime
      ).toISOString();

      discoveredByRef.set(ref, {
        body: parsed.body,
        createdAt,
        description: parsed.description,
        files,
        id: createWorkspaceSkillId(projectId, sourcePath),
        name: parsed.name,
        origin: "workspace",
        projectId,
        ref,
        sourcePath,
        sourceUrl: null,
        storagePath: skillDir,
        updatedAt: skillMarkdown.mtime.toISOString()
      });
    }
  }

  return [...discoveredByRef.values()];
}

function skillPrecedenceRank(skill: Pick<Skill, "origin" | "projectId">, projectId: string | null): number {
  if (skill.origin === "workspace") return 3;
  if (projectId && skill.projectId === projectId) return 2;
  return 1;
}

export function resolveEffectiveSkills(
  allSkills: Skill[],
  projectId: string | null = null
): Skill[] {
  const chosenByRef = new Map<string, Skill>();

  for (const skill of allSkills) {
    const existing = chosenByRef.get(skill.ref);
    if (
      !existing ||
      skillPrecedenceRank(skill, projectId) > skillPrecedenceRank(existing, projectId)
    ) {
      chosenByRef.set(skill.ref, skill);
    }
  }

  return [...chosenByRef.values()];
}

export async function listAvailableSkills({
  projectId = null,
  projects,
  skills,
  workspacePath = null
}: {
  projectId?: string | null;
  projects: ProjectRepository;
  skills: SkillRepository;
  workspacePath?: string | null;
}): Promise<Skill[]> {
  const normalizedProjectId = projectId?.trim() || null;
  const resolvedWorkspacePath =
    workspacePath?.trim() ||
    (normalizedProjectId
      ? (await projects.listProjects()).find((project) => project.id === normalizedProjectId)
          ?.workspacePath ?? null
      : null);

  const [workspaceSkills, storedSkills] = await Promise.all([
    discoverWorkspaceSkills(resolvedWorkspacePath, normalizedProjectId),
    skills.listSkills(normalizedProjectId)
  ]);

  return [
    ...workspaceSkills,
    ...storedSkills.map((skill) => ({
      ...skill,
      origin: skill.origin ?? ("uploaded" as const),
      sourcePath: skill.sourcePath ?? null
    }))
  ];
}
