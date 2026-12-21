import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { serve } from "@hono/node-server";
import { chromium } from "playwright";
import { createApp } from "../../dist/app.js";

async function setupWorkspace(t, clis = [], launchOptions) {
  const app = createApp({
    localCliDetector: async () => clis.map(id => ({
      id, name: id, installed: true, binary: id, resolvedPath: "/mock/" + id,
      description: id, docsHint: id, supportsAutoApprove: true, supportsModelFlag: true
    })),
    webAssetsRoot: "dist/web"
  });
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
  t.after(() => server.close());
  await once(server, "listening");
  const baseURL = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch(launchOptions);
  t.after(() => browser.close());
  const context = await browser.newContext({ baseURL, reducedMotion: "no-preference" });
  context.setDefaultTimeout(10000);
  const projectResponse = await context.request.post("/api/projects", {
    data: { name: "TEST-测试项目" }
  });
  assert.equal(projectResponse.status(), 201);
  const project = await projectResponse.json();
  const errors = [];

  async function open(path, width) {
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await page.setViewportSize({ width, height: 850 });
    const events = page.waitForResponse(response => response.url() === baseURL + "/api/events");
    await page.goto(path);
    assert.equal((await events).status(), 200);
    await page.locator(`select[title="${project.name}"]`).waitFor();
    return page;
  }

  return { server, context, open, baseURL, project, errors };
}

async function assertStableHover(target) {
  await target.scrollIntoViewIfNeeded();
  await target.evaluate(async el => {
    const animations = [];
    for (let node = el; node; node = node.parentElement) {
      animations.push(...node.getAnimations());
    }
    await Promise.allSettled(animations
      .filter(animation => Number.isFinite(animation.effect.getComputedTiming().endTime))
      .map(animation => animation.finished));
  });
  const before = await target.boundingBox();
  await target.hover();
  await target.evaluate(el => Promise.all(el.getAnimations()
    .filter(animation => animation instanceof CSSTransition)
    .map(animation => animation.finished)));
  assert.deepEqual(await target.boundingBox(), before, target.toString());
}

test("navigation, task and dialog controls stay in place on hover", async t => {
  const { open } = await setupWorkspace(t);
  const page = await open("/tasks", 1400);
  await assertStableHover(page.locator(".brand-lockup"));
  await assertStableHover(page.getByTestId("new-task-button"));
  await page.getByRole("button", { name: "New Project", exact: true }).click();
  await assertStableHover(page.getByRole("dialog").locator(".modal-close"));
  await page.keyboard.press("Escape");
  await page.goto("/requirements");
  await assertStableHover(page.getByRole("button", { name: "New Requirement", exact: true }));
});

test("hovering a scrollable task list keeps the session row in place", async (t) => {
  const { context, open, project } = await setupWorkspace(t, [], { ignoreDefaultArgs: ["--hide-scrollbars"] });
  for (let i = 0; i < 15; i++) {
    const response = await context.request.post("/api/tasks", {
      data: { title: `Session ${i}`, body: "Inspect", projectId: project.id, executorType: "model-api" }
    });
    assert.equal(response.status(), 201);
  }
  const page = await open("/tasks", 1400);
  const list = page.locator(".codex-thread-list");
  const row = list.locator(".codex-thread-item").first();
  await row.waitFor();
  for (const width of [1400, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await page.mouse.move(0, 0);
    await row.scrollIntoViewIfNeeded();
    assert.ok(await list.evaluate(el => el.scrollHeight > el.clientHeight));
    await assertStableHover(row);
  }
});

test("agent focus follows the agent when reordering and incomplete teams cannot run", async t => {
  const { open, errors } = await setupWorkspace(t, ["claude", "codex"]);
  const page = await open("/tasks", 1400);
  const composer = page.locator(".codex-composer-card");
  await composer.getByLabel("Task prompt").fill("Investigate slow requests");
  await composer.getByRole("button", { name: "Parallel", exact: true }).click();
  await composer.getByLabel("Focus for codex").fill("Check latency");
  await composer.getByRole("button", { name: "Move up codex" }).click();
  assert.equal(await composer.locator(".agent-member input").first().inputValue(), "Check latency");
  await composer.getByRole("button", { name: "Handoff" }).click();
  assert.equal(await composer.getByLabel("Focus for codex").inputValue(), "Check latency");
  await page.setViewportSize({ width: 320, height: 850 });
  await composer.getByLabel("Focus for codex").scrollIntoViewIfNeeded();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  await composer.locator(".codex-model-pill").filter({ hasText: "claude" }).click();
  assert.equal(await composer.getByRole("button", { name: "Run", exact: true }).isDisabled(), true);
  assert.equal(await composer.getByRole("button", { name: "Queue", exact: true }).isDisabled(), true);
  assert.deepEqual(errors, []);
});

test("model configuration keeps a custom name while switching providers and discards cancelled edits", async t => {
  const { open, errors } = await setupWorkspace(t, ["codex"]);
  const page = await open("/settings", 1400);
  await page.getByRole("button", { name: "Model settings", exact: true }).click();
  const add = page.locator(".model-config-header-actions").getByRole("button", { name: "+ Add model" });
  await add.click();
  const editor = page.getByRole("dialog");
  const name = editor.locator(".model-config-name-row input");
  await name.fill("Temporary configuration");
  await editor.getByRole("radio", { name: /Model API/ }).click();
  await editor.locator("#settings-model-api").waitFor();
  await editor.getByRole("radio", { name: /Local CLI/ }).click();
  await editor.locator("#settings-local-cli").waitFor();
  assert.equal(await name.inputValue(), "Temporary configuration");
  await editor.getByRole("button", { name: "Cancel" }).click();
  await add.click();
  assert.notEqual(await name.inputValue(), "Temporary configuration");
  assert.deepEqual(errors, []);
});

test("task model switcher and workspace editor leave the follow-up draft intact", async t => {
  const { open, context, project, errors } = await setupWorkspace(t, ["codex"]);
  const response = await context.request.post("/api/tasks", {
    data: { title: "Draft check", body: "Inspect", projectId: project.id, executorType: "model-api" }
  });
  assert.equal(response.status(), 201);
  const page = await open("/tasks", 1400);
  await page.locator(".codex-thread-list").getByText("Draft check", { exact: true }).click();
  const message = page.getByTestId("task-chat-composer").locator("textarea");
  await message.fill("Keep this message");
  await page.getByTestId("chat-model-switcher-trigger").click();
  const dialog = page.getByTestId("task-model-switcher-dialog");
  await dialog.waitFor();
  await page.setViewportSize({ width: 320, height: 850 });
  const labels = dialog.locator(".forge-model-option-card__name");
  await labels.first().waitFor();
  assert.ok(await labels.evaluateAll(elements =>
    elements.every(label => label.scrollWidth <= label.clientWidth)
  ));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.getByTestId("task-more-actions").click();
  await page.getByRole("menuitem", { name: /Switch models/ }).click();
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.getByTestId("workspace-path-trigger").click();
  await page.getByTestId("task-workspace-bar").getByRole("button", { name: "Cancel" }).click();
  assert.equal(await message.inputValue(), "Keep this message");
  assert.deepEqual(errors, []);
});

test("direct tasks stay in Task Mode across live updates and mode switches", async (t) => {
  const { context, open, baseURL, project, errors } = await setupWorkspace(t);
  const tasks = await open("/tasks", 1400);
  const board = await open("/main", 320);
  const title = "Check workflow output";
  const created = await context.request.post("/api/tasks", {
    data: { title, body: "Inspect the result", projectId: project.id, executorType: "model-api" }
  });
  assert.equal(created.status(), 201);
  const { task } = await created.json();
  const row = tasks.locator(".codex-thread-list").getByText(title, { exact: true });
  const card = board.locator("#task-board").getByText(title, { exact: true });
  await row.waitFor();
  assert.equal(await card.count(), 0);
  assert.equal(await board.evaluate(() => document.documentElement.scrollWidth), 320);
  const history = tasks.waitForResponse(response =>
    response.url() === baseURL + "/api/tasks/" + task.id + "/workflow-runs"
  );
  await row.click();
  assert.equal((await history).status(), 200);
  assert.match(project.shortId, /^[a-z]{8}$/);
  assert.ok(task.taskNumber > 1_000_000_000);
  const shortUrl = `${baseURL}/tasks?project=${project.shortId}&task=${task.taskNumber}`;
  await tasks.waitForURL(shortUrl);
  const linked = await open(`/tasks?project=${project.id}&task=${task.id}`, 1400);
  await linked.waitForURL(shortUrl);
  await linked.getByTestId("new-task-button").click();
  await linked.waitForURL(`${baseURL}/tasks?project=${project.shortId}&task=new`);
  await linked.goto(shortUrl);
  await linked.reload();
  await linked.getByRole("heading", { name: title, exact: true }).waitFor();
  await linked.close();
  await tasks.setViewportSize({ width: 320, height: 850 });
  const heading = tasks.getByRole("heading", { name: title, exact: true });
  await heading.waitFor();
  assert.ok(await heading.evaluate(element => element.clientWidth >= element.scrollWidth));
  assert.equal(await tasks.evaluate(() => document.documentElement.scrollWidth), 320);

  // Sample the first frame so the assertion doesn't race a short transition.
  async function switchesWithMotion(trigger, target) {
    return trigger.evaluate(async (button, selector) => {
      button.click();
      await new Promise(requestAnimationFrame);
      return document.querySelector(selector).getAnimations().some(animation =>
        animation.effect.getKeyframes().some(frame => frame.translate)
      );
    }, target);
  }
  const workflow = tasks.getByRole("button", { name: "Workflow Mode", exact: true });
  const taskMode = tasks.getByRole("button", { name: "Task Mode", exact: true });
  assert.equal(await switchesWithMotion(tasks.getByTestId("new-task-button"), ".codex-stage-primary"), true);
  assert.equal(await switchesWithMotion(workflow, ".studio-hero"), true);
  assert.equal(await tasks.locator("#task-board").count(), 0);
  await tasks.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await switchesWithMotion(taskMode, ".studio-hero"), false);
  assert.equal(await switchesWithMotion(row, ".codex-stage-primary"), false);
  await heading.waitFor();

  const deleted = await context.request.delete("/api/tasks/" + task.id);
  assert.equal(deleted.status(), 200);
  assert.deepEqual(await deleted.json(), { ok: true });
  await row.waitFor({ state: "detached" });
  await board.getByRole("button", { name: "Task Mode", exact: true }).click();
  await board.waitForURL(url => url.pathname === "/tasks");
  await board.getByTestId("new-task-button").waitFor();
  assert.equal(await board.evaluate(() => document.documentElement.scrollWidth), 320);
  assert.deepEqual(errors, []);
});

test("workbench pages preserve edits across dialog dismissal and navigation", async (t) => {
  const { open, errors } = await setupWorkspace(t);
  const page = await open("/main", 1400);
  const tabs = page.getByRole("navigation", { name: "Workflow pages" });
  await tabs.getByRole("link", { name: "Requirements" }).click();
  await page.waitForURL("**/requirements");
  await page.reload();
  await page.locator(`select[title="TEST-测试项目"]`).waitFor();
  const workflow = page.getByRole("button", { name: "Workflow Mode", exact: true });
  assert.equal(await workflow.getAttribute("aria-current"), "page");
  assert.equal(await tabs.locator("[aria-current]").innerText(), "Requirements");
  const newRequirement = page.getByRole("button", { name: "New Requirement", exact: true });
  await newRequirement.click();
  const draft = page.getByTestId("requirement-body-textarea");
  await draft.fill("Keep this draft");
  await page.getByRole("button", { name: "Close Requirement dialog" }).click();
  await draft.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator("#settings-basic").waitFor();
  await page.goBack();
  await page.waitForURL("**/requirements");
  await newRequirement.click();
  assert.equal(await draft.inputValue(), "Keep this draft");
  await page.getByRole("button", { name: "Close Requirement dialog" }).click();
  await page.setViewportSize({ width: 320, height: 850 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  await page.getByRole("button", { name: "Task Mode", exact: true }).click();
  await page.getByTestId("new-task-button").waitFor();
  assert.equal(await tabs.count(), 0);
  await page.getByRole("button", { name: "New Project", exact: true }).click();
  await page.getByRole("dialog", { name: "New Project" }).waitFor();
  assert.equal(new URL(page.url()).pathname, "/tasks");
  assert.deepEqual(errors, []);
});

test("reconnecting Task Mode reconciles missed direct task events without a reload", async (t) => {
  const { server, context, open, baseURL, project, errors } = await setupWorkspace(t);
  let stream;
  server.on("request", (request) => {
    if (request.url === "/api/events") stream = request.socket;
  });
  const page = await open("/tasks", 1400);
  const thread = title => page.locator(".codex-thread-list").getByText(title, { exact: true });
  async function createTask(title) {
    const response = await context.request.post("/api/tasks", {
      data: { title, body: "Inspect", projectId: project.id, executorType: "model-api" }
    });
    assert.equal(response.status(), 201);
    return (await response.json()).task;
  }
  await createTask("Keep this task");
  const removed = await createTask("Remove while disconnected");
  await thread(removed.title).waitFor();
  await thread("Keep this task").waitFor();

  const connected = page.waitForResponse(response => response.url() === baseURL + "/api/events");
  stream.destroy();
  const deleted = await context.request.delete("/api/tasks/" + removed.id);
  assert.equal(deleted.status(), 200);
  await createTask("Added while disconnected");
  assert.equal((await connected).status(), 200);
  await thread(removed.title).waitFor({ state: "detached" });
  await thread("Added while disconnected").waitFor();
  await thread("Keep this task").waitFor();
  assert.deepEqual(errors, []);
});
