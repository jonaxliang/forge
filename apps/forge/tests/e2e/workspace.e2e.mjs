import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, mkdir, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { serve } from "@hono/node-server";
import { chromium } from "playwright";
import { createApp } from "../../dist/app.js";

async function setupWorkspace(t, clis = [], launchOptions, localCliExecutor, overrides = {}) {
  const app = createApp({
    ...overrides,
    localCliExecutor,
    localCliDetector: async () => clis.map(id => ({
      id, name: id, installed: true, binary: id, resolvedPath: "/mock/" + id,
      description: id, docsHint: id, supportsAutoApprove: id !== "pi", supportsModelFlag: id !== "dsh"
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
  for (const [index, id] of clis.entries()) {
    const modelResponse = await context.request.post("/api/execution-settings/models", {
      data: { kind: "local-cli", localCliPreset: id, name: id, setAsDefault: index === 0 }
    });
    assert.equal(modelResponse.status(), 201);
  }
  const errors = [];

  async function open(path, width) {
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await page.setViewportSize({ width, height: 850 });
    const events = page.waitForResponse(response => response.url() === baseURL + "/api/events");
    await page.goto(path);
    assert.equal((await events).status(), 200);
    await page.locator(`select[data-forge-hint="${project.name}"]`).waitFor();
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

test("blocked workflow Tasks link to prerequisites without starting a run", async t => {
  const { context, open, project, errors } = await setupWorkspace(t);
  const now = new Date().toISOString();
  const base = { projectId: project.id, createdAt: now, updatedAt: now, deletedAt: null };
  const requirements = [{
    ...base, id: "req_source", title: "Publish report", body: "Prepare report",
    status: "tasks_generated", workflowFileId: "plan", errorMessage: null
  }];
  const tasks = ["Draft report", "Publish document"].map((title, index) => ({
    ...base, id: "task_" + index, title, body: title + " details", mode: "workflow",
    requirementId: "req_source", dependsOn: index ? ["task_0"] : [],
    executorLabel: "Model API", executorType: "model-api", status: index ? "init" : "failed"
  }));
  await context.route("**/api/requirements", route => route.fulfill({ json: { requirements } }));
  await context.route("**/api/tasks", route => route.fulfill({ json: { tasks } }));
  const starts = [];
  context.on("request", request => {
    if (request.method() === "POST" && request.url().includes("/workflow-runs")) starts.push(request.url());
  });
  for (const width of [1400, 320]) {
    const page = await open("/main", width);
    const row = page.locator(".workflow-task-row").filter({ hasText: "Publish document" });
    await row.click();
    const dialog = page.getByRole("dialog", { name: "Publish document" });
    const link = dialog.getByRole("button", { name: /Draft report/ });
    await dialog.locator(":focus").waitFor();
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.keyboard.press("Tab");
    assert.ok(await link.evaluate(el => el === document.activeElement));
    await page.keyboard.press("Enter");
    const prerequisite = page.getByRole("dialog", { name: "Draft report" });
    await prerequisite.getByText("Draft report details").waitFor();
    await prerequisite.locator(":focus").waitFor();
    assert.ok(await prerequisite.evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.keyboard.press("Escape");
    await prerequisite.waitFor({ state: "hidden" });
    assert.ok(await row.evaluate(el => el === document.activeElement));
    await page.close();
  }
  assert.deepEqual(starts, []);
  assert.deepEqual(errors, []);
});

test("inbox opens the matching clarification without leaving the workflow overview", async t => {
  const { context, project, open, errors } = await setupWorkspace(t);
  const now = new Date().toISOString();
  const requirements = ["Prepare report", "Export invoice"].map((title, index) => ({
    id: "req_" + index, title, projectId: project.id, createdAt: now, updatedAt: now,
    status: "decomposition_failed", body: title, deletedAt: null, workflowFileId: "plan",
    errorMessage: index ? "- Which currency?" : "- Which format?"
  }));
  const items = [{
    id: "question", kind: "requirement_clarification", requirementId: requirements[1].id,
    requirementTitle: requirements[1].title, summary: requirements[1].title, projectId: project.id, updatedAt: now
  }];
  await context.route("**/api/requirements", route => route.fulfill({ json: { requirements } }));
  await context.route("**/api/attention-inbox**", route => route.fulfill({ json: { items } }));
  for (const width of [1400, 320]) {
    const page = await open("/main", width);
    const trigger = page.getByTestId("attention-inbox").getByRole("button", { name: /Export invoice/ });
    await trigger.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Which currency?").waitFor();
    await dialog.locator('img[src="/brand/forge-listen.svg"]').waitFor();
    await dialog.getByRole("textbox").fill("USD");
    await dialog.locator('img[src="/brand/forge-ready.svg"]').waitFor();
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.equal(new URL(page.url()).pathname, "/main");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await trigger.evaluate(el => el === document.activeElement));
    await page.close();
  }
  assert.deepEqual(errors, []);
});

test("shared attention opens the matching direct Task at both widths", async t => {
  const { context, project, open, errors } = await setupWorkspace(t);
  const response = await context.request.post("/api/tasks", {
    data: { projectId: project.id, title: "Review report", body: "Review", executorType: "model-api" }
  });
  const { task } = await response.json();
  task.status = "pending_acceptance";
  await context.route("**/api/tasks", route => route.fulfill({ json: { tasks: [task] } }));
  for (const width of [1400, 320]) {
    const page = await open("/tasks", width);
    await page.getByRole("button", { name: "Needs attention · 1" }).click();
    await page.getByRole("button", { name: "Open Task", exact: true }).click();
    await page.getByRole("heading", { name: task.title, exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await page.close();
  }
  assert.deepEqual(errors, []);
});

test("project automation separates scheduled intake from outbound actions", async t => {
  const { context, open, project, errors } = await setupWorkspace(t);
  const imported = await context.request.post("/api/workflow-files/import", {
    data: { source: `name: "Weekly review"
scope: task
version: "1.1"
nodes:
  - id: review
    type: code
    exit:
      maxRetries: 1
      review: model
      criteria:
        - Output is non-empty
` }
  });
  assert.equal(imported.status(), 201);
  const page = await open("/settings", 1400);
  const button = name => page.getByRole("button", { name, exact: true });
  await button("Project automation").click();
  await button("Add source").click();
  const source = page.getByRole("dialog", { name: "Add source" });
  await source.locator('option[value="github"]').waitFor({ state: "attached" });
  await source.getByLabel("Rule name").fill("Weekly summary");
  await source.getByRole("combobox", { name: "Source" }).selectOption("cron");
  await source.getByRole("textbox", { name: /Requirement instructions/ }).fill("Summarize changes");
  assert.equal(await source.getByRole("checkbox").isChecked(), false);
  await button("Save source").click();
  await button("Run now").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText(/real Requirement/).waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  const { triggers } = await (await context.request.get(`/api/projects/${project.id}/triggers`)).json();
  assert.equal(triggers[0].requirementBodyTemplate, "Summarize changes");
  assert.equal(triggers[0].lastTriggeredAt, null);
  await page.setViewportSize({ width: 320, height: 850 });
  await button("Add rule").click();
  const rule = page.getByRole("dialog", { name: "Add rule" });
  await rule.locator('option[value="feishu-webhook"]').waitFor({ state: "attached" });
  await rule.getByRole("combobox", { name: "Action" }).selectOption("github-pr");
  await rule.getByText(/Save a Git workspace/).waitFor();
  await rule.getByLabel("Rule name").fill("Review alerts");
  assert.ok(await button("Save rule").isDisabled());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await rule.getByRole("combobox", { name: "Action" }).selectOption("webhook");
  await rule.getByLabel("Webhook URL").fill("https://example.invalid/events");
  await rule.getByRole("checkbox", { name: "Node awaiting review" }).check();
  await button("Save rule").click();
  await rule.waitFor({ state: "hidden" });
  await page.getByRole("article").filter({ hasText: "Weekly summary" })
    .getByRole("button", { name: "Delete", exact: true }).click();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await button("Run now").waitFor({ state: "detached" });
  await button("Send test").click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  const { publishers } = await (await context.request.get(`/api/projects/${project.id}/publishers`)).json();
  assert.equal(publishers[0].lastPublishedAt, null);
  assert.ok(publishers[0].events.includes("node.reviewing"));
  assert.deepEqual(errors, []);
});

test("a scheduled proposal stays out of task history until accepted", async t => {
  const { open, context, project, errors } = await setupWorkspace(t, ["codex"], undefined, async () => ({
    stdout: JSON.stringify({ summary: "One new issue", findings: [{ key: "i1", title: "Fix issue", action: "Check report" }] })
  }));
  const updated = await context.request.patch("/api/projects/" + project.id, {
    data: { workspacePath: "/tmp", defaultExecutorType: "local-cli", defaultLocalCliPreset: "codex" }
  });
  assert.ok(updated.ok());
  const page = await open("/tasks", 320);
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Automations" }).click();
  await dialog.getByText("New automation").click();
  await dialog.getByLabel("Name", { exact: true }).fill("Watch");
  await dialog.getByLabel("Recurring goal").fill("Review issues");
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.getByText("Run now", { exact: true }).click();
  await dialog.getByText("One new issue").waitFor();
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
  assert.equal(await page.locator(".codex-sidebar").getByText("Fix issue").count(), 0);
  await dialog.getByRole("button", { name: "Create task", exact: true }).click();
  await dialog.getByText("Task created").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".codex-sidebar").getByText("Fix issue").first().waitFor();
  assert.deepEqual(errors, []);
});

test("automation creation, pause, history and dismissal work at both widths", async t => {
  const { open, errors } = await setupWorkspace(t);
  const page = await open("/tasks", 1400);
  const trigger = page.getByRole("button", { name: "Automations" });
  const dialog = page.getByRole("dialog");
  for (const width of [1400, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await assertStableHover(trigger);
    await trigger.click();
    await dialog.getByText("New automation").click();
    await dialog.getByLabel("Name", { exact: true }).fill("Daily report " + width);
    await dialog.getByLabel("Recurring goal").fill("Suggest a new idea");
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.getByText("Pause", { exact: true }).click();
    await dialog.getByText("Resume", { exact: true }).waitFor();
    await dialog.getByText("Run history · 0").waitFor();
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.ok(await trigger.evaluate(el => el === document.activeElement));
  }
  assert.deepEqual(errors, []);
});

test("task hints explain filters, collaboration and checks on hover and keyboard focus", async t => {
  const { open, errors } = await setupWorkspace(t, ["codex"]);
  const page = await open("/tasks", 1400);
  const tooltip = page.getByRole("tooltip");
  async function checkHint(text) {
    const bubble = tooltip.filter({ hasText: text });
    await bubble.waitFor();
    assert.ok(await bubble.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight;
    }));
  }
  const completed = page.getByRole("group", { name: "Filter tasks" }).getByText("Completed");
  await completed.hover();
  await checkHint("Only completed tasks");
  await completed.click();
  await page.locator('.codex-thread-empty img[src="/brand/forge-search.svg"]').waitFor();
  for (const width of [1400, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await page.getByTestId("agent-picker").click();
    const modes = page.getByRole("group", { name: "Agent collaboration" });
    await modes.getByText("Solo").hover();
    await checkHint("One model handles");
    await modes.getByRole("button", { name: "Solo" }).focus();
    await page.keyboard.press("Tab");
    await checkHint("Each agent builds");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "More settings" }).click();
    await page.getByLabel("Verify command").hover();
    await checkHint("A failed command");
    await page.keyboard.press("Escape");
    await tooltip.waitFor({ state: "hidden" });
  }
  assert.deepEqual(errors, []);
});

test("Forge cat greets by pointer and keyboard without changing the task draft", async t => {
  const { open, errors } = await setupWorkspace(t);
  for (const width of [1400, 320]) {
    const page = await open("/tasks", width);
    const stage = page.getByTestId("forge-cat-companion");
    const cat = stage.getByRole("button", { name: "Say hi to the Forge cat" });
    const prompt = page.getByLabel("Task prompt");
    const portrait = cat.locator(".forge-cat-portrait");
    const frames = new Set();
    const checkExpression = async mood => {
      await page.locator(`.forge-cat-stage[data-mood="${mood}"] .forge-cat-portrait`).waitFor();
      frames.add(await portrait.evaluate(el => getComputedStyle(el).backgroundPosition));
    };
    await checkExpression("ready");
    assert.ok(await portrait.evaluate(async el => {
      const sheet = new Image();
      sheet.src = "/brand/forge-companion.webp";
      await sheet.decode();
      return getComputedStyle(el).backgroundImage.includes(sheet.src);
    }));
    await assertStableHover(cat);
    const inspect = await page.getByRole("button", { name: "Inspect project" }).boundingBox();
    const button = await cat.boundingBox();
    assert.ok(inspect.x + inspect.width < button.x);
    const card = await page.locator(".codex-composer-card").boundingBox();
    assert.ok(Math.abs(button.y + button.height - card.y) < 1);
    await prompt.focus();
    await checkExpression("listen");
    await prompt.fill("Keep this draft");
    await checkExpression("idea");
    const before = await prompt.boundingBox();
    await cat.click();
    await checkExpression("purr");
    await cat.press("Enter");
    await checkExpression("wink");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await cat.press("Space");
    await checkExpression("love");
    assert.equal(frames.size, 6);
    const reply = stage.getByRole("status");
    assert.equal(await reply.innerText(), "For you!");
    const heading = await page.locator(".codex-composer-intro h2").boundingBox();
    assert.ok(heading.x + heading.width <= (await reply.boundingBox()).x);
    assert.equal(await portrait.evaluate(el => getComputedStyle(el).animationName), "none");
    assert.deepEqual(await prompt.boundingBox(), before);
    assert.equal(await prompt.inputValue(), "Keep this draft");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await checkExpression("idea");
    assert.ok(await cat.evaluate(el => el === document.activeElement));
    await prompt.fill("");
    await page.close();
  }
  assert.deepEqual(errors, []);
});

test("task settings keep the composer stable and isolate edits until applied", async t => {
  const { open, errors, context, project } = await setupWorkspace(t);
  const page = await open("/tasks", 1400);
  const trigger = page.getByRole("button", { name: "More settings" });
  const dialog = page.getByRole("dialog", { name: "Task settings" });
  const title = dialog.getByLabel("Task title");
  for (const width of [1400, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await assertStableHover(trigger);
    const before = await trigger.boundingBox();
    await trigger.click();
    await title.fill("Discard me");
    assert.deepEqual(await trigger.boundingBox(), before);
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.ok(await trigger.evaluate(el => el === document.activeElement));
    await trigger.click();
    assert.equal(await title.inputValue(), width === 1400 ? "" : "Keep me");
    await title.fill("Keep me");
    await dialog.getByText("Local preview and checks").click();
    const url = dialog.getByLabel("Local preview URL");
    await url.fill("https://example.com");
    await dialog.getByRole("button", { name: "Apply" }).click();
    await dialog.getByText(/Enter an HTTP/).waitFor();
    await url.fill("");
    await dialog.getByRole("button", { name: "Apply" }).click();
    await dialog.waitFor({ state: "detached" });
  }
  await trigger.click();
  await dialog.getByLabel("Verify command").fill("pnpm test");
  await dialog.getByLabel("Save project defaults").check();
  await dialog.getByRole("button", { name: "Apply" }).click();
  await dialog.waitFor({ state: "detached" });
  const { projects } = await (await context.request.get("/api/projects")).json();
  const defaults = projects.find(item => item.id === project.id).taskDefaults;
  assert.equal(defaults.commands, "pnpm test");
  assert.equal("customTitle" in defaults, false);
  assert.deepEqual(errors, []);
});

test("Forge language picker supports keyboard selection and dismissal at both widths", async t => {
  const { open } = await setupWorkspace(t);
  const page = await open("/settings", 1400);
  const language = page.getByTestId("language-select");
  for (const width of [1400, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await assertStableHover(language);
    const previous = await language.inputValue();
    await language.click();
    assert.equal(await language.evaluate(el =>
      getComputedStyle(el, "::picker(select)").appearance
    ), "base-select");
    await page.keyboard.press("Escape");
    assert.equal(await language.inputValue(), previous);
    assert.ok(await language.evaluate(el => el.matches(":focus:not(:open)")));
    await language.click();
    await page.mouse.click(1, 1);
    assert.ok(await language.evaluate(el => !el.matches(":open")));
    assert.equal(await language.inputValue(), previous);
    await language.click();
    await page.keyboard.press(previous === "en" ? "End" : "Home");
    await page.keyboard.press("Enter");
    assert.equal(await language.inputValue(), previous === "en" ? "zh" : "en");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
});

test("Forge select fallback supports keyboard and pointer input without base-select", async t => {
  const { context, open, errors } = await setupWorkspace(t);
  await context.addInitScript(() => {
    const supports = CSS.supports.bind(CSS);
    CSS.supports = (...args) => args.includes("base-select") ? false : supports(...args);
  });
  const page = await open("/settings", 320);
  const language = page.getByTestId("language-select");
  const menu = page.locator(".forge-select-menu");
  await language.click();
  await menu.waitFor();
  assert.equal(await language.evaluate(el => el.matches(":open")), false);
  const box = await menu.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 320);
  await page.keyboard.press("End");
  await page.keyboard.press("Escape");
  assert.equal(await language.inputValue(), "en");
  assert.equal(await menu.count(), 0);
  await language.press("Space");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  assert.equal(await language.inputValue(), "zh");
  await language.click();
  await menu.getByText("English").click();
  assert.equal(await language.inputValue(), "en");
  await language.click();
  await page.mouse.click(1, 1);
  assert.equal(await menu.count(), 0);
  assert.deepEqual(errors, []);
});

test("Forge search, tooltips and validation keep focus at the relevant control", async t => {
  const { open, errors } = await setupWorkspace(t);
  const page = await open("/tasks", 1400);
  const search = page.getByRole("searchbox", { name: "Search tasks" });
  await search.fill("sample");
  await page.locator('.codex-thread-empty img[src="/brand/forge-search.svg"]').waitFor();
  await page.getByRole("button", { name: "Clear search" }).click();
  assert.equal(await page.locator(".codex-thread-empty img").count(), 0);
  assert.equal(await search.inputValue(), "");
  assert.ok(await search.evaluate(el => el.matches(":focus")));
  const manage = page.getByRole("button", { name: "Manage Projects", exact: true });
  await manage.hover();
  await page.getByRole("tooltip", { name: "Manage Projects", exact: true }).waitFor();
  await manage.click();
  await page.getByTestId("project-manager-open-create").click();
  const name = page.getByTestId("project-name-input");
  await name.fill("");
  await name.press("Enter");
  const alert = page.locator('.forge-feedback[role="alert"]');
  await alert.waitFor();
  assert.equal(await alert.textContent(), "Fill in this field.");
  assert.ok(await name.evaluate(el => el.matches(":focus:invalid")));
  await name.fill("TEST-测试项目");
  assert.equal(await alert.isVisible(), false);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  assert.deepEqual(errors, []);
});

test("navigation, task and dialog controls stay in place on hover", async t => {
  const { open } = await setupWorkspace(t);
  const page = await open("/tasks", 1400);
  await assertStableHover(page.locator(".brand-lockup"));
  await assertStableHover(page.getByTestId("new-task-button"));
  await page.getByRole("button", { name: "Manage Projects", exact: true }).click();
  await assertStableHover(page.getByRole("dialog").locator(".modal-close"));
  await page.keyboard.press("Escape");
  await page.goto("/requirements");
  await assertStableHover(page.getByRole("button", { name: "New Requirement", exact: true }));
});

test("primary actions highlight once on keyboard focus or hover and respect reduced motion", async t => {
  const { open } = await setupWorkspace(t);
  const page = await open("/requirements", 1400);
  const action = page.getByRole("button", { name: "New Requirement", exact: true });
  const sheen = () => action.evaluate(el => {
    const style = getComputedStyle(el, "::after");
    return style.content !== "none" && style.animationName !== "none" && style.animationIterationCount === "1";
  });
  assert.equal(await sheen(), false);
  await action.focus();
  assert.equal(await sheen(), true);
  await page.keyboard.press("Tab");
  assert.equal(await sheen(), false);
  await action.hover();
  assert.equal(await sheen(), true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await sheen(), false);
});

test("saved smart workflows offer preview or execution with human acceptance", async t => {
  const { context, open, project, errors } = await setupWorkspace(t);
  const response = await context.request.post("/api/requirements", {
    data: { title: "Draft report", body: "Compare", projectId: project.id, workflowMode: "dynamic" }
  });
  assert.equal(response.status(), 201);
  const page = await open("/requirements", 320);
  const requests = [];
  await page.route("**/requirements/*/auto-loop/start", route => {
    requests.push(route.request().method());
    return route.fulfill({ status: 409, json: { error: "Test" } });
  });
  await page.getByRole("button", { name: "Start requirement", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: /Start mode/ }).selectOption("execute");
  await dialog.getByText(/You review and accept/).waitFor();
  assert.equal(await dialog.locator(".executor-select").count(), 0);
  assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), true);
  assert.deepEqual(requests, []);
  const responsePromise = page.waitForResponse("**/requirements/*/auto-loop/start");
  await dialog.getByRole("button", { name: "Start execution" }).click();
  await responsePromise;
  assert.deepEqual(requests, ["POST"]);
  assert.deepEqual(errors, []);
});

test("decomposition shows executor icons in the picker and current selection", async t => {
  const { context, open, project, errors } = await setupWorkspace(t, ["claude", "codex", "opencode", "agy", "cursor"]);
  await context.request.post("/api/requirements", {
    data: { title: "Select executor", body: "Compare", projectId: project.id, workflowFileId: "wf_test" }
  });
  const page = await open("/main", 1400);
  const start = page.locator(".workflow-focus").getByRole("button", { name: "Start requirement" });
  await start.click();
  const dialog = page.getByRole("dialog");
  const mode = dialog.getByRole("combobox", { name: /Start mode/ });
  assert.equal(await mode.inputValue(), "select");
  await mode.selectOption("execute");
  await dialog.getByText(/automatically accept/).waitFor();
  await dialog.getByRole("button", { name: "Start Auto-Loop" }).waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await start.evaluate(el => el === document.activeElement));
  await start.click();
  const picker = page.locator(".decomposition-start-form .executor-select");
  for (const [width, brand] of [[1400, "codex"], [320, "claude"]]) {
    await page.setViewportSize({ width, height: 850 });
    await picker.locator("select").click();
    const menu = picker.getByRole("listbox");
    await menu.locator("img").first().waitFor();
    assert.equal(await menu.locator("img").count(), 5);
    assert.equal(await menu.locator("svg").count(), 0);
    await menu.locator(`img[src="/brand/models/${brand}.svg"]`).click();
    await picker.locator(`:scope > img[src="/brand/models/${brand}.svg"]`).waitFor();
    assert.match(await picker.locator("select").inputValue(), /^model-config:/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  }
  await page.route("**/requirements/*/decomposition-result", route => route.fulfill({ status: 409, json: { error: "Test" } }));
  const request = page.waitForRequest("**/requirements/*/decomposition-result");
  await dialog.getByRole("button", { name: "Generate plan" }).click();
  assert.equal((await request).method(), "POST");
  const payload = (await request).postDataJSON();
  assert.equal(payload.executorType, "local-cli");
  assert.equal(payload.localCliPreset, "claude");
  assert.match(payload.modelConfigId, /^mc_/);
  assert.deepEqual(errors, []);
});

test("workflow requirements can be deleted and restored from settings", async t => {
  const { context, open, project, errors } = await setupWorkspace(t);
  const response = await context.request.post("/api/requirements", {
    data: { title: "Review release", body: "Check notes", projectId: project.id, workflowFileId: "wf_test" }
  });
  assert.equal(response.status(), 201);
  const page = await open("/main", 1400);
  for (const width of [1400, 320]) {
    await page.setViewportSize({ width, height: 850 });
    const focus = page.locator(".workflow-focus");
    const remove = focus.getByRole("button", { name: "Delete Requirement" });
    await assertStableHover(remove);
    const edit = focus.getByRole("button", { name: "Edit Review release" });
    const geometry = button => button.evaluate(el => {
      const style = getComputedStyle(el);
      return [el.offsetHeight, style.borderRadius, style.borderStyle, style.borderWidth, style.borderColor];
    });
    await edit.focus();
    assert.ok(await edit.evaluate(el => el.classList.contains("forge-btn--secondary")));
    assert.ok(await remove.evaluate(el => el.classList.contains("forge-btn--danger")));
    await page.mouse.move(0, 0);
    await remove.evaluate(async el => {
      await Promise.all(el.getAnimations().map(animation => animation.finished));
    });
    assert.deepEqual(await geometry(edit), await geometry(remove));
    assert.equal(await focus.locator(".workflow-actions .forge-btn--ember").count(), 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await remove.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Review release").waitFor();
    assert.equal(await dialog.locator(".forge-btn--danger-confirm").count(), 1);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.ok(await remove.evaluate(el => el === document.activeElement));
    await remove.click();
    await dialog.getByRole("button", { name: "Delete Requirement" }).click();
    await focus.waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "View deleted Requirements" }).click();
    await page.getByRole("button", { name: "Restore · Review release" }).click();
    await page.getByText("Requirement restored", { exact: true }).waitFor();
    await page.goBack();
    await focus.getByText("Review release").waitFor();
  }
  assert.deepEqual(errors, []);
});

test("compact task rows support deletion and restoration from project settings", async t => {
  const { context, open, project, errors } = await setupWorkspace(t, ["codex"]);
  const response = await context.request.post("/api/tasks", {
    data: { title: "Inspect", body: "Test", projectId: project.id, executorType: "local-cli", localCliPreset: "codex" }
  });
  assert.equal(response.status(), 201);
  const page = await open("/tasks", 1400);
  const row = page.locator(".thread-row");
  await row.locator('img[src="/brand/models/codex.svg"]').waitFor();
  for (const width of [1400, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await assertStableHover(row);
    assert.ok((await row.boundingBox()).height <= 44);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.match(await page.locator(".thread-summary").innerText(), /Queued 1/);
  }
  await row.getByRole("button", { name: "Delete task · Inspect" }).click();
  await row.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "View deleted tasks" }).click();
  await page.getByRole("button", { name: "Restore · Inspect" }).click();
  await page.getByText("Task restored", { exact: true }).waitFor();
  await page.goBack();
  await row.getByText("Inspect").waitFor();
  assert.deepEqual(errors, []);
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

test("composer matches model logos by provider and CLI preset at both widths", async t => {
  const { open, context } = await setupWorkspace(t, ["codex", "claude", "opencode", "agy", "cursor", "gemini", "pi"]);
  await context.route("**/api/execution-settings", async route => {
    const response = await route.fetch();
    const body = await response.json();
    body.executionSettings.modelConfigs = [
      { id: "api", name: "My model", kind: "model-api", modelProvider: "deepseek", configured: true },
      ...["codex", "claude", "opencode", "agy", "cursor", "gemini"].map(id => ({
        id: "cli-" + id, name: id, kind: "local-cli", localCliPreset: id, configured: true
      }))
    ];
    await route.fulfill({ response, json: body });
  });
  const page = await open("/tasks", 1400);
  await page.locator(".composer-pickers button").first().click();
  const pills = page.getByRole("group", { name: "Select Models" });
  await pills.getByRole("button", { name: /My model$/ }).waitFor();
  assert.equal(await pills.getByRole("button", { name: /^pi$/ }).count(), 0);
  assert.equal(await pills.getByRole("button", { name: /Model API/ }).count(), 0);
  const logos = pills.locator("img");
  assert.deepEqual(await logos.evaluateAll(images => images.map(image => image.getAttribute("src"))),
    ["deepseek", "codex", "claude", "opencode", "antigravity", "cursor", "gemini"]
      .map(name => `/brand/models/${name}.svg`));
  await logos.evaluateAll(images => Promise.all(images.map(image => image.decode())));
  for (const width of [1400, 320]) {
    await page.setViewportSize({ width, height: 850 });
    assert.ok(await pills.evaluate(el => el.scrollWidth <= el.clientWidth));
  }
});

test("an explicit CLI path stays selectable when automatic discovery misses the binary", async t => {
  const { open, context } = await setupWorkspace(t);
  await context.route("**/api/execution-settings", async route => {
    const response = await route.fetch();
    const body = await response.json();
    body.executionSettings.modelConfigs = [
      { id: "manual", kind: "local-cli", name: "Manual TRAE", localCliPreset: "trae", localCliCommandOverride: "/mock/traecli" },
      { id: "missing", kind: "local-cli", name: "Missing CLI", localCliPreset: "pi", localCliCommandOverride: " " }
    ];
    await route.fulfill({ response, json: body });
  });
  const page = await open("/tasks", 1400);
  await page.getByTestId("agent-picker").click();
  const pills = page.getByRole("group", { name: "Select Models" });
  assert.ok(await pills.getByRole("button", { name: /Manual TRAE/ }).isEnabled());
  assert.ok(await pills.getByRole("button", { name: /Missing CLI/ }).isDisabled());
});

test("task composer respects the project executor and reveals new threads outside the current search", async t => {
  const { context, open, errors } = await setupWorkspace(t, ["codex"]);
  const apiRes = await context.request.post("/api/execution-settings/models", {
    data: {
      kind: "model-api",
      modelApiKey: "test-key",
      modelName: "Project API",
      modelProvider: "openai-compatible",
      name: "Project API",
      setAsDefault: false
    }
  });
  assert.equal(apiRes.status(), 201);
  const page = await open("/tasks", 320);
  const picker = page.getByTestId("agent-picker");
  await picker.getByText(/Project API/).waitFor();
  const search = page.getByLabel("Search tasks");
  await search.fill("Something else");
  await page.getByLabel("Task prompt").fill("Library hours");
  const queued = page.waitForResponse(response => response.url().endsWith("/api/tasks") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Queue", exact: true }).click();
  assert.equal((await queued).status(), 201);
  const row = page.locator(".thread-row").filter({ hasText: "Library hours" });
  await row.waitFor();
  assert.equal(await search.inputValue(), "");
  await page.getByText(/Select Run to start/).waitFor();
  const requests = [];
  page.on("request", request => {
    if (request.url().endsWith("/git/status")) requests.push(request.method());
  });
  await page.getByTestId("new-task-button").click();
  await picker.getByText(/Project API/).waitFor();
  await row.locator(".codex-thread-item").click();
  await page.getByTestId("task-chat-composer").waitFor();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.ok(await page.getByLabel("Send message").evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
  assert.deepEqual(requests, []);
  await page.getByTestId("new-task-button").click();
  await page.getByLabel("Task prompt").fill("Review opening hours");
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route("**/api/tasks/*/run", async route => {
    await pending;
    await route.fulfill({ status: 409, json: { error: "Direct task run failed" } });
  });
  const start = page.waitForRequest("**/api/tasks/*/run");
  const run = page.getByRole("button", { name: "Run", exact: true });
  await run.click();
  await start;
  try {
    assert.ok(await page.locator(".codex-thread-header").getByRole("button", { name: "Run" }).isDisabled());
    assert.ok(await page.locator(".codex-batch-run-btn").isDisabled());
  } finally { release(); }
  await page.getByText(/Task created, but execution failed/).waitFor();
  assert.ok(await run.isEnabled());
  assert.deepEqual(errors, []);
});

test("project inspection carries selected findings and decisions through implementation and recheck", async t => {
  const calls = [];
  const replies = ["- [P0] Missing guard\n- [P1] Focus lost", "- [DONE F1] Added guard", "- [RESOLVED F1] Guard present"];
  const { open, context, project, errors } = await setupWorkspace(t, ["codex"], undefined, async input => {
    calls.push(input);
    return { stdout: replies.shift() };
  });
  const workspacePath = await mkdtemp(join(tmpdir(), "forge-test-workspace-"));
  t.after(() => rm(workspacePath, { recursive: true, force: true }));
  assert.ok((await context.request.patch("/api/projects/" + project.id, {
    data: { workspacePath, defaultExecutorType: "local-cli", defaultLocalCliPreset: "codex" }
  })).ok());
  const page = await open("/tasks", 1400);
  await page.getByTestId("agent-picker").click();
  const dialog = page.getByRole("dialog", { name: "Models and collaboration" });
  await dialog.getByRole("button", { name: "Solo", exact: true }).click();
  await dialog.getByRole("group", { name: "Select Models" }).getByRole("button", { name: /codex/i }).first().click();
  await dialog.getByRole("button", { name: "Apply" }).click();
  await page.getByRole("button", { name: "Inspect project" }).click();
  await page.getByLabel("Task prompt").press("Control+Enter");
  const list = page.locator(".task-worklist");
  await list.getByText("Pinned decisions").click();
  await list.getByLabel("Task decisions").fill("Keep the public API");
  await list.getByRole("button", { name: "Save decisions" }).click();
  await list.getByText(/1 decisions/).waitFor();
  const chat = page.getByLabel("Send message");
  await chat.fill("Implement all");
  await chat.press("Enter");
  const confirm = page.getByRole("dialog", { name: "Choose implementation scope" });
  await confirm.getByText("Implement selected (2)").waitFor();
  await page.keyboard.press("Escape");
  await confirm.waitFor({ state: "detached" });
  assert.equal(calls.length, 1);
  assert.equal(await chat.inputValue(), "Implement all");
  await chat.fill("");
  await list.getByText("Select P0").click();
  await list.getByText("Implement selected (1)").click();
  await list.getByText(/Needs recheck/).waitFor();
  await page.setViewportSize({ width: 320, height: 850 });
  await list.getByRole("button", { name: "Recheck" }).click();
  await list.getByText(/Rechecked/).waitFor();
  await page.reload();
  await list.getByText(/Guard present/).waitFor();
  assert.ok(await list.evaluate(el => el.scrollWidth <= el.clientWidth));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  assert.match(calls[0].extraArgs, /read-only/);
  assert.match(calls[1].prompt, /Keep the public API/);
  assert.match(calls[1].prompt, /ONLY these finding IDs: F1\./);
  assert.match(calls[2].extraArgs, /read-only/);
  assert.deepEqual(errors, []);
});

test("pasted task images reach the executor and survive follow-up and reload", async t => {
  const calls = [];
  const { open, context, project, errors } = await setupWorkspace(t, ["trae"], undefined, async input => {
    calls.push(input);
    if (calls.length === 2) throw new Error("Image input requires Codex CLI, Claude Code or a vision-capable API model.");
    return { stdout: "Image received " + calls.length };
  });
  const workspacePath = await mkdtemp(join(tmpdir(), "forge-test-workspace-"));
  t.after(() => rm(workspacePath, { recursive: true, force: true }));
  assert.ok((await context.request.patch("/api/projects/" + project.id, {
    data: { workspacePath, defaultExecutorType: "local-cli", defaultLocalCliPreset: "trae" }
  })).ok());
  const page = await open("/tasks", 1400);
  const paste = target => target.evaluate(async el => {
    const canvas = document.createElement("canvas");
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([blob], "test.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
  });
  const prompt = page.getByLabel("Task prompt");
  await page.getByTestId("agent-picker").click();
  const dialog = page.getByRole("dialog", { name: "Models and collaboration" });
  await dialog.getByRole("button", { name: "Solo", exact: true }).click();
  await dialog.getByRole("group", { name: "Select Models" }).getByRole("button", { name: "trae", exact: true }).click();
  await dialog.getByRole("button", { name: "Apply" }).click();
  await prompt.fill("Describe this");
  await paste(prompt);
  await page.getByLabel("Remove image 1").click();
  await paste(prompt);
  assert.equal(await prompt.inputValue(), "Describe this");
  await prompt.press("Control+Enter");
  await page.getByText("Image received 1", { exact: true }).first().waitFor();
  assert.equal(calls[0].images[0].mediaType, "image/png");
  assert.match(calls[0].prompt, /Describe this\s+\[Image 1\]/);
  await page.setViewportSize({ width: 320, height: 850 });
  const chat = page.getByLabel("Send message");
  await paste(chat);
  await page.getByLabel("Remove image 1").waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  await chat.press("Enter");
  await page.getByText(/resend the saved image/).first().waitFor();
  assert.ok(await chat.evaluate(el => el === document.activeElement));
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await page.getByText("Image received 3", { exact: true }).first().waitFor();
  assert.equal(calls[2].presetId, "trae");
  assert.deepEqual(calls[2].images, calls[1].images);
  assert.equal(calls[1].images.length, 2);
  await page.reload();
  await page.locator(".task-sent-image").nth(1).waitFor();
  await page.locator(".task-sent-image").evaluateAll(images => Promise.all(images.map(img => img.decode())));
  assert.deepEqual(errors, []);
});

test("model defaults follow the selected CLI at both widths", async t => {
  const { open, context, errors } = await setupWorkspace(t, ["codex", "claude"]);
  const model = "example-" + "long".repeat(20);
  await context.route("**/api/execution-settings", async route => {
    const response = await route.fetch();
    const body = await response.json();
    Object.assign(body.executionSettings, { defaultLocalCliPreset: "codex", localCliModel: model });
    const codexConfig = body.executionSettings.modelConfigs.find(item => item.localCliPreset === "codex");
    if (codexConfig) codexConfig.localCliModel = model;
    await route.fulfill({ response, json: body });
  });
  for (const width of [1400, 320]) {
    const page = await open("/tasks", width);
    const picker = page.getByTestId("agent-picker");
    await picker.click();
    const dialog = page.getByRole("dialog", { name: "Models and collaboration" });
    await dialog.getByRole("button", { name: "Solo", exact: true }).click();
    const choices = dialog.getByRole("group", { name: "Select Models" });
    await choices.getByRole("button", { name: "codex", exact: true }).click();
    const input = dialog.getByLabel("Model", { exact: true });
    assert.equal(await input.inputValue(), "");
    await dialog.getByText("Leave blank to use " + model).waitFor();
    assert.ok(await dialog.locator(".agent-model").evaluate(el => el.scrollWidth <= el.clientWidth));
    await choices.getByRole("button", { name: "claude", exact: true }).click();
    await dialog.getByText(/Leave blank to let Claude Code choose/).waitFor();
    assert.ok(!(await dialog.innerText()).includes(model));
    await input.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await picker.evaluate(el => el === document.activeElement));
    await page.close();
  }
  assert.deepEqual(errors, []);
});

test("smart collaboration reuses a CLI across tiers and restores the personal preset", async t => {
  const { open, errors } = await setupWorkspace(t, ["codex"]);
  const page = await open("/tasks", 1400);
  const picker = page.getByTestId("agent-picker");
  const prompt = page.getByLabel("Task prompt");
  const field = await prompt.evaluate(el => {
    const style = getComputedStyle(el);
    return [style.borderTopWidth, style.backgroundColor, getComputedStyle(el.closest(".codex-composer-card")).borderColor];
  });
  assert.equal(field[0], "0px");
  assert.equal(field[1], "rgba(0, 0, 0, 0)");
  await prompt.click();
  await page.waitForFunction(color => getComputedStyle(document.querySelector(".codex-composer-card")).borderColor !== color, field[2]);
  await picker.click();
  const dialog = page.getByRole("dialog", { name: "Models and collaboration" });
  await dialog.getByRole("button", { name: "Solo", exact: true }).click();
  await dialog.getByRole("group", { name: "Select Models" }).getByRole("button", { name: "codex", exact: true }).click();
  await dialog.getByRole("button", { name: "Smart", exact: true }).click();
  await dialog.getByText(/Using one model/).waitFor();
  assert.equal(await dialog.getByLabel("Upgrade limit").count(), 0);
  assert.equal(await dialog.getByLabel("Tier").count(), 0);
  assert.equal(await dialog.getByRole("button", { name: /Move up/ }).count(), 0);
  assert.ok(await dialog.getByLabel(/Token budget/).isHidden());
  const options = dialog.locator("summary").filter({ hasText: "Budget and presets" });
  await dialog.getByRole("button", { name: "Apply" }).click();
  await picker.locator('img[src="/brand/models/codex.svg"]').waitFor();
  assert.match(await picker.innerText(), /codex/i);
  assert.equal(await page.locator(".codex-composer-card .agent-summary").count(), 0);
  await picker.click();
  await dialog.getByLabel("Add role").selectOption({ label: "codex" });
  const agents = dialog.locator(".agent-member");
  await agents.first().getByLabel("Model", { exact: true }).fill("example-mini");
  await agents.first().getByLabel("Tier").selectOption("fast");
  await agents.last().getByLabel("Model", { exact: true }).fill("example-full");
  await agents.last().getByLabel("Effort").selectOption("high");
  await options.click();
  await dialog.getByLabel(/Token budget/).fill("5000");
  await dialog.getByRole("button", { name: "Save personal preset" }).click();
  await dialog.getByRole("button", { name: "Solo", exact: true }).click();
  await dialog.getByRole("button", { name: "Load preset" }).click();
  await dialog.getByRole("button", { name: "Apply" }).click();
  assert.match(await picker.innerText(), /Smart · 2/);
  assert.match(await picker.getAttribute("data-forge-hint"), /example-mini · example-full/);
  await picker.click();
  assert.equal(await agents.count(), 2);
  assert.equal(await agents.first().getByLabel("Model", { exact: true }).inputValue(), "example-mini");
  assert.equal(await agents.last().getByLabel("Effort").inputValue(), "high");
  await options.click();
  assert.equal(await dialog.getByLabel(/Token budget/).inputValue(), "5000");
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
  assert.deepEqual(errors, []);
});

test("parallel development requires non-overlapping paths on a narrow screen", async t => {
  const { open, errors } = await setupWorkspace(t, ["codex", "claude"]);
  const page = await open("/tasks", 320);
  await page.getByLabel("Task prompt").fill("Edit apps/web\nUpdate apps/server");
  await page.getByTestId("agent-picker").click();
  const dialog = page.getByRole("dialog", { name: "Models and collaboration" });
  await dialog.getByRole("button", { name: "Parallel", exact: true }).click();
  await dialog.getByLabel("Parallel method").selectOption("development");
  const paths = dialog.getByLabel(/Files or directories/);
  const apply = dialog.getByRole("button", { name: "Apply" });
  assert.equal(await paths.first().inputValue(), "apps/web");
  assert.equal(await paths.last().inputValue(), "apps/server");
  assert.ok(await apply.isEnabled());
  await paths.last().fill("");
  assert.ok(await apply.isDisabled());
  await paths.first().fill("web");
  await paths.last().fill("WEB/src");
  assert.ok(await apply.isDisabled());
  await paths.last().fill("web/src");
  assert.ok(await apply.isDisabled());
  await paths.last().fill("server");
  assert.ok(await apply.isEnabled());
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
  assert.ok(await dialog.locator(".codex-model-section").evaluate(el => el.scrollWidth <= el.clientWidth));
  assert.deepEqual(errors, []);
});

test("TRAE recommendations preview the same roles and efforts that are queued", async t => {
  const { open, context, project, errors } = await setupWorkspace(t, ["trae"]);
  const workspacePath = await mkdtemp(join(tmpdir(), "forge-handoff-"));
  t.after(() => rm(workspacePath, { recursive: true, force: true }));
  await context.request.patch("/api/projects/" + project.id, { data: { workspacePath } });
  for (const width of [1400, 320]) {
    const page = await open("/tasks", width);
    await page.getByLabel("Task prompt").fill("Add site-wide motion " + width);
    await page.getByTestId("agent-picker").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText(/Plan \(read only\).*high.*Implement.*medium/).waitFor();
    await dialog.getByRole("button", { name: "Thorough" }).click();
    await dialog.getByRole("button", { name: "Use recommendation" }).click();
    const preset = dialog.getByLabel("Handoff preset");
    assert.equal(await preset.inputValue(), "full");
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    await preset.selectOption("review");
    assert.equal(await dialog.locator(".agent-member").count(), 2);
    await preset.selectOption("full");
    await dialog.getByRole("button", { name: "Apply" }).click();
    const created = page.waitForResponse(r => r.url().endsWith("/api/tasks") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Queue", exact: true }).click();
    const { task } = await (await created).json();
    assert.deepEqual(task.collaborators.map(m => [m.duty, m.effort]), [["plan", "high"], ["execute", "medium"], ["review", "high"]]);
    await context.request.delete("/api/tasks/" + task.id);
    await page.close();
  }
  assert.deepEqual(errors, []);
});

test("agent focus follows the agent when reordering and incomplete teams cannot run", async t => {
  const { open, errors } = await setupWorkspace(t, ["claude", "codex"]);
  const page = await open("/tasks", 1400);
  const composer = page.locator(".codex-composer-card");
  await composer.getByLabel("Task prompt").fill("Investigate slow requests");
  const picker = composer.getByTestId("agent-picker");
  assert.equal(await picker.getAttribute("aria-expanded"), "false");
  await picker.click();
  await page.keyboard.press("Escape");
  assert.ok(await picker.evaluate(el => el.matches(":focus")));
  await picker.click();
  const dialog = page.getByRole("dialog", { name: "Models and collaboration" });
  const before = await picker.boundingBox();
  await dialog.getByRole("button", { name: "Parallel", exact: true }).click();
  await dialog.getByLabel("Focus for codex").fill("Check latency");
  await dialog.getByRole("button", { name: "Move up codex" }).click();
  assert.equal(await dialog.locator(".agent-member input").first().inputValue(), "Check latency");
  await dialog.getByRole("button", { name: "Handoff" }).click();
  assert.equal(await dialog.getByLabel("Focus for codex").inputValue(), "Check latency");
  assert.deepEqual(await picker.boundingBox(), before);
  await page.setViewportSize({ width: 320, height: 850 });
  await dialog.getByLabel("Focus for codex").scrollIntoViewIfNeeded();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  await dialog.locator(".codex-model-pill").filter({ hasText: "claude" }).click();
  const apply = dialog.getByRole("button", { name: "Apply" });
  assert.ok(await apply.isDisabled());
  await dialog.locator(".codex-model-pill").filter({ hasText: "claude" }).click();
  await apply.click();
  await picker.click();
  assert.equal(await dialog.getByLabel("Focus for codex").inputValue(), "Check latency");
  await page.keyboard.press("Escape");
  assert.deepEqual(errors, []);
});

test("isolated task completion applies only reviewed changes and keeps partial success visible", async t => {
  const { context, project, open, errors } = await setupWorkspace(t);
  const response = await context.request.post("/api/tasks", {
    data: { projectId: project.id, title: "Update files", body: "Edit", executorType: "model-api" }
  });
  const { task } = await response.json();
  task.status = "pending_acceptance";
  task.execution = { strategy: "quick", isolated: true, pending: [], verifiedTree: "tree",
    workspace: { root: "/tmp/project", path: "/tmp/isolated", base: "abcdef123" } };
  const calls = [];
  await context.route("**/api/tasks", route => route.fulfill({ json: { tasks: [task] } }));
  await context.route("**/api/tasks/*/workspace", route => {
    const { action, revision } = route.request().postDataJSON();
    calls.push([action, revision]);
    if (action === "apply") {
      if (calls.length === 2) return route.fulfill({ status: 409, json: { error: "Apply failed" } });
      task.execution.workspace.applied = true;
      task.updatedAt = new Date().toISOString();
    }
    return route.fulfill({ json: { task, revision: "reviewed", diff: "+change", truncated: calls.length === 1 && !checkedTruncation } });
  });
  await context.route("**/api/tasks/*/acceptance", route => {
    calls.push(["complete"]);
    if (calls.length === 5) return route.fulfill({ status: 409, json: { error: "Completion failed" } });
    return route.fulfill({ json: { task: { ...task, status: "completed", updatedAt: new Date().toISOString() } } });
  });
  const page = await open("/tasks", 1400);
  const button = name => page.getByRole("button", { name, exact: true });
  await button("Mark complete only").waitFor();
  await page.getByText("Not applied to project", { exact: true }).waitFor();
  let checkedTruncation = false;
  const primary = page.locator(".codex-thread-header .codex-header-primary-btn");
  assert.equal(await primary.innerText(), "Apply to project and complete");
  await assertStableHover(primary);
  for (const [control, hint] of [[primary, "Review changes"], [button("Mark complete only"), "Project files stay unchanged"]]) {
    await control.hover();
    await page.getByRole("tooltip").filter({ hasText: hint }).waitFor();
  }
  await primary.click();
  const preview = page.getByRole("dialog", { name: "Apply to project and complete" });
  await preview.waitFor();
  assert.ok(await preview.getByRole("button", { name: "Apply and complete" }).isDisabled());
  await page.keyboard.press("Escape");
  await preview.waitFor({ state: "hidden" });
  assert.deepEqual(calls, [["diff", undefined]]);
  checkedTruncation = true;
  calls.length = 0;
  for (const width of [1400, 320]) {
    await page.setViewportSize({ width, height: 850 });
    for (const control of [primary, button("Mark complete only")]) {
      const box = await control.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width);
    }
    await primary.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("+change").waitFor();
    await dialog.getByRole("button", { name: "Apply and complete" }).click();
    if (width === 1400) {
      await page.getByText("Apply failed").waitFor();
      assert.deepEqual(calls, [["diff", undefined], ["apply", "reviewed"]]);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  }
  await page.getByText("Applied to project", { exact: true }).waitFor();
  await page.getByText("Completion failed").waitFor();
  await button("Mark complete").click();
  await page.locator(".codex-thread-header").getByText("Completed").waitFor();
  assert.deepEqual(calls.slice(2), [["diff", undefined], ["apply", "reviewed"], ["complete"], ["complete"]]);
  assert.deepEqual(errors, []);
});

test("isolated task completion can leave files untouched and apply later without accepting twice", async t => {
  const { context, project, open, errors } = await setupWorkspace(t);
  const response = await context.request.post("/api/tasks", {
    data: { projectId: project.id, title: "Apply later", body: "Edit", executorType: "model-api" }
  });
  const { task } = await response.json();
  task.status = "pending_acceptance";
  task.execution = { strategy: "quick", isolated: true, pending: [], verifiedTree: "tree",
    workspace: { root: "/tmp/project", path: "/tmp/isolated", base: "abcdef123" } };
  const calls = [];
  await context.route("**/api/tasks", route => route.fulfill({ json: { tasks: [task] } }));
  await context.route("**/api/tasks/*/acceptance", route => {
    calls.push("complete");
    task.status = "completed";
    task.updatedAt = new Date().toISOString();
    return route.fulfill({ json: { task } });
  });
  await context.route("**/api/tasks/*/workspace", route => {
    const { action } = route.request().postDataJSON();
    calls.push(action);
    if (action === "apply") {
      task.execution.workspace.applied = true;
      task.updatedAt = new Date().toISOString();
    }
    return route.fulfill({ json: { task, revision: "checked", diff: "+change" } });
  });
  await context.addInitScript(() => localStorage.setItem("forge.locale", "zh"));
  const page = await open("/tasks", 320);
  const header = page.locator(".codex-thread-header");
  const only = header.getByRole("button", { name: "仅标记为已完成" });
  await only.hover();
  await page.getByRole("tooltip").filter({ hasText: "项目文件不变" }).waitFor();
  await only.click();
  await header.getByRole("button", { name: "应用到项目", exact: true }).click();
  await page.getByRole("dialog").getByText("+change").waitFor();
  assert.deepEqual(calls, ["complete", "diff"]);
  await page.getByRole("dialog").getByRole("button", { name: "应用到项目" }).click();
  await header.getByRole("button", { name: "应用到项目" }).waitFor({ state: "hidden" });
  assert.deepEqual(calls, ["complete", "diff", "apply"]);
  assert.deepEqual(errors, []);
});

test("acceptance shows the latest document diff and requires renewed confirmation", async t => {
  const { context, project, open, errors } = await setupWorkspace(t);
  const response = await context.request.post("/api/tasks", {
    data: { projectId: project.id, title: "Update docs", body: "Review", executorType: "model-api" }
  });
  const { task } = await response.json();
  task.status = "pending_acceptance";
  const snapshot = Promise.withResolvers();
  await context.route("**/api/tasks", async route => {
    await snapshot.promise;
    await route.fulfill({ json: { tasks: [task] } });
  });
  const revisions = [];
  await context.route("**/api/tasks/*/acceptance", route => {
    const revision = route.request().postDataJSON()?.reviewedRevision;
    revisions.push(revision);
    if (revision === "second") return route.fulfill({ json: { task: { ...task, status: "completed" } } });
    const next = revision ? "second" : "first";
    return route.fulfill({ status: 409, json: { error: "Code changed since verification.", review: {
      revision: next, action: "manual", files: ["docs/guide.md"], diff: "-original\n+" + next, truncated: false
    } } });
  });
  const page = await open("/tasks", 1400);
  await page.getByText("Loading tasks…").waitFor();
  snapshot.resolve();
  await page.locator(".codex-thread-list").getByText("Update docs").waitFor();
  assert.notEqual(new URL(page.url()).searchParams.get("task"), "new");
  await page.getByRole("button", { name: "Mark complete", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Files changed after verification" });
  await dialog.getByText("docs/guide.md").waitFor();
  await dialog.getByText("+first").waitFor();
  const confirm = dialog.getByRole("button", { name: "Confirm version and complete" });
  await confirm.click();
  await dialog.getByText("+second").waitFor();
  await page.setViewportSize({ width: 320, height: 850 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  await confirm.click();
  await dialog.waitFor({ state: "detached" });
  assert.deepEqual(revisions, [undefined, "first", "second"]);
  assert.deepEqual(errors, []);
});

test("resume a failed direct step after reload without repeating successful steps", async t => {
  const calls = [];
  const { context, project, open, errors } = await setupWorkspace(t, ["dsh"], undefined, undefined, {
    taskWorkflowNodeExecutor: async ({ node }) => {
      calls.push(node.id);
      if (calls.length === 2) throw new Error("Interrupted");
      return "Delivered " + node.id;
    }
  });
  const workspacePath = await mkdtemp(join(tmpdir(), "forge-test-workspace-"));
  t.after(() => rm(workspacePath, { recursive: true, force: true }));
  await context.request.patch("/api/projects/" + project.id, { data: { workspacePath } });
  const response = await context.request.post("/api/tasks", { data: {
    projectId: project.id, title: "Resume handoff", body: "Inspect", strategy: "quick", collaborationMode: "sequential",
    collaborators: ["Inspect", "Improve", "Review"].map(role => ({ role, executorType: "local-cli", localCliPreset: "dsh" }))
  } });
  const { task } = await response.json();
  const started = await context.request.post("/api/tasks/" + task.id + "/run", { data: { maxRetries: 0 } });
  assert.equal(started.status(), 201);
  const page = await open("/tasks", 1400);
  const resume = page.getByRole("button", { name: "Resume failed step", exact: true });
  await resume.waitFor();
  await page.reload();
  await resume.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText(/Retry step 2 of 3/).waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(calls, ["step-1", "step-2"]);
  await page.setViewportSize({ width: 320, height: 850 });
  await resume.click();
  await dialog.getByRole("button", { name: "Resume failed step" }).click();
  await page.getByRole("button", { name: "Mark complete", exact: true }).waitFor();
  assert.deepEqual(calls, ["step-1", "step-2", "step-2", "step-3"]);
  assert.equal(await page.locator(".codex-chat-turn").count(), 1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  assert.deepEqual(errors, []);
});

test("failed task recovery distinguishes stopped handoffs and preserves text follow-ups", async t => {
  const { context, project, open, errors } = await setupWorkspace(t);
  const response = await context.request.post("/api/tasks", {
    data: { projectId: project.id, title: "Resume work", body: "Edit", executorType: "model-api" }
  });
  const { task } = await response.json();
  task.status = "failed";
  const workflowRun = {
    id: "failed-run", taskId: task.id, workflowFileId: "direct-task", status: "failed",
    createdAt: task.createdAt, updatedAt: task.updatedAt, executorAssignments: {}
  };
  const nodeRuns = ["failed", "queued"].map((status, sortOrder) => ({
    id: "node-" + sortOrder, nodeId: "step-" + (sortOrder + 1), workflowRunId: workflowRun.id,
    status, sortOrder, dependsOn: [], createdAt: task.createdAt, updatedAt: task.updatedAt,
    errorMessage: sortOrder === 0 ? 'Workflow Node "step-1" timed out after 600s (exhausted 0 retries)' : null,
    reviewFeedback: sortOrder === 0 ? "Only adjust the toolbar" : null
  }));
  await context.route("**/api/tasks", route => route.fulfill({ json: { tasks: [task] } }));
  await context.route("**/api/tasks/*/workflow-runs", route =>
    route.fulfill({ json: { workflowRuns: [{ workflowRun, nodeRuns }] } }));
  const feedback = [];
  await context.route("**/api/tasks/*/run", route => {
    feedback.push(route.request().postDataJSON().feedback);
    return route.fulfill({ json: { queued: true, task } });
  });
  const page = await open("/tasks", 1400);
  await page.getByText(/600s time limit/).first().waitFor();
  await page.getByText("This run stopped before this step started.").waitFor();
  assert.equal(await page.getByText("Waiting for upstream models to complete...").count(), 0);
  const retry = name => Promise.all([
    page.waitForResponse("**/api/tasks/*/run"),
    page.getByRole("button", { name, exact: true }).click()
  ]);
  await retry("Check changes and retry");
  assert.match(feedback[0], /Inspect existing changes/);
  nodeRuns.pop();
  nodeRuns[0].errorMessage = "Connection failed";
  await page.reload();
  await retry("Retry");
  assert.equal(feedback[1], "Only adjust the toolbar");
  assert.deepEqual(errors, []);
});

test("threads group by status and agent results can be inspected without losing the overview", async t => {
  const { context, project, open, errors } = await setupWorkspace(t);
  const timestamp = "2026-12-18T10:00:00.000Z";
  const tasks = ["completed", "running", "failed", "pending_acceptance", "cancelled", "init"].map(status => ({
    id: status, status, projectId: project.id, mode: "direct", title: "Thread " + status,
    body: "Inspect proposals", requirementId: "direct:" + project.id, sourceItemId: status,
    createdAt: timestamp, updatedAt: timestamp, executorLabel: "Alpha + Beta", executorType: "model-api",
    collaborationMode: "parallel", collaborators: ["Alpha", "Beta"].map(label => ({ id: label, label, executorType: "model-api" })),
    dependsOn: [], deletedAt: null
  }));
  const nodeRuns = ["parallel-1", "parallel-2", "synthesize"].map((nodeId, sortOrder) => ({
    id: "node-" + sortOrder, nodeId, workflowRunId: "run", status: "succeeded", sortOrder,
    output: ["First proposal", "Second proposal", "Combined result"][sortOrder],
    dependsOn: [], createdAt: timestamp, updatedAt: timestamp
  }));
  const workflowRun = {
    id: "run", taskId: "completed", workflowFileId: "direct-task", status: "succeeded",
    createdAt: timestamp, updatedAt: timestamp,
    executorAssignments: Object.fromEntries(nodeRuns.map(({ nodeId }, i) =>
      [nodeId, { executorLabel: i === 1 ? "Beta" : "Alpha", executorType: "model-api" }]))
  };
  await context.route("**/api/tasks", route => route.fulfill({ json: { tasks } }));
  const handoff = {
    workflowRun: {
      ...workflowRun, id: "handoff", createdAt: "2026-12-18T11:00:00.000Z",
      executorAssignments: { "step-1": { executorLabel: "Gamma" }, "step-2": { executorLabel: "Delta" } }
    },
    nodeRuns: nodeRuns.slice(0, 2).map((node, i) => ({
      ...node, id: "step-" + i, nodeId: "step-" + (i + 1), workflowRunId: "handoff",
      output: i === 0 ? "Draft" : "Reviewed draft"
    }))
  };
  await context.route("**/api/tasks/completed/workflow-runs", route =>
    route.fulfill({ json: { workflowRuns: [{ workflowRun, nodeRuns }, handoff] } }));
  const page = await open("/tasks", 1400);
  const list = page.locator(".codex-thread-list");
  await list.getByText("Thread completed", { exact: true }).waitFor();
  assert.deepEqual(await list.locator(".thread-group-heading").allTextContents(),
    ["Needs attention3", "In progress1", "Completed1", "Cancelled1"]);
  const filters = page.getByRole("group", { name: "Filter tasks" });
  for (const [label, status] of [["In progress", "running"], ["Completed", "completed"]]) {
    await filters.getByRole("button", { name: label }).click();
    await list.getByText("Thread " + status, { exact: true }).waitFor();
    assert.equal(await list.locator(".codex-thread-item").count(), 1);
  }
  await filters.getByRole("button", { name: "All" }).click();
  await page.getByLabel("Search tasks").fill("completed");
  assert.equal(await list.locator(".codex-thread-item").count(), 1);
  await list.getByText("Thread completed", { exact: true }).click();
  const turns = page.locator(".codex-chat-turn");
  const results = turns.first().getByRole("group", { name: "Agent results" });
  const cards = turns.first().locator(".codex-node-card");
  await results.waitFor();
  assert.equal(await cards.count(), 3);
  await results.getByRole("button", { name: /Beta/ }).click();
  assert.equal(await cards.count(), 1);
  assert.match(await cards.innerText(), /Second proposal/);
  assert.equal(await turns.last().locator(".codex-node-card").count(), 2);
  await turns.last().getByRole("button", { name: /Delta/ }).click();
  assert.match(await turns.last().locator(".codex-node-card").innerText(), /Reviewed draft/);
  assert.match(await cards.innerText(), /Second proposal/);
  await page.setViewportSize({ width: 320, height: 850 });
  await results.getByRole("button", { name: /Synthesis/ }).click();
  assert.match(await cards.innerText(), /Combined result/);
  await results.getByRole("button", { name: "Overview" }).click();
  assert.equal(await cards.count(), 3);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  assert.deepEqual(errors, []);
});

test("settings keeps rename errors local and restores sections from history", async t => {
  const { open, errors } = await setupWorkspace(t);
  const page = await open("/settings", 320);
  const name = page.locator("#settings-project-name");
  const save = page.locator(".preference-actions button[type=submit]");
  assert.ok(await save.isDisabled());
  await name.fill("   ");
  assert.ok(await save.isDisabled());
  await page.route("**/api/projects/*", route => route.request().method() === "PATCH"
    ? route.fulfill({ status: 409, json: { error: "Rename failed" } })
    : route.continue());
  await name.fill("TEST-测试项目-草稿");
  await save.click();
  await page.locator("#settings-basic").getByText("Rename failed").waitFor();
  await page.locator('[aria-controls="settings-skills"]').click();
  assert.equal(new URL(page.url()).search, "?section=skills");
  assert.equal(await page.getByText("Rename failed").count(), 0);
  await page.reload();
  await page.locator("#settings-skills").waitFor();
  await page.goBack();
  await name.waitFor();
  assert.deepEqual(errors, []);
});

test("settings imports, refreshes and confirms removal of a linked Skill", async t => {
  const skillStorageRoot = await mkdtemp(join(tmpdir(), "forge-linked-skill-"));
  t.after(() => rm(skillStorageRoot, { recursive: true, force: true }));
  let version = 0;
  const { open, errors } = await setupWorkspace(t, [], undefined, undefined, {
    skillStorageRoot,
    fetchSkillSource: async () => new Response(
      `---\nname: linked-review\ndescription: Revision ${++version}\n---\n# Review`
    )
  });
  const page = await open("/settings?section=skills", 320);
  const dialog = page.getByRole("dialog");
  const toolbar = page.locator(".skill-library-actions button");
  await toolbar.last().click();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await toolbar.first().click();
  await dialog.locator("input[type=url]").fill("https://raw.githubusercontent.com/acme/demo/main/SKILL.md");
  await dialog.locator("button[type=submit]").click();
  const row = page.locator(".skill-record").filter({ hasText: "linked-review" });
  await row.getByText("Revision 1").waitFor();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await row.getByText("Copy URL").click();
  await row.getByText("Copied", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()),
    "https://raw.githubusercontent.com/acme/demo/main/SKILL.md");
  await row.getByText("Update from source").click();
  await row.getByText("Revision 2").waitFor();
  await row.getByText("View Skill").click();
  await dialog.locator("pre").waitFor();
  await dialog.getByRole("button", { name: "SKILL.md" }).click();
  await dialog.locator("pre").waitFor();
  await page.keyboard.press("Escape");
  await row.getByText("Delete Skill").click();
  await dialog.getByText("Cancel").click();
  await row.getByText("Delete Skill").click();
  await dialog.getByRole("button", { name: "Delete Skill" }).click();
  await row.waitFor({ state: "detached" });
  assert.equal(version, 2);
  assert.deepEqual(errors, []);
});

test("extension registrations survive reload and stay in their category", async t => {
  const { open, errors } = await setupWorkspace(t);
  for (const [kind, width] of [["MCP", 320], ["Plugin", 1280]]) {
    const page = await open("/settings?section=skills", width);
    const panel = page.locator("#settings-skills");
    const tab = panel.getByText(kind, { exact: true });
    await tab.click();
    const add = panel.getByRole("button", { name: "Add " + kind });
    await add.click();
    const dialog = page.getByRole("dialog");
    const name = dialog.getByLabel("Name", { exact: true });
    await name.fill("Example " + kind);
    await dialog.locator("input[type=url]").fill("https://example.org/" + "long-path-".repeat(10));
    await dialog.locator("button[type=submit]").click();
    await panel.getByText("Example " + kind, { exact: true }).waitFor();
    await page.reload();
    await tab.click();
    await panel.getByText("Example " + kind, { exact: true }).waitFor();
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth));
    await panel.getByRole("button", { name: "Edit", exact: true }).click();
    await name.fill("Renamed " + kind);
    await dialog.locator("button[type=submit]").click();
    await panel.getByText("Renamed " + kind, { exact: true }).waitFor();
    await panel.getByText(kind === "Plugin" ? "MCP" : "Plugin", { exact: true }).click();
    await panel.getByText("Renamed " + kind).waitFor({ state: "detached" });
    await tab.click();
    const remove = panel.getByRole("button", { name: "Delete", exact: true });
    await remove.click();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await remove.click();
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await panel.getByText("Renamed " + kind).waitFor({ state: "detached" });
    await page.close();
  }
  assert.deepEqual(errors, []);
});

test("settings isolates workflow failures and recovers from unavailable model settings", async t => {
  const { open, context, errors } = await setupWorkspace(t);
  const fail = route => route.fulfill({ status: 503, json: { error: "Unavailable" } });
  await context.route("**/api/workflow-files*", fail);
  await context.route("**/api/execution-settings", fail);
  const page = await open("/settings?section=model", 320);
  await page.locator("#settings-model [role=alert]").waitFor();
  assert.equal(await page.locator(".model-config-guardrails").count(), 0);
  await context.unroute("**/api/execution-settings", fail);
  await page.getByText("Reload page").click();
  await page.locator(".model-config-guardrails summary").click();
  await page.locator(".model-config-guardrails input:enabled").first().waitFor();
  assert.deepEqual(errors, []);
});

test("dynamic strategy is opt-in, persists and respects manual choices", async t => {
  const { open, errors } = await setupWorkspace(t, ["dsh"]);
  const page = await open("/settings?section=model", 320);
  const panel = page.locator(".model-config-guardrails");
  const toggle = panel.getByRole("checkbox", { name: /Dynamic execution strategy/ });
  await panel.locator("summary").click();
  assert.equal(await toggle.isChecked(), false);
  await toggle.check();
  await panel.locator("button[type=submit]").click();
  await panel.getByRole("status").waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.reload();
  await panel.locator("summary").click();
  assert.equal(await toggle.isChecked(), true);
  const tasks = await open("/tasks", 1400);
  await tasks.getByRole("button", { name: "More settings" }).click();
  const settings = tasks.getByRole("dialog", { name: "Task settings" });
  await settings.getByLabel("Verify command").fill("pnpm test");
  await settings.getByRole("button", { name: "Apply" }).click();
  await tasks.locator(".codex-prompt-textarea").fill("Set the count limit to 6 in options.ts");
  for (const width of [1400, 320]) {
    await tasks.setViewportSize({ width, height: 850 });
    await tasks.getByText(/Optional review can be skipped/).waitFor();
    assert.ok(await tasks.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await tasks.locator(".codex-prompt-textarea").fill("Read-only. Inspect target.ts");
  await tasks.getByRole("button", { name: "Strategy, Analysis" }).click();
  await tasks.getByRole("dialog", { name: "Strategy" }).getByText("Plan only", { exact: true }).click();
  await tasks.locator(".codex-prompt-textarea").fill("Fix the code");
  await tasks.getByRole("button", { name: "Strategy, Plan only" }).waitFor();
  await toggle.uncheck();
  await panel.locator("button[type=submit]").click();
  await panel.getByRole("status").waitFor();
  await tasks.reload();
  await tasks.getByRole("button", { name: "Strategy, Quick" }).click();
  assert.equal(await tasks.getByText("Auto by goal").count(), 0);
  assert.deepEqual(errors, []);
});

test("settings loads saved timeouts, preserves empty drafts and confirms model deletion", async t => {
  const { open, context, errors } = await setupWorkspace(t);
  const response = await context.request.patch("/api/execution-settings", {
    data: { nodeTimeoutSeconds: 123, maxWorkflowDurationSeconds: 789 }
  });
  assert.ok(response.ok());
  let deletes = 0;
  await context.route("**/api/execution-settings", async route => {
    const result = await route.fetch();
    const body = await result.json();
    body.executionSettings.modelConfigs = [{
      id: "api", name: "My model", kind: "model-api", modelProvider: "deepseek", configured: true
    }];
    await route.fulfill({ response: result, json: body });
  });
  const page = await open("/settings?section=model", 1400);
  page.on("request", request => { if (request.method() === "DELETE") deletes++; });
  await page.locator(".model-config-card-actions").getByText("Delete", { exact: true }).click();
  await page.getByRole("dialog").getByText("Cancel").click();
  assert.equal(deletes, 0);
  const panel = page.locator(".model-config-guardrails");
  const inputs = panel.locator('input:not([type="checkbox"])');
  const save = panel.locator("button[type=submit]");
  await panel.locator("summary").click();
  assert.equal(await inputs.first().inputValue(), "123");
  assert.equal(await inputs.last().inputValue(), "789");
  await inputs.first().fill("");
  assert.equal(await inputs.first().inputValue(), "");
  assert.ok(await save.isDisabled());
  await inputs.first().fill("234");
  const patch = page.waitForRequest(request =>
    request.method() === "PATCH" && request.url().endsWith("/api/execution-settings"));
  await save.click();
  assert.deepEqual((await patch).postDataJSON(), { nodeTimeoutSeconds: 234 });
  await panel.getByRole("status").waitFor();
  await page.reload();
  await panel.locator("summary").filter({ hasText: "234s" }).click();
  assert.equal(await inputs.first().inputValue(), "234");
  assert.equal(await inputs.last().inputValue(), "789");
  assert.deepEqual(errors, []);
});

test("analytics shows project completion and usage shares at both widths", async t => {
  const { open, context, project } = await setupWorkspace(t);
  const at = new Date().toISOString();
  const projectId = project.id;
  await context.route("**/api/analytics", route => route.fulfill({ json: {
    requirements: [{ projectId: null, createdAt: at }],
    tasks: ["completed", "running"].map(status => ({ projectId, createdAt: at, status,
      delivery: { runs: 1, attempts: 1, retries: 0, tokens: 400, costUsd: 0.12, lastFinishedAt: at } })),
    usage: [{ projectId, at, model: "Alpha", total: 300 }, { projectId, at, model: "Beta", total: 100 }]
  } }));
  const page = await open("/settings", 1400);
  await page.getByRole("button", { name: "Data & analytics" }).click();
  const panel = page.locator("#settings-analytics");
  await panel.locator(".analytics-completion").first().waitFor();
  assert.deepEqual(await panel.locator("section .analytics-metrics strong").allTextContents()
    .then(values => values.slice(-4)), ["400", "$0.1200", "0 s", "100%"]);
  assert.deepEqual(await panel.locator(".analytics-completion").allTextContents(), ["50%", "—"]);
  assert.equal(await panel.locator(".analytics-completion i").evaluate(el => el.style.width), "50%");
  assert.equal(await panel.locator(".analytics-row").filter({ hasText: "Alpha" }).locator("small").innerText(), "75%");
  for (const width of [1400, 320]) {
    await page.setViewportSize({ width, height: 850 });
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth));
  }
});

test("CLI discovery shows missing tools on demand and isolates edits by preset", async t => {
  const { open, context, errors } = await setupWorkspace(t, ["codex", "pi", "trae", "copilot", "gemini"]);
  const scans = [];
  await context.route(/\/api\/local-clis(\/test)?(\?.*)?$/, async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/test")) {
      return route.fulfill({ json: { ok: true, output: "ok", durationMs: 10 } });
    }
    scans.push(url.searchParams);
    const response = await route.fetch();
    const body = await response.json();
    for (const cli of body.localClis) {
      if (cli.id === "gemini") Object.assign(cli, { installed: false, resolvedPath: null });
      else if (!url.searchParams.has("includeVersion")) cli.version = "v1";
    }
    return route.fulfill({ response, json: body });
  });
  const page = await open("/settings", 1400);
  await page.getByRole("button", { name: "Model settings", exact: true }).click();
  await page.getByRole("button", { name: "+ Add model", exact: true }).click();
  const editor = page.getByRole("dialog");
  const card = id => editor.locator(".local-cli-card").filter({ hasText: new RegExp("^" + id) });
  await card("pi").getByText("v1").waitFor();
  assert.equal(await card("gemini").count(), 0);
  await editor.getByRole("button", { name: /Show missing/ }).click();
  await card("gemini").click();
  await editor.getByText(/command -v gemini/).waitFor();
  await card("codex").click();
  const path = editor.getByLabel(/Binary path override/);
  await path.fill("/mock/custom-codex");
  await card("pi").click();
  assert.equal(await path.inputValue(), "");
  await editor.getByRole("button", { name: "Test connection" }).click();
  await editor.getByText(/Last test.*Passed/).waitFor();
  await card("codex").click();
  assert.equal(await path.inputValue(), "/mock/custom-codex");
  await card("pi").click();
  await editor.getByRole("button", { name: "Rescan selected" }).click();
  await page.waitForFunction(() => !document.querySelector(".cli-selection-info button")?.disabled);
  assert.equal(scans.at(-1).get("presetId"), "pi");
  assert.equal(scans.at(-1).get("refresh"), "true");
  await editor.locator(".local-cli-card img").evaluateAll(images => Promise.all(images.map(img => img.decode())));
  assert.deepEqual(errors, []);
});

test("model configuration keeps a custom name while switching providers and discards cancelled edits", async t => {
  const { open, errors } = await setupWorkspace(t, ["codex", "dsh", "pi", "trae", "copilot"]);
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
  await editor.locator('.local-cli-card img[src="/brand/models/codex.svg"]').waitFor();
  for (const width of [1400, 320]) {
    await page.setViewportSize({ width, height: 850 });
    for (const id of ["dsh", "pi", "trae", "copilot"]) {
      const card = editor.locator(".local-cli-card").filter({ hasText: new RegExp("^" + id) });
      await card.click();
      assert.equal(await card.getAttribute("aria-checked"), "true");
      assert.equal(await editor.getByLabel("Optional model override").isDisabled(), id === "dsh");
      assert.equal(await editor.getByLabel("Permission mode").isDisabled(), id === "pi");
    }
    assert.ok(await editor.evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  assert.equal(await name.inputValue(), "Temporary configuration");
  await editor.getByRole("button", { name: "Cancel" }).click();
  await add.click();
  assert.notEqual(await name.inputValue(), "Temporary configuration");
  assert.deepEqual(errors, []);
});

test("Chinese project creation keeps Browse on one line and submits a custom ID", async t => {
  const { open, context, errors } = await setupWorkspace(t);
  await context.addInitScript(() => localStorage.setItem("forge.locale", "zh"));
  const page = await open("/tasks", 1400);
  await page.getByRole("button", { name: "项目管理", exact: true }).click();
  await page.getByTestId("project-manager-open-create").click();
  const browse = page.getByRole("button", { name: "选择仓库", exact: true });
  for (const width of [1400, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await browse.waitFor();
    assert.ok(await browse.evaluate(button => {
      const range = document.createRange();
      range.selectNodeContents(button);
      return range.getBoundingClientRect().height <= button.clientHeight &&
        button.scrollWidth <= button.clientWidth && button.getBoundingClientRect().right <= innerWidth;
    }));
  }
  const folder = await mkdtemp(join(tmpdir(), "forge-test-workspace-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await page.getByTestId("project-name-input").fill("TEST-自定义ID");
  await page.getByLabel(/项目 ID/).fill("demo-1");
  await page.getByTestId("project-workspace-input").fill(folder);
  const response = page.waitForResponse(r => r.url().endsWith("/api/projects") && r.request().method() === "POST");
  await page.getByRole("button", { name: "创建项目", exact: true }).click();
  const created = await (await response).json();
  try {
    assert.equal(created.shortId, "demo-1");
    await page.waitForURL(url => url.searchParams.get("project") === "demo-1");
    assert.deepEqual(errors, []);
  } finally {
    if (created.id) await context.request.delete("/api/projects/" + created.id);
  }
});

test("workspace picker validates paths and remembers saved folders", async t => {
  const { open, errors } = await setupWorkspace(t);
  const folder = await mkdtemp(join(tmpdir(), "forge-test-workspace-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const page = await open("/tasks", 1400);
  const trigger = page.getByTestId("workspace-path-trigger");
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Choose workspace directory" });
  const input = dialog.getByRole("textbox", { name: "Project workspace directory" });
  await dialog.getByRole("button", { name: "Create default folder" }).waitFor();
  await input.fill(folder + "/missing");
  await dialog.getByText(/Folder not found/).waitFor();
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  assert.ok(await save.isDisabled());
  await dialog.getByRole("button", { name: "↑ Up" }).click();
  assert.equal(await input.inputValue(), folder);
  await dialog.getByText("No subfolders").waitFor();
  await input.fill(join(folder, "example"));
  await dialog.getByText(/Folder not found/).waitFor();
  await dialog.getByRole("button", { name: "New folder" }).click();
  const newFolder = page.getByRole("dialog", { name: "New folder" });
  assert.equal(await newFolder.getByLabel("Folder name").inputValue(), "example");
  await newFolder.getByRole("button", { name: "Create and open" }).click();
  await dialog.getByText("No subfolders").waitFor();
  assert.equal(await input.inputValue(), join(folder, "example"));
  assert.deepEqual(await readdir(folder), ["example"]);
  await dialog.getByRole("button", { name: "↑ Up" }).click();
  await dialog.getByTestId("workspace-dir-example").waitFor();
  await dialog.getByRole("button", { name: "New folder" }).click();
  await newFolder.getByLabel("Folder name").fill("example");
  await newFolder.getByRole("button", { name: "Create and open" }).click();
  await newFolder.getByText(/already exists/).waitFor();
  await page.keyboard.press("Escape");
  await dialog.getByTestId("workspace-dir-example").waitFor();
  await save.click();
  await dialog.waitFor({ state: "hidden" });
  await trigger.locator(".path-label-parent").waitFor();
  assert.equal(await trigger.getAttribute("aria-label"), folder);
  await page.reload();
  await page.setViewportSize({ width: 320, height: 850 });
  await trigger.getByText(folder.split("/").at(-1), { exact: true }).waitFor();
  assert.equal(await trigger.locator(".path-label-parent").isVisible(), false);
  assert.ok(await page.getByTestId("task-workspace-bar").evaluate(el => el.scrollWidth <= el.clientWidth));
  await trigger.click();
  assert.equal(await input.inputValue(), folder);
  await dialog.getByRole("button", { name: folder, exact: true }).waitFor();
  await dialog.getByTestId("workspace-dir-example").waitFor();
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
  await dialog.getByRole("button", { name: "Clear history" }).click();
  await dialog.getByRole("button", { name: "Use default folder" }).click();
  await dialog.getByRole("button", { name: "Create default folder" }).waitFor();
  await dialog.getByRole("status").filter({ hasText: "Demo-2" }).waitFor();
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
  assert.equal(await input.inputValue(), "");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await trigger.evaluate(el => el === document.activeElement));
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.getByRole("button", { name: "Manage Projects", exact: true }).click();
  await page.getByTestId("project-manager-open-create").click();
  await page.getByRole("button", { name: "Browse", exact: true }).click();
  await dialog.getByRole("button", { name: "Use default folder" }).click();
  await dialog.getByRole("status").filter({ hasText: "~/.forge/workspaces/Demo," }).waitFor();
  await dialog.getByRole("button", { name: "Select", exact: true }).click();
  assert.equal(await page.getByTestId("project-workspace-input").inputValue(), "");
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
  await dialog.locator('img[src="/brand/models/codex.svg"]').waitFor();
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
  await page.getByRole("dialog", { name: "Choose workspace directory" }).getByRole("button", { name: "Cancel" }).click();
  assert.equal(await message.inputValue(), "Keep this message");
  assert.deepEqual(errors, []);
});

test("Task Mode keeps long paths identifiable and the empty composer in view", async t => {
  const { open, context, project, errors } = await setupWorkspace(t);
  const workspacePath = await mkdtemp(join(tmpdir(), "forge-test-workspace-"));
  t.after(() => rm(workspacePath, { recursive: true, force: true }));
  const directory = join(workspacePath, "delivery", "example-repository");
  await mkdir(directory, { recursive: true });
  const updated = await context.request.patch("/api/projects/" + project.id, { data: { workspacePath: directory } });
  assert.ok(updated.ok());
  const filenames = ["ChangeSummary.tsx", "ChangeSummary.test.tsx"];
  const changedFiles = filenames.map(name => ({
    path: "apps/forge/web/src/features/workspace/components/changes/RepositoryChangeSummary/" + name,
    status: "modified", additions: 1, deletions: 1
  }));
  await context.route("**/git/status", route => route.fulfill({ json: {
    exists: true, isGitRepo: true, workspacePath: directory, branch: "main",
    branches: ["main"], changedFiles, totalAdditions: 2, totalDeletions: 2
  } }));
  await context.route(/\/git\/diff\?/, route => route.fulfill({ json: { diff: "", truncated: false } }));
  for (const width of [1400, 320]) {
    const page = await open("/tasks", width);
    const branch = page.getByTestId("workspace-git-branch").getByText("main", { exact: true });
    await branch.waitFor();
    assert.ok(await branch.evaluate(el => el.scrollWidth <= el.clientWidth));
    const prompt = page.locator(".codex-composer-card textarea");
    assert.ok(await prompt.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
    assert.equal(await page.getByRole("searchbox", { name: "Search tasks" }).isVisible(), width > 320);
    await page.getByTestId("git-changes-toggle").click();
    for (const [index, filename] of filenames.entries()) {
      const name = page.locator(".git-file-path").getByText(filename, { exact: true });
      await name.waitFor();
      assert.ok(await name.evaluate(el => el.scrollWidth <= el.clientWidth));
      await name.click();
      const heading = page.locator(".git-diff-active-file").getByText(filename, { exact: true });
      await heading.waitFor();
      assert.equal(await page.locator(".git-diff-active-file").getAttribute("data-forge-hint"), changedFiles[index].path);
    }
    await page.getByTestId("project-manage-button").click();
    const projectPath = page.getByRole("dialog").locator(".project-manager-workspace-path");
    await projectPath.getByText("example-repository", { exact: true }).waitFor();
    assert.equal(await projectPath.getAttribute("data-forge-hint"), directory);
    await page.close();
  }
  assert.deepEqual(errors, []);
});

test("strategy and branch pickers fit the viewport without shifting their triggers", async t => {
  const { open, context, errors } = await setupWorkspace(t, ["claude", "codex"]);
  await context.route("**/git/status", route => route.fulfill({ json: {
    exists: true, isGitRepo: true, workspacePath: "/tmp/forge-test-workspace",
    branch: "main", branches: ["main", "feature"], changedFiles: [], totalAdditions: 0, totalDeletions: 0
  } }));
  const page = await open("/tasks", 1400);
  for (const width of [1400, 320]) {
    await page.setViewportSize({ width, height: 850 });
    const strategy = page.getByRole("button", { name: "Strategy, Quick" });
    await assertStableHover(strategy);
    const before = await strategy.boundingBox();
    await strategy.click();
    const options = page.getByRole("dialog", { name: "Strategy" });
    await options.waitFor();
    assert.deepEqual(await strategy.boundingBox(), before);
    assert.ok(await options.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
    await options.getByText("Plan only").hover();
    await page.getByRole("tooltip").filter({ hasText: "without editing files" }).waitFor();
    await options.getByText("Paired review").click();
    await page.getByRole("dialog", { name: "Models and collaboration" }).waitFor();
    await page.keyboard.press("Escape");
    await strategy.waitFor();
    await page.getByTestId("git-changes-toggle").click();
    const branch = page.getByTestId("git-branch-trigger");
    await assertStableHover(branch);
    const box = await branch.boundingBox();
    await branch.click();
    const popover = page.getByRole("dialog", { name: "Manage branches" });
    await popover.waitFor();
    assert.deepEqual(await branch.boundingBox(), box);
    assert.ok(await popover.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth));
    await page.keyboard.press("Escape");
    await popover.waitFor({ state: "hidden" });
    assert.ok(await branch.evaluate(el => el === document.activeElement));
    await page.reload();
    await page.getByTestId("agent-picker").waitFor();
  }
  assert.deepEqual(errors, []);
});

test("requirement rows keep secondary details collapsed and open the matching next step", async t => {
  const { context, open, project, errors } = await setupWorkspace(t);
  const now = new Date().toISOString();
  const base = { projectId: project.id, createdAt: now, updatedAt: now, deletedAt: null };
  const requirements = ["Review proposal", "Publish report"].map((title, i) => ({
    ...base, id: "req_" + i, title, body: "Prepare a document for the team.",
    status: "tasks_generated", workflowFileId: "plan", errorMessage: null
  }));
  const tasks = requirements.map((req, i) => ({
    ...base, id: "task_" + i, title: "Task for " + req.title, body: req.body, mode: "workflow",
    dependsOn: [], requirementId: req.id, executorLabel: "Model API", executorType: "model-api",
    status: i ? "init" : "completed"
  }));
  await context.route("**/api/requirements", route => route.fulfill({ json: { requirements } }));
  await context.route("**/api/tasks", route => route.fulfill({ json: { tasks } }));
  for (const width of [1160, 320]) {
    const page = await open("/requirements", width);
    const rows = page.locator(".requirement-management-row");
    const first = rows.first();
    await first.waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.ok(await first.locator(".requirement-management-summary").isHidden());
    await first.getByText("Requirement details").click();
    await first.locator(".requirement-management-summary").waitFor();
    await first.getByRole("button", { name: "Accept", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Review proposal", { exact: true }).first().waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await first.getByRole("button", { name: "Accept", exact: true })
      .evaluate(el => el === document.activeElement));
    await rows.last().getByRole("button", { name: "Track generated Tasks" }).click();
    await page.waitForURL("**/main");
    await page.locator(".workflow-focus").getByText("Task for Publish report").waitFor();
    await page.close();
  }
  assert.deepEqual(errors, []);
});

test("workflow overview scopes tasks to a requirement and opens details on demand", async t => {
  const { context, open, project, errors } = await setupWorkspace(t);
  const now = new Date().toISOString();
  const base = { projectId: project.id, createdAt: now, updatedAt: now, deletedAt: null };
  const requirements = [
    "Sign in with WeChat", "Export reports", "Review a long requirement title that wraps on mobile",
    "Prepare release notes", "Update documentation"
  ].map((title, index) => ({
    ...base, id: "req_" + index, title, body: index ? "Download a CSV file" : "Allow sign-in with a QR code",
    status: index < 2 ? "tasks_generated" : "open", workflowFileId: "plan", errorMessage: null
  }));
  const tasks = ["Design login", "Handle callback", "Write CSV"].map((title, index) => ({
    ...base, id: "task_" + index, title, body: "Implementation details", mode: "workflow",
    requirementId: index === 2 ? "req_1" : "req_0", dependsOn: [],
    executorLabel: "Model API", executorType: "model-api", status: ["completed", "failed", "init"][index]
  }));
  await context.route("**/api/requirements", route => route.fulfill({ json: { requirements } }));
  const workflow = { name: "Implementation", scope: "task", nodes: [
    { id: "write", type: "writing", dependsOn: [], outputs: ["result.md"], exit: { maxRetries: 1 } }
  ] };
  await context.route("**/api/workflow-files?projectId=" + project.id, route => route.fulfill({ json: { workflowFiles: [
    { id: "wf", name: workflow.name, createdAt: now, definition: JSON.stringify(workflow), nodeCount: 1, templateType: "custom" }
  ] } }));
  await context.route("**/api/tasks", route => route.fulfill({ json: { tasks } }));
  const page = await open("/main", 1400);
  const focus = page.locator(".workflow-focus");
  const select = title => page.locator(".workflow-choice").filter({ hasText: title }).click();
  for (const width of [1400, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await select("Sign in with WeChat");
    assert.ok(await page.locator(".workflow-choice").evaluateAll(rows =>
      rows.every(row => row.scrollHeight <= row.clientHeight)
    ));
    await focus.getByText("Allow sign-in with a QR code").waitFor();
    assert.equal(await focus.locator("progress").getAttribute("value"), "1");
    assert.equal(await focus.locator(".workflow-task-row").count(), 2);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    const row = focus.locator(".workflow-task-row").filter({ hasText: "Handle callback" });
    await assertStableHover(row);
    await row.click();
    const dialog = page.getByRole("dialog", { name: "Handle callback" });
    await dialog.getByText("Implementation details").waitFor();
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await row.evaluate(el => el === document.activeElement));
    await select("Export reports");
    await focus.getByText("Write CSV").waitFor();
    assert.equal(await focus.locator(".workflow-task-row").count(), 1);
    await page.locator(".workflow-overview .forge-segmented").getByText("Task Board").click();
    await page.locator(".task-board").waitFor();
    assert.equal(await page.locator(".workflow-task-row").count(), 3);
    const card = page.locator(".task-board .workflow-task-row").filter({ hasText: "Handle callback" });
    assert.equal(await card.locator(".workflow-task-source").innerText(), "Requirement · Sign in with WeChat");
    assert.ok(await card.evaluate(el => {
      const title = el.querySelector("strong");
      const source = el.querySelector(".workflow-task-source");
      return title.getBoundingClientRect().bottom < source.getBoundingClientRect().top &&
        parseFloat(getComputedStyle(title).fontSize) > parseFloat(getComputedStyle(source).fontSize);
    }));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await page.locator(".workflow-overview .forge-segmented").getByText("Requirements").click();
    await focus.getByText("Write CSV").waitFor();
  }
  const starts = [];
  await context.route("**/api/tasks/*/workflow-runs", route => {
    if (route.request().method() !== "POST") return route.continue();
    starts.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 400, json: { error: "Test run intercepted" } });
  });
  await focus.getByRole("button", { name: "Run tasks for this requirement" }).click();
  await page.getByText("Test run intercepted", { exact: false }).first().waitFor();
  assert.deepEqual(starts, ["/api/tasks/task_2/workflow-runs"]);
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

test("mode and tab indicators follow navigation and respect reduced motion", async t => {
  const { open, errors } = await setupWorkspace(t);
  for (const width of [1400, 320]) {
    const page = await open("/tasks", width);
    const buttons = page.locator(".mode-segment-btn");
    const bar = page.locator(".mode-segment-btn.is-active .forge-segmented__indicator");
    const hasMotion = () => bar.evaluate(el => el.getAnimations({ subtree: true }).some(animation =>
      animation.effect.getKeyframes().some(frame => frame.transform || frame.backgroundPosition)
    ));
    assert.equal(await hasMotion(), false);
    await buttons.last().press("Enter");
    assert.equal(await hasMotion(), true);
    assert.equal(await buttons.last().evaluate(el => el === document.activeElement), true);
    const tabs = page.locator(".workflow-nav a");
    await tabs.nth(1).press("Enter");
    await tabs.nth(1).locator(".tab-indicator").waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await page.locator(".settings-icon-button").click();
    const model = page.locator('[aria-controls="settings-model"]');
    await model.click();
    await model.locator(".tab-indicator").waitFor();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await buttons.first().click();
    await buttons.last().click();
    assert.equal(await hasMotion(), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await page.close();
  }
  assert.deepEqual(errors, []);
});

test("template previews fit the dialog and expose node details on desktop and mobile", async t => {
  const { open, errors } = await setupWorkspace(t);
  const page = await open("/workflow-templates", 1334);
  const dialog = page.getByRole("dialog");
  const graph = dialog.locator(".workflow-dag-map");
  const details = dialog.locator(".workflow-step-detail");
  const fits = el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight;
  for (const width of [1334, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 850 : 774 });
    const trigger = page.getByRole("button", { name: "Preview Workflow Software change" });
    await assertStableHover(trigger);
    await trigger.click();
    await dialog.locator(":focus").waitFor();
    assert.equal(await graph.getByRole("button").count(), 5);
    assert.ok(await graph.evaluate(fits));
    assert.ok(await dialog.locator(".forge-dialog__body").evaluate(fits));
    const implement = graph.getByRole("button", { name: /Implement, Depends on Plan/ });
    await implement.focus();
    await page.keyboard.press("Enter");
    await details.getByText("diff.patch").waitFor();
    assert.equal(await implement.getAttribute("aria-pressed"), "true");
    assert.equal(await graph.locator('[aria-pressed="true"]').count(), 1);
    await details.getByText("2 retries").waitFor();
    await dialog.locator("summary").click();
    await dialog.getByText(/software-engineer/).waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await trigger.evaluate(el => document.activeElement === el));

    const compare = page.getByRole("button", { name: "Preview Workflow Option comparison" });
    await compare.click();
    await dialog.locator(":focus").waitFor();
    assert.ok(await graph.evaluate(fits));
    const branches = graph.locator(".workflow-dag-layer").nth(1);
    assert.equal(await branches.getByRole("button").count(), 2);
    await graph.getByRole("button", { name: /Recommend, Depends on Features, Costs/ }).click();
    await details.getByText("Features, Costs").waitFor();
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.mouse.click(3, 3);
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await compare.evaluate(el => document.activeElement === el));
  }
  assert.deepEqual(errors, []);
});

test("long template previews preserve dependencies and human review gates", async t => {
  const { open, context, errors } = await setupWorkspace(t);
  const source = JSON.stringify({
    name: "Extended review", version: "1.1", scope: "task",
    nodes: Array.from({ length: 8 }, (_, i) => ({
      id: "stage-" + i, type: "review",
      dependsOn: i === 7 ? ["stage-1", "stage-6"] : i ? ["stage-" + (i - 1)] : [],
      exit: { review: i === 7 ? "human" : "model", maxRetries: 1 },
      ...(i === 7 && { humanReview: { required: true, reason: "Check final approval" } })
    }))
  });
  const response = await context.request.post("/api/workflow-files/import", { data: { source } });
  assert.equal(response.status(), 201);
  const page = await open("/workflow-templates", 1400);
  const dialog = page.getByRole("dialog");
  for (const width of [1400, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await page.getByRole("button", { name: "Preview Workflow Extended review" }).click();
    await dialog.getByRole("button", { name: /stage-7, Depends on stage-1, stage-6.*Human review required/ }).click();
    await dialog.getByText("Check final approval").waitFor();
    await dialog.getByText("stage-1, stage-6", { exact: true }).waitFor();
    assert.ok(await dialog.locator(".workflow-dag-map").evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.ok(await dialog.locator(".forge-dialog__body").evaluate(el => el.scrollWidth <= el.clientWidth));
    await dialog.getByRole("button", { name: "Close Workflow preview" }).click();
    await dialog.waitFor({ state: "hidden" });
  }
  assert.deepEqual(errors, []);
});

test("template scope controls creation, copying and filtering on desktop and mobile", async t => {
  const root = await mkdtemp(join(tmpdir(), "forge-template-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const repo = join(root, "repo");
  const global = join(root, "global");
  await mkdir(repo);
  const { open, context, project, errors } = await setupWorkspace(t, [], undefined, undefined, { workflowStorageRoot: global });
  assert.ok((await context.request.patch("/api/projects/" + project.id, { data: { workspacePath: repo } })).ok());
  const page = await open("/workflow-templates", 1400);
  const button = name => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const scope = dialog.getByRole("combobox", { name: "Save to" });
  await button("New Workflow").click();
  assert.equal(await scope.inputValue(), "project");
  await dialog.getByLabel("Template name", { exact: false }).first().fill("Team Review");
  await button("Create Workflow").click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(await readdir(join(repo, ".forge", "workflows")), ["Team-Review.wf"]);
  const filter = page.getByRole("group", { name: "Filter by scope" });
  const selectScope = async name => {
    const tab = filter.getByRole("button", { name, exact: true });
    await tab.click();
    assert.equal(await tab.getAttribute("aria-pressed"), "true");
    assert.equal(await filter.locator('[aria-pressed="true"]').count(), 1);
  };
  await selectScope("Global");
  await page.getByText("No templates in this scope").waitFor();
  await selectScope("Current project");
  const rows = page.locator(".template-card");
  assert.equal(await rows.count(), 1);
  await page.setViewportSize({ width: 320, height: 850 });
  await button("Save a copy").click();
  assert.equal(await scope.inputValue(), "project");
  await scope.selectOption("global");
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
  await button("Import Workflow Template").click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(await readdir(global), ["Team-Review.wf"]);
  await page.reload();
  await page.getByText("Team Review", { exact: true }).first().waitFor();
  await selectScope("Global");
  assert.equal(await rows.count(), 1);
  assert.equal(await rows.locator("h3").innerText(), "Team Review");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  await selectScope("System template");
  assert.equal(await rows.count(), 6);
  assert.equal(await rows.locator('[data-scope="builtin"] svg').count(), 6);
  await selectScope("All scopes");
  assert.equal(await rows.count(), 8);
  assert.equal(await rows.locator('[data-scope="project"] svg, [data-scope="global"] svg').count(), 0);
  assert.ok(await filter.evaluate(el => el.scrollWidth <= el.clientWidth));
  assert.deepEqual(errors, []);
});

test("confirm saves plan edits before execution and exposes each delivery at review", async t => {
  const calls = [];
  const { open, context, errors } = await setupWorkspace(t, [], undefined, undefined, {
    requirementPlanner: async () => ({
      kind: "tasks", steps: ["write"], summary: "Plan",
      items: ["Notice", "Check"].map((title, sortOrder) => ({
        id: title, title, body: title, sortOrder, dependsOn: sortOrder ? ["Notice"] : []
      }))
    }),
    taskWorkflowNodeExecutor: async ({ task }) => {
      calls.push(task.title);
      return task.title + " output";
    },
    exitEvaluator: async () => ({ passed: true, summary: "ok", feedback: "", failedCriteria: [] })
  });
  await context.request.patch("/api/execution-settings", { data: { modelApiKey: "test-key" } });
  const page = await open("/requirements", 1400);
  const button = name => page.getByRole("button", { name, exact: true });
  await button("New Requirement").click();
  await page.getByTestId("requirement-body-textarea").fill("Library hours");
  await page.getByText("Preview before running", { exact: true }).click();
  const preview = page.waitForRequest("**/requirements/*/decomposition-result");
  await button("Generate plan").click();
  assert.deepEqual((await preview).postDataJSON(), {});
  const title = page.locator(".decomposition-item-title-field input").first();
  await title.fill("Saturday notice");
  const requests = [];
  page.on("request", request => {
    if (request.url().endsWith("/auto-loop/start")) requests.push("start");
  });
  await page.route("**/decomposition-results/*", route =>
    route.fulfill({ status: 409, json: { error: "Save failed" } }), { times: 1 });
  await button("Confirm and run").click();
  await page.locator(".decomposition-editor button:enabled").first().waitFor();
  assert.equal(await title.inputValue(), "Saturday notice");
  assert.deepEqual(requests, []);
  await page.setViewportSize({ width: 320, height: 850 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  await button("Confirm and run").click();
  const row = page.locator(".requirement-management-row");
  await row.getByText("Pending acceptance", { exact: true }).waitFor();
  assert.deepEqual(calls, ["Saturday notice", "Check"]);
  assert.deepEqual(requests, ["start"]);
  await page.goto("/settings");
  await page.getByTestId("language-select").selectOption("zh");
  await page.goto("/requirements");
  await row.getByText("待验收", { exact: true }).waitFor();
  await button("验收").click();
  await button("预览产物").click();
  await page.locator(".artifact-preview-body").getByText("Saturday notice output", { exact: true }).first().waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".artifact-preview-modal").waitFor({ state: "hidden" });
  assert.ok(await button("预览产物").evaluate(el => el === document.activeElement));
  assert.equal(await page.locator(".task-acceptance-output").innerText(), "Check output");
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route("**/requirements/*/acceptance", async route => {
    await pending;
    await route.fulfill({ status: 409, json: { error: "Review the latest version" } });
  }, { times: 1 });
  await button("验收通过").click();
  try {
    assert.ok(await button("正在验收需求").isDisabled());
  } finally { release(); }
  await page.getByRole("dialog").getByText("Review the latest version").waitFor();
  await button("验收通过").click();
  await row.getByText("需求已完成", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
});

test("smart workflow starts from an empty library and waits for acceptance", async t => {
  const root = await mkdtemp(join(tmpdir(), "forge-smart-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const calls = [];
  const { open, context, errors } = await setupWorkspace(t, [], undefined, undefined, {
    workflowStorageRoot: root,
    requirementPlanner: async () => ({
      kind: "tasks", summary: "Write report", steps: ["write"],
      items: [{ title: "Write report", body: "Report", sortOrder: 0 }]
    }),
    taskWorkflowNodeExecutor: async () => { calls.push("write"); return "Report"; },
    exitEvaluator: async () => ({ passed: true, summary: "ok", feedback: "", failedCriteria: [] })
  });
  await context.request.patch("/api/execution-settings", { data: { modelApiKey: "test-key" } });
  const page = await open("/requirements", 1400);
  const button = name => page.getByRole("button", { name, exact: true });
  await button("New Requirement").click();
  const body = page.getByTestId("requirement-body-textarea");
  await body.fill("Draft report");
  await page.setViewportSize({ width: 320, height: 850 });
  await button("Predefined workflow").click();
  assert.ok(await page.getByRole("dialog").evaluate(el => el.scrollWidth <= el.clientWidth));
  await button("Smart workflow").click();
  await page.setViewportSize({ width: 1400, height: 850 });
  assert.equal(await body.inputValue(), "Draft report");
  await button("Start execution").click();
  await page.locator(".requirement-management-row").getByRole("button", { name: /Accept/i }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: /Accept/i }).last().click();
  await button("Save as template").click();
  const dialog = page.getByRole("dialog");
  assert.equal(await dialog.getByRole("combobox", { name: "Save to" }).inputValue(), "global");
  await dialog.getByRole("textbox").fill("Report workflow");
  await button("Save template").click();
  await page.getByText("Saved to predefined workflows").waitFor();
  assert.deepEqual(await readdir(root), ["Report-workflow.wf"]);
  await button("New Requirement").click();
  await button("Predefined workflow").click();
  assert.equal(await page.getByRole("dialog").locator("option:checked").innerText(), "Report workflow");
  assert.deepEqual(calls, ["write"]);
  assert.deepEqual(errors, []);
});

test("workbench pages preserve edits across dialog dismissal and navigation", async (t) => {
  const { open, errors } = await setupWorkspace(t);
  const page = await open("/main", 1400);
  const tabs = page.getByRole("navigation", { name: "Workflow pages" });
  await tabs.getByRole("link", { name: "Requirements" }).click();
  await page.waitForURL("**/requirements");
  await page.reload();
  await page.locator(`select[data-forge-hint="TEST-测试项目"]`).waitFor();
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
  await page.getByRole("button", { name: "Manage Projects", exact: true }).click();
  await page.getByTestId("project-manager-open-create").click();
  await page.getByRole("dialog", { name: "New Project" }).waitFor();
  const browse = page.getByRole("button", { name: "Browse", exact: true });
  await browse.click();
  const directory = page.getByRole("dialog", { name: "Choose workspace directory" });
  await directory.getByLabel("Project workspace directory").fill("/tmp/forge-test-workspace");
  await page.keyboard.press("Escape");
  await directory.waitFor({ state: "detached" });
  assert.ok(await browse.evaluate(el => el === document.activeElement));
  await browse.click();
  assert.equal(await directory.getByLabel("Project workspace directory").inputValue(), "");
  await directory.getByRole("button", { name: "Cancel" }).click();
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
