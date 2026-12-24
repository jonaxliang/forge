import type { ProjectPublisher, PublisherEvent } from "@forge/db";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { realpath } from "node:fs/promises";

export type PublishEventPayload = {
  event: PublisherEvent;
  projectId: string;
  projectName?: string;
  title: string;
  summary: string;
  details?: string;
  linkUrl?: string;
  workspacePath?: string | null;
  branchSlug?: string;
  delivery?: { tree: string; base: string; root: string };
};

export type PublishFetcher = typeof fetch;

export async function dispatchPublisher(
  publisher: ProjectPublisher,
  payload: PublishEventPayload,
  options: { fetchImpl?: PublishFetcher } = {}
): Promise<{ ok: boolean; result: string }> {
  const fetchImpl = options.fetchImpl ?? fetch;

  if (publisher.kind === "webhook") {
    const url = publisher.config.webhookUrl?.trim();
    if (!url) {
      throw new Error("Webhook publisher requires config.webhookUrl");
    }

    const body = JSON.stringify({
      event: payload.event,
      projectId: payload.projectId,
      projectName: payload.projectName ?? null,
      title: payload.title,
      summary: payload.summary,
      details: payload.details ?? "",
      linkUrl: payload.linkUrl ?? null,
      timestamp: new Date().toISOString()
    });
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "x-forge-event": payload.event
    };

    if (publisher.config.secret?.trim()) {
      const signature = createHmac("sha256", publisher.config.secret.trim())
        .update(body)
        .digest("hex");
      headers["x-forge-signature"] = `sha256=${signature}`;
    }

    const response = await fetchImpl(url, {
      body,
      headers,
      method: "POST"
    });

    if (!response.ok) {
      throw new Error(`Webhook responded with HTTP ${response.status}`);
    }

    return { ok: true, result: `HTTP ${response.status}` };
  }

  if (publisher.kind === "feishu-webhook") {
    const url = publisher.config.webhookUrl?.trim();
    if (!url) {
      throw new Error("Feishu publisher requires config.webhookUrl");
    }

    const templateColor =
      payload.event === "task.completed" || payload.event === "task.accepted" || payload.event === "requirement.completed"
        ? "green"
        : payload.event === "node.reviewing"
          ? "orange"
          : "red";
    const cardBody = {
      card: {
        elements: [
          {
            content: [
              `**${payload.title}**`,
              payload.summary,
              payload.details ? `\n${payload.details.slice(0, 1200)}` : "",
              payload.linkUrl ? `\n[Open Forge Control Room](${payload.linkUrl})` : ""
            ]
              .filter(Boolean)
              .join("\n"),
            tag: "markdown"
          }
        ],
        header: {
          template: templateColor,
          title: {
            content: `[Forge] ${payload.event}`,
            tag: "plain_text"
          }
        }
      },
      msg_type: "interactive"
    };

    const response = await fetchImpl(url, {
      body: JSON.stringify(cardBody),
      headers: { "content-type": "application/json" },
      method: "POST"
    });

    if (!response.ok) {
      throw new Error(`Feishu webhook responded with HTTP ${response.status}`);
    }

    return { ok: true, result: `Feishu HTTP ${response.status}` };
  }

  if (publisher.kind === "github-pr") {
    return publishGitHubPullRequest(publisher, payload);
  }

  throw new Error(`Unsupported publisher kind: ${String(publisher.kind)}`);
}

async function publishGitHubPullRequest(
  publisher: ProjectPublisher,
  payload: PublishEventPayload
): Promise<{ ok: boolean; result: string }> {
  const cwd = payload.workspacePath?.trim();
  if (!cwd) {
    throw new Error("GitHub PR publisher requires project workspacePath to be configured");
  }

  const delivery = payload.delivery;
  if (!["task.accepted", "requirement.completed"].includes(payload.event) || !delivery || await realpath(cwd) !== delivery.root) {
    throw new Error("An accepted isolated Task without a workspace snapshot is required.");
  }
  const { base, tree } = delivery;
  const branchName = `forge/${payload.branchSlug}-${tree.slice(0, 12)}`;
  const baseBranch = publisher.config.baseBranch?.trim() || "main";
  const upstream = await runSimpleCommand("git", ["rev-parse", "--verify", `refs/remotes/origin/${baseBranch}`], cwd);
  if (upstream.trim() !== base) throw new Error("Task base differs from the target branch. Rebase and verify again.");
  if ((await runSimpleCommand("git", ["rev-parse", `${base}^{tree}`], cwd)).trim() === tree) {
    throw new Error("No accepted changes to publish.");
  }
  const commit = await runSimpleCommand("git", [
    "commit-tree", tree, "-p", base, "-m", `forge: ${payload.title.slice(0, 72)}`
  ], cwd);
  await runSimpleCommand("git", ["push", "origin", `${commit.trim()}:refs/heads/${branchName}`], cwd);

  const prArgs = [
    "pr",
    "create",
    "--base",
    baseBranch,
    "--head",
    branchName,
    "--title",
    payload.title.slice(0, 120),
    "--body",
    `${payload.summary}\n\n${payload.details ?? ""}`.trim()
  ];

  if (publisher.config.draftPr) {
    prArgs.push("--draft");
  }
  if (publisher.config.githubRepo?.trim()) {
    prArgs.push("--repo", publisher.config.githubRepo.trim());
  }

  const prUrl = (await runSimpleCommand("gh", prArgs, cwd)).trim();
  return { ok: true, result: prUrl || `PR created for ${branchName}` };
}

function runSimpleCommand(
  command: string,
  args: string[],
  cwd: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"]
    });
    const stdout: string[] = [];
    const stderr: string[] = [];

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => stdout.push(chunk));
    child.stderr.on("data", (chunk: string) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      if ((code ?? 1) !== 0) {
        reject(
          new Error(
            `${command} ${args[0] ?? ""} failed (${code ?? 1}): ${(stderr.join("") || stdout.join("")).trim()}`
          )
        );
        return;
      }
      resolve(stdout.join(""));
    });
  });
}
