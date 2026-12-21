import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.js";
import { temporaryDirectories } from "./temporary-directories.js";

async function createWebAssetsRoot(files: Record<string, string>) {
  const directory = await mkdtemp(join(tmpdir(), "forge-web-assets-"));
  temporaryDirectories.push(directory);

  await Promise.all(
    Object.entries(files).map(async ([filePath, content]) => {
      const absolutePath = join(directory, filePath);
      const parentDirectory = dirname(absolutePath);

      await mkdir(parentDirectory, { recursive: true });
      await writeFile(absolutePath, content);
    })
  );

  return directory;
}

describe("GET /api/health", () => {
  it("returns the Forge server health payload", async () => {
    const app = createApp();
    const response = await app.request("/api/health");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      service: "forge",
      status: "healthy"
    });
  });

  it("keeps health public while protecting a remotely exposed API", async () => {
    const apiToken = "a-secure-forge-api-token-with-at-least-32-characters";
    const app = createApp({ apiToken, requireApiToken: true });

    expect((await app.request("/api/health")).status).toBe(200);
    expect((await app.request("/api/projects")).status).toBe(401);
    expect(
      (
        await app.request("/api/projects", {
          headers: { authorization: `Bearer ${apiToken}` }
        })
      ).status
    ).toBe(200);
  });

  it("authenticates the remote Web console with a password form and HttpOnly cookie", async () => {
    const apiToken = "a-secure-forge-api-token-with-at-least-32-characters";
    const app = createApp({ apiToken, requireApiToken: true });
    const formResponse = await app.request("/auth");

    expect(formResponse.status).toBe(200);
    await expect(formResponse.text()).resolves.toContain('type="password"');

    const authResponse = await app.request("/auth", {
      body: new URLSearchParams({ token: apiToken }),
      headers: {
        "content-type": "application/x-www-form-urlencoded"
      },
      method: "POST"
    });
    const cookie = authResponse.headers.get("set-cookie");

    expect(authResponse.status).toBe(303);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(
      (
        await app.request("/api/projects", {
          headers: { cookie: cookie!.split(";")[0]! }
        })
      ).status
    ).toBe(200);
  });
});

describe("Web console assets", () => {
  it("redirects the server root to the main Web console route", async () => {
    const webAssetsRoot = await createWebAssetsRoot({
      "index.html": "<html><body><div id=\"root\">Forge Web</div></body></html>"
    });
    const app = createApp({ webAssetsRoot });

    const response = await app.request("/");

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/main");
  });

  it("serves nested Web asset files without intercepting API routes", async () => {
    const webAssetsRoot = await createWebAssetsRoot({
      "assets/app.js": "console.log('forge web');",
      "index.html": "<html><body>Forge Web</body></html>"
    });
    const app = createApp({ webAssetsRoot });

    const assetResponse = await app.request("/assets/app.js");
    const apiResponse = await app.request("/api/projects/missing");

    expect(assetResponse.status).toBe(200);
    expect(assetResponse.headers.get("content-type")).toContain("javascript");
    await expect(assetResponse.text()).resolves.toContain("forge web");
    expect(apiResponse.status).toBe(404);
  });

  it("falls back to index.html for Web console routes", async () => {
    const webAssetsRoot = await createWebAssetsRoot({
      "index.html": "<html><body>Forge Web</body></html>"
    });
    const app = createApp({ webAssetsRoot });

    const response = await app.request("/main");

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toContain("Forge Web");
  });

  it("does not fall back to the Web console for unknown API routes", async () => {
    const webAssetsRoot = await createWebAssetsRoot({
      "index.html": "<html><body>Forge Web</body></html>"
    });
    const app = createApp({ webAssetsRoot });

    const response = await app.request("/api/projects/missing");

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "API route not found" });

    const namespaceResponse = await app.request("/api");

    expect(namespaceResponse.status).toBe(404);
    await expect(namespaceResponse.json()).resolves.toEqual({
      error: "API route not found"
    });
  });

  it("serves the forgecli release download without exposing it through the Web console fallback", async () => {
    const releaseAssetsRoot = await createWebAssetsRoot({
      "forgecli-macos-arm64/forgecli": "#!/usr/bin/env sh\necho forgecli\n"
    });
    const webAssetsRoot = await createWebAssetsRoot({
      "index.html": "<html><body>Forge Web</body></html>"
    });
    const app = createApp({ releaseAssetsRoot, webAssetsRoot });

    const downloadResponse = await app.request("/release/forgecli");
    const missingResponse = await app.request("/release/missing");

    expect(downloadResponse.status).toBe(200);
    await expect(downloadResponse.text()).resolves.toContain("echo forgecli");
    expect(missingResponse.status).toBe(404);
    await expect(missingResponse.text()).resolves.not.toContain("Forge Web");
  });
});
