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

test("analyseExposure records exact sourceUrl, line, column and filters UI password validation strings", () => {
  const findings = analyseExposure({
    resources: [{ url: "https://example.com/static/js/main.js", kind: "js" }],
    bodies: new Map([
      [
        "https://example.com/static/js/main.js",
        'const msg = { password: "Current password is required" };\nconst staging = "https://staging.example.com/api";',
      ],
    ]),
  });

  assert.ok(!findings.some((f) => f.category === "secret-like"));
  const staging = findings.find((f) => f.title === "Internal or staging URL reference");
  assert.ok(staging !== undefined);
  assert.equal(staging.sourceUrl, "https://example.com/static/js/main.js");
  assert.equal(staging.line, 2);
  assert.equal(staging.column, 18);
});

test("analyseExposure detects 20+ passive test-remnant and posture patterns with locations", () => {
  const jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";
  const jsBody = [
    `const jwt = "${jwt}";`,
    `const db = "postgres://admin:pass@db.internal:5432/app";`,
    `const hook = "https://hooks.slack.com/services/T00000000/B00000000/XXXXXXXXXXXXXXXXXXXXXXXX";`,
    `const dsn = "https://0123456789abcdef0123456789abcdef@o123.ingest.sentry.io/456";`,
    `const bucket = "https://my-staging-bucket.s3.amazonaws.com/assets";`,
    `const env = { NEXT_PUBLIC_DEBUG: "true", enableMockAuth: true };`,
    `const docs = "/swagger.json";`,
    `// at Object.<anonymous> (/app/server.js:12:4)`,
    `const contact = "qa@mailinator.com";`,
  ].join("\n");

  const htmlBody = `<script src="https://cdn.example.com/lib.js"></script>`;
  const cssBody = `/* TODO: staging override */\n.btn { color: red; }`;

  const findings = analyseExposure({
    resources: [
      { url: "https://example.com/app.js", kind: "js" },
      { url: "https://example.com/index.html", kind: "html" },
      { url: "https://example.com/app.css", kind: "css" },
    ],
    bodies: new Map([
      ["https://example.com/app.js", jsBody],
      ["https://example.com/index.html", htmlBody],
      ["https://example.com/app.css", cssBody],
    ]),
    headers: {
      "set-cookie": "sid=abc123; Path=/",
    },
  });

  const titles = findings.map((f) => f.title);
  assert.ok(titles.some((t) => t.includes("Hardcoded JWT")));
  assert.ok(titles.some((t) => t.includes("Database or broker connection string")));
  assert.ok(titles.some((t) => t.includes("Webhook URL")));
  assert.ok(titles.some((t) => t.includes("Sentry DSN")));
  assert.ok(titles.some((t) => t.includes("Cloud storage")));
  assert.ok(titles.some((t) => t.includes("Debug flag")));
  assert.ok(titles.some((t) => t.includes("API documentation")));
  assert.ok(titles.some((t) => t.includes("Stack trace")));
  assert.ok(titles.some((t) => t.includes("Test or placeholder email")));
  assert.ok(titles.some((t) => t.includes("Subresource Integrity")));
  assert.ok(titles.some((t) => t.includes("CSS comment")));
  assert.ok(titles.some((t) => t.includes("Cookie missing security attributes")));
});

import { analyseJsAdvanced } from "../src/core/discovery/parseJsAdvanced.ts";
import { searchFetchedBodies } from "../src/core/discovery/searchBodies.ts";
import { checkLibraryAdvisories } from "../src/core/technology/advisories.ts";
import {
  auditAccessibility,
  extractExternalOrigins,
  extractSeoMetadata,
  gradeSecurityHeaders,
} from "../src/core/exposure/posture.ts";
import { applySuppressionRules, evaluateCustomRules } from "../src/core/exposure/rules.ts";
import {
  contrastRatio,
  exportTokensCss,
  exportTokensJson,
  exportTokensTailwind,
} from "../src/core/visual/exportTokens.ts";
import { exportEncryptedSession, importEncryptedSession } from "../src/core/db/bundleArchive.ts";
import { compareRoleSessions } from "../src/core/report/roleCompare.ts";
import { buildReconBundle } from "../src/core/visual/bundle.ts";

test("analyseJsAdvanced extracts router paths, GraphQL operations, realtime events, and trackers", () => {
  const adv = analyseJsAdvanced(
    `
      const routes = [{ path: "/settings/billing" }];
      import("./chunks/admin.js");
      const q = "query GetProfile($id: ID!) { user { id } }";
      socket.on("order_updated", () => {});
      gtag("config", "G-ABCDEF1234");
    `,
    "https://example.com/app.js",
  );
  assert.ok(adv.routerPaths.includes("/settings/billing"));
  assert.ok(adv.dynamicImports.includes("./chunks/admin.js"));
  assert.ok(adv.graphqlOperations.some((op) => op.type === "query" && op.name === "GetProfile"));
  assert.ok(adv.realtimeEvents.some((ev) => ev.event === "order_updated" && ev.transport === "socketio"));
  assert.ok(adv.trackers.some((t) => t.name === "Google Analytics 4"));
});

test("searchFetchedBodies and checkLibraryAdvisories work accurately", () => {
  const hits = searchFetchedBodies({ "https://example.com/app.js": "line1\nconst secretFlag = true;" }, "secretFlag");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 2);

  const adv = checkLibraryAdvisories([{ url: "https://cdn.example.com/jquery-3.4.1.min.js" }]);
  assert.equal(adv.length, 1);
  assert.equal(adv[0].library, "jQuery");
  assert.ok(adv[0].advisory !== null);
});

test("posture helpers grade headers, extract origins, audit a11y, and parse SEO", () => {
  const grade = gradeSecurityHeaders({ "content-security-policy": "default-src 'self'" });
  assert.equal(grade.score, 25);
  assert.equal(grade.grade, "F");

  const origins = extractExternalOrigins("https://app.example.com", [
    { url: "https://api.example.com/v1" },
    { url: "https://cdn.other.net/lib.js" },
  ]);
  assert.ok(origins.some((o) => o.kind === "sibling-subdomain" && o.host === "api.example.com"));
  assert.ok(origins.some((o) => o.kind === "third-party" && o.host === "cdn.other.net"));

  const a11y = auditAccessibility(`<html><body><img src="/a.png"><input type="text"></body></html>`);
  assert.ok(a11y.some((i) => i.rule === "html-has-lang"));
  assert.ok(a11y.some((i) => i.rule === "image-alt"));

  const seo = extractSeoMetadata(`<title>Home</title><meta property="og:title" content="OG Home">`);
  assert.equal(seo.title, "Home");
  assert.equal(seo.openGraph["og:title"], "OG Home");
});

test("custom regex rules, suppressions, token export, contrast ratio, and encrypted archive work", async () => {
  const custom = evaluateCustomRules(
    { "https://example.com/a.js": "const code = 'PROJ_999';" },
    [{ id: "1", name: "Proj code", pattern: "PROJ_\\d+", severity: "medium" }],
  );
  assert.equal(custom.length, 1);
  assert.equal(applySuppressionRules(custom, [{ id: "s1", pattern: "PROJ_999" }]).length, 0);

  const model = buildModel({ css: `:root { --color-bg: #ffffff; --space-sm: 8px; }` });
  assert.ok(exportTokensCss(model).includes("--color-bg: #ffffff;"));
  assert.ok(exportTokensTailwind(model).includes("color-bg"));
  assert.ok(exportTokensJson(model).includes("typography"));
  assert.equal(contrastRatio("#000000", "#ffffff"), 21);

  const encrypted = await exportEncryptedSession({ targetUrl: "https://example.com" }, null, "secret123");
  const decrypted = await importEncryptedSession(encrypted, "secret123");
  assert.equal((decrypted.session as { targetUrl: string }).targetUrl, "https://example.com");
});

test("compareRoleSessions and execute boot shim work", () => {
  const baseCrawl = {
    pages: [],
    routes: [{ path: "/public", depth: 0, parentPath: null, observed: true, source: "html-link" as const, confidence: "observed" as const }],
    resources: [],
    components: [],
    relationships: [],
    findings: [],
    checks: [],
    blocked: [] as [],
    errors: [],
  };
  const adminCrawl = {
    ...baseCrawl,
    routes: [
      ...baseCrawl.routes,
      { path: "/admin", depth: 1, parentPath: "/", observed: true, source: "html-link" as const, confidence: "observed" as const },
    ],
  };
  const cmp = compareRoleSessions("guest", baseCrawl, "admin", adminCrawl);
  assert.deepEqual(cmp.onlyInB.routes, ["/admin"]);
  assert.deepEqual(cmp.sharedRoutes, ["/public"]);

  const bundle = buildReconBundle("/", { title: "App", html: "<div id='root'></div>", scripts: ["console.log(1);"] }, "execute", "desktop");
  assert.ok(bundle.document.includes("mapper:recon-status"));
  assert.ok(bundle.document.includes("history.pushState"));
});

test("detectTechnologies identifies full-stack, CMS, UI, edge, and anti-bot stacks", () => {
  const matches = detectTechnologies({
    html: `<div x-data="{ open: false }" hx-get="/items" class="MuiButton-root"><input name="csrfmiddlewaretoken"></div>`,
    js: `window.__APOLLO_CLIENT__ = {}; mapboxgl.accessToken = "pk.123";`,
    css: `:root { --bs-primary: #0d6efd; }`,
    headers: { server: "cloudflare", "x-powered-by": "Express", "cf-ray": "12345" },
    resources: [{ url: "https://challenges.cloudflare.com/turnstile/v0/api.js" }],
  });

  const names = matches.map((m) => m.name);
  assert.ok(names.includes("Alpine.js"));
  assert.ok(names.includes("HTMX"));
  assert.ok(names.includes("Material UI (MUI)"));
  assert.ok(names.includes("Django"));
  assert.ok(names.includes("Apollo GraphQL"));
  assert.ok(names.includes("Mapbox"));
  assert.ok(names.includes("Bootstrap"));
  assert.ok(names.includes("Cloudflare"));
  assert.ok(names.includes("Express"));
  assert.ok(names.includes("Cloudflare Turnstile"));
});

import { extractSsrState } from "../src/core/discovery/parseSsrState.ts";
import { parseOpenApiSpec } from "../src/core/discovery/parseOpenApi.ts";
import { analyseCsp } from "../src/core/exposure/posture.ts";
import { parseSignaturePack } from "../src/core/technology/signaturePack.ts";
import { renderHarReport } from "../src/core/report/har.ts";
import { resolveVisualRouteUrl } from "../src/ui/routeEvidence.ts";

test("extractSsrState, parseOpenApiSpec, analyseCsp, parseSignaturePack, and renderHarReport work", () => {
  const ssr = extractSsrState(`<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"user":"a"}}}</script>`, "https://example.com/");
  assert.equal(ssr.length, 1);
  assert.equal(ssr[0].framework, "Next.js");

  const eps = parseOpenApiSpec(JSON.stringify({ paths: { "/v1/orders": { get: {}, post: {} } } }), "https://example.com/openapi.json");
  assert.equal(eps.length, 2);

  const csp = analyseCsp("default-src 'self'; script-src 'unsafe-inline' *");
  assert.ok(csp !== null);
  assert.ok(csp.weaknesses.some((w) => w.includes("'unsafe-inline'")));

  const pack = parseSignaturePack(JSON.stringify([{ name: "AcmeUI", field: "html", pattern: "acme-widget", category: "library" }]));
  const techs = detectTechnologies({ html: `<div class="acme-widget"></div>` }, pack);
  assert.ok(techs.some((t) => t.name === "AcmeUI"));

  const har = JSON.parse(renderHarReport("https://example.com", {
    pages: [{ url: "https://example.com/", status: 200, title: "Home", depth: 0 }],
    routes: [],
    resources: [{ url: "https://example.com/", kind: "html", contentType: "text/html", bytes: 100, sha256: null }],
    components: [],
    relationships: [],
    findings: [],
    checks: [],
    blocked: [],
    errors: [],
  })) as { log: { version: string; entries: unknown[] } };
  assert.equal(har.log.version, "1.2");
  assert.equal(har.log.entries.length, 1);
});

test("resolveVisualRouteUrl produces full copyable URL for the selected route", () => {
  assert.equal(
    resolveVisualRouteUrl("/news-media/news-features", "https://youtube.com"),
    "https://youtube.com/news-media/news-features",
  );
  assert.equal(resolveVisualRouteUrl(null, "https://youtube.com"), null);
});

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyseVulnerabilityIndicators } from "../src/core/analysis/vulnIndicators.ts";
import { correlateWhiteboxSource } from "../src/core/analysis/whiteboxCorrelate.ts";
import { exportEndpointsBruno, exportEndpointsPostman } from "../src/core/discovery/exportEndpoints.ts";

test("analyseVulnerabilityIndicators detects client-side and server-side surface indicators", () => {
  const jwt =
    "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiIxMjMiLCJyb2xlIjoiYWRtaW4ifQ.sig";
  const indicators = analyseVulnerabilityIndicators({
    targetUrl: "https://app.example.com",
    resources: [
      { url: "https://app.example.com/app.js", kind: "js" },
      { url: "https://app.example.com/index.html", kind: "html" },
    ],
    bodies: {
      "https://app.example.com/app.js": [
        `el.innerHTML = userInput;`,
        `window.addEventListener("message", (e) => { doThing(e.data); });`,
        `window.location.href = params.redirect;`,
        `localStorage.setItem("authToken", tok);`,
        `const u = "https://auth.example.com/oauth2/authorize?response_type=token&client_id=1";`,
        `const t = "${jwt}";`,
        `const cdn = "https://unpkg.com/pkg@latest/dist/index.js";`,
        `const re = /(a+)+$/;`,
      ].join("\n"),
      "https://app.example.com/index.html": `<iframe sandbox="allow-scripts allow-same-origin" src="/frame"></iframe><form method="POST" action="/profile"><input name="email"></form>`,
    },
    endpoints: [
      { url: "/api/users/:id", method: "GET", kind: "api", sourceUrl: "https://app.example.com/app.js", evidence: "fetch" },
      { url: "/api/admin/export", method: "POST", kind: "api", sourceUrl: "https://app.example.com/app.js", evidence: "fetch" },
      { url: "/proxy?url=https://a.com", method: "GET", kind: "api", sourceUrl: "https://app.example.com/app.js", evidence: "fetch" },
      { url: "ws://app.example.com/live", method: "WS", kind: "websocket", sourceUrl: "https://app.example.com/app.js", evidence: "ws" },
    ],
    headers: { "x-powered-by": "PHP/7.4.3" },
  });

  const categories = new Set(indicators.map((i) => i.category));
  assert.ok(categories.has("dom-xss"));
  assert.ok(categories.has("postmessage"));
  assert.ok(categories.has("open-redirect"));
  assert.ok(categories.has("token-storage"));
  assert.ok(categories.has("oauth-oidc"));
  assert.ok(categories.has("jwt-claims"));
  assert.ok(categories.has("iframe-sandbox"));
  assert.ok(categories.has("csrf"));
  assert.ok(categories.has("supply-chain"));
  assert.ok(categories.has("redos-parsing"));
  assert.ok(categories.has("idor-bola"));
  assert.ok(categories.has("bfla"));
  assert.ok(categories.has("ssrf-surface"));
  assert.ok(categories.has("websocket-realtime"));
  assert.ok(categories.has("stack-exposure"));
});

test("exportEndpointsPostman and exportEndpointsBruno produce valid collections with verification notes", () => {
  const eps = [
    { url: "/api/users/:id", method: "GET", kind: "api" as const, sourceUrl: "https://example.com/app.js", evidence: "fetch" },
  ];
  const inds = analyseVulnerabilityIndicators({
    targetUrl: "https://example.com",
    resources: [],
    bodies: {},
    endpoints: eps,
  });

  const postman = JSON.parse(exportEndpointsPostman("https://example.com", eps, inds)) as {
    info: { schema: string };
    item: Array<{ name: string; item: Array<{ request: { description: string } }> }>;
  };
  assert.ok(postman.info.schema.includes("v2.1.0"));
  assert.ok(postman.item[0].item[0].request.description.includes("CWE-639"));

  const bruno = JSON.parse(exportEndpointsBruno("https://example.com", eps, inds)) as {
    version: string;
    items: Array<{ request: { docs: string } }>;
  };
  assert.equal(bruno.version, "1");
  assert.ok(bruno.items[0].request.docs.includes("CWE-639"));
});

test("correlateWhiteboxSource maps endpoints to local backend files and flags static issues", () => {
  const dir = mkdtempSync(join(tmpdir(), "mapper-wb-"));
  try {
    writeFileSync(
      join(dir, "routes.php"),
      `<?php\n// /api/users\n$sql = "SELECT * FROM users WHERE id = $id";\n$data = file_get_contents($_GET['file']);\n`,
    );
    const res = correlateWhiteboxSource(dir, ["/api/users"]);
    assert.equal(res.filesScanned, 1);
    assert.equal(res.correlatedRoutes.length, 1);
    assert.equal(res.correlatedRoutes[0].hasAuthGuard, false);
    assert.ok(res.staticFindings.some((f) => f.cwe === "CWE-89"));
    assert.ok(res.staticFindings.some((f) => f.cwe === "CWE-22"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
