/**
 * Crawl CLI (Phase 2 wiring).
 *
 * The Electron shell spawns this script, so the crawler runs in Node where the
 * guard, the DNS check and the request limit live. It prints one CrawlResult as
 * JSON, or NDJSON progress + result events when `streamProgress` is true.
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
  streamProgress?: boolean;
  includeRobotsAndSitemap?: boolean;
  includePaths?: string[];
  excludePaths?: string[];
  loginFlow?: import("../net/playwrightAdapter.ts").LoginFlowProfile;
  initialQueue?: Array<{ url: string; depth: number; parentPath: string | null }>;
  maxJsBytes?: number;
  seedUrls?: string[];
  adaptToHosting?: boolean;
  headers?: Record<string, string>;
  userAgent?: string;
  clientProfile?: import("../net/clientProfiles.ts").ClientProfileId;
  cookies?: Array<{ name: string; value: string }>;
};
try {
  input = JSON.parse(raw) as typeof input;
} catch {
  process.stderr.write("Bad crawl input.\n");
  process.exit(2);
}

const controller = new AbortController();
if (input.streamProgress === true) {
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk: string) => {
    if (chunk.includes("cancel")) {
      controller.abort();
    }
  });
  process.stdin.resume();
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
    includeRobotsAndSitemap: input.includeRobotsAndSitemap,
    includePaths: input.includePaths,
    excludePaths: input.excludePaths,
    loginFlow: input.loginFlow,
    initialQueue: input.initialQueue,
    maxJsBytes: input.maxJsBytes,
    seedUrls: input.seedUrls,
    adaptToHosting: input.adaptToHosting,
    headers: input.headers,
    userAgent: input.userAgent,
    clientProfile: input.clientProfile,
    cookies: input.cookies,
    signal: controller.signal,
    onProgress:
      input.streamProgress === true
        ? (progress) => {
            process.stdout.write(`${JSON.stringify({ type: "progress", progress })}\n`);
          }
        : undefined,
  });
  if (input.streamProgress === true) {
    process.stdout.write(`${JSON.stringify({ type: "result", result })}\n`);
  } else {
    process.stdout.write(JSON.stringify(result));
  }
  process.exit(0);
} catch (error) {
  process.stderr.write(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
