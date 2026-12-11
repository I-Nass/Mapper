import test from "node:test";
import assert from "node:assert/strict";

import {
  extractApiEndpoints,
  parseRobotsTxt,
  parseSitemapXml,
  parseSourceMap,
} from "../src/core/discovery/index.ts";
import { analyseExposure } from "../src/core/exposure/detect.ts";
import { detectTechnologies } from "../src/core/technology/detect.ts";
import { buildModel } from "../src/core/visual/buildModel.ts";

test("parseRobotsTxt extracts Allow/Disallow paths and Sitemap URLs", () => {
  const parsed = parseRobotsTxt(`
User-agent: *
Disallow: /admin/
Allow: /public/docs
Sitemap: https://example.com/sitemap.xml
`);
  assert.deepEqual(parsed.paths, ["/admin/", "/public/docs"]);
  assert.deepEqual(parsed.sitemaps, ["https://example.com/sitemap.xml"]);
});

test("parseSitemapXml extracts URLs and nested sitemaps", () => {
  const parsed = parseSitemapXml(`
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/about</loc></url>
  <url><loc><![CDATA[https://example.com/pricing]]></loc></url>
</urlset>
`);
  assert.deepEqual(parsed.urls, ["https://example.com/about", "https://example.com/pricing"]);
});

test("extractApiEndpoints finds fetch, axios, WebSocket, and form endpoints", () => {
  const endpoints = extractApiEndpoints({
    sourceUrl: "https://example.com/app.js",
    forms: [{ action: "/login", method: "post" }],
    js: `
      fetch("/api/users", { method: "POST" });
      axios.get("/v1/profile");
      new WebSocket("wss://example.com/ws");
      const gql = "/graphql";
    `,
  });

  assert.ok(endpoints.some((e) => e.kind === "form" && e.method === "POST" && e.url === "/login"));
  assert.ok(endpoints.some((e) => e.kind === "api" && e.method === "POST" && e.url === "/api/users"));
  assert.ok(endpoints.some((e) => e.kind === "api" && e.method === "GET" && e.url === "/v1/profile"));
  assert.ok(endpoints.some((e) => e.kind === "websocket" && e.url === "wss://example.com/ws"));
  assert.ok(endpoints.some((e) => e.kind === "graphql" && e.url === "/graphql"));
});

test("parseSourceMap unpacks sources, components, and file-based routes", () => {
  const unpacked = parseSourceMap(
    JSON.stringify({
      version: 3,
      sources: [
        "webpack:///./src/components/UserCard.tsx",
        "webpack:///./src/pages/admin/users.tsx",
        "webpack:///./node_modules/react/index.js",
      ],
      sourcesContent: ["export function UserCard() { return '/settings/billing'; }"],
    }),
    "https://example.com/app.js.map",
  );

  assert.ok(unpacked !== null);
  assert.ok(unpacked.components.includes("UserCard"));
  assert.ok(unpacked.routes.includes("/admin/users"));
  assert.ok(unpacked.routes.includes("/settings/billing"));
  assert.ok(!unpacked.sources.some((s) => s.includes("node_modules")));
});

test("analyseExposure checks security header posture when headers are present", () => {
  const findings = analyseExposure({
    resources: [],
    bodies: new Map(),
    headers: {
      "content-type": "text/html",
      "access-control-allow-origin": "*",
    },
  });

  assert.ok(findings.some((f) => f.category === "security-header" && f.title.includes("Content-Security-Policy")));
  assert.ok(findings.some((f) => f.category === "security-header" && f.title.includes("Wildcard CORS")));
});

test("detectTechnologies identifies expanded frameworks, build tools, and auth providers", () => {
  const matches = detectTechnologies({
    html: `<astro-island></astro-island>`,
    js: `import { __vite_preload } from "vite"; const auth = "@supabase/supabase-js";`,
    css: `:root { --tw-ring-offset-width: 0px; }`,
  });

  const names = matches.map((m) => m.name);
  assert.ok(names.includes("Astro"));
  assert.ok(names.includes("Vite"));
  assert.ok(names.includes("Tailwind CSS"));
  assert.ok(names.includes("Supabase Auth"));
});

test("buildModel extracts fontFamilies, fontSizes, and spacingTokens", () => {
  const model = buildModel({
    title: "Test",
    html: "<main>Hello</main>",
    css: `:root { --color-bg: #fff; --space-md: 16px; } body { font-family: "Inter", sans-serif; font-size: 1rem; }`,
  });

  assert.ok(model.fontFamilies.includes("Inter"));
  assert.ok(model.fontSizes.includes("1rem"));
  assert.equal(model.spacingTokens["--space-md"], "16px");
});

import { isPathInScope, matchesPathGlob } from "../src/core/discovery/modes.ts";
import { exportEndpointsBurpZap, exportEndpointsOpenApi } from "../src/core/discovery/exportEndpoints.ts";
import { buildRouteTree, toGraph } from "../src/core/structure/hierarchy.ts";
import { layoutLayers } from "../src/core/structure/graph.ts";
import { exportGraphSvg, exportTreeJson, exportTreeMermaid } from "../src/core/structure/export.ts";
import { renderSarifReport } from "../src/core/report/sarif.ts";
import { renderMarkdownReport } from "../src/core/report/markdown.ts";
import { diffSnapshots } from "../src/core/db/history.ts";

test("isPathInScope honours include and exclude path globs", () => {
  assert.equal(matchesPathGlob("/static/app.js", "/static/*"), true);
  assert.equal(isPathInScope("/app/dashboard", ["/app/*"], ["/logout"]), true);
  assert.equal(isPathInScope("/logout", ["/app/*"], ["/logout"]), false);
  assert.equal(isPathInScope("/other", ["/app/*"], undefined), false);
});

test("exportTreeMermaid, exportTreeJson, and exportGraphSvg produce valid outputs", () => {
  const tree = buildRouteTree([
    { path: "/", depth: 0, parentPath: null, observed: true, source: "html-link", confidence: "observed" },
    { path: "/admin", depth: 1, parentPath: "/", observed: false, source: "robots", confidence: "inferred" },
  ]);
  const mermaid = exportTreeMermaid(tree);
  assert.ok(mermaid.startsWith("flowchart TD"));
  assert.ok(mermaid.includes("/admin (inferred)"));

  const json = JSON.parse(exportTreeJson(tree)) as { path: string };
  assert.equal(json.path, "/");

  const graph = toGraph(tree);
  const svg = exportGraphSvg(graph, layoutLayers(graph.nodes, graph.edges));
  assert.ok(svg.startsWith("<svg "));
  assert.ok(svg.includes("</svg>"));
});

test("exportEndpointsOpenApi and exportEndpointsBurpZap format endpoints cleanly", () => {
  const eps = [
    { url: "/api/users", method: "GET", kind: "api" as const, sourceUrl: "https://example.com/app.js", evidence: "fetch" },
    { url: "/login", method: "POST", kind: "form" as const, sourceUrl: "https://example.com/", evidence: "<form>" },
  ];
  const spec = JSON.parse(exportEndpointsOpenApi("https://example.com", eps)) as {
    openapi: string;
    paths: Record<string, Record<string, unknown>>;
  };
  assert.equal(spec.openapi, "3.0.3");
  assert.ok(spec.paths["/api/users"]?.get !== undefined);

  const burp = exportEndpointsBurpZap("https://example.com", eps);
  assert.ok(burp.includes("GET https://example.com/api/users"));
  assert.ok(burp.includes("POST https://example.com/login"));
});

test("renderSarifReport and renderMarkdownReport produce structured exports", () => {
  const input = {
    target: { url: "https://example.com" },
    session: { startedAt: "2026-12-10T00:00:00Z" },
    scope: { enabled: false, policyVersion: "2026-01" },
    artifacts: {
      routes: [{ path: "/", observed: true, confidence: "observed" }],
      resources: [],
      technologies: [{ name: "React" }],
      reconstructions: [],
      findings: [
        { category: "secret-like", severity: "high", title: "Possible AWS access key", evidence: "[redacted:12345678]", redacted: true },
      ],
    },
  };

  const sarif = JSON.parse(renderSarifReport(input)) as { version: string; runs: Array<{ results: unknown[] }> };
  assert.equal(sarif.version, "2.1.0");
  assert.equal(sarif.runs[0].results.length, 1);

  const md = renderMarkdownReport(input, {
    engagementTitle: "Custom Recon",
    assessor: "Analyst",
    executiveSummary: "Summary text",
  });
  assert.ok(md.includes("# Custom Recon"));
  assert.ok(md.includes("Summary text"));
  assert.ok(md.includes("[HIGH] Possible AWS access key"));
});

test("diffSnapshots tracks added and removed components", () => {
  const diff = diffSnapshots(
    { routes: ["/"], resources: [], technologies: [], findings: [], components: ["Header"] },
    { routes: ["/", "/app"], resources: [], technologies: [], findings: [], components: ["Header", "Sidebar"] },
  );
  assert.deepEqual(diff.addedRoutes, ["/app"]);
  assert.deepEqual(diff.addedComponents, ["Sidebar"]);
});
