/**
 * Crawl CLI (Phase 2 wiring).
 *
 * The Electron shell spawns this script, so the crawler runs in Node where the
 * guard, the DNS check and the request limit live. It prints one CrawlResult as
 * JSON. It writes nothing to the database.
 */

import { crawl } from "./crawler.ts";
import type { DiscoveryMode } from "./modes.ts";

const raw = process.argv[2];
if (typeof raw !== "string" || raw.length === 0) {
  process.stderr.write("Missing crawl input.\n");
  process.exit(2);
}

let input: {
  requestedUrl: string;
  localScope: boolean;
  localScopeReason: string | null;
  mode?: DiscoveryMode;
  maxDepth?: number;
  maxPages?: number;
  sameOriginOnly?: boolean;
  limiterPerMinute?: number;
  dynamic?: boolean;
  headers?: Record<string, string>;
  cookies?: Array<{ name: string; value: string }>;
};
try {
  input = JSON.parse(raw) as typeof input;
} catch {
  process.stderr.write("Bad crawl input.\n");
  process.exit(2);
}

try {
  const result = await crawl(input.requestedUrl, {
    localScope: input.localScope === true,
    localScopeReason: input.localScopeReason ?? null,
    mode: input.mode,
    maxDepth: input.maxDepth,
    maxPages: input.maxPages,
    sameOriginOnly: input.sameOriginOnly,
    limiterPerMinute: input.limiterPerMinute,
    dynamic: input.dynamic === true,
    headers: input.headers,
    cookies: input.cookies,
  });
  process.stdout.write(JSON.stringify(result));
  process.exit(0);
} catch (error) {
  process.stderr.write(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
