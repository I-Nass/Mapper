import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { buildOfflineSandboxHtml } from "../src/core/visual/offlineClone.ts";
import { cloneSiteToTempDir, routeToFilePath, sanitizeRouteToRelSegments } from "../src/core/visual/siteClone.ts";

// Minimal valid 1x1 PNG with non-UTF-8 high bytes (0x89, 0xFF, 0xFE, etc.)
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
  0xff, 0xfe, 0xab, 0xcd,
]);

test("cloneSiteToTempDir preserves binary PNG bytes without UTF-8 corruption and rewrites HTML/CSS/srcset", async () => {
  const server = createServer((req, res) => {
    const url = req.url ?? "/";
    if (url === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(`<!doctype html>
<html>
<head>
  <link rel="stylesheet" href="/app.css">
  <link rel="preload" as="script" href="/bundle.js">
  <style>.hero { background-image: url('/img/logo.png'); }</style>
</head>
<body>
  <a href="http://127.0.0.1:${(server.address() as { port: number }).port}">Home</a>
  <a href="/v1.0/docs">Docs</a>
  <img src="/img/logo.png" srcset="/img/logo.png 1x, /img/logo.png 2x" alt="logo">
  <div style="background-image: url('/img/logo.png')">Box</div>
  <script>alert('should be stripped')</script>
</body>
</html>`);
      return;
    }
    if (url === "/v1.0/docs") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end("<html><body><h1>Version 1.0 Docs</h1></body></html>");
      return;
    }
    if (url === "/app.css") {
      res.writeHead(200, { "content-type": "text/css; charset=utf-8" });
      res.end("body { background: url('/img/logo.png'); color: #111; }");
      return;
    }
    if (url === "/img/logo.png") {
      res.writeHead(200, { "content-type": "image/png" });
      res.end(PNG_BYTES);
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const origin = `http://127.0.0.1:${port}`;
  let tempDir: string | null = null;

  try {
    const manifest = await cloneSiteToTempDir({
      startUrl: origin,
      targetRoute: "/",
      routes: ["/", "/v1.0/docs"],
      localScope: true,
      localScopeReason: "unit test local clone",
      maxPages: 4,
    });
    tempDir = manifest.tempDir;

    assert.deepEqual(manifest.clonedRoutes.sort(), ["/", "/v1.0/docs"]);
    // Should download app.css + logo.png, NOT preload as="script"
    assert.equal(manifest.assetCount, 2);

    const indexHtml = readFileSync(routeToFilePath(tempDir, "/"), "utf8");
    assert.ok(!indexHtml.includes("alert('should be stripped')"), "strips page scripts");
    assert.ok(indexHtml.includes('data-mapper-clone-bridge="1"'), "injects bridge script");
    assert.ok(indexHtml.includes('href="/"'), "rewrites bare origin link to / instead of empty string");
    assert.match(indexHtml, /src="\/_assets\/[a-f0-9]+\.png"/, "rewrites img src");
    assert.match(indexHtml, /srcset="\/_assets\/[a-f0-9]+\.png 1x, \/_assets\/[a-f0-9]+\.png 2x"/, "rewrites srcset");
    assert.match(indexHtml, /background-image:\s*url\('\/_assets\/[a-f0-9]+\.png'\)/, "rewrites inline style and <style>");

    // Verify PNG binary bytes are 100% lossless!
    const pngMatch = /\/_assets\/([a-f0-9]+\.png)/.exec(indexHtml);
    assert.ok(pngMatch, "finds local png filename");
    const savedPng = readFileSync(join(tempDir, "_assets", pngMatch[1]));
    assert.deepEqual(savedPng, PNG_BYTES, "saved PNG matches original bytes losslessly");

    // Verify dotted route file path exists
    const docsPath = routeToFilePath(tempDir, "/v1.0/docs");
    assert.ok(existsSync(docsPath), "dotted route saved under index.html");
    assert.deepEqual(sanitizeRouteToRelSegments("/user@info/v1.0"), ["user_info", "v1.0"]);
  } finally {
    server.close();
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  }
});

test("cloneSiteToTempDir supports preRenderedPages and detects empty SPA shells", async () => {
  let tempDir: string | null = null;
  try {
    const manifest = await cloneSiteToTempDir({
      startUrl: "http://127.0.0.1:1",
      targetRoute: "/",
      preRenderedPages: {
        "/": '<!doctype html><html><head><title>SPA</title></head><body><div id="root"></div></body></html>',
      },
      localScope: true,
      localScopeReason: "unit test pre-rendered SPA",
      maxPages: 1,
    });
    tempDir = manifest.tempDir;
    assert.equal(manifest.usedElectronRender, true);
    assert.equal(manifest.spaShellDetected, true);
    assert.deepEqual(manifest.clonedRoutes, ["/"]);
  } finally {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  }
});

test("buildOfflineSandboxHtml strips external stylesheet links, adds SPA notice, and includes computed styles bridge", () => {
  const html = buildOfflineSandboxHtml({
    title: "SPA App",
    baseUrl: "https://example.com/",
    html: '<html><head><base href="/sub/"><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div></body></html>',
    css: "body { color: #111; }",
  });
  assert.ok(!html.includes("<base "), "strips <base> tag");
  assert.ok(!html.includes('href="/app.css"'), "strips external stylesheet link");
  assert.ok(html.includes("Client-rendered SPA shell detected"), "adds SPA explanation banner");
  assert.ok(html.includes("window.getComputedStyle"), "includes computed style capture in inspector bridge");
});
