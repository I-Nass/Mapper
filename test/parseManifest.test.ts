import test from "node:test";
import assert from "node:assert/strict";

import { parseManifest } from "../src/core/discovery/parseManifest.ts";

test("parseManifest reads a JSON web app manifest", () => {
  const result = parseManifest(
    JSON.stringify({
      name: "Mapper Demo",
      icons: [{ src: "/icon-192.png", sizes: "192x192" }, { src: "/icon-512.png" }],
    }),
  );

  assert.equal(result.appName, "Mapper Demo");
  assert.deepEqual(result.icons, ["/icon-192.png", "/icon-512.png"]);
  assert.equal(result.manifestUrl, null);
});

test("parseManifest reads manifest and icon links from HTML", () => {
  const html = `
    <html><head>
      <meta name="application-name" content="Demo App">
      <link rel="manifest" href="/manifest.webmanifest">
      <link rel="apple-touch-icon" href="/apple.png">
    </head></html>
  `;

  const result = parseManifest(html);

  assert.equal(result.manifestUrl, "/manifest.webmanifest");
  assert.equal(result.appName, "Demo App");
  assert.ok(result.icons.includes("/apple.png"));
});
