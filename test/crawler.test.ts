import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { crawl } from "../src/core/discovery/crawler.ts";
import {
  createProject,
  createTarget,
  openDatabase,
  saveArtifacts,
  startSession,
} from "../src/core/db/index.ts";

const LAB = { localScope: true, localScopeReason: "Home lab server, owner authorized." };

const CSS = `
  :root { --brand: #477DAF; }
  body { font-family: Inter, sans-serif; }
  .card { background: url("/bg.png"); }
  #main { display: grid; }
  @media (min-width: 600px) { .card { padding: 16px; } }
`;

const JS = `
  import React from "react";
  const routes = ["/settings", "/users/profile"];
  function UserCard() { return null; }
  //# sourceMappingURL=/app.js.map
`;

async function startCrawlServer() {
  const hits: string[] = [];

  const server = createServer((request, response) => {
    const path = request.url ?? "/";
    hits.push(path);

    if (path === "/about") {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<!doctype html><html><head><title>About</title></head><body>About</body></html>");
      return;
    }

    if (path === "/app.css") {
      response.writeHead(200, { "content-type": "text/css" });
      response.end(CSS);
      return;
    }

    if (path === "/app.js") {
      response.writeHead(200, { "content-type": "application/javascript" });
      response.end(JS);
      return;
    }

    if (path === "/manifest.webmanifest") {
      response.writeHead(200, { "content-type": "application/manifest+json" });
      response.end(JSON.stringify({ name: "Crawl Demo", icons: [{ src: "/icon.png" }] }));
      return;
    }

    if (path === "/logo.png" || path === "/icon.png") {
      response.writeHead(200, { "content-type": "image/png" });
      response.end("png");
      return;
    }

    response.writeHead(200, { "content-type": "text/html" });
    response.end(`<!doctype html><html><head>
      <title>Home</title>
      <link rel="stylesheet" href="/app.css">
      <link rel="manifest" href="/manifest.webmanifest">
      <script src="/app.js"></script>
    </head><body>
      <a href="/about">About</a>
      <a href="/dashboard">Dashboard</a>
      <a href="http://169.254.169.254/latest/meta-data/">Metadata</a>
      <img src="/logo.png">
    </body></html>`);
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;

  return {
    base: `http://127.0.0.1:${port}`,
    hits,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function startJsServer() {
  const hits: string[] = [];

  const server = createServer((request, response) => {
    const path = request.url ?? "/";
    hits.push(path);

    if (path === "/app.js") {
      response.writeHead(200, { "content-type": "application/javascript" });
      response.end('const routes = ["/settings", "/users/profile", "/app.js"];');
      return;
    }

    if (path === "/settings" || path === "/users/profile") {
      // Same body under two URLs, so the second read is a duplicate state.
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<!doctype html><html><head><title>Settings</title></head><body>Settings</body></html>");
      return;
    }

    response.writeHead(200, { "content-type": "text/html" });
    response.end(
      `<!doctype html><html><head><title>Home</title><script src="/app.js"></script></head><body>Home</body></html>`,
    );
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;

  return {
    base: `http://127.0.0.1:${port}`,
    hits,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test("crawl in JavaScript mode queues and fetches route candidates", async () => {
  const app = await startJsServer();

  try {
    const result = await crawl(app.base, {
      ...LAB,
      mode: "js",
      maxPages: 10,
      limiterPerMinute: 100,
    });

    assert.equal(result.mode, "js");

    // The route candidates found in the bundle joined the queue and were read.
    assert.ok(app.hits.includes("/settings"));
    assert.ok(app.hits.includes("/users/profile"));

    const settings = result.pages.find((page) => page.url === `${app.base}/settings`);
    assert.ok(settings !== undefined);
    assert.notEqual(settings.duplicate, true);

    // The same content under another URL is recorded once, as a duplicate.
    const profile = result.pages.find((page) => page.url === `${app.base}/users/profile`);
    assert.ok(profile !== undefined);
    assert.equal(profile.duplicate, true);
    assert.ok((result.duplicates ?? 0) >= 1);
  } finally {
    await app.close();
  }
});

test("crawl discovers routes, resources and components", async () => {
  const app = await startCrawlServer();

  try {
    const result = await crawl(app.base, {
      ...LAB,
      maxDepth: 2,
      maxPages: 10,
      sameOriginOnly: false,
      limiterPerMinute: 100,
    });

    assert.ok(result.pages.some((page) => page.url === `${app.base}/`));
    assert.ok(result.pages.some((page) => page.url === `${app.base}/about`));
    assert.ok(app.hits.includes("/about"));

    const observedAbout = result.routes.find(
      (route) => route.path === "/about" && route.source === "html-link",
    );
    assert.ok(observedAbout !== undefined);
    assert.equal(observedAbout.observed, true);

    const inferredSettings = result.routes.find(
      (route) => route.path === "/settings" && route.source === "js-route",
    );
    assert.ok(inferredSettings !== undefined);
    assert.equal(inferredSettings.observed, false);
    assert.equal(inferredSettings.confidence, "inferred");

    const css = result.resources.find((resource) => resource.url.endsWith("/app.css"));
    assert.ok(css !== undefined);
    assert.equal(css.kind, "css");
    assert.ok((css.bytes ?? 0) > 0);
    assert.match(css.sha256 ?? "", /^[a-f0-9]{64}$/);

    assert.ok(result.resources.some((resource) => resource.kind === "js"));
    assert.ok(result.resources.some((resource) => resource.kind === "manifest"));
    assert.ok(result.resources.some((resource) => resource.kind === "sourcemap"));

    assert.ok(result.components.some((component) => component.name === "card" && component.origin === "css-class"));
    assert.ok(
      result.components.some((component) => component.name === "UserCard" && component.origin === "js-identifier"),
    );
    assert.ok(result.relationships.length > 0);
    assert.ok(result.errors.some((error) => /cloud metadata/i.test(error.message)));
    assert.ok(!app.hits.some((hit) => hit.includes("meta-data")));
  } finally {
    await app.close();
  }
});

test("crawl output saves to a fresh in-memory database", async () => {
  const app = await startCrawlServer();
  const opened = await openDatabase();

  try {
    const result = await crawl(app.base, { ...LAB, maxPages: 5, limiterPerMinute: 100 });

    const project = await createProject(opened.db, "Crawl project");
    const target = await createTarget(opened.db, {
      projectId: project.project_id,
      targetUrl: app.base,
      targetDomain: "127.0.0.1",
      localScope: true,
      localScopeReason: LAB.localScopeReason,
    });
    const session = await startSession(opened.db, target.target_id);
    const saved = await saveArtifacts(opened.db, session.session_id, result);

    assert.ok(saved.routes > 0);
    assert.ok(saved.resources > 0);
    assert.ok(saved.components > 0);

    const routes = await opened.db.query<{ count: string }>("select count(*)::text as count from route");
    const resources = await opened.db.query<{ count: string }>("select count(*)::text as count from resource");
    const components = await opened.db.query<{ count: string }>("select count(*)::text as count from component");

    assert.equal(routes.rows[0].count, String(result.routes.length));
    assert.equal(resources.rows[0].count, String(result.resources.length));
    assert.equal(components.rows[0].count, String(result.components.length));
  } finally {
    await opened.db.close();
    await app.close();
  }
});
