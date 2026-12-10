/**
 * Map wiring counter-check (Phase 2 wiring).
 *
 * The desktop app crawls through the Electron shell; the views draw the tree,
 * the 2D graph and the 3D view from the same RouteNode objects. This test
 * crawls a small server with the browser path, then walks the crawl output
 * through the same pure functions the three map views use, so a break in the
 * chain (crawl -> tree -> graph -> 2D/3D) fails here.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { crawlInBrowser } from "../src/ui/crawlBrowser.ts";
import { buildRouteTree, flattenTree, toGraph } from "../src/core/structure/hierarchy.ts";
import { layoutLayers } from "../src/core/structure/graph.ts";
import { layout3d } from "../src/core/structure/graph3d.ts";

const LAB = { localScope: true, localScopeReason: "Home lab server, owner authorized." };

const JS = 'const routes = ["/settings", "/users/profile"];';

function startServer() {
  const server = createServer((request, response) => {
    const path = request.url ?? "/";

    if (path === "/about") {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<!doctype html><html><head><title>About</title></head><body>About</body></html>");
      return;
    }

    if (path === "/app.js") {
      response.writeHead(200, { "content-type": "application/javascript" });
      response.end(JS);
      return;
    }

    response.writeHead(200, { "content-type": "text/html" });
    response.end(`<!doctype html><html><head>
      <title>Home</title>
      <script src="/app.js"></script>
    </head><body>
      <a href="/about">About</a>
      <a href="/contact">Contact</a>
    </body></html>`);
  });

  return new Promise<{ base: string; close: () => Promise<void> }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as AddressInfo).port;
      resolve({
        base: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

test("the crawl output feeds the tree, the 2D graph and the 3D view", async () => {
  const app = await startServer();

  try {
    const crawl = await crawlInBrowser(app.base, {
      ...LAB,
      maxDepth: 2,
      maxPages: 10,
      fetchImpl: fetch,
    });

    // The crawl reached the linked page and recorded it as observed.
    assert.ok(crawl.pages.some((page) => page.url === `${app.base}/`));
    assert.ok(crawl.pages.some((page) => page.url === `${app.base}/about`));
    const observedAbout = crawl.routes.find((route) => route.path === "/about" && route.source === "html-link");
    assert.ok(observedAbout !== undefined);
    assert.equal(observedAbout.observed, true);
    assert.equal(observedAbout.confidence, "observed");

    // A route that only the JavaScript named stays inferred.
    const inferredSettings = crawl.routes.find((route) => route.path === "/settings" && route.source === "js-route");
    assert.ok(inferredSettings !== undefined);
    assert.equal(inferredSettings.observed, false);
    assert.equal(inferredSettings.confidence, "inferred");

    // Tree: the root "/" is the single top node, the same one Structure draws.
    const tree = buildRouteTree(crawl.routes);
    assert.equal(tree.path, "/");
    const segments = tree.children.map((node) => node.segment);
    assert.ok(segments.includes("about"));
    assert.ok(segments.includes("settings"));
    assert.equal(tree.observed, true);

    // Every drawn node carries a confidence word, never a bare guess.
    for (const node of flattenTree(tree)) {
      assert.ok(["observed", "reconstructed", "partial", "inferred", "unavailable"].includes(node.confidence));
    }

    // 2D graph: same nodes as the tree, connected by parent edges.
    const graph = toGraph(tree);
    assert.deepEqual(
      graph.nodes.map((node) => node.path).sort(),
      flattenTree(tree).map((node) => node.path).sort(),
    );
    assert.ok(graph.edges.some((edge) => edge.from === "/" && edge.to === "/about"));

    const positions2d = layoutLayers(graph.nodes, graph.edges, { width: 720, layerHeight: 100, padding: 50 });
    assert.equal(positions2d.length, graph.nodes.length);
    for (const position of positions2d) {
      assert.ok(Number.isFinite(position.x) && Number.isFinite(position.y));
    }

    // 3D view: one placement for every graph node, deeper nodes never larger.
    const positions3d = layout3d(graph.nodes, { width: 720, depthGap: 90, padding: 60 });
    assert.equal(positions3d.length, graph.nodes.length);
    const root = positions3d.find((position) => position.id === "/");
    const settings = positions3d.find((position) => position.id === "/settings");
    assert.ok(root !== undefined && settings !== undefined);
    assert.ok(settings.scale <= root.scale);
  } finally {
    await app.close();
  }
});

test("a blocked target yields an empty map with one error and a lone root", async () => {
  const crawl = await crawlInBrowser("http://169.254.169.254/latest/meta-data/", LAB);

  assert.equal(crawl.pages.length, 0);
  assert.equal(crawl.routes.length, 0);
  assert.ok(crawl.errors.length > 0);

  const tree = buildRouteTree(crawl.routes);
  assert.equal(tree.path, "/");
  assert.equal(tree.children.length, 0);
});
