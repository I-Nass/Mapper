import assert from "node:assert/strict";
import test from "node:test";

import { analyseExposure } from "../src/core/exposure/detect.ts";
import { detectTechnologies } from "../src/core/technology/detect.ts";

test("detectTechnologies identifies WordPress ecosystem, themes, and plugins with versions", () => {
  const html = `<!doctype html>
<html>
<head>
  <meta name="generator" content="WordPress 6.6.2">
  <link rel="stylesheet" href="https://example.org/wp-content/themes/astra/style.css?ver=4.8.1">
  <link rel="stylesheet" href="https://example.org/wp-content/plugins/woocommerce/assets/css/woocommerce.css?ver=9.2.3">
  <script src="https://example.org/wp-content/plugins/elementor/assets/js/frontend.min.js?ver=3.24.0"></script>
  <!-- This site is optimized with the Yoast SEO plugin -->
</head>
<body class="woocommerce-page elementor-section">
  <div class="wpcf7"></div>
</body>
</html>`;

  const matches = detectTechnologies({
    html,
    resources: [
      { url: "https://example.org/wp-content/themes/astra/style.css?ver=4.8.1" },
      { url: "https://example.org/wp-content/plugins/woocommerce/assets/css/woocommerce.css?ver=9.2.3" },
      { url: "https://example.org/wp-content/plugins/elementor/assets/js/frontend.min.js?ver=3.24.0" },
    ],
  });

  const names = matches.map((m) => m.name);
  assert.ok(names.includes("WordPress"));
  assert.ok(names.includes("WooCommerce"));
  assert.ok(names.includes("Elementor"));
  assert.ok(names.includes("Yoast SEO"));
  assert.ok(names.includes("Contact Form 7"));
  assert.ok(names.includes("WordPress Theme: astra"));
  assert.ok(names.includes("WordPress Plugin: woocommerce"));
  assert.ok(names.includes("WordPress Plugin: elementor"));

  const theme = matches.find((m) => m.name === "WordPress Theme: astra");
  assert.ok(theme?.evidence.some((e) => e.includes("ver 4.8.1")));
});

test("analyseExposure flags passive WordPress posture findings (generator, pingback, wp-json users, debug.log)", () => {
  const pageUrl = "https://example.org/";
  const html = `<html><head>
    <meta name="generator" content="WordPress 6.6.2">
    <link rel="pingback" href="https://example.org/xmlrpc.php">
  </head><body>Hello WP</body></html>`;

  const findings = analyseExposure({
    resources: [
      { url: pageUrl, kind: "html" },
      { url: "https://example.org/wp-json/wp/v2/users", kind: "other" },
      { url: "https://example.org/wp-content/debug.log", kind: "other" },
    ],
    bodies: new Map([[pageUrl, html]]),
    headers: {
      "x-pingback": "https://example.org/xmlrpc.php",
    },
  });

  const titles = findings.map((f) => f.title);
  assert.ok(titles.includes("WordPress version disclosed in generator meta tag"));
  assert.ok(titles.includes("WordPress XML-RPC pingback link advertised"));
  assert.ok(titles.includes("WordPress XML-RPC X-Pingback header exposed"));
  assert.ok(titles.includes("WordPress REST users endpoint referenced"));
  assert.ok(titles.includes("WordPress debug.log reference observed"));
});
