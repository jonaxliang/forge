import type { ProjectTrigger } from "@forge/db";
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  parseTriggerWebhookPayload,
  shouldFireCronTrigger,
  verifyTriggerWebhookSecret
} from "./trigger-input.js";

const baseTrigger: ProjectTrigger = {
  autoLoop: true,
  createdAt: "2026-12-16T00:00:00.000Z",
  cronExpression: null,
  enabled: true,
  id: "trg_1",
  kind: "github",
  lastTriggeredAt: null,
  name: "GitHub Issues",
  projectId: "proj_1",
  requirementBodyTemplate: "{{body}}\nRef: {{externalRef}}",
  requirementTitleTemplate: "[GH] {{title}}",
  secret: "top-secret",
  updatedAt: "2026-12-16T00:00:00.000Z",
  workflowFileId: "wff_1"
};

describe("Trigger inputs", () => {
  it("verifies both direct secret header and GitHub HMAC signature", () => {
    const rawBody = '{"issue":{"title":"Bug"}}';
    const sig = `sha256=${createHmac("sha256", "top-secret").update(rawBody).digest("hex")}`;

    expect(
      verifyTriggerWebhookSecret({
        headerSecret: "top-secret",
        rawBody,
        trigger: baseTrigger
      })
    ).toBe(true);
    expect(
      verifyTriggerWebhookSecret({
        githubSignature256: sig,
        rawBody,
        trigger: baseTrigger
      })
    ).toBe(true);
    expect(
      verifyTriggerWebhookSecret({
        headerSecret: "wrong",
        rawBody,
        trigger: baseTrigger
      })
    ).toBe(false);
  });

  it("parses GitHub issue and Feishu challenge webhook payloads", () => {
    const gh = parseTriggerWebhookPayload(baseTrigger, {
      issue: {
        body: "Fix broken math",
        html_url: "https://github.com/acme/repo/issues/12",
        number: 12,
        title: "Calculator divide bug"
      },
      repository: { full_name: "acme/repo" }
    });

    expect(gh.kind).toBe("requirement");
    if (gh.kind === "requirement") {
      expect(gh.title).toBe("[GH] Calculator divide bug");
      expect(gh.body).toContain("https://github.com/acme/repo/issues/12");
      expect(gh.externalRef).toBe("https://github.com/acme/repo/issues/12");
    }

    const feishuChallenge = parseTriggerWebhookPayload(
      { ...baseTrigger, kind: "feishu" },
      { challenge: "verify-me-123" }
    );
    expect(feishuChallenge).toEqual({
      challenge: "verify-me-123",
      kind: "challenge"
    });
  });

  it("evaluates cron trigger once per matching minute", () => {
    const cronTrigger: ProjectTrigger = {
      ...baseTrigger,
      cronExpression: "30 9 * * *",
      kind: "cron"
    };
    const at930 = new Date(2026, 11, 16, 9, 30, 5);
    expect(shouldFireCronTrigger(cronTrigger, at930)).toBe(true);
    expect(
      shouldFireCronTrigger(
        { ...cronTrigger, lastTriggeredAt: at930.toISOString() },
        new Date(2026, 11, 16, 9, 30, 45)
      )
    ).toBe(false);
  });
});
