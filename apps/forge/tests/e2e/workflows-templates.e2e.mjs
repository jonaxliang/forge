import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setupWorkspace, assertStableHover } from "./helpers.mjs";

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
