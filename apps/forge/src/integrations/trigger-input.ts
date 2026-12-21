import { matchesCronExpression } from "@forge/core";
import type { ProjectTrigger } from "@forge/db";
import { createHmac, timingSafeEqual } from "node:crypto";

export type ParsedWebhookPayload =
  | {
      kind: "challenge";
      challenge: string;
    }
  | {
      kind: "requirement";
      title: string;
      body: string;
      source: string;
      externalRef: string | null;
    };

export function verifyTriggerWebhookSecret(input: {
  trigger: ProjectTrigger;
  headerSecret?: string | null;
  githubSignature256?: string | null;
  rawBody: string;
}): boolean {
  const expected = input.trigger.secret.trim();
  if (!expected) {
    return true;
  }

  if (input.headerSecret?.trim()) {
    return safeEqual(input.headerSecret.trim(), expected);
  }

  if (input.githubSignature256?.startsWith("sha256=")) {
    const expectedSig = `sha256=${createHmac("sha256", expected)
      .update(input.rawBody)
      .digest("hex")}`;
    return safeEqual(input.githubSignature256.trim(), expectedSig);
  }

  return false;
}

export function parseTriggerWebhookPayload(
  trigger: ProjectTrigger,
  payload: unknown
): ParsedWebhookPayload {
  const obj =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {};

  // Feishu URL verification challenge
  if (typeof obj.challenge === "string" && obj.challenge.trim()) {
    return {
      challenge: obj.challenge.trim(),
      kind: "challenge"
    };
  }

  let rawTitle = "";
  let rawBody = "";
  let externalRef: string | null = null;
  let source: string = trigger.kind;

  if (trigger.kind === "github" || isRecord(obj.issue) || isRecord(obj.pull_request)) {
    source = "github";
    const issue = isRecord(obj.issue)
      ? obj.issue
      : isRecord(obj.pull_request)
        ? obj.pull_request
        : null;
    const comment = isRecord(obj.comment) ? obj.comment : null;
    const repo = isRecord(obj.repository) ? obj.repository : null;
    const repoName = typeof repo?.full_name === "string" ? repo.full_name : "";
    const issueNumber =
      typeof issue?.number === "number" || typeof issue?.number === "string"
        ? String(issue.number)
        : "";
    const issueUrl = typeof issue?.html_url === "string" ? issue.html_url : null;

    rawTitle =
      typeof issue?.title === "string"
        ? issue.title
        : typeof obj.title === "string"
          ? obj.title
          : `${trigger.name} event`;
    rawBody =
      typeof comment?.body === "string"
        ? `${typeof issue?.body === "string" ? `${issue.body}\n\n` : ""}Comment:\n${comment.body}`
        : typeof issue?.body === "string"
          ? issue.body
          : typeof obj.body === "string"
            ? obj.body
            : JSON.stringify(obj, null, 2);
    externalRef =
      issueUrl || (repoName && issueNumber ? `${repoName}#${issueNumber}` : null);
  } else if (trigger.kind === "feishu" || isRecord(obj.event)) {
    source = "feishu";
    const event = isRecord(obj.event) ? obj.event : {};
    const message = isRecord(event.message) ? event.message : {};
    const contentText = extractFeishuMessageText(message.content);
    rawTitle =
      typeof obj.title === "string" && obj.title.trim()
        ? obj.title.trim()
        : contentText.split(/\r?\n/)[0]?.slice(0, 80) || `${trigger.name} Feishu event`;
    rawBody =
      typeof obj.body === "string" && obj.body.trim()
        ? obj.body.trim()
        : contentText || JSON.stringify(obj, null, 2);
    externalRef =
      typeof message.message_id === "string" ? `feishu:${message.message_id}` : null;
  } else {
    rawTitle =
      typeof obj.title === "string" && obj.title.trim()
        ? obj.title.trim()
        : `${trigger.name} (${new Date().toISOString().slice(0, 16)})`;
    rawBody =
      typeof obj.body === "string" && obj.body.trim()
        ? obj.body.trim()
        : typeof obj.description === "string" && obj.description.trim()
          ? obj.description.trim()
          : JSON.stringify(obj, null, 2);
    externalRef =
      typeof obj.externalRef === "string" && obj.externalRef.trim()
        ? obj.externalRef.trim()
        : null;
  }

  const vars: Record<string, string> = {
    body: rawBody || rawTitle,
    externalRef: externalRef ?? "",
    source,
    timestamp: new Date().toISOString(),
    title: rawTitle || trigger.name
  };

  return {
    body: renderTemplate(trigger.requirementBodyTemplate || "{{body}}", vars).trim() || rawTitle,
    externalRef,
    kind: "requirement",
    source,
    title: renderTemplate(trigger.requirementTitleTemplate || "{{title}}", vars).trim() || trigger.name
  };
}

export function shouldFireCronTrigger(
  trigger: ProjectTrigger,
  now: Date
): boolean {
  if (!trigger.enabled || trigger.kind !== "cron" || !trigger.cronExpression) {
    return false;
  }

  if (!matchesCronExpression(trigger.cronExpression, now)) {
    return false;
  }

  if (!trigger.lastTriggeredAt) {
    return true;
  }

  const last = new Date(trigger.lastTriggeredAt);
  if (Number.isNaN(last.getTime())) {
    return true;
  }

  return (
    last.getUTCFullYear() !== now.getUTCFullYear() ||
    last.getUTCMonth() !== now.getUTCMonth() ||
    last.getUTCDate() !== now.getUTCDate() ||
    last.getUTCHours() !== now.getUTCHours() ||
    last.getUTCMinutes() !== now.getUTCMinutes()
  );
}

function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, key: string) => vars[key] ?? "");
}

function extractFeishuMessageText(content: unknown): string {
  if (typeof content !== "string") {
    return "";
  }

  try {
    const parsed = JSON.parse(content) as { text?: unknown };
    if (typeof parsed?.text === "string") {
      return parsed.text.trim();
    }
  } catch {
    // Plain text fallback
  }

  return content.trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function safeEqual(left: string, right: string): boolean {
  const leftBuf = Buffer.from(left);
  const rightBuf = Buffer.from(right);

  if (leftBuf.length !== rightBuf.length) {
    return false;
  }

  return timingSafeEqual(leftBuf, rightBuf);
}
