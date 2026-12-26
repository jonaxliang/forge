import assert from "node:assert/strict";
import { test } from "node:test";
import { setupWorkspace, assertStableHover } from "./helpers.mjs";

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
