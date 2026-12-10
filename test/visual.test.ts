import test from "node:test";
import assert from "node:assert/strict";

import { associateCss } from "../src/core/visual/cssAssociate.ts";
import { buildModel } from "../src/core/visual/buildModel.ts";
import { reconstructRoute } from "../src/core/visual/reconstruct.ts";

test("a route with HTML, CSS and assets is observed", () => {
  const result = reconstructRoute(
    "/dashboard",
    {
      title: "Dashboard",
      html: "<body><h1>Dashboard</h1><p>Welcome</p></body>",
      links: ["/settings"],
      forms: 1,
      resources: [{ url: "/logo.png", kind: "image" }],
      observed: true,
    },
    ".card { color: #333; }",
    "desktop",
  );

  assert.equal(result.classification, "observed");
  assert.equal(result.missing.length, 0);
  assert.ok(result.html.includes("Dashboard"));
  assert.ok(result.html.includes("/logo.png"));
});

test("a route with only a JS route string is inferred and lists missing parts", () => {
  const result = reconstructRoute("/settings", { observed: false }, "", "mobile");

  assert.equal(result.classification, "inferred");
  assert.ok(result.missing.includes("Page HTML"));
  assert.ok(result.missing.includes("Stylesheet"));
  assert.ok(result.missing.includes("Assets"));
  assert.equal(result.device, "mobile");
});

test("preview HTML contains no script and no on* attribute", () => {
  const result = reconstructRoute(
    "/",
    {
      title: "Home",
      html: '<body><script>alert(1)</script><h1 onclick="alert(2)">Home</h1></body>',
      resources: [{ url: "https://example.com/a.png", kind: "image" }],
      observed: true,
    },
    "body { color: #000; }",
    "desktop",
  );

  assert.ok(!/<script/i.test(result.html));
  assert.ok(!/\sonclick=/i.test(result.html));
});

test("an image outside the resource list is not loaded", () => {
  const result = reconstructRoute(
    "/",
    {
      html: '<body><img src="https://evil.example/track.png" alt="x"></body>',
      resources: [{ url: "https://example.com/logo.png", kind: "image" }],
      observed: true,
    },
    "body { color: #000; }",
    "desktop",
  );

  assert.ok(!result.html.includes("evil.example"));
});

test("associateCss links a component to its rule", () => {
  const associations = associateCss(["card"], ".card { color: #333; padding: 8px; }");

  assert.equal(associations.length, 1);
  assert.equal(associations[0].component, "card");
  assert.ok(associations[0].selectors.includes(".card"));
  assert.equal(associations[0].properties.color, "#333");
});

test("buildModel reads sections, breakpoints and colours", () => {
  const model = buildModel({
    title: "Home",
    html: "<body>Home</body>",
    css: ":root { --brand: #477DAF; } @media (min-width: 600px) { .card { color: red; } }",
    links: 2,
    forms: 1,
    assets: 1,
  });

  assert.equal(model.title, "Home");
  assert.ok(model.sections.some((section) => section.role === "nav"));
  assert.ok(model.sections.some((section) => section.role === "card"));
  assert.ok(model.breakpoints.includes("(min-width: 600px)"));
  assert.equal(model.colors["--brand"], "#477DAF");
});
