import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setupWorkspace, assertStableHover } from "./helpers.mjs";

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
  const { context, open, project, errors } = await setupWorkspace(t, ["codex"]);
  const existingRes = await context.request.post("/api/tasks", {
    data: { projectId: project.id, title: "Existing thread", body: "Existing thread", executorType: "model-api" }
  });
  assert.equal(existingRes.status(), 201);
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
  await page.getByTestId("new-task-button").click();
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

test("workspace mode picker lets users toggle worktree vs current directory directly in composer", async t => {
  const { context, open, project, errors } = await setupWorkspace(t, ["codex"]);
  const createdPayloads = [];
  await context.route("**/api/projects/*/git/status", route => route.fulfill({
    json: {
      branch: "main",
      branches: ["main"],
      changedFiles: [],
      exists: true,
      headSha: "abc1234",
      isGitRepo: true,
      suggestedVerifyCommands: [],
      totalAdditions: 0,
      totalDeletions: 0,
      workspacePath: "/tmp/demo"
    }
  }));
  await context.route("**/api/tasks", async route => {
    if (route.request().method() === "POST") {
      createdPayloads.push(route.request().postDataJSON());
    }
    await route.continue();
  });
  await context.request.patch("/api/projects/" + project.id, {
    data: { workspacePath: "/tmp/demo", defaultExecutorType: "local-cli", defaultLocalCliPreset: "codex" }
  });
  const page = await open("/tasks", 1400);
  const picker = page.getByTestId("workspace-mode-picker");
  await picker.waitFor();
  assert.match(await picker.innerText(), /Isolated \(Worktree\)/);
  for (const width of [1400, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await picker.click();
    const menu = page.getByRole("dialog", { name: "Execution workspace" });
    await menu.waitFor();
    assert.ok(await menu.evaluate(el => el.getBoundingClientRect().right <= innerWidth));
    await menu.getByRole("button", { name: /Current directory \(No Worktree/ }).click();
    await menu.waitFor({ state: "detached" });
    assert.match(await picker.innerText(), /Current dir \(No Worktree\)/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  }
  await page.getByLabel("Task prompt").fill("Deploy directly on main");
  await page.getByRole("button", { name: "Queue", exact: true }).click();
  await page.getByRole("heading", { name: "Deploy directly on main" }).waitFor();
  assert.equal(createdPayloads.at(-1)?.isolated, false);

  // Workspace mode preference persists across reload.
  await page.reload();
  await page.getByRole("button", { name: /New task/i }).click();
  await picker.waitFor();
  assert.match(await picker.innerText(), /Current dir \(No Worktree\)/);
  assert.deepEqual(errors, []);
});
