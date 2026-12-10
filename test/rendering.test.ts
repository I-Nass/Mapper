import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { classifyRendering, summariseRendering } from "../src/core/rendering/classify.ts";
import { crawl } from "../src/core/discovery/crawler.ts";

const SHELL =
  '<!doctype html><html><head><title>App</title><script src="/app.js"></script></head>' +
  '<body><div id="root"></div></body></html>';

const HYBRID =
  '<!doctype html><html><head><title>Shop</title></head><body>' +
  '<div id="__next">' +
  Array.from({ length: 30 }, (_, index) => `<p>Product ${index} with a reasonably long description of an item.</p>`).join("") +
  '</div><script id="__NEXT_DATA__" type="application/json">{"props":{}}</script>' +
  '<script src="/_next/static/app.js"></script></body></html>';

const STATIC =
  '<!doctype html><html><head><title>Docs</title></head><body>' +
  Array.from({ length: 30 }, (_, index) => `<p>Paragraph ${index} of a long, pre-written documentation page.</p>`).join("") +
  "</body></html>";

test("an empty mount point with scripts is client-side rendering", () => {
  const result = classifyRendering({ html: SHELL });
  assert.equal(result.model, "csr");
  assert.equal(result.confidence, "observed");
  assert.equal(result.hydrationMarkers.length, 0);
});

test("server markup beside hydration data is hybrid rendering", () => {
  const result = classifyRendering({ html: HYBRID });
  assert.equal(result.model, "hybrid");
  assert.ok(result.hydrationMarkers.includes("Next.js data payload"));
  assert.ok(result.evidence.some((line) => /hydrat/i.test(line)));
});

test("server markup with no scripts is reported as static generation", () => {
  const result = classifyRendering({ html: STATIC });
  assert.equal(result.model, "static");
  assert.equal(result.confidence, "inferred");
});

test("server markup with scripts and no hydration data is an SSR estimate", () => {
  const result = classifyRendering({
    html:
      '<!doctype html><html><head><title>Blog</title><script src="/app.js"></script></head><body>' +
      Array.from({ length: 30 }, (_, index) => `<p>Server rendered post number ${index} with body text.</p>`).join("") +
      "</body></html>",
  });
  assert.equal(result.model, "ssr");
  assert.equal(result.confidence, "inferred");
});

test("an empty body yields an unavailable classification", () => {
  const result = classifyRendering({ html: "   " });
  assert.equal(result.model, "unknown");
  assert.equal(result.confidence, "unavailable");
});

test("the summary reports the dominant model and flags a mix", () => {
  const perRoute = {
    "/": classifyRendering({ html: SHELL }),
    "/a": classifyRendering({ html: HYBRID }),
    "/b": classifyRendering({ html: HYBRID }),
  };
  const summary = summariseRendering(perRoute);
  assert.equal(summary.model, "hybrid");
  assert.equal(summary.mixed, true);
  assert.equal(summary.counts.hybrid, 2);
  assert.equal(summary.counts.csr, 1);
});

async function startServer() {
  const server = createServer((request, response) => {
    const path = request.url ?? "/";
    if (path === "/static") {
      response.writeHead(200, { "content-type": "text/html" });
      response.end(STATIC);
      return;
    }
    response.writeHead(200, { "content-type": "text/html" });
    response.end(
      '<!doctype html><html><head><title>App</title><script src="/app.js"></script></head>' +
        '<body><div id="root"></div><a href="/static">Docs</a></body></html>',
    );
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test("the crawler records a rendering estimate for each fetched route", async () => {
  const app = await startServer();

  try {
    const result = await crawl(app.base, {
      localScope: true,
      localScopeReason: "Home lab server, owner authorized.",
      maxPages: 5,
      sameOriginOnly: true,
      limiterPerMinute: 100,
    });

    assert.ok(result.rendering !== undefined);
    assert.equal(result.rendering?.routes["/"]?.model, "csr");
    assert.equal(result.rendering?.routes["/static"]?.model, "static");
    assert.equal(result.rendering?.dynamic, false);

    // A dynamic pass is requested but Playwright is not installed, so it is skipped without throwing.
    const again = await crawl(app.base, {
      localScope: true,
      localScopeReason: "Home lab server, owner authorized.",
      maxPages: 1,
      dynamic: true,
      limiterPerMinute: 100,
    });
    assert.equal(again.rendering?.dynamic, false);
  } finally {
    await app.close();
  }
});
