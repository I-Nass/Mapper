import test from "node:test";
import assert from "node:assert/strict";

import { assembleRouteEvidence, failedRouteEvidence } from "../src/core/visual/routeEvidence.ts";
import { buildReconBundle, reconPolicy } from "../src/core/visual/bundle.ts";
import { reconstructRoute } from "../src/core/visual/reconstruct.ts";

const PAGE = "https://site.example/about";

test("route evidence collects images, video and CSS media into absolute URLs", () => {
  const evidence = assembleRouteEvidence({
    requestedUrl: PAGE,
    finalUrl: PAGE,
    status: 200,
    html: `<!doctype html><html><head><title>About</title></head><body>
      <img src="/images/hero.png">
      <video poster="/images/poster.jpg"><source src="/media/clip.mp4" type="video/mp4"></video>
    </body></html>`,
    css: ".hero { background: url('/images/bg.png'); }",
    scripts: [],
  });

  assert.equal(evidence.title, "About");
  assert.ok(evidence.media.includes("https://site.example/images/hero.png"));
  assert.ok(evidence.media.includes("https://site.example/images/poster.jpg"));
  assert.ok(evidence.media.includes("https://site.example/media/clip.mp4"));
  assert.ok(evidence.media.includes("https://site.example/images/bg.png"));
  assert.deepEqual(evidence.origins, ["https://site.example"]);
  assert.ok(evidence.resources.some((resource) => resource.kind === "image"));
});

test("data and blob URLs never become media origins", () => {
  const evidence = assembleRouteEvidence({
    requestedUrl: PAGE,
    finalUrl: PAGE,
    status: 200,
    html: '<body><img src="data:image/png;base64,AAAA"></body>',
    css: "",
    scripts: [],
  });

  assert.equal(evidence.media.length, 0);
  assert.equal(evidence.origins.length, 0);
});

test("a failed fetch keeps the route and carries the message", () => {
  const evidence = failedRouteEvidence(PAGE, "blocked by policy");
  assert.equal(evidence.error, "blocked by policy");
  assert.equal(evidence.html, "");
  assert.equal(evidence.origins.length, 0);
});

test("the preview policy allows the media origins only where no code runs", () => {
  const inert = reconPolicy("inert", ["https://site.example"]);
  assert.ok(inert.includes("img-src data: blob: https://site.example"));
  assert.ok(inert.includes("media-src https://site.example"));
  assert.ok(inert.includes("script-src 'none'"));

  const execute = reconPolicy("execute", ["https://site.example"]);
  assert.ok(execute.includes("media-src 'none'"));
  assert.ok(!execute.includes("img-src data: blob: https://site.example"));
  assert.ok(execute.includes("script-src 'unsafe-inline'"));
});

test("the bundle absolutises a relative CSS url() against the page", () => {
  const bundle = buildReconBundle(
    "/about",
    {
      title: "About",
      html: "<body><h1>About</h1></body>",
      resources: [],
      base: PAGE,
      css: ".hero { background: url('/images/bg.png'); }",
      media: ["https://site.example/images/bg.png"],
    },
    "css",
    "desktop",
  );

  assert.ok(bundle.document.includes("https://site.example/images/bg.png"));
  assert.ok(bundle.document.includes("media-src https://site.example"));
  assert.ok(!bundle.document.includes("url('/images/bg.png')"));
});

test("reconstructRoute absolutises a listed image and drops a foreign one", () => {
  const result = reconstructRoute(
    "/about",
    {
      html: '<body><img src="/images/hero.png"><img src="https://evil.example/track.png"></body>',
      base: PAGE,
      resources: [{ url: "https://site.example/images/hero.png", kind: "image" }],
      observed: true,
    },
    "body { color: #000; }",
    "desktop",
  );

  assert.ok(result.html.includes("https://site.example/images/hero.png"));
  assert.ok(!result.html.includes("evil.example"));
});
