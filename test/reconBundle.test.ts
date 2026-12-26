import test from "node:test";
import assert from "node:assert/strict";

import { buildReconBundle, reconPolicy } from "../src/core/visual/bundle.ts";

const EVIDENCE = {
  title: "Home",
  html: "<body><h1>Home</h1><a href=\"/about\">About</a><script>console.log('inline')</script></body>",
  links: ["About"],
  forms: 1,
  resources: [{ url: "/logo.png", kind: "image" }],
  observed: true,
  css: ".brand { color: #477DAF; }",
  scripts: ["window.app = { start() {} };"],
};

test("inert mode shows the script as text and runs nothing", () => {
  const bundle = buildReconBundle("/", EVIDENCE, "inert", "desktop");
  assert.equal(bundle.executed, false);
  assert.ok(bundle.document.includes("Not executed in this mode"));
  // The found script is escaped text, not a live tag.
  assert.ok(bundle.document.includes("window.app"));
  assert.ok(!bundle.document.includes("<script>window.app"));
  assert.ok(reconPolicy("inert").includes("script-src 'none'"));
});

test("css mode applies the found stylesheet and keeps script blocked", () => {
  const bundle = buildReconBundle("/", EVIDENCE, "css", "desktop");
  assert.equal(bundle.executed, false);
  assert.ok(bundle.document.includes(".brand { color: #477DAF; }"));
  assert.ok(bundle.document.includes("script-src 'none'"));
  assert.ok(!bundle.document.includes("<script>window.app"));
});

test("execute mode inlines the script and lifts the script policy", () => {
  const bundle = buildReconBundle("/", EVIDENCE, "execute", "desktop");
  assert.equal(bundle.executed, true);
  assert.equal(bundle.scriptCount, 1);
  assert.ok(bundle.document.includes("<script>window.app"));
  assert.ok(bundle.document.includes("script-src 'unsafe-inline'"));
  // The policy always blocks the network.
  assert.ok(bundle.document.includes("connect-src 'none'"));
  assert.ok(bundle.document.includes("mapper:runtime-evidence"));
  assert.ok(bundle.document.includes("mocked; not sent"));
  assert.ok(bundle.document.includes("storage-write"));
  assert.ok(bundle.document.includes("navigation-attempt"));
});

test("a literal closing script tag cannot break out of the inline block", () => {
  const bundle = buildReconBundle(
    "/",
    { ...EVIDENCE, scripts: ["var s = '</script><img src=x onerror=alert(1)>';"] },
    "execute",
    "desktop",
  );
  assert.ok(!bundle.document.includes("</script><img"));
  assert.ok(bundle.document.includes("<\\/script"));
});

test("execute mode reports JavaScript as missing evidence when none was found", () => {
  const bundle = buildReconBundle("/", { ...EVIDENCE, scripts: [] }, "execute", "desktop");
  assert.equal(bundle.executed, true);
  assert.equal(bundle.scriptCount, 0);
  assert.ok(bundle.missing.includes("JavaScript"));
});

test("the policy is always first in the head so it governs the document", () => {
  const bundle = buildReconBundle("/", EVIDENCE, "execute", "desktop");
  const policyIndex = bundle.document.indexOf("Content-Security-Policy");
  const firstScript = bundle.document.indexOf("<script>");
  assert.ok(policyIndex > -1);
  assert.ok(policyIndex < firstScript);
});

test("a webfont that has no fallback is given a system stack", () => {
  const bundle = buildReconBundle(
    "/",
    { ...EVIDENCE, css: ".brand { font-family: 'Product Sans'; }" },
    "css",
    "desktop",
  );
  assert.ok(bundle.document.includes("font-family: 'Product Sans', system-ui"));
});

test("a family that already names a safe fallback is left alone", () => {
  const bundle = buildReconBundle(
    "/",
    { ...EVIDENCE, css: ".brand { font-family: Inter, sans-serif; }" },
    "css",
    "desktop",
  );
  assert.ok(bundle.document.includes("font-family: Inter, sans-serif;"));
  assert.ok(!bundle.document.includes("sans-serif, system-ui"));
});
