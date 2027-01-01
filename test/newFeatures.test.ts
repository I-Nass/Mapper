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
import { parseHtml } from "../src/core/scan/parseHtml.ts";
import { extractServiceWorkerRegistrations } from "../src/core/discovery/serviceWorkers.ts";
import { parseCookieAttributes } from "../src/core/discovery/observations.ts";
import { getClientProfile } from "../src/core/net/clientProfiles.ts";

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

test("form inventory captures names and validation attributes without values", () => {
  const parsed = parseHtml(`<form action="/submit" method="post" enctype="multipart/form-data" novalidate><input name="email" type="email" required autocomplete="email" minlength="5"><textarea name="message" maxlength="500"></textarea></form>`, "https://example.com/");
  const [form] = parsed.forms;
  assert.equal(form?.action, "https://example.com/submit");
  assert.equal(form?.method, "post");
  assert.equal(form?.enctype, "multipart/form-data");
  assert.equal(form?.noValidate, true);
  assert.deepEqual(form?.fieldDetails.map((field) => [field.name, field.type, field.required, field.minLength, field.maxLength]), [
    ["email", "email", true, 5, null],
    ["message", "textarea", false, null, 500],
  ]);
  const endpoint = extractApiEndpoints({ forms: parsed.forms, sourceUrl: "https://example.com/" })[0];
  assert.equal(endpoint?.formBehavior?.confidence, "observed");
  assert.equal(endpoint?.formBehavior?.fields[0]?.autocomplete, "email");
});

test("service-worker registration clues are static and cookie attributes omit values", () => {
  const workers = extractServiceWorkerRegistrations(`navigator.serviceWorker.register('/sw.js', { scope: '/app/' });`, "https://example.com/app.js");
  assert.equal(workers[0]?.scriptUrl, "/sw.js");
  assert.equal(workers[0]?.scope, "/app/");
  assert.equal(workers[0]?.confidence, "inferred");
  const cookies = parseCookieAttributes(["sid=secret-value; Path=/; Secure; HttpOnly; SameSite=Lax"], "/login");
  assert.deepEqual(cookies[0], {
    route: "/login", name: "sid", domain: null, path: "/", sameSite: "Lax", maxAge: null,
    expires: null, secure: true, httpOnly: true, partitioned: false,
    source: "Set-Cookie response header", valueStored: false,
  });
  assert.ok(!JSON.stringify(cookies).includes("secret-value"));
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
import { checkLibraryAdvisories, findUnversionedLibraryHints } from "../src/core/technology/advisories.ts";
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
  const tracker = adv.trackers.find((t) => t.name === "Google Analytics 4");
  assert.equal(tracker?.line, 6);
  assert.match(tracker?.context ?? "", /gtag\("config"/);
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

test("unversioned library resource names are surfaced as hints, not advisories", () => {
  const hints = findUnversionedLibraryHints([
    { url: "https://example.test/vendor/jquery.js" },
    { url: "https://example.test/assets/app.js" },
  ]);
  assert.deepEqual(hints.map((hint) => hint.library), ["jQuery"]);
});

test("endpoint analysis infers parameter names and request-body fields as incomplete clues", () => {
  const [endpoint] = extractApiEndpoints({
    sourceUrl: "https://example.test/app.js",
    js: 'fetch("/api/users?tenant=demo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: form.email, enabled: true }) });',
  });
  assert.equal(endpoint?.method, "POST");
  assert.ok(endpoint?.parameters?.some((parameter) => parameter.name === "tenant" && parameter.location === "query"));
  assert.deepEqual(endpoint?.requestBody?.fields, ["email", "enabled"]);
  assert.match(endpoint?.requestBody?.contentType ?? "", /application\/json/);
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

test("client profiles apply mobile context and label Safari-like identity as Chromium", () => {
  const mobile = getClientProfile("iphone-safari-like");
  assert.equal(mobile.context.isMobile, true);
  assert.equal(mobile.context.hasTouch, true);
  assert.match(mobile.note, /not WebKit/);
  assert.equal(getClientProfile("unknown").id, "mapper");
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

import { isInternalNoiseRoute } from "../src/core/discovery/modes.ts";
import { prettyPrintJs } from "../src/core/analysis/prettyJs.ts";
import { formatSourceWithParser } from "../src/core/analysis/formatSource.ts";
import { traceCodeFlow } from "../src/core/analysis/codeFlow.ts";
import { analyseDeadRoutesAndCss, extractCssFromJs } from "../src/core/visual/cssInJs.ts";
import { buildFrameworkChecklists } from "../src/core/exposure/checklists.ts";
import { shannonEntropy } from "../src/core/exposure/detect.ts";
import {
  loadCrawlFrontier,
  listScanProfiles,
  saveCrawlFrontier,
  saveScanProfile,
  updateFindingNote,
  loadSessionArtifacts,
  saveArtifacts,
} from "../src/core/db/artifactRepository.ts";
import { openDatabase } from "../src/core/db/index.ts";
import { createProject, createTarget, startSession } from "../src/core/db/scopeRepository.ts";

test("isInternalNoiseRoute filters dev-server and framework internal paths", () => {
  assert.equal(isInternalNoiseRoute("/webpack-dev-server/ws"), true);
  assert.equal(isInternalNoiseRoute("/__manifest"), true);
  assert.equal(isInternalNoiseRoute("/socket.io/?EIO=4"), true);
  assert.equal(isInternalNoiseRoute("/_next/data/abc/index.json"), true);
  assert.equal(isInternalNoiseRoute("/dashboard/orders"), false);
  assert.equal(isInternalNoiseRoute("/api/v1/users"), false);
});

test("prettyPrintJs formats minified JS without corrupting string literals", () => {
  const formatted = prettyPrintJs(`function a(){const s="x;y{z}";fetch("/api/1");return s;}`);
  assert.ok(formatted.includes("\n"), "output should contain newlines");
  assert.ok(formatted.includes('"x;y{z}"'), "string literal must remain intact");
});

test("formatSourceWithParser uses the JS/TS parser and reports recovery notes", async () => {
  const formatted = await formatSourceWithParser("const value={answer:42};function read(){return value.answer}", "javascript");
  assert.match(formatted.text, /const value = \{/);
  assert.match(formatted.text, /function read\(\)/);
  assert.equal(formatted.notice, null);
});

test("traceCodeFlow captures calls, behaviors, and shared variable writer->reader lineage", () => {
  const graph = traceCodeFlow({
    "https://example.com/app.js": `
      let currentUser = null;
      export async function login(inputEl) {
        const creds = inputEl.value;
        const res = await fetch("/api/login");
        currentUser = await res.json();
        renderHeader();
      }
      function renderHeader() {
        document.querySelector("#user").innerHTML = currentUser.name;
      }
    `,
  });
  const login = graph.functions.find((f) => f.name === "login");
  assert.ok(login);
  assert.ok(login.exported);
  assert.ok(login.calls.includes("renderHeader"));
  assert.ok(login.callSites.some((site) => site.callee === "renderHeader" && site.line === 7));
  assert.ok(login.behaviors.includes("calls-api"));
  assert.ok(login.behaviors.includes("reads-input"));
  assert.ok(login.inputSinkCandidates.some((candidate) => candidate.source === "DOM input value" && candidate.sink === "network request"));
  const header = graph.functions.find((f) => f.name === "renderHeader");
  assert.ok(header);
  assert.ok(header.calledBy.includes("login"));
  assert.ok(header.behaviors.includes("mutates-dom"));
  const shared = graph.sharedVariables.find((v) => v.variable === "currentUser");
  assert.ok(shared);
  assert.ok(shared.writers.includes("login"));
  assert.ok(shared.readers.includes("renderHeader"));
  assert.ok(traceCodeFlow({ "https://example.com/app.js": "function apply(){ const value = location.search; document.querySelector('#x').innerHTML = value; }" }, "input-to-sink").functions.some((fn) => fn.name === "apply"));
});

test("traceCodeFlow marks the 200-function safety cap instead of reporting it as a complete total", () => {
  const source = Array.from({ length: 240 }, (_, index) => `function function${index}(){ return value${index}; }`).join("\n");
  const graph = traceCodeFlow({ "https://example.test/app.js": source });
  assert.equal(graph.functions.length, 200);
  assert.equal(graph.totalFunctions, 200);
  assert.equal(graph.truncated, true);
});

test("traceCodeFlow links input-bearing callers to called sink functions as unproven candidates", () => {
  const graph = traceCodeFlow({
    "https://example.test/flow.js": `function route() { const q = new URLSearchParams(location.search); render(q.get("name")); }\nfunction render(value) { document.body.innerHTML = value; }`,
  });
  const route = graph.functions.find((fn) => fn.name === "route");
  assert.ok(route?.inputSinkCandidates.some((candidate) => candidate.confidence === "call-edge-candidate" && candidate.path?.join("/") === "route/render"));
});

test("extractCssFromJs and analyseDeadRoutesAndCss work", () => {
  const css = extractCssFromJs([
    "const sharedHeaderStyles = `header { display: flex; background: #fff; } .unused-hero { color: red; }`;",
  ]);
  assert.ok(css.includes("display: flex"));
  const report = analyseDeadRoutesAndCss({
    routes: [
      { path: "/", depth: 0, parentPath: null, observed: true, source: "html-link", confidence: "observed" },
      { path: "/ghost", depth: 1, parentPath: "/", observed: false, source: "js-route", confidence: "inferred" },
    ],
    pages: [{ url: "https://example.com/", status: 200, title: "Home", depth: 0 }],
    bodies: {
      "https://example.com/": `<div class="used-box">hi</div>`,
      "https://example.com/main.css": `.used-box { color: blue; } .orphan-style { margin: 0; }`,
    },
  });
  assert.deepEqual(report.deadRoutes.map((r) => r.path), ["/ghost"]);
  assert.ok(report.unusedCssClasses.includes("orphan-style"));
  assert.ok(!report.unusedCssClasses.includes("used-box"));
});

test("buildFrameworkChecklists returns tailored defensive checks", () => {
  const items = buildFrameworkChecklists(["Next.js", "Django", "GraphQL"]);
  assert.ok(items.some((i) => i.framework === "Next.js"));
  assert.ok(items.some((i) => i.framework === "Django"));
  assert.ok(items.some((i) => i.framework === "GraphQL"));
});

test("shannonEntropy and cross-file deduplication work in analyseExposure", () => {
  assert.ok(shannonEntropy("aaaaaaa") < 0.1);
  assert.ok(shannonEntropy("aB3$kL9#pQ2!xZ7&") > 3.5);

  const secret = "AIzaSyCyTJvsmXLedEMw_H5ZkiMFZPBBAsVi4oE";
  const findings = analyseExposure({
    resources: [
      { url: "https://example.com/app.js", kind: "js" },
      { url: "https://example.com/app.js.map#src/config.ts", kind: "js" },
    ],
    bodies: new Map([
      ["https://example.com/app.js", `const k = "${secret}";`],
      ["https://example.com/app.js.map#src/config.ts", `export const k = "${secret}";`],
    ]),
  });
  const googleKeys = findings.filter((f) => f.title === "Possible Google API key");
  assert.equal(googleKeys.length, 1);
  assert.equal(googleKeys[0].sourceUrl, "https://example.com/app.js.map#src/config.ts");
  assert.ok(googleKeys[0].detail.includes("compiled bundle"));
  assert.ok((googleKeys[0].confidenceScore ?? 0) >= 80);
});

test("diffSnapshots detects header grade, TLS expiry, and tracker drift", () => {
  const diff = diffSnapshots(
    {
      routes: ["/"],
      resources: [],
      technologies: [],
      findings: [],
      headerGrade: "A",
      tlsValidTo: "2027-01-01",
      trackers: ["GA4"],
    },
    {
      routes: ["/"],
      resources: [],
      technologies: [],
      findings: [],
      headerGrade: "C",
      tlsValidTo: "2027-06-01",
      trackers: ["GA4", "Hotjar"],
    },
  );
  assert.deepEqual(diff.headerGradeChanged, { before: "A", after: "C" });
  assert.deepEqual(diff.tlsValidToChanged, { before: "2027-01-01", after: "2027-06-01" });
  assert.deepEqual(diff.addedTrackers, ["Hotjar"]);
});

test("diffSnapshots detects changed resource hashes and endpoint schemas", () => {
  const diff = diffSnapshots(
    { routes: [], resources: ["https://x.test/app.js"], technologies: [], findings: ["Possible issue"], resourceHashes: { "https://x.test/app.js": "old" }, endpointSchemas: { "GET /api/users [api]": "{\"fields\":[\"id\"]}" }, findingSeverity: { "Possible issue": "low" } },
    { routes: [], resources: ["https://x.test/app.js"], technologies: [], findings: ["Possible issue"], resourceHashes: { "https://x.test/app.js": "new" }, endpointSchemas: { "GET /api/users [api]": "{\"fields\":[\"id\",\"role\"]}" }, findingSeverity: { "Possible issue": "high" } },
  );
  assert.equal(diff.changedResources?.[0]?.url, "https://x.test/app.js");
  assert.equal(diff.changedEndpointSchemas?.[0]?.endpoint, "GET /api/users [api]");
  assert.equal(diff.changedFindingSeverity?.[0]?.after, "high");
});

test("migration 0007 supports finding notes, crawl frontier, and scan profiles", async () => {
  const opened = await openDatabase();
  try {
    const project = await createProject(opened.db, "Wave Test", "unit");
    const target = await createTarget(opened.db, {
      projectId: project.project_id,
      targetUrl: "https://example.com",
      targetDomain: "example.com",
      localScope: false,
    });
    const session = await startSession(opened.db, target.target_id, {
      sessionType: "unauthenticated",
      configuration: {},
    });
    await saveArtifacts(opened.db, session.session_id, {
      pages: [],
      routes: [],
      resources: [],
      components: [],
      relationships: [],
      findings: [
        {
          category: "config-disclosure",
          severity: "low",
          title: "Debug flag",
          detail: "Found flag",
          evidence: "DEBUG=true",
          redacted: false,
          reveal: null,
        },
      ],
      checks: [],
      blocked: [],
      errors: [],
    });
    await updateFindingNote(opened.db, session.session_id, "Debug flag", "DEBUG=true", "Accepted in staging");
    const loaded = await loadSessionArtifacts(opened.db, session.session_id);
    assert.equal(loaded.findings[0].note, "Accepted in staging");

    await saveCrawlFrontier(opened.db, session.session_id, "https://example.com", [
      { url: "https://example.com/next", depth: 1, parentPath: "/" },
    ]);
    const frontier = await loadCrawlFrontier(opened.db, session.session_id);
    assert.ok(frontier);
    assert.equal(frontier.queue.length, 1);

    await saveScanProfile(opened.db, "Default Public", { mode: "js", maxPages: 25 });
    const profiles = await listScanProfiles(opened.db);
    assert.ok(profiles.some((p) => p.name === "Default Public"));
  } finally {
    await opened.db.close();
  }
});

test("parseSourceMap skips node_modules and unpacks app files beyond index 30", () => {
  const sources: string[] = [];
  const sourcesContent: string[] = [];
  for (let i = 0; i < 45; i += 1) {
    sources.push(`webpack:///./node_modules/pkg-${i}/index.js`);
    sourcesContent.push(`export const n${i} = ${i};`);
  }
  sources.push("webpack:///./src/App.js", "webpack:///./src/firebaseConfig.js");
  sourcesContent.push(
    `export function App() { return "/dashboard"; }`,
    `export const firebaseConfig = { apiKey: "AIzaSyTest12345678901234567890123456789" };`,
  );
  const unpacked = parseSourceMap(
    JSON.stringify({ version: 3, sources, sourcesContent }),
    "https://example.vercel.app/static/js/main.js.map",
  );
  assert.ok(unpacked !== null);
  assert.ok(unpacked.sourceSnippets?.some((s) => s.path === "src/App.js"));
  assert.ok(unpacked.sourceSnippets?.some((s) => s.path === "src/firebaseConfig.js"));
});

import { reanalyseSingleResource } from "../src/core/discovery/reanalyseFile.ts";
import { renderPdfReport } from "../src/core/report/pdfReport.ts";
import { APP_TAG } from "../src/core/version.ts";
import { scanKindLabel } from "../src/ui/session.ts";

test("reanalyseSingleResource analyses one JS file in isolation and reports delta", () => {
  const res = reanalyseSingleResource({
    url: "https://example.com/static/app.js",
    targetUrl: "https://example.com",
    oldBody: `console.log("old");`,
    newBody: `const key = "AIzaSyTest12345678901234567890123456789"; fetch("/api/v2/orders");`,
    contentType: "application/javascript",
  });
  assert.equal(res.changed, true);
  assert.ok(res.findings.some((f) => f.title === "Possible Google API key"));
  assert.ok(res.endpoints.some((e) => e.url.includes("/api/v2/orders")));
  assert.ok(res.summary.includes("Content changed"));
});

test("renderPdfReport includes full finding details, indicators, TLS, and template options", () => {
  const bytes = renderPdfReport(
    {
      target: { url: "https://example.com" },
      session: { startedAt: "2026-12-31T00:00:00.000Z", scanKind: "web" },
      scope: { enabled: false, policyVersion: "1.0" },
      artifacts: {
        routes: [{ path: "/app", observed: true, confidence: "observed", source: "html-link" }],
        resources: [{ url: "https://example.com/app.js", kind: "js", bytes: 4200, sha256: "abcdef123456" }],
        technologies: [{ name: "React", evidence: ["bundle"] }],
        tls: { protocol: "TLSv1.3", cipher: "TLS_AES_256_GCM_SHA384", issuer: "Let's Encrypt", validTo: "2027-03-01" },
        headerGrade: "B",
        sourceMaps: [{ mapUrl: "https://example.com/app.js.map", sourcesCount: 12, componentsCount: 5, routesCount: 3 }],
        findings: [
          {
            category: "secret-like",
            severity: "high",
            title: "Possible Google API key",
            detail: "Found in bundle",
            evidence: "[redacted:1234]",
            redacted: true,
            status: "verified",
            note: "Rotate before launch",
            sourceUrl: "https://example.com/app.js",
            line: 42,
          },
        ],
        indicators: [
          {
            severity: "medium",
            confidence: "inferred",
            cwe: "CWE-639",
            title: "Predictable numeric resource ID",
            sourceUrl: "https://example.com/app.js",
            line: 12,
            evidence: "/api/orders/123",
            remediation: "Verify server-side ownership checks.",
          },
        ],
        reconstructions: [],
      },
    },
    new Date("2026-12-31T00:00:00.000Z"),
    { engagementTitle: "Q4 Web Audit", executiveSummary: "Summary paragraph.", redactionProfile: "strict" },
  );
  const text = new TextDecoder("latin1").decode(bytes);
  assert.ok(text.includes("Q4 Web Audit"));
  assert.ok(text.includes("Rotate before launch"));
  assert.ok(text.includes("REDACTED-STRICT"));
  assert.ok(text.includes("CWE-639"));
  assert.ok(text.includes("TLSv1.3"));
  assert.ok(text.includes("Unpacked source maps"));
  assert.ok(APP_TAG.startsWith("v"));
  assert.equal(scanKindLabel({ scanKind: "domain" }), "Domain recon");
  assert.equal(scanKindLabel({ scanKind: "ssh" }), "SSH inventory");
});

import { diffSshInventories, parseSshInventory } from "../src/core/server/sshParser.ts";
import { analyseDomainPosture } from "../src/core/domain/posture.ts";
import { analyseOfflinePostureChecks, buildOfflineSandboxHtml } from "../src/core/visual/offlineClone.ts";

test("parseSshInventory and diffSshInventories parse listeners, services, containers, and diffs", () => {
  const before = [
    "## system",
    "Linux app1 6.8.0 x86_64 GNU/Linux",
    "## operating-system",
    'PRETTY_NAME="Ubuntu 24.04 LTS"',
    "## listening-sockets",
    "tcp LISTEN 0 128 0.0.0.0:80 0.0.0.0:*",
    "tcp LISTEN 0 128 127.0.0.1:5432 0.0.0.0:*",
    "## running-services",
    "nginx.service loaded active running A high performance web server",
    "## containers",
    "api\tnode:22\t0.0.0.0:3000->3000/tcp",
    "## web-vhosts",
    "default.conf",
  ].join("\n");
  const after = `${before}\n## listening-sockets\ntcp LISTEN 0 128 0.0.0.0:443 0.0.0.0:*`;
  const parsed = parseSshInventory(before);
  assert.equal(parsed.osName, "Ubuntu 24.04 LTS");
  assert.equal(parsed.listeners.length, 2);
  assert.equal(parsed.listeners[0].exposure, "public");
  assert.equal(parsed.listeners[1].exposure, "loopback");
  assert.equal(parsed.services[0].unit, "nginx.service");
  assert.equal(parsed.containers.length, 1);
  assert.deepEqual(parsed.vhosts, ["default.conf"]);

  const diff = diffSshInventories(before, after);
  assert.ok(diff.addedListeners.some((l) => l.includes(":443")));
});

test("analyseDomainPosture grades SPF/CAA/DNSSEC, clusters providers, and flags dangling CNAMEs", () => {
  const summary = analyseDomainPosture({
    domain: "example.org",
    subdomains: ["blog.example.org"],
    candidateLimitReached: false,
    queriedNames: 2,
    failedLookups: [],
    sources: ["crt.sh", "Google Public DNS"],
    completedAt: "2026-12-31T00:00:00.000Z",
    rdap: { name: "example.org", statuses: [], events: [], nameservers: ["ns1.cloudflare.com"], delegationSigned: true, source: "IANA" },
    records: [
      { id: "1", name: "example.org", type: "TXT", value: "v=spf1 include:_spf.google.com -all", source: "DNS", confidence: "observed" },
      { id: "2", name: "example.org", type: "NS", value: "ns1.cloudflare.com", source: "DNS", confidence: "observed" },
      { id: "3", name: "blog.example.org", type: "CNAME", value: "old-site.github.io.", source: "DNS", confidence: "observed" },
    ],
  });
  assert.equal(summary.checks.find((c) => c.id === "spf")?.status, "pass");
  assert.equal(summary.checks.find((c) => c.id === "dnssec")?.status, "pass");
  assert.ok(summary.providers.some((p) => p.provider === "Cloudflare"));
  assert.equal(summary.danglingCnames.length, 1);
  assert.equal(summary.danglingCnames[0].provider, "GitHub Pages");
});

test("buildOfflineSandboxHtml and analyseOfflinePostureChecks verify framing and form posture passively", () => {
  const html = `<html><head><title>App</title></head><body><script>alert(1)</script><form method="post"><input name="email"></form><a href="https://ext.example" target="_blank">Link</a></body></html>`;
  const cloned = buildOfflineSandboxHtml({
    title: "App",
    baseUrl: "https://example.com/",
    html,
    css: "body { color: #111; }",
  });
  assert.ok(!cloned.includes("alert(1)"), "original scripts must be stripped");
  assert.ok(cloned.includes("body { color: #111; }"));
  assert.ok(cloned.includes("mapper:offline-inspect"));

  const checks = analyseOfflinePostureChecks({ url: "https://example.com/", html, headers: {} });
  assert.equal(checks.find((c) => c.id === "framing-posture")?.status, "verified-risk");
  assert.equal(checks.find((c) => c.id === "csrf-form-hint")?.status, "verified-risk");
  assert.equal(checks.find((c) => c.id === "tabnabbing")?.status, "info");
});

import {
  AI_PRESETS,
  buildAttachedContextText,
  callAiProvider,
  redactAiText,
} from "../src/core/ai/assistant.ts";

test("redactAiText and buildAttachedContextText scrub secrets and estimate tokens", () => {
  const raw = `Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJ1c2VyIjoiYSJ9.sig1234567890\nCookie: sid=secret123\napiKey: "AIzaSyTest12345678901234567890123456789"`;
  const redacted = redactAiText(raw);
  assert.ok(!redacted.includes("AIzaSyTest"));
  assert.ok(!redacted.includes("sid=secret123"));
  assert.ok(redacted.includes("[REDACTED"));

  const built = buildAttachedContextText(
    [{ id: "1", kind: "finding", title: "Key leak", content: raw }],
    true,
  );
  assert.ok(built.estimatedTokens > 0);
  assert.ok(!built.text.includes("AIzaSyTest"));
  assert.ok(AI_PRESETS.length >= 4);
});

test("callAiProvider routes OpenAI and Ollama payloads cleanly with mock fetch", async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("openai.com")) {
      return new Response(JSON.stringify({ choices: [{ message: { content: "Defensive triage reply" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ message: { content: "Offline Ollama reply" } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  const openaiReply = await callAiProvider(
    {
      provider: "openai",
      model: "gpt-4o-mini",
      apiKey: "sk-test-key",
      systemPrompt: "Defensive assistant",
      messages: [{ role: "user", content: "Summarize" }],
    },
    mockFetch,
  );
  assert.equal(openaiReply, "Defensive triage reply");

  const ollamaReply = await callAiProvider(
    {
      provider: "ollama",
      model: "llama3.1",
      apiKey: "",
      systemPrompt: "Defensive assistant",
      messages: [{ role: "user", content: "Summarize" }],
    },
    mockFetch,
  );
  assert.equal(ollamaReply, "Offline Ollama reply");
});

import {
  deleteCustomAiMode,
  deleteEncryptedAiKey,
  listCustomAiModes,
  loadEncryptedAiKey,
  saveCustomAiMode,
  saveEncryptedAiKey,
} from "../src/core/db/aiRepository.ts";
import { testAiConnection } from "../src/core/ai/assistant.ts";

test("migration 0013 supports custom AI modes, beginner mentor preset, and encrypted DB API keys", async () => {
  assert.ok(AI_PRESETS.some((p) => p.id === "beginner-mentor"), "beginner mentor preset should exist");
  assert.ok(AI_PRESETS.length >= 6);

  const ollamaCheck = await testAiConnection(
    { provider: "ollama", apiKey: "" },
    async () => new Response(JSON.stringify({ models: [{ name: "llama3.1:latest" }] }), { status: 200 }),
  );
  assert.equal(ollamaCheck.ok, true);
  assert.deepEqual(ollamaCheck.models, ["llama3.1:latest"]);

  const opened = await openDatabase();
  try {
    await saveCustomAiMode(opened.db, {
      name: "Bug Bounty Triage",
      systemPrompt: "Focus on high-impact defensive verification steps.",
      quickPrompt: "Triage top leads.",
    });
    const modes = await listCustomAiModes(opened.db);
    assert.ok(modes.some((m) => m.name === "Bug Bounty Triage"));
    await deleteCustomAiMode(opened.db, "Bug Bounty Triage");
    assert.equal((await listCustomAiModes(opened.db)).some((m) => m.name === "Bug Bounty Triage"), false);

    await saveEncryptedAiKey(opened.db, "openai", "sk-secret-vault-test-1234", "vault-pass-abc");
    const decrypted = await loadEncryptedAiKey(opened.db, "openai", "vault-pass-abc");
    assert.equal(decrypted, "sk-secret-vault-test-1234");
    await deleteEncryptedAiKey(opened.db, "openai");
    assert.equal(await loadEncryptedAiKey(opened.db, "openai", "vault-pass-abc"), null);
  } finally {
    await opened.db.close();
  }
});

import { searchGlobalEvidence } from "../src/core/evidence/globalSearch.ts";

test("searchGlobalEvidence searches across sources, findings, endpoints, routes, domain, and SSH", () => {
  const hits = searchGlobalEvidence({
    query: "admin",
    crawl: {
      pages: [],
      routes: [{ path: "/admin/panel", depth: 1, parentPath: "/", observed: true, source: "html-link", confidence: "observed" }],
      resources: [],
      components: [],
      relationships: [],
      findings: [
        { category: "config-disclosure", severity: "low", title: "Admin flag", detail: "Exposed", evidence: "isAdmin=true", redacted: false, reveal: null },
      ],
      endpoints: [{ kind: "api", method: "GET", url: "/api/admin/users", sourceUrl: "https://example.com/app.js", evidence: "fetch" }],
      bodies: { "https://example.com/app.js": "const isAdmin = checkAdmin();" },
      checks: [],
      blocked: [],
      errors: [],
    },
    domainSummary: { domain: "example.com", subdomains: ["admin.example.com"], recordCount: 1 },
    sshSummary: { host: "10.0.0.5", port: 22, username: "ops", stdout: "admin-api.service running" },
  });
  const kinds = new Set(hits.map((h) => h.kind));
  assert.ok(kinds.has("finding"));
  assert.ok(kinds.has("endpoint"));
  assert.ok(kinds.has("route"));
  assert.ok(kinds.has("source"));
  assert.ok(kinds.has("domain-ssh"));
});
