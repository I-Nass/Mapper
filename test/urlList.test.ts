/**
 * URL-list export for another tool (Section 25.7, Phase 4).
 *
 * Burp Suite and OWASP ZAP import a plain list of URLs. This checks the builder:
 * absolute routes first, then resources, then the origin, all de-duplicated.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { buildUrlList } from "../src/core/report/urlList.ts";
import type { DiscoveredResource, DiscoveredRoute } from "../src/core/discovery/crawler.ts";

const ROUTES: DiscoveredRoute[] = [
  { path: "/", depth: 0, parentPath: null, observed: true, source: "html-link", confidence: "observed" },
  {
    path: "/dashboard",
    depth: 1,
    parentPath: "/",
    observed: true,
    source: "html-link",
    confidence: "observed",
  },
  {
    path: "/dashboard/users",
    depth: 2,
    parentPath: "/dashboard",
    observed: false,
    source: "js-route",
    confidence: "inferred",
  },
];

const RESOURCES: DiscoveredResource[] = [
  { url: "https://example.com/app.js", kind: "js", contentType: null, bytes: 10, sha256: null },
  { url: "https://example.com/app.js", kind: "js", contentType: null, bytes: 10, sha256: null },
  { url: "https://example.com/logo.png", kind: "image", contentType: null, bytes: null, sha256: null },
];

test("buildUrlList prints absolute routes, then resources, then the origin", () => {
  const list = buildUrlList({ baseUrl: "https://example.com/dashboard", routes: ROUTES, resources: RESOURCES });

  assert.deepEqual(list.split("\n"), [
    "https://example.com/",
    "https://example.com/dashboard",
    "https://example.com/dashboard/users",
    "https://example.com/app.js",
    "https://example.com/logo.png",
  ]);
});

test("buildUrlList de-duplicates repeated URLs", () => {
  const list = buildUrlList({ baseUrl: "https://example.com/", routes: ROUTES, resources: RESOURCES });
  const lines = list.split("\n");

  assert.equal(new Set(lines).size, lines.length);
  // The origin line and the root route collapse to the same URL.
  assert.equal(lines.filter((line) => line === "https://example.com/").length, 1);
  assert.equal(lines.filter((line) => line === "https://example.com/app.js").length, 1);
});

test("buildUrlList returns nothing when the base URL cannot be parsed", () => {
  assert.equal(buildUrlList({ baseUrl: "not a url", routes: [], resources: [] }), "");
});
