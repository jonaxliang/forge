import { serveStatic } from "@hono/node-server/serve-static";
import { type Hono, type Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

function findForgeCliReleasePath(releaseAssetsRoot: string) {
  if (!existsSync(releaseAssetsRoot)) {
    return null;
  }

  const platformName = getPlatformName();
  const preferredPath = join(`forgecli-${platformName}`, "forgecli");

  if (existsSync(join(releaseAssetsRoot, preferredPath))) {
    return preferredPath;
  }

  const fallbackDirectory = readdirSync(releaseAssetsRoot, {
    withFileTypes: true
  })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith("forgecli-"))
    .map((entry) => entry.name)
    .sort()
    .find((directory) => existsSync(join(releaseAssetsRoot, directory, "forgecli")));

  return fallbackDirectory ? join(fallbackDirectory, "forgecli") : null;
}

function serveReleaseAsset(
  c: Context,
  releaseAssetsRoot: string,
  assetPath: string
) {
  const absolutePath = join(releaseAssetsRoot, assetPath);
  const relativePath = relative(releaseAssetsRoot, absolutePath);

  if (
    relativePath === "" ||
    relativePath.startsWith("..") ||
    !existsSync(absolutePath)
  ) {
    return c.text("release asset not found", 404);
  }

  const fileStat = statSync(absolutePath);

  if (!fileStat.isFile()) {
    return c.text("release asset not found", 404);
  }

  return c.body(readFileSync(absolutePath), 200, {
    "content-type": "application/octet-stream"
  });
}

function getPlatformName() {
  const osName = process.platform === "darwin" ? "macos" : process.platform;

  return `${osName}-${process.arch}`;
}

const forgeAuthCookieName = "forge_auth";

function isRequestAuthorized(
  c: Context,
  expectedToken: string,
  { allowCookie }: { allowCookie: boolean }
) {
  const authorization = c.req.header("authorization") ?? "";
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authorization);
  const suppliedToken =
    bearerMatch?.[1]?.trim() ||
    (allowCookie ? getCookie(c, forgeAuthCookieName) : undefined) ||
    "";

  return secureTokenEquals(suppliedToken, expectedToken);
}

function secureTokenEquals(suppliedToken: string, expectedToken: string) {
  if (!suppliedToken || !expectedToken) {
    return false;
  }

  const supplied = Buffer.from(suppliedToken);
  const expected = Buffer.from(expectedToken);

  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function unauthorized(c: Context) {
  c.header("www-authenticate", 'Bearer realm="Forge"');

  return c.json({ error: "Unauthorized" }, 401);
}

export function registerApiAccess(app: Hono, requireApiToken: boolean, normalizedApiToken: string) {
  app.use("/api/*", async (c, next) => {
    const path = c.req.path;

    if (
      path === "/api/health" ||
      path === "/health" ||
      /^\/(?:api\/)?triggers\/[^/]+\/webhook$/.test(path)
    ) {
      await next();
      return;
    }

    if (
      !requireApiToken ||
      isRequestAuthorized(c, normalizedApiToken, { allowCookie: true })
    ) {
      await next();
      return;
    }

    return unauthorized(c);
  });
}

export function registerWebRoutes(app: Hono, requireApiToken: boolean, normalizedApiToken: string, releaseAssetsRoot?: string, webAssetsRoot?: string) {
  if (requireApiToken) {
    app.get("/auth", (c) => {
      c.header("cache-control", "no-store");
      c.header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'");
      c.header("x-frame-options", "DENY");

      return c.html(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Authenticate to Forge</title>
    <style>
      body { background: #f7f8f7; color: #202624; font: 14px system-ui, sans-serif; margin: 0; }
      main { background: white; border: 1px solid #d9dfdc; border-radius: 14px; margin: 12vh auto; max-width: 360px; padding: 24px; }
      h1 { font-size: 18px; margin: 0 0 20px; }
      label { display: block; font-weight: 600; margin-bottom: 8px; }
      input { border: 1px solid #aeb8b3; border-radius: 8px; box-sizing: border-box; font: inherit; padding: 10px; width: 100%; }
      button { background: #0f766e; border: 0; border-radius: 8px; color: white; font: inherit; font-weight: 600; margin-top: 16px; padding: 10px 14px; width: 100%; }
    </style>
  </head>
  <body>
    <main>
      <h1>Authenticate to Forge</h1>
      <form method="post">
        <label for="token">API token</label>
        <input id="token" name="token" type="password" autocomplete="current-password" required>
        <button type="submit">Continue</button>
      </form>
    </main>
  </body>
</html>`);
    });
    app.post("/auth", async (c) => {
      const form = await c.req.formData().catch(() => null);
      const token = form?.get("token");

      if (
        typeof token !== "string" ||
        !secureTokenEquals(token, normalizedApiToken)
      ) {
        return c.text("Invalid Forge API token", 401);
      }

      setCookie(c, forgeAuthCookieName, normalizedApiToken, {
        httpOnly: true,
        maxAge: 60 * 60 * 8,
        path: "/",
        sameSite: "Strict",
        secure: new URL(c.req.url).protocol === "https:"
      });

      const preferredLanding =
        getCookie(c, "forge_last_mode") === "tasks" ? "/tasks" : "/main";
      return c.redirect(preferredLanding, 303);
    });
  }

  if (releaseAssetsRoot) {
    app.get("/release/forgecli", (c) => {
      const forgeCliReleasePath = findForgeCliReleasePath(releaseAssetsRoot);

      if (!forgeCliReleasePath) {
        return c.text("forgecli release not found", 404);
      }

      return serveReleaseAsset(c, releaseAssetsRoot, forgeCliReleasePath);
    });
    app.get("/release/*", (c) => {
      const assetPath = c.req.path.replace(/^\/release\/?/, "");

      return serveReleaseAsset(c, releaseAssetsRoot, assetPath);
    });
  }

  if (webAssetsRoot) {
    app.get("/", (c) =>
      c.redirect(getCookie(c, "forge_last_mode") === "tasks" ? "/tasks" : "/main")
    );
    app.use(
      "*",
      serveStatic({
        root: webAssetsRoot,
        rewriteRequestPath: (path) => path
      })
    );
    app.get("*", async (c, next) =>
      serveStatic({ path: "index.html", root: webAssetsRoot })(c, next)
    );
  }
}
