import assert from "node:assert/strict";
import test from "node:test";

import { buildArchitectureMap, buildEvidenceIndex } from "../src/core/evidence/index.ts";
import type { CrawlResult } from "../src/core/discovery/crawler.ts";

test("evidence index assigns stable ids and links route, resource, endpoint, finding, technology, and source records", () => {
  const crawl: CrawlResult = {
    pages: [],
    routes: [{ path: "/admin", depth: 0, parentPath: null, observed: true, source: "html-link", confidence: "observed" }],
    resources: [{ url: "https://example.test/app.js", kind: "js", contentType: "text/javascript", bytes: 42, sha256: "abc" }],
    components: [{ name: "AdminPanel", origin: "js-identifier", sourceResourceUrl: "https://example.test/app.js", confidence: "inferred" }],
    relationships: [{ fromRef: "/admin", toRef: "https://example.test/app.js", kind: "route->resource", evidence: "HTML reference" }],
    findings: [{ category: "exposure", severity: "low", title: "Public config", detail: null, evidence: "sample", redacted: false, reveal: null, sourceUrl: "https://example.test/app.js" }],
    checks: [], blocked: [], errors: [],
    endpoints: [{ url: "/api/admin", method: "GET", kind: "api", sourceUrl: "https://example.test/app.js", evidence: "fetch call" }],
    trackers: [{ name: "Sentry", category: "monitoring", evidence: "Sentry.init", sourceUrl: "https://example.test/app.js", line: 9, matchedText: "Sentry.init(", context: "Sentry.init({})", confidence: "inferred" }],
    sourceMaps: [{ mapUrl: "https://example.test/app.js.map", sources: ["src/Admin.tsx"], components: [], routes: [] }],
  };
  const index = buildEvidenceIndex(crawl, [{ name: "React", category: "framework", confidence: "observed", evidence: ["ReactDOM marker"] }]);
  assert.ok(index.some((record) => record.id === "route:/admin"));
  assert.ok(index.some((record) => record.id === "technology:React"));
  assert.ok(index.some((record) => record.id === "tracker:Sentry:https://example.test/app.js"));
  assert.equal(index.find((record) => record.kind === "source")?.confidence, "reconstructed");
  const map = buildArchitectureMap(index);
  assert.ok(map.edges.some((edge) => edge.from === "route:/admin" && edge.to === "resource:https://example.test/app.js"));
  assert.ok(map.edges.some((edge) => edge.kind === "resource-endpoint"));
  assert.ok(map.edges.some((edge) => edge.kind === "resource-tracker"));
});
