import type { CrawlResult } from "./crawler.ts";

export interface CoverageSuggestion {
  url: string;
  kind: "failed" | "unobserved-route" | "queued";
  reason: string;
}

/** Suggest only same-origin candidates already present in this crawl's evidence. */
export function suggestCoverageRescans(targetUrl: string, crawl: CrawlResult, limit = 30): CoverageSuggestion[] {
  let origin: string;
  try { origin = new URL(targetUrl).origin; } catch { return []; }
  const suggestions = new Map<string, CoverageSuggestion>();
  const add = (raw: string, kind: CoverageSuggestion["kind"], reason: string) => {
    try {
      const url = new URL(raw, targetUrl);
      if (url.origin !== origin || !/^https?:$/.test(url.protocol)) return;
      const normalized = url.toString();
      if (!suggestions.has(normalized)) suggestions.set(normalized, { url: normalized, kind, reason });
    } catch { /* Invalid historical or partial URL: it cannot be a rescan seed. */ }
  };
  for (const failure of crawl.errors) add(failure.url, "failed", `Previous fetch failed: ${failure.message}`);
  for (const route of crawl.routes) {
    if (!route.observed && ["inferred", "partial", "reconstructed"].includes(route.confidence)) {
      add(route.path, "unobserved-route", `Discovered as a ${route.confidence} route candidate from ${route.source}; it was not fetched.`);
    }
  }
  for (const queued of crawl.remainingQueue ?? []) add(queued.url, "queued", `Still queued at cancellation (depth ${queued.depth}).`);
  return [...suggestions.values()].slice(0, Math.max(0, limit));
}
