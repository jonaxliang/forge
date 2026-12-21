import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { TaskExecution } from "@forge/db";

export const previewDir = join(homedir(), ".forge", "previews");

export function isLocalPreview(value: string) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
      !url.username && !url.password;
  } catch { return false; }
}

export async function capturePreview(execution: TaskExecution, phase: "before" | "after") {
  const url = execution.previewUrl;
  if (!url || !isLocalPreview(url)) return;
  const preview = phase === "before" ? { errors: [] as string[] } : execution.preview ?? { errors: [] };
  const id = randomUUID();
  const errors: string[] = [];
  try {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ timeout: 10000 });
    try {
      await mkdir(previewDir, { recursive: true, mode: 0o700 });
      for (const [device, width, height] of [["desktop", 1440, 900], ["mobile", 390, 844]] as const) {
        const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: "block" });
        await page.route("**/*", route => new URL(route.request().url()).origin === new URL(url).origin
          ? route.continue() : route.abort());
        page.on("pageerror", e => errors.push(device + " · " + e.message));
        page.on("console", m => { if (m.type() === "error") errors.push(device + " · " + m.text()); });
        const res = await page.goto(url, { waitUntil: "load", timeout: 12000 });
        if (!res?.ok()) errors.push(device + " · HTTP " + res?.status());
        if (execution.previewSelector && phase === "after") {
          try {
            await page.locator(execution.previewSelector).first().waitFor({ state: "visible", timeout: 4000 });
          } catch { errors.push(device + " · Missing " + execution.previewSelector); }
        }
        // SSE connections stay open, so wait for the rendered UI rather than network idle.
        await page.evaluate(() => new Promise<void>(resolve => {
          let timer: number;
          const finish = () => {
            observer.disconnect();
            window.clearTimeout(timer);
            resolve();
          };
          const settle = () => {
            window.clearTimeout(timer);
            timer = window.setTimeout(finish, 450);
          };
          const observer = new MutationObserver(settle);
          observer.observe(document.body, { childList: true, characterData: true, subtree: true });
          window.setTimeout(finish, 3500);
          void document.fonts.ready.then(settle);
        }));
        const image = await page.screenshot({ type: "jpeg", quality: 86, animations: "disabled", timeout: 6000 });
        await writeFile(join(previewDir, id + "-" + device + ".jpg"), image, { mode: 0o600 });
        await page.close();
      }
      preview[phase] = id;
    } finally { await browser.close(); }
  } catch (e) {
    errors.push(String(e).split("\n")[0] ?? "Capture failed");
  }
  preview.errors.push(...errors.slice(0, 10).map(message => phase + " · " + message.slice(0, 400)));
  if (phase === "after" && execution.previewSelector) preview.checked = !!preview.after && !errors.length;
  return preview;
}
