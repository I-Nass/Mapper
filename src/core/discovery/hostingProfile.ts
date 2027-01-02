/**
 * Hosting / edge platform fingerprinting, polite adaptive pacing, and
 * transparent anti-bot challenge detection.
 *
 * Strictly defensive & read-only: detects hosting/CDN layers on the first
 * response so Mapper skips edge-internal noise (e.g. /cdn-cgi/*, /_next/image),
 * honours Retry-After / slow TTFB backoff, and stops early when an anti-bot
 * challenge wall is encountered (never attempts to bypass or solve challenges).
 */

export type HostingPlatformId =
  | "cloudflare"
  | "vercel"
  | "netlify"
  | "cloudfront"
  | "fastly"
  | "akamai"
  | "firebase"
  | "github-pages"
  | "render"
  | "fly"
  | "origin";

export interface HostingProfile {
  id: HostingPlatformId;
  label: string;
  evidence: string;
  strategySummary: string;
  /** Path patterns to skip from the crawl queue (edge-internal noise). */
  skipPathPatterns: readonly RegExp[];
  /** Path/URL patterns to prioritize for discovery on this platform. */
  prioritizePatterns: readonly RegExp[];
  /** Polite per-request floor delay (ms) when adaptive pacing is enabled. */
  politeDelayMs: number;
  /** Suggested requests/minute ceiling when adaptive pacing is enabled. */
  recommendedMaxRpm: number;
}

export interface HostingProfileSummary {
  id: HostingPlatformId;
  label: string;
  evidence: string;
  strategySummary: string;
  adapted: boolean;
}

export interface BotChallengeSignal {
  detected: boolean;
  provider: string;
  reason: string;
}

function normalizeHeaders(headers: Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (v === undefined) continue;
    out[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : String(v);
  }
  return out;
}

export function detectHostingProfile(
  headers: Record<string, string | string[] | undefined>,
  html = "",
): HostingProfile {
  const h = normalizeHeaders(headers);
  const server = (h["server"] ?? "").toLowerCase();
  const via = (h["via"] ?? "").toLowerCase();

  if (h["cf-ray"] || h["cf-cache-status"] || h["cf-mitigated"] || server.includes("cloudflare")) {
    return {
      id: "cloudflare",
      label: "Cloudflare Edge",
      evidence: h["cf-ray"] ? `cf-ray: ${h["cf-ray"]}` : `server: ${h["server"] ?? "cloudflare"}`,
      strategySummary: "Polite pacing (backoff on 429/503/slow TTFB), skip /cdn-cgi/* noise, early stop on anti-bot challenges.",
      skipPathPatterns: [/^\/cdn-cgi\//i],
      prioritizePatterns: [/\/sitemap\.xml$/i, /\/robots\.txt$/i],
      politeDelayMs: 350,
      recommendedMaxRpm: 36,
    };
  }

  if (h["x-vercel-id"] || h["x-vercel-cache"] || server.includes("vercel") || /\/_next\/static\//i.test(html)) {
    return {
      id: "vercel",
      label: "Vercel Edge / Next.js",
      evidence: h["x-vercel-id"] ? `x-vercel-id: ${h["x-vercel-id"]}` : "/_next/static/ assets",
      strategySummary: "Bundle-first priority (_buildManifest, _next/static chunks), skip /_next/image optimizer variants.",
      skipPathPatterns: [/^\/_next\/image\b/i, /^\/_vercel\/insights\b/i, /^\/_vercel\/speed-insights\b/i],
      prioritizePatterns: [/\/_next\/static\//i, /_buildManifest\.js/i, /_ssgManifest\.js/i, /\/sitemap\.xml$/i],
      politeDelayMs: 120,
      recommendedMaxRpm: 60,
    };
  }

  if (h["x-nf-request-id"] || server.includes("netlify") || /\/\.netlify\/functions\//i.test(html)) {
    return {
      id: "netlify",
      label: "Netlify Edge",
      evidence: h["x-nf-request-id"] ? `x-nf-request-id: ${h["x-nf-request-id"]}` : "server: Netlify",
      strategySummary: "Prioritize entry JS bundles, sitemap, and observed /.netlify/functions/* paths.",
      skipPathPatterns: [/^\/\.netlify\/images\b/i],
      prioritizePatterns: [/\/\.netlify\/functions\//i, /\/sitemap\.xml$/i],
      politeDelayMs: 120,
      recommendedMaxRpm: 60,
    };
  }

  if (h["x-amz-cf-id"] || h["x-amz-cf-pop"] || via.includes("cloudfront")) {
    return {
      id: "cloudfront",
      label: "AWS CloudFront",
      evidence: h["x-amz-cf-id"] ? `x-amz-cf-id` : `via: ${h["via"]}`,
      strategySummary: "Polite CDN pacing with Retry-After backoff and WAF challenge detection.",
      skipPathPatterns: [],
      prioritizePatterns: [/\/sitemap\.xml$/i],
      politeDelayMs: 180,
      recommendedMaxRpm: 50,
    };
  }

  if (h["akamai-grn"] || h["x-akamai-transformed"] || server.includes("akamaighost")) {
    return {
      id: "akamai",
      label: "Akamai Edge",
      evidence: h["akamai-grn"] ? "akamai-grn" : `server: ${h["server"] ?? "Akamai"}`,
      strategySummary: "Polite pacing with early stop on WAF/bot challenge interstitials.",
      skipPathPatterns: [/^\/akam\//i],
      prioritizePatterns: [/\/sitemap\.xml$/i],
      politeDelayMs: 350,
      recommendedMaxRpm: 30,
    };
  }

  if (h["fastly-restarts"] || (h["x-served-by"] && h["x-cache"] && /cache-/i.test(h["x-served-by"]))) {
    return {
      id: "fastly",
      label: "Fastly CDN",
      evidence: h["x-served-by"] ? `x-served-by: ${h["x-served-by"]}` : "fastly-restarts",
      strategySummary: "Standard CDN pacing with Retry-After backoff.",
      skipPathPatterns: [],
      prioritizePatterns: [/\/sitemap\.xml$/i],
      politeDelayMs: 150,
      recommendedMaxRpm: 55,
    };
  }

  if (h["x-firebase-hosting"] || /\/__\/firebase\//i.test(html)) {
    return {
      id: "firebase",
      label: "Firebase Hosting",
      evidence: h["x-firebase-hosting"] ? "x-firebase-hosting" : "/__/firebase/ runtime",
      strategySummary: "Bundle-first priority with Firebase runtime config awareness.",
      skipPathPatterns: [],
      prioritizePatterns: [/\/__\/firebase\//i, /\/sitemap\.xml$/i],
      politeDelayMs: 120,
      recommendedMaxRpm: 60,
    };
  }

  if (server.includes("github.com") || h["x-github-request-id"]) {
    return {
      id: "github-pages",
      label: "GitHub Pages",
      evidence: "server: GitHub.com",
      strategySummary: "Static-site discovery prioritizing HTML routes and sitemap.xml.",
      skipPathPatterns: [],
      prioritizePatterns: [/\/sitemap\.xml$/i],
      politeDelayMs: 100,
      recommendedMaxRpm: 60,
    };
  }

  if (h["x-render-origin-server"]) {
    return {
      id: "render",
      label: "Render",
      evidence: "x-render-origin-server",
      strategySummary: "Standard origin pacing with cold-start latency tolerance.",
      skipPathPatterns: [],
      prioritizePatterns: [/\/sitemap\.xml$/i],
      politeDelayMs: 150,
      recommendedMaxRpm: 50,
    };
  }

  if (h["fly-request-id"]) {
    return {
      id: "fly",
      label: "Fly.io",
      evidence: "fly-request-id",
      strategySummary: "Standard edge pacing.",
      skipPathPatterns: [],
      prioritizePatterns: [/\/sitemap\.xml$/i],
      politeDelayMs: 120,
      recommendedMaxRpm: 60,
    };
  }

  return {
    id: "origin",
    label: "Direct Origin",
    evidence: server ? `server: ${h["server"]}` : "standard HTTP origin",
    strategySummary: "Standard read-only crawl pacing with 429/503 Retry-After backoff.",
    skipPathPatterns: [],
    prioritizePatterns: [],
    politeDelayMs: 0,
    recommendedMaxRpm: 60,
  };
}

export function shouldSkipHostingPath(profile: HostingProfile | null, pathname: string): boolean {
  if (!profile) return false;
  return profile.skipPathPatterns.some((re) => re.test(pathname));
}

export function parseRetryAfterMs(headers: Record<string, string | string[] | undefined>, maxMs = 10_000): number | null {
  const h = normalizeHeaders(headers);
  const raw = h["retry-after"];
  if (!raw) return null;
  const secs = Number(raw.trim());
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.min(maxMs, Math.round(secs * 1000));
  }
  const ts = Date.parse(raw);
  if (!Number.isNaN(ts)) {
    const delta = ts - Date.now();
    if (delta > 0) return Math.min(maxMs, delta);
  }
  return null;
}

/**
 * Passive detection of WAF / anti-bot challenge interstitials so Mapper
 * stops crawling blocked routes politely and reports the gate to the operator.
 */
export function detectBotChallenge(
  status: number,
  headers: Record<string, string | string[] | undefined>,
  body: string,
): BotChallengeSignal {
  const h = normalizeHeaders(headers);
  const sample = body.slice(0, 8000);

  if ((h["cf-mitigated"] ?? "").toLowerCase().includes("challenge")) {
    return {
      detected: true,
      provider: "Cloudflare",
      reason: `Cloudflare returned cf-mitigated: ${h["cf-mitigated"]} (HTTP ${status}).`,
    };
  }

  if (
    (status === 403 || status === 503 || status === 429) &&
    (/<title>\s*Just a moment\.\.\.\s*<\/title>/i.test(sample) ||
      /\/cdn-cgi\/challenge-platform\//i.test(sample) ||
      /cf-browser-verification|cf-turnstile|Attention Required!\s*\|\s*Cloudflare/i.test(sample))
  ) {
    return {
      detected: true,
      provider: "Cloudflare",
      reason: `Cloudflare anti-bot challenge interstitial detected (HTTP ${status}).`,
    };
  }

  if (
    (status === 403 || status === 429 || status === 503) &&
    (/Access Denied[\s\S]{0,200}Reference\s*#/i.test(sample) || /_abck|bm_sz/i.test(h["set-cookie"] ?? ""))
  ) {
    return {
      detected: true,
      provider: "Akamai / WAF",
      reason: `WAF access/bot challenge page detected (HTTP ${status}).`,
    };
  }

  if (
    (status === 403 || status === 202 || status === 405) &&
    (/awswaf|aws-waf-captcha|challenge\.js/i.test(sample) || Boolean(h["x-amzn-waf-action"]))
  ) {
    return {
      detected: true,
      provider: "AWS WAF",
      reason: `AWS WAF challenge gate detected (HTTP ${status}).`,
    };
  }

  if (
    (status === 403 || status === 429) &&
    (/datadome|captcha-delivery\.com|px-captcha|perimeterx/i.test(sample))
  ) {
    return {
      detected: true,
      provider: "Bot Management WAF",
      reason: `Anti-bot CAPTCHA/interstitial detected (HTTP ${status}).`,
    };
  }

  return { detected: false, provider: "", reason: "" };
}
