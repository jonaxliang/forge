import { type ProjectTrigger, type Requirement } from "@forge/db";
import { parseTriggerWebhookPayload, shouldFireCronTrigger } from "./trigger-input.js";
import { type Services } from "../server/services.js";
import { type RequirementLoop } from "../orchestration/requirements.js";

export function createTriggerScheduler({ requirements, triggers, driveRequirementAutoLoop }: Services & RequirementLoop) {
  async function fireTrigger(
    trigger: ProjectTrigger,
    payload: unknown
  ): Promise<
    | { kind: "challenge"; challenge: string }
    | { kind: "triggered"; requirement: Requirement; trigger: ProjectTrigger }
  > {
    const parsed = parseTriggerWebhookPayload(trigger, payload);

    if (parsed.kind === "challenge") {
      return parsed;
    }

    const uniqueTitle = await ensureUniqueRequirementTitle(
      trigger.projectId,
      parsed.title
    );
    const requirement = await requirements.createRequirement({
      autoLoop: trigger.autoLoop,
      body: parsed.body,
      externalRef: parsed.externalRef,
      projectId: trigger.projectId,
      title: uniqueTitle,
      triggerSource: parsed.source,
      workflowFileId: trigger.workflowFileId
    });
    const updatedTrigger = await triggers.markTriggerFired(trigger.id);

    if (trigger.autoLoop) {
      try {
        await driveRequirementAutoLoop(requirement.id);
      } catch {
        // Keep the created requirement visible even if no executor is configured yet.
      }
    }

    return {
      kind: "triggered",
      requirement,
      trigger: updatedTrigger
    };
  }

  async function ensureUniqueRequirementTitle(
    projectId: string,
    baseTitle: string
  ) {
    const existing = new Set(
      (await requirements.listRequirements(projectId))
        .map((req) => req.title)
    );

    if (!existing.has(baseTitle)) {
      return baseTitle;
    }

    let suffix = 2;
    while (existing.has(`${baseTitle} #${suffix}`)) {
      suffix += 1;
    }
    return `${baseTitle} #${suffix}`;
  }

  async function runDueCronTriggers(now = new Date()) {
    const allTriggers = await triggers.listTriggers();

    for (const trigger of allTriggers) {
      if (!shouldFireCronTrigger(trigger, now)) {
        continue;
      }

      try {
        await fireTrigger(trigger, {
          body: `Scheduled execution by cron trigger "${trigger.name}" (${trigger.cronExpression}).`,
          title: `${trigger.name} (${now.toISOString().slice(0, 16).replace("T", " ")})`
        });
      } catch {
        // Keep cron loop resilient across individual trigger failures.
      }
    }
  }

  return { runDueCronTriggers, fireTrigger };
}

export type TriggerScheduler = ReturnType<typeof createTriggerScheduler>;
