import assert from "node:assert/strict";
import { once } from "node:events";
import { serve } from "@hono/node-server";
import { chromium } from "playwright";
import { createApp } from "../../dist/app.js";

export async function setupWorkspace(t, clis = [], launchOptions, localCliExecutor, overrides = {}) {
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

export async function assertStableHover(target) {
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
