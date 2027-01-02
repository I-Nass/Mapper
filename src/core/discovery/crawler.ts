/**
 * Discovery crawler (Section 5.1 and 11.2, Phase 2).
 *
 * Breadth-first, read-only crawl. Every request goes through secureFetch, so
 * the scope policy and the request limit apply to every page and resource.
 * The crawler returns data. It does not write to the database.
 */

import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

import {
  GuardError,
  createRequestLimiter,
  secureFetch,
  type AddressResolver,
  type GuardCheck,
} from "../net/guard.ts";
import { isPlaywrightAvailable, renderGuarded, type LoginFlowProfile } from "../net/playwrightAdapter.ts";
import { inspectTls, type TlsInspection } from "../net/tlsInspect.ts";
import { analyseExposure } from "../exposure/detect.ts";
import { analyseVulnerabilityIndicators, type VulnerabilityIndicator } from "../analysis/vulnIndicators.ts";
import {
  classifyRendering,
  summariseRendering,
  type RenderingClassification,
  type RenderingSummary,
} from "../rendering/classify.ts";
import { parseHtml } from "../scan/parseHtml.ts";
import { parseCss } from "./parseCss.ts";
import { extractApiEndpoints, type DiscoveredEndpoint } from "./parseEndpoints.ts";
import { parseJs } from "./parseJs.ts";
import {
  analyseJsAdvanced,
  type GraphqlOperation,
  type RealtimeEvent,
  type TrackerMatch,
} from "./parseJsAdvanced.ts";
import { parseManifest } from "./parseManifest.ts";
import { parseRobotsTxt, parseSitemapXml } from "./parseRobotsSitemap.ts";
import { parseSourceMap, type UnpackedSourceMap } from "./parseSourceMap.ts";
import { parseOpenApiSpec } from "./parseOpenApi.ts";
import { extractSsrState, type SsrStateBlob } from "./parseSsrState.ts";
import { extractServiceWorkerRegistrations, type ServiceWorkerRegistrationEvidence } from "./serviceWorkers.ts";
import { parseCookieAttributes, type ClientHintObservation, type CookieAttributeObservation } from "./observations.ts";
import {
  detectBotChallenge,
  detectHostingProfile,
  parseRetryAfterMs,
  shouldSkipHostingPath,
  type HostingProfile,
  type HostingProfileSummary,
} from "./hostingProfile.ts";
import { getClientProfile, type ClientProfileId } from "../net/clientProfiles.ts";
import { DEFAULT_MODE, isPathInScope, resolveCrawlMode, selectRouteCandidates, type DiscoveryMode } from "./modes.ts";
import { canonicalizeUrl } from "./url.ts";

export type RouteConfidence = "observed" | "reconstructed" | "partial" | "inferred" | "unavailable";

export interface DiscoveredRoute {
  path: string;
  depth: number;
  parentPath: string | null;
  observed: boolean;
  source: "html-link" | "js-route" | "manifest" | "browser" | "robots" | "sitemap";
  confidence: RouteConfidence;
}

export interface CrawlProgress {
  pagesCrawled: number;
  queueSize: number;
  currentUrl: string;
  routesFound: number;
  resourcesFound: number;
  hostingProfileLabel?: string;
}

export interface CaptureCoverage {
  attempted: number;
  fetched: number;
  failed: number;
  skipped: number;
  capped: number;
  cancelled: boolean;
  reasons: string[];
}

export interface DiscoveredResource {
  url: string;
  kind: "html" | "css" | "js" | "image" | "font" | "manifest" | "sourcemap" | "other";
  contentType: string | null;
  bytes: number | null;
  sha256: string | null;
}

export interface DiscoveredComponent {
  name: string;
  origin: "js-identifier" | "css-class" | "html-element";
  sourceResourceUrl: string | null;
  confidence: RouteConfidence;
}

export interface DiscoveredRelationship {
  fromRef: string;
  toRef: string;
  kind: string;
  evidence: string | null;
}

export interface DiscoveredFinding {
  category: string;
  severity: "info" | "low" | "medium" | "high";
  title: string;
  detail: string | null;
  evidence: string | null;
  redacted: boolean;
  /** Unredacted match for an on-demand reveal. Never written to a report. */
  reveal: string | null;
  status?: "open" | "verified" | "false-positive";
  sourceUrl?: string | null;
  line?: number | null;
  column?: number | null;
  confidenceScore?: number;
  note?: string | null;
}

export interface CrawlOptions {
  /**
   * Discovery mode (Section 5.1, Phase 4). `direct` is the original behaviour:
   * the start route and its HTML links. `js` and `deep` also feed route
   * candidates found in JavaScript bundles into the crawl queue.
   */
  mode?: DiscoveryMode;
  maxDepth?: number;
  maxPages?: number;
  sameOriginOnly?: boolean;
  localScope?: boolean;
  localScopeReason?: string | null;
  limiterPerMinute?: number;
  resolver?: AddressResolver;
  /** Extra request headers for an authorized authenticated session. */
  headers?: Record<string, string>;
  /** Overrides only the HTTP User-Agent; this is not full browser emulation. */
  userAgent?: string;
  clientProfile?: ClientProfileId;
  /** Cookies for an authorized authenticated session. Held in memory only. */
  cookies?: Array<{ name: string; value: string; domain?: string }>;
  /**
   * When true and Playwright is installed, Mapper renders the start route in a
   * headless browser and classifies the post-JavaScript DOM. The static crawl is
   * unchanged; this only adds a dynamic observation (Section 6.3).
   */
  dynamic?: boolean;
  /** Optional progress callback invoked before each page fetch. */
  onProgress?: (progress: CrawlProgress) => void;
  /** Optional abort signal to cancel an in-flight crawl cleanly. */
  signal?: AbortSignal;
  /** Fetch /robots.txt and /sitemap.xml before crawling. Default true. */
  includeRobotsAndSitemap?: boolean;
  /** Optional glob patterns of pathnames to include (e.g. ["/app/*"]). */
  includePaths?: string[];
  /** Optional glob patterns of pathnames to exclude (e.g. ["/logout", "/static/*"]). */
  excludePaths?: string[];
  /** Optional Playwright login flow (held in memory only). */
  loginFlow?: LoginFlowProfile;
  /** Optional initial frontier queue to resume a previously cancelled crawl. */
  initialQueue?: Array<{ url: string; depth: number; parentPath: string | null }>;
  /** Maximum response size in bytes when fetching JS bundles and source maps. Default 25 MB. */
  maxJsBytes?: number;
  /** Optional list of known URLs or paths to seed the read-only crawl queue. */
  seedUrls?: string[];
  /** Auto-adapt pacing and path skipping to detected hosting/edge platform (Cloudflare/Vercel/Netlify/etc.). Default true. */
  adaptToHosting?: boolean;
}

export interface CrawlAnomaly {
  url: string;
  kind: "server-error" | "slow-response" | "large-json";
  detail: string;
}

export interface CrawlResult {
  coverage?: CaptureCoverage;
  pages: Array<{
    url: string;
    status: number;
    title: string | null;
    depth: number;
    duplicate?: boolean;
    durationMs?: number;
  }>;
  routes: DiscoveredRoute[];
  resources: DiscoveredResource[];
  components: DiscoveredComponent[];
  relationships: DiscoveredRelationship[];
  findings: DiscoveredFinding[];
  checks: GuardCheck[];
  blocked: [];
  errors: Array<{ url: string; message: string }>;
  /** The mode this crawl ran under. */
  mode?: DiscoveryMode;
  /** How many fetched pages repeated content Mapper had already read. */
  duplicates?: number;
  /**
   * Text bodies Mapper fetched, keyed by URL, each capped. Used only for the
   * reconstruction preview. Never stored in the database.
   */
  bodies?: Record<string, string>;
  /**
   * Evidence based rendering estimate per route, with a session summary (Section 6.4).
   */
  rendering?: {
    summary: RenderingSummary;
    routes: Record<string, RenderingClassification>;
    /** True when a headless browser observed the post-JavaScript DOM. */
    dynamic: boolean;
  };
  /** Discovered API, GraphQL, WebSocket, and form endpoints. */
  endpoints?: DiscoveredEndpoint[];
  /** Unpacked source maps (original sources, components, and inferred routes). */
  sourceMaps?: UnpackedSourceMap[];
  /** Base64 PNG screenshots captured by Playwright, keyed by route path. */
  screenshots?: Record<string, string>;
  /** Static HTML bodies before Playwright dynamic rendering, keyed by route path. */
  staticBodies?: Record<string, string>;
  /** Observed HTTP response headers from the target. */
  responseHeaders?: Record<string, string>;
  /** Observed HTTP response headers per crawled route pathname. */
  routeHeaders?: Record<string, Record<string, string>>;
  /** Response-time and payload anomalies flagged during the crawl. */
  anomalies?: CrawlAnomaly[];
  /** GraphQL operations extracted from JavaScript bundles. */
  graphqlOperations?: GraphqlOperation[];
  /** WebSocket / Socket.IO / SignalR event names extracted from JavaScript bundles. */
  realtimeEvents?: RealtimeEvent[];
  /** Third-party trackers and SaaS integrations detected in JavaScript bundles. */
  trackers?: TrackerMatch[];
  /** Web Workers, SharedWorkers, and WebAssembly binaries referenced in JS. */
  workersAndWasm?: Array<{ kind: "worker" | "shared-worker" | "wasm"; target: string; sourceUrl: string }>;
  /** Static registration clues; the service worker is not executed. */
  serviceWorkers?: ServiceWorkerRegistrationEvidence[];
  /** Set-Cookie names and attributes only; cookie values are never retained. */
  cookieAttributes?: CookieAttributeObservation[];
  /** Request profile Mapper actually configured; this is not browser emulation. */
  clientHintObservation?: ClientHintObservation;
  /** SSR hydration state blobs (__NEXT_DATA__, __NUXT__, __remixContext). */
  ssrStates?: SsrStateBlob[];
  /** Read-only TLS certificate & protocol inspection for HTTPS targets. */
  tls?: TlsInspection;
  /** Detected WAF/rate-limit vendor when 403/429 responses occur. */
  wafDetected?: string | null;
  /** Detected hosting / edge platform profile and adaptive pacing strategy. */
  hostingProfile?: HostingProfileSummary;
  /** Present when an anti-bot challenge gate stopped the crawl early (never bypassed). */
  challengeDetected?: { provider: string; reason: string; url: string } | null;
  /** Remaining frontier queue when a crawl is cancelled (enables resume). */
  remainingQueue?: Array<{ url: string; depth: number; parentPath: string | null }>;
  /** Passive vulnerability & susceptibility indicators (observed client-side vs. inferred server-side). */
  indicators?: VulnerabilityIndicator[];
  /** True when the crawl was cancelled before finishing the queue. */
  cancelled?: boolean;
}

interface QueueEntry {
  url: string;
  depth: number;
  parentPath: string | null;
}

interface PageData {
  url: string;
  body: string;
  status: number;
  title: string | null;
  depth: number;
}

function normalizeUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

function pathOf(raw: string): string {
  try {
    return new URL(raw).pathname || "/";
  } catch {
    return raw;
  }
}

/** Resolve a possibly-relative value against a base URL, or null if invalid. */
function resolveUrl(value: string, base: string): string | null {
  try {
    return new URL(value, base).toString();
  } catch {
    return null;
  }
}

function contentTypeOf(headers: Record<string, unknown>): string | null {
  const value = headers["content-type"];
  return typeof value === "string" ? value : null;
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

const MAX_BODY_CHARS = 512 * 1024;
const MAX_TOTAL_BODY_CHARS = 8 * 1024 * 1024;

/** Capped copy of the fetched bodies, safe to hand to the preview. */
function cappedBodies(bodies: ReadonlyMap<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  let total = 0;
  for (const [url, body] of bodies) {
    if (total >= MAX_TOTAL_BODY_CHARS) {
      break;
    }
    const capped = body.length > MAX_BODY_CHARS ? body.slice(0, MAX_BODY_CHARS) : body;
    result[url] = capped;
    total += capped.length;
  }
  return result;
}

function resourceKind(parsedKind: "image" | "script" | "style"): DiscoveredResource["kind"] {
  if (parsedKind === "script") return "js";
  if (parsedKind === "style") return "css";
  return "image";
}

export async function crawl(startUrl: string, options: CrawlOptions = {}): Promise<CrawlResult> {
  const start = normalizeUrl(startUrl);
  if (start === null) {
    throw new GuardError("invalid-configuration", "Mapper supports only http and https targets.", { url: startUrl });
  }

  const mode = options.mode ?? DEFAULT_MODE;
  const preset = resolveCrawlMode(mode, options.maxDepth);
  const maxDepth = preset.depth;
  const maxPages = options.maxPages ?? 40;
  const maxJsBytes = options.maxJsBytes ?? 25_000_000;
  const sameOriginOnly = options.sameOriginOnly !== false;
  const startOrigin = new URL(start).origin;
  const limiter = createRequestLimiter(options.limiterPerMinute ?? 60);

  const queue: QueueEntry[] =
    options.initialQueue && options.initialQueue.length > 0
      ? options.initialQueue.map((q) => ({ ...q }))
      : [{ url: start, depth: 0, parentPath: null }];
  const queued = new Set<string>(queue.map((q) => canonicalizeUrl(q.url) ?? q.url));
  const fetchedPages = new Set<string>();
  const resourceUrls = new Map<string, DiscoveredResource>();
  const fetchedResources = new Set<string>();
  const routes = new Map<string, DiscoveredRoute>();
  const components = new Map<string, DiscoveredComponent>();
  const relationships: DiscoveredRelationship[] = [];
  const checks: GuardCheck[] = [];
  const bodies = new Map<string, string>();
  const headers: Record<string, string> = {};
  const routeHeaders: Record<string, Record<string, string>> = {};
  const anomalies: CrawlAnomaly[] = [];
  const errors: Array<{ url: string; message: string }> = [];
  const pages: CrawlResult["pages"] = [];
  const renderingRoutes = new Map<string, RenderingClassification>();
  const endpoints: DiscoveredEndpoint[] = [];
  const endpointKeys = new Set<string>();
  const sourceMaps: UnpackedSourceMap[] = [];
  const sourceMapExposureBodies = new Map<string, string>();
  const sourceMapExposureResources: Array<{ url: string; kind?: string }> = [];
  const graphqlOperations: GraphqlOperation[] = [];
  const realtimeEvents: RealtimeEvent[] = [];
  const trackers: TrackerMatch[] = [];
  const workersAndWasm: NonNullable<CrawlResult["workersAndWasm"]> = [];
  const serviceWorkers: ServiceWorkerRegistrationEvidence[] = [];
  const cookieAttributes: CookieAttributeObservation[] = [];
  const ssrStates: SsrStateBlob[] = [];
  let wafDetected: string | null = null;
  let tlsInfo: TlsInspection | undefined;
  const screenshots: Record<string, string> = {};
  const staticBodies: Record<string, string> = {};
  let cancelled = false;
  const adaptToHosting = options.adaptToHosting !== false;
  let detectedHosting: HostingProfile | null = null;
  let challengeDetected: { provider: string; reason: string; url: string } | null = null;
  let consecutiveChallenges = 0;
  let adaptiveDelayMs = 0;
  let hostingSkippedCount = 0;
  let preCrawlChallenged = false;

  const abortableSleep = (ms: number): Promise<void> => {
    if (ms <= 0 || options.signal?.aborted) return Promise.resolve();
    return new Promise((resolveSleep) => {
      const onAbort = () => {
        clearTimeout(timer);
        resolveSleep();
      };
      const timer = setTimeout(() => {
        options.signal?.removeEventListener("abort", onAbort);
        resolveSleep();
      }, ms);
      options.signal?.addEventListener("abort", onAbort, { once: true });
    });
  };

  const recordEndpoints = (items: readonly DiscoveredEndpoint[]): void => {
    for (const item of items) {
      const key = `${item.kind}|${item.method}|${item.url}`;
      if (!endpointKeys.has(key)) {
        endpointKeys.add(key);
        endpoints.push(item);
      }
    }
  };
  /** Content hash -> the first URL that carried it, for duplicate-state handling. */
  const seenContent = new Map<string, string>();
  let resourceFetches = 0;
  let duplicateCount = 0;

  /** Add a URL to the frontier once, by canonical key, at the given depth. */
  const enqueue = (rawUrl: string, depth: number, parentPath: string | null): void => {
    if (depth > maxDepth) {
      return;
    }
    const normalized = normalizeUrl(rawUrl);
    if (normalized === null) {
      return;
    }
    if (depth > 0 && !isPathInScope(pathOf(normalized), options.includePaths, options.excludePaths)) {
      return;
    }
    if (adaptToHosting && depth > 0 && shouldSkipHostingPath(detectedHosting, pathOf(normalized))) {
      hostingSkippedCount += 1;
      return;
    }
    const key = canonicalizeUrl(normalized) ?? normalized;
    if (queued.has(key)) {
      return;
    }
    queued.add(key);
    const shouldPrioritize =
      adaptToHosting &&
      detectedHosting !== null &&
      detectedHosting.prioritizePatterns.some((re) => re.test(pathOf(normalized)));
    if (shouldPrioritize) {
      queue.unshift({ url: normalized, depth, parentPath });
    } else {
      queue.push({ url: normalized, depth, parentPath });
    }
  };

  const addRoute = (route: DiscoveredRoute): void => {
    const key = `${route.path}|${route.source}`;
    if (!routes.has(key)) {
      routes.set(key, route);
    }
  };

  const addResource = (resource: DiscoveredResource): void => {
    if (!resourceUrls.has(resource.url)) {
      resourceUrls.set(resource.url, resource);
    }
  };

  const addComponent = (component: DiscoveredComponent): void => {
    const key = `${component.origin}:${component.name}`;
    if (!components.has(key)) {
      components.set(key, component);
    }
  };

  const addRelationship = (relationship: DiscoveredRelationship): void => {
    const exists = relationships.some(
      (entry) =>
        entry.fromRef === relationship.fromRef &&
        entry.toRef === relationship.toRef &&
        entry.kind === relationship.kind,
    );
    if (!exists) {
      relationships.push(relationship);
    }
  };

  /** Record links as observed routes and add the in-scope ones to the frontier. */
  const recordLinks = (links: readonly { href: string }[], depth: number, parentPath: string): void => {
    for (const link of links) {
      const normalized = normalizeUrl(link.href);
      if (normalized === null) {
        continue;
      }
      if (sameOriginOnly && new URL(normalized).origin !== startOrigin) {
        continue;
      }
      addRoute({
        path: pathOf(normalized),
        depth,
        parentPath,
        observed: true,
        source: "html-link",
        confidence: "observed",
      });
      enqueue(normalized, depth, parentPath);
    }
  };

  const fetchResource = async (resource: DiscoveredResource, page: PageData): Promise<void> => {
    if (resourceFetches >= 25 || fetchedResources.has(resource.url)) {
      return;
    }
    fetchedResources.add(resource.url);
    resourceFetches += 1;

    try {
      const result = await secureFetch(resource.url, {
        localScope: options.localScope === true,
        localScopeReason: options.localScopeReason ?? null,
        resolver: options.resolver,
        limiter,
        headers: options.headers,
        cookies: options.cookies,
        userAgent: options.userAgent ?? getClientProfile(options.clientProfile).userAgent,
        ...(resource.kind === "js" || resource.kind === "sourcemap" ? { maxResponseBytes: maxJsBytes } : {}),
      });
      checks.push(...result.checks);
      bodies.set(resource.url, result.body);
      for (const [name, value] of Object.entries(result.headers)) {
        if (typeof value === "string" && headers[name] === undefined) {
          headers[name] = value;
        }
      }

      const updated: DiscoveredResource = {
        ...resource,
        contentType: contentTypeOf(result.headers),
        bytes: Buffer.byteLength(result.body, "utf8"),
        sha256: sha256(result.body),
      };
      resourceUrls.set(resource.url, updated);

      const resourcePath = pathOf(page.url);
      addRelationship({
        fromRef: resourcePath,
        toRef: resource.url,
        kind: "route->resource",
        evidence: "HTML reference",
      });

      if (resource.kind === "css") {
        const parsed = parseCss(result.body);
        for (const className of parsed.classes) {
          addComponent({
            name: className,
            origin: "css-class",
            sourceResourceUrl: resource.url,
            confidence: "inferred",
          });
          addRelationship({
            fromRef: `css-class:${className}`,
            toRef: resource.url,
            kind: "component->resource",
            evidence: "CSS class selector",
          });
        }
        for (const media of parsed.mediaQueries) {
          addRelationship({
            fromRef: resource.url,
            toRef: media,
            kind: "media-query",
            evidence: "CSS rule",
          });
        }
      }

      if (resource.kind === "js") {
        const parsed = parseJs(result.body);
        for (const identifier of parsed.identifiers) {
          addComponent({
            name: identifier,
            origin: "js-identifier",
            sourceResourceUrl: resource.url,
            confidence: "inferred",
          });
          addRelationship({
            fromRef: `js-identifier:${identifier}`,
            toRef: resource.url,
            kind: "component->resource",
            evidence: "JavaScript declaration",
          });
        }
        for (const routePath of parsed.routeLikeStrings) {
          addRoute({
            path: routePath,
            depth: page.depth + 1,
            parentPath: resourcePath,
            observed: false,
            source: "js-route",
            confidence: "inferred",
          });
        }
        // In the JavaScript-aware modes the eligible candidates are not just
        // mapped: they join the crawl queue so the discovered routes are read.
        if (preset.jsCrawl) {
          for (const candidate of selectRouteCandidates(parsed.routeLikeStrings)) {
            const absolute = resolveUrl(candidate, resource.url);
            if (absolute === null) {
              continue;
            }
            if (sameOriginOnly && new URL(absolute).origin !== startOrigin) {
              continue;
            }
            enqueue(absolute, page.depth + 1, resourcePath);
          }
        }
        recordEndpoints(extractApiEndpoints({ js: result.body, sourceUrl: resource.url }));
        for (const registration of extractServiceWorkerRegistrations(result.body, resource.url)) {
          const targetUrl = resolveUrl(registration.scriptUrl, resource.url);
          if (targetUrl && !serviceWorkers.some((entry) => entry.targetUrl === targetUrl && entry.scope === registration.scope)) {
            serviceWorkers.push({ ...registration, targetUrl });
          }
        }
        const adv = analyseJsAdvanced(result.body, resource.url);
        for (const op of adv.graphqlOperations) {
          if (!graphqlOperations.some((e) => e.type === op.type && e.name === op.name)) graphqlOperations.push(op);
        }
        for (const ev of adv.realtimeEvents) {
          if (!realtimeEvents.some((e) => e.transport === ev.transport && e.event === ev.event)) realtimeEvents.push(ev);
        }
        for (const tr of adv.trackers) {
          if (!trackers.some((e) => e.name === tr.name)) trackers.push(tr);
        }
        for (const ww of adv.workersAndWasm) {
          if (!workersAndWasm.some((e) => e.kind === ww.kind && e.target === ww.target)) {
            workersAndWasm.push(ww);
          }
        }
        if (preset.jsCrawl) {
          for (const candidate of selectRouteCandidates(adv.routerPaths)) {
            const absolute = resolveUrl(candidate, resource.url);
            if (absolute !== null && (!sameOriginOnly || new URL(absolute).origin === startOrigin)) {
              enqueue(absolute, page.depth + 1, resourcePath);
            }
          }
        }
        if (parsed.sourceMappingUrl !== null) {
          const mapUrl = new URL(parsed.sourceMappingUrl, resource.url).toString();
          const mapResource: DiscoveredResource = {
            url: mapUrl,
            kind: "sourcemap",
            contentType: null,
            bytes: null,
            sha256: null,
          };
          addResource(mapResource);
          await fetchResource(mapResource, page);
        }
      }

      if (resource.kind === "sourcemap") {
        const unpacked = parseSourceMap(result.body, resource.url);
        if (unpacked !== null) {
          sourceMaps.push(unpacked);
          for (const snippet of unpacked.sourceSnippets ?? []) {
            const virtualUrl = `${resource.url}#${snippet.path}`;
            sourceMapExposureBodies.set(virtualUrl, snippet.content);
            sourceMapExposureResources.push({ url: virtualUrl, kind: "js" });
            bodies.set(virtualUrl, snippet.content);
            addResource({
              url: virtualUrl,
              kind: "js",
              contentType: "text/javascript; source-map",
              bytes: Buffer.byteLength(snippet.content, "utf8"),
              sha256: sha256(snippet.content),
            });
            recordEndpoints(extractApiEndpoints({ js: snippet.content, sourceUrl: virtualUrl }));
          }
          for (const comp of unpacked.components) {
            addComponent({
              name: comp,
              origin: "js-identifier",
              sourceResourceUrl: resource.url,
              confidence: "reconstructed",
            });
          }
          for (const routePath of unpacked.routes) {
            addRoute({
              path: routePath,
              depth: page.depth + 1,
              parentPath: pathOf(resource.url),
              observed: false,
              source: "js-route",
              confidence: "inferred",
            });
            if (preset.jsCrawl) {
              const absolute = resolveUrl(routePath, resource.url);
              if (absolute !== null && (!sameOriginOnly || new URL(absolute).origin === startOrigin)) {
                enqueue(absolute, page.depth + 1, pathOf(resource.url));
              }
            }
          }
        }
      }

      if (resource.kind === "manifest") {
        const parsed = parseManifest(result.body);
        for (const icon of parsed.icons) {
          addResource({
            url: new URL(icon, resource.url).toString(),
            kind: "image",
            contentType: null,
            bytes: null,
            sha256: null,
          });
        }
        for (const sourceMap of parsed.sourceMapUrls) {
          addResource({
            url: new URL(sourceMap, resource.url).toString(),
            kind: "sourcemap",
            contentType: null,
            bytes: null,
            sha256: null,
          });
        }
      }
    } catch (error) {
      if (error instanceof GuardError && error.check !== null) {
        checks.push(error.check);
      }
      errors.push({
        url: resource.url,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  // Best-effort discovery of robots.txt and sitemap.xml on the target origin.
  const tryDiscoveryFile = async (fileUrl: string): Promise<string | null> => {
    if (options.signal?.aborted || preCrawlChallenged) return null;
    try {
      const res = await secureFetch(fileUrl, {
        localScope: options.localScope === true,
        localScopeReason: options.localScopeReason ?? null,
        resolver: options.resolver,
        limiter,
        headers: options.headers,
        cookies: options.cookies,
        userAgent: options.userAgent ?? getClientProfile(options.clientProfile).userAgent,
      });
      checks.push(...res.checks);
      if (detectedHosting === null) {
        const probeProfile = detectHostingProfile(res.headers, res.body);
        if (probeProfile.id !== "origin") {
          detectedHosting = probeProfile;
          if (adaptToHosting && probeProfile.politeDelayMs > 0) {
            adaptiveDelayMs = probeProfile.politeDelayMs;
          }
        }
      }
      const probeChallenge = detectBotChallenge(res.status, res.headers, res.body);
      if (probeChallenge.detected) {
        preCrawlChallenged = true;
        wafDetected = probeChallenge.provider;
        return null;
      }
      if (res.status >= 200 && res.status < 300 && res.body.trim() !== "") {
        return res.body;
      }
    } catch {
      // Missing or blocked discovery file is non-fatal.
    }
    return null;
  };

  if (options.seedUrls && options.seedUrls.length > 0) {
    for (const rawSeed of options.seedUrls) {
      const trimmed = rawSeed.trim();
      if (!trimmed) continue;
      const resolved = resolveUrl(trimmed, start);
      if (resolved === null) continue;
      if (sameOriginOnly && new URL(resolved).origin !== startOrigin) continue;
      enqueue(resolved, 1, "/");
    }
  }

  const sitemapQueue: Array<{ url: string; depth: number }> = [{ url: `${startOrigin}/sitemap.xml`, depth: 0 }];
  const visitedSitemaps = new Set<string>();
  const robotsBody = options.includeRobotsAndSitemap === false ? null : await tryDiscoveryFile(`${startOrigin}/robots.txt`);
  if (robotsBody !== null) {
    addResource({
      url: `${startOrigin}/robots.txt`,
      kind: "other",
      contentType: "text/plain",
      bytes: Buffer.byteLength(robotsBody, "utf8"),
      sha256: sha256(robotsBody),
    });
    const parsedRobots = parseRobotsTxt(robotsBody);
    for (const p of parsedRobots.paths) {
      addRoute({
        path: p,
        depth: 1,
        parentPath: "/",
        observed: false,
        source: "robots",
        confidence: "inferred",
      });
      const abs = resolveUrl(p, startOrigin);
      if (abs !== null && (!sameOriginOnly || new URL(abs).origin === startOrigin)) {
        enqueue(abs, 1, "/");
      }
    }
    for (const sm of parsedRobots.sitemaps) {
      if (!sameOriginOnly || new URL(sm).origin === startOrigin) {
        if (!sitemapQueue.some((entry) => entry.url === sm)) {
          sitemapQueue.push({ url: sm, depth: 0 });
        }
      }
    }
  }

  if (options.includeRobotsAndSitemap !== false) {
    while (sitemapQueue.length > 0 && visitedSitemaps.size < 8) {
      const nextSm = sitemapQueue.shift();
      if (nextSm === undefined || visitedSitemaps.has(nextSm.url)) continue;
      visitedSitemaps.add(nextSm.url);

      let smBody = await tryDiscoveryFile(nextSm.url);
      if (smBody === null) continue;
      if (/\.xml\.gz(?:[?#]|$)/i.test(nextSm.url)) {
        try {
          const unzipped = gunzipSync(Buffer.from(smBody, "latin1"), { maxOutputLength: 5_000_000 });
          smBody = unzipped.toString("utf8");
        } catch {
          continue;
        }
      }
      if (!/<\s*(?:urlset|sitemapindex)\b/i.test(smBody)) continue;
      addResource({
        url: nextSm.url,
        kind: "other",
        contentType: "application/xml",
        bytes: Buffer.byteLength(smBody, "utf8"),
        sha256: sha256(smBody),
      });
      const parsedSm = parseSitemapXml(smBody);
      for (const loc of parsedSm.urls.slice(0, 50)) {
        try {
          if (sameOriginOnly && new URL(loc).origin !== startOrigin) continue;
        } catch {
          continue;
        }
        const p = pathOf(loc);
        addRoute({
          path: p,
          depth: 1,
          parentPath: "/",
          observed: false,
          source: "sitemap",
          confidence: "inferred",
        });
        enqueue(loc, 1, "/");
      }
      if (nextSm.depth < 2) {
        for (const nested of parsedSm.nestedSitemaps) {
          try {
            if (sameOriginOnly && new URL(nested).origin !== startOrigin) continue;
          } catch {
            continue;
          }
          if (!visitedSitemaps.has(nested) && !sitemapQueue.some((e) => e.url === nested)) {
            sitemapQueue.push({ url: nested, depth: nextSm.depth + 1 });
          }
        }
      }
    }
  }

  if (start.startsWith("https://")) {
    try {
      const u = new URL(start);
      tlsInfo = await inspectTls(u.hostname, u.port ? Number(u.port) : 443, 2500);
    } catch {
      // Non-fatal if TLS inspection cannot connect or times out.
    }
  }

  if (options.includeRobotsAndSitemap !== false) {
    const wellKnownConfigs = [
      { path: "/.well-known/security.txt", kind: "other" as const, ct: "text/plain" },
      { path: "/config.json", kind: "other" as const, ct: "application/json" },
      { path: "/env.js", kind: "js" as const, ct: "application/javascript" },
      { path: "/runtime-config.js", kind: "js" as const, ct: "application/javascript" },
      { path: "/version.json", kind: "other" as const, ct: "application/json" },
      { path: "/openapi.json", kind: "other" as const, ct: "application/json" },
      { path: "/swagger.json", kind: "other" as const, ct: "application/json" },
    ];
    for (const probe of wellKnownConfigs) {
      const probeUrl = `${startOrigin}${probe.path}`;
      const probeBody = await tryDiscoveryFile(probeUrl);
      if (probeBody === null) continue;
      // Ignore SPA catch-all HTML fallbacks.
      if (/^\s*<(?:!doctype\s+html|html\b)/i.test(probeBody)) continue;
      bodies.set(probeUrl, probeBody);
      addResource({
        url: probeUrl,
        kind: probe.kind,
        contentType: probe.ct,
        bytes: Buffer.byteLength(probeBody, "utf8"),
        sha256: sha256(probeBody),
      });
      if (probe.path === "/openapi.json" || probe.path === "/swagger.json") {
        recordEndpoints(parseOpenApiSpec(probeBody, probeUrl));
      }
    }
  }

  // In the deep mode, a headless browser reads each page and its links join the
  // same frontier. Bounded so a large site cannot render without limit.
  const playwrightReady = preset.renderCrawl ? await isPlaywrightAvailable() : false;
  let renderBudget = playwrightReady ? 5 : 0;

  while (queue.length > 0 && pages.length < maxPages) {
    if (options.signal?.aborted) {
      cancelled = true;
      break;
    }
    const entry = queue.shift();
    if (entry === undefined) {
      break;
    }
    if (fetchedPages.has(entry.url)) {
      continue;
    }
    if (adaptToHosting && entry.depth > 0 && shouldSkipHostingPath(detectedHosting, pathOf(entry.url))) {
      hostingSkippedCount += 1;
      continue;
    }
    fetchedPages.add(entry.url);
    options.onProgress?.({
      pagesCrawled: pages.length,
      queueSize: queue.length,
      currentUrl: entry.url,
      routesFound: routes.size,
      resourcesFound: resourceUrls.size,
      hostingProfileLabel: detectedHosting?.label,
    });

    if (adaptToHosting && adaptiveDelayMs > 0 && pages.length > 0) {
      await abortableSleep(Math.min(adaptiveDelayMs, 3000));
      if (options.signal?.aborted) {
        cancelled = true;
        break;
      }
    }

    let data: PageData;
    let durationMs = 0;
    try {
      const t0 = Date.now();
      const result = await secureFetch(entry.url, {
        localScope: options.localScope === true,
        localScopeReason: options.localScopeReason ?? null,
        resolver: options.resolver,
        limiter,
        headers: options.headers,
        cookies: options.cookies,
        userAgent: options.userAgent ?? getClientProfile(options.clientProfile).userAgent,
      });
      durationMs = Date.now() - t0;
      checks.push(...result.checks);
      bodies.set(result.url, result.body);
      const pageHdrs: Record<string, string> = {};
      for (const [name, value] of Object.entries(result.headers)) {
        if (name.toLowerCase() === "set-cookie") continue;
        if (typeof value === "string") {
          pageHdrs[name.toLowerCase()] = value;
          if (pages.length === 0 || headers[name] === undefined) {
            headers[name] = value;
          }
        }
      }
      routeHeaders[pathOf(result.url)] = pageHdrs;
      cookieAttributes.push(...parseCookieAttributes(result.headers["set-cookie"], pathOf(result.url)));
      if (result.status >= 500) {
        anomalies.push({ url: result.url, kind: "server-error", detail: `HTTP ${result.status}` });
      }
      if (durationMs > 2500) {
        anomalies.push({ url: result.url, kind: "slow-response", detail: `${durationMs} ms` });
      }
      const ct = pageHdrs["content-type"] ?? "";
      if (/json/i.test(ct) && Buffer.byteLength(result.body, "utf8") > 500_000) {
        anomalies.push({
          url: result.url,
          kind: "large-json",
          detail: `${Math.round(Buffer.byteLength(result.body, "utf8") / 1024)} KB JSON payload`,
        });
      }
      const parsed = parseHtml(result.body, result.url);
      ssrStates.push(...extractSsrState(result.body, result.url));

      // Detect hosting/edge platform on the first response and configure adaptive pacing.
      if (detectedHosting === null) {
        detectedHosting = detectHostingProfile(result.headers, result.body);
        if (adaptToHosting && detectedHosting.politeDelayMs > 0) {
          adaptiveDelayMs = detectedHosting.politeDelayMs;
        }
      }

      // Transparently detect anti-bot / WAF challenge interstitials (never bypass).
      const challenge = detectBotChallenge(result.status, result.headers, result.body);
      if (challenge.detected) {
        consecutiveChallenges += 1;
        wafDetected = challenge.provider;
        if (pages.length === 0 || consecutiveChallenges >= 2) {
          challengeDetected = {
            provider: challenge.provider,
            reason: challenge.reason,
            url: result.url,
          };
          data = {
            url: result.url,
            body: result.body,
            status: result.status,
            title: parsed.title,
            depth: entry.depth,
          };
          pages.push(data);
          break;
        }
      } else {
        consecutiveChallenges = 0;
      }

      if (result.status === 403 || result.status === 429 || result.status === 503) {
        const hdrText = JSON.stringify(result.headers).toLowerCase();
        if (/cf-ray|cloudflare/.test(hdrText)) wafDetected = "Cloudflare";
        else if (/x-amzn-waf|awselb/.test(hdrText)) wafDetected = "AWS WAF";
        else if (/akamai/.test(hdrText)) wafDetected = "Akamai";
        else if (result.status === 429) wafDetected = "Rate-limited (429)";
        if (adaptToHosting) {
          const retryMs = parseRetryAfterMs(result.headers, 6000);
          adaptiveDelayMs = Math.min(3000, Math.max(adaptiveDelayMs * 2 || 500, retryMs ?? 800));
          await abortableSleep(retryMs ?? 600);
        } else {
          await abortableSleep(250);
        }
      } else if (adaptToHosting && durationMs > 4000) {
        // Gently back off when edge/origin TTFB spikes.
        adaptiveDelayMs = Math.min(2000, Math.max(adaptiveDelayMs + 250, 500));
      }
      data = {
        url: result.url,
        body: result.body,
        status: result.status,
        title: parsed.title,
        depth: entry.depth,
      };
    } catch (error) {
      if (error instanceof GuardError && error.check !== null) {
        checks.push(error.check);
      }
      errors.push({
        url: entry.url,
        message: error instanceof Error ? error.message : String(error),
      });
      continue;
    }

    // Duplicate-state handling: identical content under another URL is recorded
    // but its links are not re-read, so the crawl does not loop on the same page.
    const contentHash = sha256(data.body);
    const firstSeenUrl = seenContent.get(contentHash);
    const duplicate = firstSeenUrl !== undefined && firstSeenUrl !== data.url;
    if (firstSeenUrl === undefined) {
      seenContent.set(contentHash, data.url);
    }
    if (duplicate) {
      duplicateCount += 1;
    }

    pages.push({
      url: data.url,
      status: data.status,
      title: data.title,
      depth: data.depth,
      durationMs,
      ...(duplicate ? { duplicate: true } : {}),
    });
    const pagePath = pathOf(data.url);
    renderingRoutes.set(pagePath, classifyRendering({ html: data.body, url: data.url }));

    addRoute({
      path: pagePath,
      depth: data.depth,
      parentPath: entry.parentPath,
      observed: true,
      source: "html-link",
      confidence: "observed",
    });
    addResource({
      url: data.url,
      kind: "html",
      contentType: null,
      bytes: Buffer.byteLength(data.body, "utf8"),
      sha256: contentHash,
    });

    if (duplicate) {
      continue;
    }

    // Deep mode: render the page and let its links join the frontier too.
    if (renderBudget > 0) {
      renderBudget -= 1;
      try {
        const rendered = await renderGuarded(data.url, {
          localScope: options.localScope === true,
          localScopeReason: options.localScopeReason ?? null,
          resolver: options.resolver,
          limiter,
          headers: options.headers,
          cookies: options.cookies,
          userAgent: options.userAgent ?? getClientProfile(options.clientProfile).userAgent,
          clientProfile: options.clientProfile,
          screenshot: true,
          loginFlow: options.loginFlow,
        });
        checks.push(...rendered.checks);
        if (rendered.screenshotBase64 !== null) {
          screenshots[pathOf(rendered.finalUrl)] = rendered.screenshotBase64;
        }
        if (rendered.html.trim() !== "") {
          const renderedPath = pathOf(rendered.finalUrl);
          if (staticBodies[renderedPath] === undefined) {
            staticBodies[renderedPath] = data.body.slice(0, MAX_BODY_CHARS);
          }
          bodies.set(rendered.finalUrl, rendered.html);
          const observed = classifyRendering({ html: rendered.html, url: rendered.finalUrl });
          renderingRoutes.set(renderedPath, {
            ...observed,
            confidence: "observed",
            evidence: ["Observed the post-JavaScript DOM in a headless browser.", ...observed.evidence],
          });
          const parsedRendered = parseHtml(rendered.html, rendered.finalUrl);
          recordLinks(parsedRendered.links, data.depth + 1, pagePath);
        }
      } catch (error) {
        errors.push({ url: data.url, message: error instanceof Error ? error.message : String(error) });
      }
    }

    const parsed = parseHtml(data.body, data.url);
    recordLinks(parsed.links, data.depth + 1, pagePath);
    recordEndpoints(extractApiEndpoints({ forms: parsed.forms, sourceUrl: data.url }));

    for (const resource of parsed.resources) {
      const discovered: DiscoveredResource = {
        url: resource.url,
        kind: resourceKind(resource.kind),
        contentType: null,
        bytes: null,
        sha256: null,
      };
      addResource(discovered);
      addRelationship({
        fromRef: pagePath,
        toRef: resource.url,
        kind: "route->resource",
        evidence: "HTML reference",
      });
      if (resource.kind === "script" || resource.kind === "style") {
        await fetchResource(discovered, data);
      }
    }

    const manifest = parseManifest(data.body);
    if (manifest.manifestUrl !== null) {
      const manifestUrl = new URL(manifest.manifestUrl, data.url).toString();
      const manifestResource: DiscoveredResource = {
        url: manifestUrl,
        kind: "manifest",
        contentType: null,
        bytes: null,
        sha256: null,
      };
      addResource(manifestResource);
      await fetchResource(manifestResource, data);
    }
    for (const sourceMap of manifest.sourceMapUrls) {
      addResource({
        url: new URL(sourceMap, data.url).toString(),
        kind: "sourcemap",
        contentType: null,
        bytes: null,
        sha256: null,
      });
    }
  }

  // Optional dynamic pass (Section 6.3): render the start route in a browser and
  // classify the post-JavaScript DOM. Skipped unless asked for and installed.
  let dynamic = false;
  if (options.dynamic === true && (await isPlaywrightAvailable())) {
    try {
      const rendered = await renderGuarded(start, {
        localScope: options.localScope === true,
        localScopeReason: options.localScopeReason ?? null,
        resolver: options.resolver,
        limiter,
        headers: options.headers,
        cookies: options.cookies,
        userAgent: options.userAgent ?? getClientProfile(options.clientProfile).userAgent,
        clientProfile: options.clientProfile,
        screenshot: true,
        loginFlow: options.loginFlow,
      });
      checks.push(...rendered.checks);
      dynamic = true;
      if (rendered.screenshotBase64 !== null) {
        screenshots[pathOf(rendered.finalUrl)] = rendered.screenshotBase64;
      }
      if (rendered.html.trim() !== "") {
        const renderedPath = pathOf(rendered.finalUrl);
        if (staticBodies[renderedPath] === undefined) {
          const existingStatic = bodies.get(rendered.finalUrl) ?? bodies.get(start);
          if (existingStatic !== undefined) {
            staticBodies[renderedPath] = existingStatic.slice(0, MAX_BODY_CHARS);
          }
        }
        const observed = classifyRendering({ html: rendered.html, url: rendered.finalUrl });
        bodies.set(rendered.finalUrl, rendered.html);
        renderingRoutes.set(renderedPath, {
          ...observed,
          confidence: "observed",
          evidence: ["Observed the post-JavaScript DOM in a headless browser.", ...observed.evidence],
        });
      }
    } catch (error) {
      errors.push({ url: start, message: error instanceof Error ? error.message : String(error) });
    }
  }

  const exposureBodies = new Map(bodies);
  for (const [k, v] of sourceMapExposureBodies) {
    exposureBodies.set(k, v);
  }
  const findings = analyseExposure({
    resources: [...resourceUrls.values(), ...sourceMapExposureResources],
    bodies: exposureBodies,
    headers,
  });

  if (challengeDetected !== null) {
    findings.push({
      category: "security-header",
      severity: "info",
      title: `Anti-bot challenge detected (${challengeDetected.provider})`,
      detail: `${challengeDetected.reason} Mapper stopped crawling blocked routes politely and did not attempt to bypass the challenge.`,
      evidence: challengeDetected.url,
      redacted: false,
      reveal: null,
      sourceUrl: challengeDetected.url,
      line: null,
      column: null,
    });
  }

  const indicators = analyseVulnerabilityIndicators({
    targetUrl: start,
    resources: [...resourceUrls.values()],
    bodies: exposureBodies,
    endpoints,
    routes: [...routes.values()],
    headers,
    realtimeEvents,
    graphqlOperations,
  });

  const rendering = Object.fromEntries(renderingRoutes);

  return {
    coverage: {
      attempted: pages.length + errors.length,
      fetched: pages.length,
      failed: errors.length,
      skipped: hostingSkippedCount,
      capped: !cancelled && !challengeDetected && queue.length > 0 ? queue.length : 0,
      cancelled,
      reasons: [
        ...(challengeDetected ? [`Stopped early: ${challengeDetected.provider} anti-bot challenge detected`] : []),
        ...(hostingSkippedCount > 0 && detectedHosting ? [`Skipped ${hostingSkippedCount} ${detectedHosting.label} internal noise path(s)`] : []),
        ...(errors.length > 0 ? [`${errors.length} fetches failed or were blocked`] : []),
        ...(!cancelled && !challengeDetected && queue.length > 0 ? [`Page limit reached; ${queue.length} queued URLs were not fetched`] : []),
        ...(cancelled && queue.length > 0 ? [`Crawl cancelled; ${queue.length} queued URLs remain`] : []),
      ],
    },
    pages,
    routes: [...routes.values()],
    resources: [...resourceUrls.values()],
    components: [...components.values()],
    relationships,
    findings,
    checks,
    blocked: [],
    errors,
    mode,
    duplicates: duplicateCount,
    bodies: cappedBodies(bodies),
    rendering: { summary: summariseRendering(rendering), routes: rendering, dynamic },
    endpoints,
    sourceMaps,
    responseHeaders: Object.keys(headers).length > 0 ? headers : undefined,
    routeHeaders: Object.keys(routeHeaders).length > 0 ? routeHeaders : undefined,
    anomalies: anomalies.length > 0 ? anomalies : undefined,
    graphqlOperations: graphqlOperations.length > 0 ? graphqlOperations : undefined,
    realtimeEvents: realtimeEvents.length > 0 ? realtimeEvents : undefined,
    trackers: trackers.length > 0 ? trackers : undefined,
    workersAndWasm: workersAndWasm.length > 0 ? workersAndWasm : undefined,
    serviceWorkers: serviceWorkers.length > 0 ? serviceWorkers : undefined,
    cookieAttributes: cookieAttributes.length > 0 ? cookieAttributes : undefined,
    clientHintObservation: {
      userAgent: options.userAgent ?? getClientProfile(options.clientProfile).userAgent,
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      clientHintsSent: Object.entries(options.headers ?? {})
        .filter(([name]) => /^sec-ch-/i.test(name))
        .map(([name, value]) => ({ name: name.toLowerCase(), value: value.slice(0, 300) })),
      note: `${getClientProfile(options.clientProfile).note} Only explicitly configured Sec-CH headers are listed; browser-generated client hints are not inferred.`,
    },
    ssrStates: ssrStates.length > 0 ? ssrStates : undefined,
    tls: tlsInfo,
    wafDetected,
    hostingProfile: detectedHosting
      ? {
          id: detectedHosting.id,
          label: detectedHosting.label,
          evidence: detectedHosting.evidence,
          strategySummary: detectedHosting.strategySummary,
          adapted: adaptToHosting,
        }
      : undefined,
    challengeDetected,
    remainingQueue: cancelled && queue.length > 0 ? queue : undefined,
    indicators: indicators.length > 0 ? indicators : undefined,
    screenshots: Object.keys(screenshots).length > 0 ? screenshots : undefined,
    staticBodies: Object.keys(staticBodies).length > 0 ? staticBodies : undefined,
    ...(cancelled ? { cancelled: true } : {}),
  };
}
