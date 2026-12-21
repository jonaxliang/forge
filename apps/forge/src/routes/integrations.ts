import { isValidCronExpression } from "@forge/core";
import { publisherEvents, publisherKinds, triggerKinds, type ProjectPublisher } from "@forge/db";
import { type Hono } from "hono";
import { z } from "zod";
import { getErrorMessage } from "../shared/errors.js";
import { dispatchPublisher } from "../integrations/publishers.js";
import { verifyTriggerWebhookSecret } from "../integrations/trigger-input.js";
import { type Services } from "../server/services.js";
import { type TriggerScheduler } from "../integrations/triggers.js";

const createTriggerSchema = z.object({
  autoLoop: z.boolean().optional(),
  cronExpression: z.string().trim().nullable().optional(),
  enabled: z.boolean().optional(),
  kind: z.enum(triggerKinds),
  name: z.string().trim().min(1),
  requirementBodyTemplate: z.string().trim().optional(),
  requirementTitleTemplate: z.string().trim().optional(),
  secret: z.string().trim().optional(),
  workflowFileId: z.string().trim().min(1)
});

const updateTriggerSchema = z.object({
  autoLoop: z.boolean().optional(),
  cronExpression: z.string().trim().nullable().optional(),
  enabled: z.boolean().optional(),
  name: z.string().trim().min(1).optional(),
  requirementBodyTemplate: z.string().trim().optional(),
  requirementTitleTemplate: z.string().trim().optional(),
  secret: z.string().trim().optional(),
  workflowFileId: z.string().trim().min(1).optional()
});

const publisherConfigSchema = z.object({
  baseBranch: z.string().trim().optional(),
  draftPr: z.boolean().optional(),
  githubRepo: z.string().trim().optional(),
  githubToken: z.string().trim().optional(),
  secret: z.string().trim().optional(),
  webhookUrl: z.string().trim().optional()
});

const createPublisherSchema = z.object({
  config: publisherConfigSchema,
  enabled: z.boolean().optional(),
  events: z.array(z.enum(publisherEvents)).min(1),
  kind: z.enum(publisherKinds),
  name: z.string().trim().min(1)
});

const updatePublisherSchema = z.object({
  config: publisherConfigSchema.optional(),
  enabled: z.boolean().optional(),
  events: z.array(z.enum(publisherEvents)).min(1).optional(),
  name: z.string().trim().min(1).optional()
});

function serializePublisher(publisher: ProjectPublisher) {
  return {
    ...publisher,
    config: {
      ...publisher.config,
      githubToken: publisher.config.githubToken ? "••••••••" : undefined,
      secret: publisher.config.secret ? "••••••••" : undefined
    }
  };
}

export function registerIntegrationRoutes(api: Hono, { projects, triggers, publishers, publishFetcher, fireTrigger }: Services & TriggerScheduler) {
  api.get("/projects/:projectId/triggers", async (c) => {
    const projectId = c.req.param("projectId");
    return c.json({ triggers: await triggers.listTriggers(projectId) });
  });

  api.post("/projects/:projectId/triggers", async (c) => {
    const payload = createTriggerSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid trigger payload" }, 400);
    }

    if (
      payload.data.kind === "cron" &&
      (!payload.data.cronExpression ||
        !isValidCronExpression(payload.data.cronExpression))
    ) {
      return c.json({ error: "Cron trigger requires a valid 5-field cronExpression" }, 400);
    }

    const trigger = await triggers.createTrigger({
      ...payload.data,
      projectId: c.req.param("projectId")
    });

    return c.json({ trigger }, 201);
  });

  api.patch("/triggers/:id", async (c) => {
    const payload = updateTriggerSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid trigger update payload" }, 400);
    }

    if (
      payload.data.cronExpression &&
      !isValidCronExpression(payload.data.cronExpression)
    ) {
      return c.json({ error: "Invalid 5-field cronExpression" }, 400);
    }

    try {
      const trigger = await triggers.updateTrigger({
        ...payload.data,
        id: c.req.param("id")
      });
      return c.json({ trigger });
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 404);
    }
  });

  api.delete("/triggers/:id", async (c) => {
    try {
      await triggers.deleteTrigger(c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 404);
    }
  });

  api.post("/triggers/:id/webhook", async (c) => {
    const trigger = await triggers.getTrigger(c.req.param("id"));

    if (!trigger) {
      return c.json({ error: "Trigger not found" }, 404);
    }

    if (!trigger.enabled) {
      return c.json({ error: "Trigger is disabled" }, 409);
    }

    const rawBody = await c.req.text();
    let parsedJson: unknown = {};
    try {
      parsedJson = rawBody.trim() ? JSON.parse(rawBody) : {};
    } catch {
      return c.json({ error: "Webhook payload must be valid JSON" }, 400);
    }

    // Allow Feishu URL verification challenge even before custom secret header is set
    if (
      parsedJson &&
      typeof parsedJson === "object" &&
      "challenge" in parsedJson &&
      typeof (parsedJson as { challenge?: unknown }).challenge === "string"
    ) {
      return c.json({
        challenge: (parsedJson as { challenge: string }).challenge
      });
    }

    const authorized = verifyTriggerWebhookSecret({
      githubSignature256: c.req.header("x-hub-signature-256"),
      headerSecret:
        c.req.header("x-forge-trigger-secret") ??
        c.req.header("x-webhook-secret") ??
        c.req.query("secret"),
      rawBody,
      trigger
    });

    if (!authorized) {
      return c.json({ error: "Invalid trigger webhook secret" }, 401);
    }

    const result = await fireTrigger(trigger, parsedJson);
    if (result.kind === "challenge") {
      return c.json({ challenge: result.challenge });
    }

    return c.json(
      {
        requirement: result.requirement,
        trigger: result.trigger
      },
      201
    );
  });

  api.post("/triggers/:id/fire", async (c) => {
    const trigger = await triggers.getTrigger(c.req.param("id"));

    if (!trigger) {
      return c.json({ error: "Trigger not found" }, 404);
    }

    const body = await c.req.json().catch(() => ({}));
    const result = await fireTrigger(trigger, body);

    if (result.kind === "challenge") {
      return c.json({ challenge: result.challenge });
    }

    return c.json(
      {
        requirement: result.requirement,
        trigger: result.trigger
      },
      201
    );
  });

  api.get("/projects/:projectId/publishers", async (c) => {
    const projectId = c.req.param("projectId");
    return c.json({
      publishers: (await publishers.listPublishers(projectId)).map(
        serializePublisher
      )
    });
  });

  api.post("/projects/:projectId/publishers", async (c) => {
    const payload = createPublisherSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid publisher payload" }, 400);
    }

    if (payload.data.kind === "github-pr" &&
        (payload.data.events.length !== 1 || payload.data.events[0] !== "task.accepted")) {
      return c.json({ error: "PR publishing requires direct Task acceptance." }, 400);
    }
    const publisher = await publishers.createPublisher({
      ...payload.data,
      projectId: c.req.param("projectId")
    });

    return c.json({ publisher: serializePublisher(publisher) }, 201);
  });

  api.patch("/publishers/:id", async (c) => {
    const payload = updatePublisherSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid publisher update payload" }, 400);
    }

    try {
      if (payload.data.events && (await publishers.getPublisher(c.req.param("id")))?.kind === "github-pr" &&
          (payload.data.events.length !== 1 || payload.data.events[0] !== "task.accepted")) {
        return c.json({ error: "PR publishing requires direct Task acceptance." }, 400);
      }
      const publisher = await publishers.updatePublisher({
        ...payload.data,
        id: c.req.param("id")
      });
      return c.json({ publisher: serializePublisher(publisher) });
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 404);
    }
  });

  api.delete("/publishers/:id", async (c) => {
    try {
      await publishers.deletePublisher(c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 404);
    }
  });

  api.post("/publishers/:id/test", async (c) => {
    const publisher = await publishers.getPublisher(c.req.param("id"));

    if (!publisher) {
      return c.json({ error: "Publisher not found", ok: false }, 404);
    }

    if (publisher.kind === "github-pr") {
      return c.json({ error: "PR publishing requires an accepted isolated Task.", ok: false }, 409);
    }
    const project = (await projects.listProjects()).find(
      (candidate) => candidate.id === publisher.projectId
    );

    try {
      const result = await dispatchPublisher(
        publisher,
        {
          event: publisher.events[0] ?? "requirement.completed",
          projectId: publisher.projectId,
          projectName: project?.name,
          summary: "Forge publisher connectivity test succeeded.",
          title: "Forge Test Notification",
          workspacePath: project?.workspacePath ?? null
        },
        { fetchImpl: publishFetcher }
      );
      const updated = await publishers.recordPublishResult({
        id: publisher.id,
        lastError: null,
        lastResult: result.result
      });
      return c.json({
        ok: true,
        publisher: serializePublisher(updated),
        result: result.result
      });
    } catch (error) {
      const message = getErrorMessage(error);
      const updated = await publishers.recordPublishResult({
        id: publisher.id,
        lastError: message,
        lastResult: null
      });
      return c.json(
        { error: message, ok: false, publisher: serializePublisher(updated) },
        400
      );
    }
  });
}
