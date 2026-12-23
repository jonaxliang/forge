import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect, vi } from "vitest";
import { taskImageRef, taskImageBytes } from "@forge/core";
import { createApp } from "../../../src/app.js";
import { imagePrompt } from "../../../src/execution/workflow-executor.js";

const data = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

it("validates project image uploads and constructs native model content", async () => {
  const app = createApp();
  const project = await app.request("/api/projects", {
    method: "POST", body: JSON.stringify({ name: "TEST-测试项目" })
  });
  const { id: projectId } = await project.json() as { id: string };
  const path = "/api/projects/" + projectId + "/task-images";
  const upload = (body: Uint8Array<ArrayBuffer>) => app.request(path, {
    method: "POST", headers: { "content-type": "image/png" }, body
  });
  expect((await upload(new Uint8Array(20))).status).toBe(415);
  expect((await upload(new Uint8Array(taskImageBytes + 1))).status).toBe(413);
  const png = Buffer.from(data, "base64");
  const response = await upload(new Uint8Array(png));
  expect(response.status).toBe(201);
  const { id } = await response.json() as { id: string };
  expect((await app.request("/api/projects/other/task-images/" + id)).status).toBe(404);
  const original = await app.request(path + "/" + id);
  expect(Buffer.from(await original.arrayBuffer())).toEqual(png);
  expect(imagePrompt("See " + taskImageRef(id), [{ id, mediaType: "image/png", data }])).toEqual([
    { role: "user", content: [
      { type: "text", text: "See [Image 1]" },
      { type: "image", mediaType: "image/png", image: png }
    ] }
  ]);
  expect(imagePrompt("Plain", [])).toBe("Plain");
});

it.for(["execution", "verification"])("preserves the user image and message after a failed %s check", async (failure, { onTestFinished }) => {
  const workspacePath = await mkdtemp(join(tmpdir(), "forge-image-retry-"));
  onTestFinished(() => rm(workspacePath, { recursive: true, force: true }));
  const prompts: string[] = [];
  const received: string[] = [];
  const app = createApp({
    localCliExecutor: async input => {
      prompts.push(input.prompt);
      received.push(input.images?.[0]?.data ?? "");
      if (failure === "execution" && prompts.length === 1) throw new Error("first attempt failed");
      return { command: "traecli", args: [], durationMs: 1, stdout: "done", stderr: "", exitCode: 0, sessionId: null };
    },
    verifyCommandRunner: async ({ commands }) => commands.map(command => ({
      command, passed: prompts.length > 1, exitCode: prompts.length > 1 ? 0 : 1,
      durationMs: 1, stdout: "", stderr: prompts.length > 1 ? "" : "first attempt failed"
    }))
  });
  const project = await (await app.request("/api/projects", {
    method: "POST", body: JSON.stringify({ name: "TEST-测试项目", workspacePath })
  })).json();
  const image = await (await app.request("/api/projects/" + project.id + "/task-images", {
    method: "POST", headers: { "content-type": "image/png" }, body: new Uint8Array(Buffer.from(data, "base64"))
  })).json();
  const { task } = await (await app.request("/api/tasks", {
    method: "POST", body: JSON.stringify({
      projectId: project.id, title: "Inspect", body: "Inspect", executorType: "local-cli", localCliPreset: "trae",
      verifyCommands: ["test-check"]
    })
  })).json();
  const path = "/api/tasks/" + task.id;
  const feedback = "Describe this " + taskImageRef(image.id);
  const run = await app.request(path + "/run", { method: "POST", body: JSON.stringify({ feedback, maxRetries: 1 }) });
  expect(run.status).toBe(201);
  await vi.waitFor(async () => {
    const { workflowRuns } = await (await app.request(path + "/workflow-runs")).json();
    expect(workflowRuns[0].workflowRun.status).toBe("succeeded");
    expect(workflowRuns[0].nodeRuns[0].reviewFeedback).toBe(feedback);
  });
  expect(received).toEqual([data, data]);
  expect(prompts[1]).toContain("Describe this [Image 1]");
  expect(prompts[1]).toContain("first attempt failed");
});
