import { type ExtensionRegistrationKind } from "@forge/db";
import { type Hono } from "hono";
import { z } from "zod";
import { getErrorMessage } from "../shared/errors.js";
import { validateExtensionRegistrationUrl } from "../shared/extension-registration-url.js";
import { type Services } from "../server/services.js";

const kindSchema = z.enum(["mcp", "plugin"]);
const createRegistrationSchema = z.object({
  projectId: z.string().trim().min(1),
  kind: kindSchema,
  name: z.string().trim().min(1).max(120),
  url: z.string().trim().min(1).max(2048),
  description: z.string().trim().max(2000).optional()
});
const updateRegistrationSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  url: z.string().trim().min(1).max(2048).optional(),
  description: z.string().trim().max(2000).optional()
}).refine((input) => Object.keys(input).length > 0, {
  message: "Provide at least one field to update"
});

function parseKind(value: string | undefined): ExtensionRegistrationKind | null {
  if (!value) return null;
  const parsed = kindSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function registerExtensionRoutes(
  api: Hono,
  { extensionRegistrations }: Services
) {
  api.get("/extensions", async (c) => {
    const projectId = c.req.query("projectId")?.trim();
    const rawKind = c.req.query("kind");
    const kind = parseKind(rawKind);

    if (!projectId) {
      return c.json({ error: "projectId is required" }, 400);
    }
    if (rawKind && !kind) {
      return c.json({ error: "Invalid extension kind" }, 400);
    }

    return c.json({
      extensions: await extensionRegistrations.listRegistrations(projectId, kind ?? undefined)
    });
  });

  api.post("/extensions", async (c) => {
    const payload = createRegistrationSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid extension registration payload" }, 400);
    }

    try {
      const url = validateExtensionRegistrationUrl(payload.data.url);
      const extension = await extensionRegistrations.createRegistration({
        ...payload.data,
        url
      });

      return c.json({ extension }, 201);
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  api.patch("/extensions/:id", async (c) => {
    const payload = updateRegistrationSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid extension registration payload" }, 400);
    }

    try {
      const url =
        payload.data.url === undefined
          ? undefined
          : validateExtensionRegistrationUrl(payload.data.url);
      const extension = await extensionRegistrations.updateRegistration(
        c.req.param("id"),
        { ...payload.data, ...(url !== undefined ? { url } : {}) }
      );

      return c.json({ extension });
    } catch (error) {
      const message = getErrorMessage(error);
      return c.json({ error: message }, message.toLowerCase().includes("not found") ? 404 : 400);
    }
  });

  api.delete("/extensions/:id", async (c) => {
    try {
      await extensionRegistrations.deleteRegistration(c.req.param("id"));
      return c.body(null, 204);
    } catch (error) {
      const message = getErrorMessage(error);
      return c.json({ error: message }, message.toLowerCase().includes("not found") ? 404 : 400);
    }
  });
}
