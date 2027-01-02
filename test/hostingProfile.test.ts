import assert from "node:assert/strict";
import test from "node:test";

import {
  detectBotChallenge,
  detectHostingProfile,
  parseRetryAfterMs,
  shouldSkipHostingPath,
} from "../src/core/discovery/hostingProfile.ts";

test("detectHostingProfile identifies Cloudflare, Vercel, Netlify, and skips edge-internal noise", () => {
  const cf = detectHostingProfile({ server: "cloudflare", "cf-ray": "8c123456-NBO" });
  assert.equal(cf.id, "cloudflare");
  assert.equal(shouldSkipHostingPath(cf, "/cdn-cgi/l/email-protection"), true);
  assert.equal(shouldSkipHostingPath(cf, "/about"), false);

  const vercel = detectHostingProfile({ "x-vercel-id": "iad1::abc123" });
  assert.equal(vercel.id, "vercel");
  assert.equal(shouldSkipHostingPath(vercel, "/_next/image?url=/a.png"), true);
  assert.equal(shouldSkipHostingPath(vercel, "/dashboard"), false);

  const netlify = detectHostingProfile({ "x-nf-request-id": "01JXYZ" });
  assert.equal(netlify.id, "netlify");
  assert.equal(shouldSkipHostingPath(netlify, "/.netlify/images?url=/a.png"), true);
});

test("detectBotChallenge flags Cloudflare Turnstile/managed challenge and parseRetryAfterMs bounds delay", () => {
  const cfMitigated = detectBotChallenge(403, { "cf-mitigated": "challenge" }, "");
  assert.equal(cfMitigated.detected, true);
  assert.equal(cfMitigated.provider, "Cloudflare");

  const cfHtml = detectBotChallenge(
    503,
    { server: "cloudflare" },
    "<html><head><title>Just a moment...</title></head><body>/cdn-cgi/challenge-platform/</body></html>",
  );
  assert.equal(cfHtml.detected, true);
  assert.equal(cfHtml.provider, "Cloudflare");

  const normal = detectBotChallenge(200, { server: "cloudflare" }, "<html><body>Welcome</body></html>");
  assert.equal(normal.detected, false);

  assert.equal(parseRetryAfterMs({ "retry-after": "3" }), 3000);
  assert.equal(parseRetryAfterMs({ "retry-after": "60" }, 10_000), 10_000);
});
