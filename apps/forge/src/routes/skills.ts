import { type Skill } from "@forge/db";
import { type Hono } from "hono";
import { rm } from "node:fs/promises";
import { z } from "zod";
import { getErrorMessage } from "../shared/errors.js";
import { sanitizeSourceUrl } from "../shared/extension-registration-url.js";
import { getSkillStoragePath, parseRemoteSkillSource, parseUploadedSkillArchive, writeSkillFiles } from "../integrations/skill-source.js";
import { type Services } from "../server/services.js";
import { isWorkspaceSkillId, listAvailableSkills } from "../workspace/skill-library.js";

const skillArchiveSchema = z.object({
  contentBase64: z.string().trim().min(1),
  name: z.string().trim().min(1)
});

const createSkillSchema = z.object({
  archive: skillArchiveSchema.optional(),
  projectId: z.string().trim().min(1).nullable().optional(),
  sourceUrl: z.string().trim().min(1).optional()
}).refine((input) => Boolean(input.archive) !== Boolean(input.sourceUrl), {
  message: "Provide exactly one Skill source"
});

function serializeSkill(skill: Skill) {
  return {
    body: skill.body,
    createdAt: skill.createdAt,
    description: skill.description,
    files: skill.files,
    id: skill.id,
    name: skill.name,
    origin: skill.origin ?? "uploaded",
    projectId: skill.projectId,
    ref: skill.ref,
    sourceConfigured: Boolean(skill.sourceUrl),
    sourcePath: skill.sourcePath ?? null,
    sourceUrl: sanitizeSourceUrl(skill.sourceUrl),
    updatedAt: skill.updatedAt
  };
}

export function registerSkillRoutes(api: Hono, { projects, skills, resolvedSkillStorageRoot, skillSourceFetcher }: Services) {
  api.get("/skills", async (c) => {
    const projectId = c.req.query("projectId") ?? null;
    const availableSkills = await listAvailableSkills({
      projectId,
      projects,
      skills
    });

    return c.json({
      skills: availableSkills.map(serializeSkill)
    });
  });

  api.post("/skills", async (c) => {
    const payload = createSkillSchema.safeParse(await c.req.json().catch(() => null));

    if (!payload.success) {
      return c.json({ error: "Invalid Skill payload" }, 400);
    }

    try {
      const parsedSkill = payload.data.archive
        ? parseUploadedSkillArchive(payload.data.archive)
        : await parseRemoteSkillSource(
            payload.data.sourceUrl ?? "",
            skillSourceFetcher
          );
      const projectId = payload.data.projectId?.trim() || null;
      const storagePath = getSkillStoragePath(
        resolvedSkillStorageRoot,
        projectId,
        parsedSkill.name
      );

      await writeSkillFiles(storagePath, parsedSkill.files);

      const skill = await skills.createSkill({
        body: parsedSkill.body,
        description: parsedSkill.description,
        files: parsedSkill.files,
        name: parsedSkill.name,
        projectId,
        ref: `skill:${parsedSkill.name}`,
        sourceUrl: payload.data.sourceUrl?.trim() || null,
        storagePath
      });

      return c.json({ skill: serializeSkill(skill) }, 201);
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  api.post("/skills/:id/update-from-source", async (c) => {
    if (isWorkspaceSkillId(c.req.param("id"))) {
      return c.json(
        { error: "Workspace Skills are read-only and managed in the repository directory" },
        400
      );
    }

    try {
      const currentSkill = (await skills.listSkills()).find(
        (skill) => skill.id === c.req.param("id")
      );

      if (!currentSkill) {
        return c.json({ error: `Skill not found: ${c.req.param("id")}` }, 404);
      }

      if (!currentSkill.sourceUrl) {
        throw new Error("Skill does not have a source URL");
      }

      const parsedSkill = await parseRemoteSkillSource(
        currentSkill.sourceUrl,
        skillSourceFetcher
      );

      await rm(currentSkill.storagePath, { force: true, recursive: true });
      await writeSkillFiles(currentSkill.storagePath, parsedSkill.files);

      const skill = await skills.updateSkill(currentSkill.id, {
        body: parsedSkill.body,
        description: parsedSkill.description,
        files: parsedSkill.files,
        name: currentSkill.name,
        ref: currentSkill.ref,
        sourceUrl: currentSkill.sourceUrl,
        storagePath: currentSkill.storagePath
      });

      return c.json({ skill: serializeSkill(skill) });
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  api.delete("/skills/:id", async (c) => {
    if (isWorkspaceSkillId(c.req.param("id"))) {
      return c.json(
        { error: "Workspace Skills are read-only and managed in the repository directory" },
        400
      );
    }

    try {
      const skill = (await skills.listSkills()).find(
        (currentSkill) => currentSkill.id === c.req.param("id")
      );

      await skills.deleteSkill(c.req.param("id"));

      if (skill?.storagePath) {
        await rm(skill.storagePath, { force: true, recursive: true });
      }

      return c.body(null, 204);
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 404);
    }
  });
}
