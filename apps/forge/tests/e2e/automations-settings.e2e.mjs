import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setupWorkspace, assertStableHover } from "./helpers.mjs";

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

test("a running automation appears in the left task list and opens its detail view on click", async t => {
  let releaseRun;
  const runBlocked = new Promise(resolve => { releaseRun = resolve; });
  const { open, context, project, errors } = await setupWorkspace(t, ["codex"], undefined, async () => {
    await runBlocked;
    return { stdout: JSON.stringify({ summary: "All green", findings: [] }) };
  });
  const updated = await context.request.patch("/api/projects/" + project.id, {
    data: { workspacePath: "/tmp", defaultExecutorType: "local-cli", defaultLocalCliPreset: "codex" }
  });
  assert.ok(updated.ok());
  const page = await open("/tasks", 1400);
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Automations" }).click();
  await dialog.getByText("New automation").click();
  await dialog.getByLabel("Name", { exact: true }).fill("Nightly watch");
  await dialog.getByLabel("Recurring goal").fill("Check tests");
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.getByText("Run now", { exact: true }).click();
  await dialog.getByText("Running").first().waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });

  const sidebar = page.locator(".codex-sidebar");
  await sidebar.getByText("Nightly watch").waitFor();
  await sidebar.getByText("Scheduled").waitFor();
  await sidebar.getByText("Nightly watch").click();
  await dialog.getByRole("heading", { name: "Nightly watch" }).waitFor();

  releaseRun();
  await dialog.getByText("All green").waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await sidebar.getByText("Nightly watch").waitFor({ state: "detached" });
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
    if (width === 1400) {
      await dialog.getByRole("button", { name: "Weekly", exact: true }).click();
      await dialog.getByRole("button", { name: "09:00", exact: true }).click();
      await dialog.getByText("Weekdays at 09:00").waitFor();
    } else {
      await dialog.getByRole("button", { name: "Daily", exact: true }).click();
      await dialog.getByRole("button", { name: "18:00", exact: true }).click();
      await dialog.getByText("Daily at 18:00").waitFor();
    }
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    await dialog.getByRole("button", { name: "Save" }).click();
    if (width === 1400) {
      await dialog.getByText("Weekdays at 09:00").waitFor();
    } else {
      await dialog.getByText("Daily at 18:00").waitFor();
    }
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
