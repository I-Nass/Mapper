/**
 * Crawl wiring (Phase 2).
 *
 * The desktop app crawls in Node through the Electron shell (crawlCli.ts),
 * where the guard, the DNS check and the request limit live. The browser build
 * has no guard and no Node crypto, so crawlInBrowser repeats the crawl with a
 * plain fetch and a scope check on every URL. It is best effort, because a
 * browser cannot read a response that the site does not allow.
 */

import { analyseExposure } from "../core/exposure/detect.ts";
import { analyseVulnerabilityIndicators } from "../core/analysis/vulnIndicators.ts";
import { parseCss } from "../core/discovery/parseCss.ts";
import { extractApiEndpoints, type DiscoveredEndpoint } from "../core/discovery/parseEndpoints.ts";
import { parseJs } from "../core/discovery/parseJs.ts";
import {
  analyseJsAdvanced,
  type GraphqlOperation,
  type RealtimeEvent,
  type TrackerMatch,
} from "../core/discovery/parseJsAdvanced.ts";
import { parseManifest } from "../core/discovery/parseManifest.ts";
import { parseSourceMap, type UnpackedSourceMap } from "../core/discovery/parseSourceMap.ts";
import {
  classifyRendering,
  summariseRendering,
  type RenderingClassification,
} from "../core/rendering/classify.ts";
import { parseHtml } from "../core/scan/parseHtml.ts";
import { evaluateTarget } from "../core/scope/policy.ts";
import { DEFAULT_MODE, isPathInScope, resolveCrawlMode, selectRouteCandidates, type DiscoveryMode } from "../core/discovery/modes.ts";
import { canonicalizeUrl } from "../core/discovery/url.ts";
import type {
  CrawlProgress,
  CrawlResult,
  DiscoveredComponent,
  DiscoveredRelationship,
  DiscoveredResource,
  DiscoveredRoute,
} from "../core/discovery/crawler.ts";
import type { ScanAuth } from "./scanBrowser.ts";

export interface CrawlRunOptions {
  localScope: boolean;
  localScopeReason?: string | null;
  /**
   * Discovery mode (Section 5.1, Phase 4). The browser path supports `direct`,
   * `links` and `js`; `deep` runs like `js` here because a browser has no
   * headless renderer.
   */
  mode?: DiscoveryMode;
  maxDepth?: number;
  maxPages?: number;
  limiterPerMinute?: number;
  sameOriginOnly?: boolean;
  /** Electron guarded requests apply this User-Agent. Browser fetch cannot override it. */
  userAgent?: string;
  clientProfile?: import("../core/net/clientProfiles.ts").ClientProfileId;
  includeRobotsAndSitemap?: boolean;
  adaptToHosting?: boolean;
  includePaths?: string[];
  excludePaths?: string[];
  maxJsBytes?: number;
  seedUrls?: string[];
  loginFlow?: import("../core/net/playwrightAdapter.ts").LoginFlowProfile;
  initialQueue?: Array<{ url: string; depth: number; parentPath: string | null }>;
  auth?: ScanAuth;
  /** Ask the desktop shell to render the start route with a headless browser when installed. */
  dynamic?: boolean;
  /** Test hook. Default is the global fetch. */
  fetchImpl?: typeof fetch;
  /** Live progress callback. */
  onProgress?: (progress: CrawlProgress) => void;
  /** Abort signal to cancel an in-flight crawl. */
  signal?: AbortSignal;
}

/** The operator's discovery choice, carried from the form to the crawl call. */
export interface CrawlChoice {
  mode: DiscoveryMode;
  maxDepth?: number;
  maxPages?: number;
  limiterPerMinute?: number;
  sameOriginOnly?: boolean;
  userAgent?: string;
  clientProfile?: import("../core/net/clientProfiles.ts").ClientProfileId;
  includeRobotsAndSitemap?: boolean;
  adaptToHosting?: boolean;
  includePaths?: string[];
  excludePaths?: string[];
  maxJsBytes?: number;
  seedUrls?: string[];
  loginFlow?: import("../core/net/playwrightAdapter.ts").LoginFlowProfile;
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

function safeResolve(value: string, base: string): string | null {
  try {
    return new URL(value, base).toString();
  } catch {
    return null;
  }
}

function resourceKind(kind: "image" | "script" | "style"): DiscoveredResource["kind"] {
  if (kind === "script") return "js";
  if (kind === "style") return "css";
  return "image";
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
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

function emptyResult(message: string): CrawlResult {
  return {
    pages: [],
    routes: [],
    resources: [],
    components: [],
    relationships: [],
    findings: [],
    checks: [],
    blocked: [],
    errors: [{ url: "", message }],
  };
}

interface FetchTextResult {
  url: string;
  status: number;
  body: string;
  contentType: string | null;
}

export async function crawlInBrowser(startUrl: string, options: CrawlRunOptions): Promise<CrawlResult> {
  const request = options.fetchImpl ?? fetch;
  const start = normalizeUrl(startUrl);
  if (start === null) {
    return emptyResult("Mapper supports only http and https targets.");
  }

  const mode = options.mode ?? DEFAULT_MODE;
  const preset = resolveCrawlMode(mode, options.maxDepth);
  const maxDepth = preset.depth;
  const maxPages = options.maxPages ?? 40;
  const sameOriginOnly = options.sameOriginOnly !== false;
  const startOrigin = new URL(start).origin;
  const extraHeaders = options.auth?.headers;
  const cookieHeader =
    options.auth?.cookies === undefined || options.auth.cookies.length === 0
      ? undefined
      : options.auth.cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");

  const checks: CrawlResult["checks"] = [];
  const errors: Array<{ url: string; message: string }> = [];
  const routes = new Map<string, DiscoveredRoute>();
  const resources = new Map<string, DiscoveredResource>();
  const components = new Map<string, DiscoveredComponent>();
  const relationships: DiscoveredRelationship[] = [];
  const bodies = new Map<string, string>();
  const headers: Record<string, string> = {};
  const pages: CrawlResult["pages"] = [];
  const renderingRoutes = new Map<string, RenderingClassification>();
  const endpoints: DiscoveredEndpoint[] = [];
  const endpointKeys = new Set<string>();
  const sourceMaps: UnpackedSourceMap[] = [];
  const graphqlOperations: GraphqlOperation[] = [];
  const realtimeEvents: RealtimeEvent[] = [];
  const trackers: TrackerMatch[] = [];
  let cancelled = false;

  const recordEndpoints = (items: readonly DiscoveredEndpoint[]): void => {
    for (const item of items) {
      const key = `${item.kind}|${item.method}|${item.url}`;
      if (!endpointKeys.has(key)) {
        endpointKeys.add(key);
        endpoints.push(item);
      }
    }
  };
  let resourceFetches = 0;

  const addRoute = (route: DiscoveredRoute): void => {
    const key = `${route.path}|${route.source}`;
    if (!routes.has(key)) {
      routes.set(key, route);
    }
  };

  const addResource = (resource: DiscoveredResource): void => {
    if (!resources.has(resource.url)) {
      resources.set(resource.url, resource);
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

  const allowed = (url: string): boolean => {
    const decision = evaluateTarget(url, {
      localScope: options.localScope === true,
      localScopeReason: options.localScopeReason ?? null,
    });
    checks.push({
      allowed: decision.allowed,
      reason: decision.reason,
      message: decision.message,
      addressClass: decision.addressClass,
      addresses: [],
      dnsValidationRequired: decision.dnsValidationRequired,
      record: decision.record,
    });
    return decision.allowed;
  };

  const fetchText = async (url: string): Promise<FetchTextResult | null> => {
    try {
      const requestHeaders: Record<string, string> = { ...extraHeaders };
      if (cookieHeader !== undefined) {
        requestHeaders["cookie"] = cookieHeader;
      }
      const response = await request(url, { redirect: "follow", headers: requestHeaders });
      const body = await response.text();
      const contentType = response.headers.get("content-type");
      return { url: response.url || url, status: response.status, body, contentType };
    } catch (error) {
      errors.push({ url, message: error instanceof Error ? error.message : String(error) });
      return null;
    }
  };

  const fetchResource = async (resource: DiscoveredResource, pagePath: string, pageDepth: number): Promise<void> => {
    if (resourceFetches >= 25 || !allowed(resource.url)) {
      return;
    }
    resourceFetches += 1;
    const result = await fetchText(resource.url);
    if (result === null) {
      return;
    }
    bodies.set(resource.url, result.body);
    resources.set(resource.url, {
      ...resource,
      contentType: result.contentType,
      bytes: byteLength(result.body),
      sha256: null,
    });
    addRelationship({
      fromRef: pagePath,
      toRef: resource.url,
      kind: "route->resource",
      evidence: "HTML reference",
    });

    if (resource.kind === "css") {
      const parsed = parseCss(result.body);
      for (const className of parsed.classes) {
        addComponent({ name: className, origin: "css-class", sourceResourceUrl: resource.url, confidence: "inferred" });
        addRelationship({
          fromRef: `css-class:${className}`,
          toRef: resource.url,
          kind: "component->resource",
          evidence: "CSS class selector",
        });
      }
      for (const media of parsed.mediaQueries) {
        addRelationship({ fromRef: resource.url, toRef: media, kind: "media-query", evidence: "CSS rule" });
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
          depth: pageDepth + 1,
          parentPath: pagePath,
          observed: false,
          source: "js-route",
          confidence: "inferred",
        });
      }
      // In the JavaScript-aware modes the eligible candidates also join the queue.
      if (preset.jsCrawl) {
        for (const candidate of selectRouteCandidates(parsed.routeLikeStrings)) {
          const absolute = safeResolve(candidate, resource.url);
          if (absolute === null) {
            continue;
          }
          if (sameOriginOnly && new URL(absolute).origin !== startOrigin) {
            continue;
          }
          enqueue(absolute, pageDepth + 1, pagePath);
        }
      }
      recordEndpoints(extractApiEndpoints({ js: result.body, sourceUrl: resource.url }));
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
      if (parsed.sourceMappingUrl !== null) {
        const absolute = safeResolve(parsed.sourceMappingUrl, resource.url);
        if (absolute !== null) {
          const mapResource: DiscoveredResource = {
            url: absolute,
            kind: "sourcemap",
            contentType: null,
            bytes: null,
            sha256: null,
          };
          addResource(mapResource);
          await fetchResource(mapResource, pagePath, pageDepth);
        }
      }
    }

    if (resource.kind === "sourcemap") {
      const unpacked = parseSourceMap(result.body, resource.url);
      if (unpacked !== null) {
        sourceMaps.push(unpacked);
        for (const snippet of unpacked.sourceSnippets ?? []) {
          const virtualUrl = `${resource.url}#${snippet.path}`;
          bodies.set(virtualUrl, snippet.content);
          addResource({
            url: virtualUrl,
            kind: "js",
            contentType: "text/javascript; source-map",
            bytes: byteLength(snippet.content),
            sha256: null,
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
            depth: pageDepth + 1,
            parentPath: pagePath,
            observed: false,
            source: "js-route",
            confidence: "inferred",
          });
        }
      }
    }

    if (resource.kind === "manifest") {
      const parsed = parseManifest(result.body);
      for (const icon of parsed.icons) {
        const absolute = safeResolve(icon, resource.url);
        if (absolute !== null) {
          addResource({ url: absolute, kind: "image", contentType: null, bytes: null, sha256: null });
        }
      }
    }
  };

  const queue: Array<{ url: string; depth: number; parentPath: string | null }> = [
    { url: start, depth: 0, parentPath: null },
  ];
  const queued = new Set<string>([canonicalizeUrl(start) ?? start]);
  const fetchedPages = new Set<string>();

  /** Add a URL to the frontier once, by canonical key, at the given depth. */
  const enqueue = (rawUrl: string, depth: number, parentPath: string | null): void => {
    if (depth > maxDepth) {
      return;
    }
    if (depth > 0 && !isPathInScope(pathOf(rawUrl), options.includePaths, options.excludePaths)) {
      return;
    }
    const key = canonicalizeUrl(rawUrl) ?? rawUrl;
    if (queued.has(key)) {
      return;
    }
    queued.add(key);
    queue.push({ url: rawUrl, depth, parentPath });
  };

  if (options.seedUrls && options.seedUrls.length > 0) {
    for (const rawSeed of options.seedUrls) {
      const trimmed = rawSeed.trim();
      if (!trimmed) continue;
      const resolved = safeResolve(trimmed, start);
      if (resolved === null) continue;
      if (sameOriginOnly && new URL(resolved).origin !== startOrigin) continue;
      enqueue(resolved, 1, "/");
    }
  }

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
    fetchedPages.add(entry.url);
    options.onProgress?.({
      pagesCrawled: pages.length,
      queueSize: queue.length,
      currentUrl: entry.url,
      routesFound: routes.size,
      resourcesFound: resources.size,
    });

    if (!allowed(entry.url)) {
      errors.push({ url: entry.url, message: "Blocked by the scope policy." });
      continue;
    }

    const result = await fetchText(entry.url);
    if (result === null) {
      continue;
    }

    bodies.set(result.url, result.body);
    const parsedPage = parseHtml(result.body, result.url);
    pages.push({ url: result.url, status: result.status, title: parsedPage.title, depth: entry.depth });

    const pagePath = pathOf(result.url);
    renderingRoutes.set(pagePath, classifyRendering({ html: result.body, url: result.url }));
    recordEndpoints(extractApiEndpoints({ forms: parsedPage.forms, sourceUrl: result.url }));
    addRoute({
      path: pagePath,
      depth: entry.depth,
      parentPath: entry.parentPath,
      observed: true,
      source: "html-link",
      confidence: "observed",
    });
    addResource({
      url: result.url,
      kind: "html",
      contentType: result.contentType,
      bytes: byteLength(result.body),
      sha256: null,
    });

    for (const link of parsedPage.links) {
      const normalized = normalizeUrl(link.href);
      if (normalized === null) {
        continue;
      }
      if (sameOriginOnly && new URL(normalized).origin !== startOrigin) {
        continue;
      }
      addRoute({
        path: pathOf(normalized),
        depth: entry.depth + 1,
        parentPath: pagePath,
        observed: true,
        source: "html-link",
        confidence: "observed",
      });
      enqueue(normalized, entry.depth + 1, pagePath);
    }

    for (const resource of parsedPage.resources) {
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
        await fetchResource(discovered, pagePath, entry.depth);
      }
    }

    const manifest = parseManifest(result.body);
    if (manifest.manifestUrl !== null) {
      const absolute = safeResolve(manifest.manifestUrl, result.url);
      if (absolute !== null) {
        const manifestResource: DiscoveredResource = {
          url: absolute,
          kind: "manifest",
          contentType: null,
          bytes: null,
          sha256: null,
        };
        addResource(manifestResource);
        await fetchResource(manifestResource, pagePath, entry.depth);
      }
    }
  }

  const findings = analyseExposure({ resources: [...resources.values()], bodies, headers });
  const indicators = analyseVulnerabilityIndicators({
    targetUrl: start,
    resources: [...resources.values()],
    bodies,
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
      skipped: 0,
      capped: !cancelled && queue.length > 0 ? queue.length : 0,
      cancelled,
      reasons: [
        ...(errors.length ? [`${errors.length} fetches failed or were blocked`] : []),
        ...(!cancelled && queue.length > 0 ? [`Page limit reached; ${queue.length} queued URLs were not fetched`] : []),
        ...(cancelled && queue.length > 0 ? [`Crawl cancelled; ${queue.length} queued URLs remain`] : []),
      ],
    },
    pages,
    routes: [...routes.values()],
    resources: [...resources.values()],
    components: [...components.values()],
    relationships,
    findings,
    indicators: indicators.length > 0 ? indicators : undefined,
    checks,
    blocked: [],
    errors,
    mode,
    bodies: cappedBodies(bodies),
    rendering: { summary: summariseRendering(rendering), routes: rendering, dynamic: false },
    endpoints,
    sourceMaps,
    responseHeaders: Object.keys(headers).length > 0 ? headers : undefined,
    graphqlOperations: graphqlOperations.length > 0 ? graphqlOperations : undefined,
    realtimeEvents: realtimeEvents.length > 0 ? realtimeEvents : undefined,
    trackers: trackers.length > 0 ? trackers : undefined,
    ...(cancelled ? { cancelled: true } : {}),
  };
}

interface ElectronCrawlApi {
  crawl?: (payload: unknown) => Promise<CrawlResult>;
  startCrawl?: (payload: unknown) => Promise<CrawlResult>;
  cancelCrawl?: (crawlId: string) => Promise<boolean>;
  onCrawlProgress?: (listener: (data: { crawlId: string; progress: CrawlProgress }) => void) => () => void;
}

/** Crawl through the desktop shell when it is present, otherwise in the browser. */
export async function runCrawl(startUrl: string, options: CrawlRunOptions): Promise<CrawlResult> {
  const api =
    typeof window === "undefined"
      ? undefined
      : (window as unknown as { electronAPI?: ElectronCrawlApi }).electronAPI;

  const payload = {
    requestedUrl: startUrl,
    localScope: options.localScope === true,
    localScopeReason: options.localScopeReason ?? null,
    mode: options.mode,
    maxDepth: options.maxDepth,
    maxPages: options.maxPages,
    limiterPerMinute: options.limiterPerMinute,
    sameOriginOnly: options.sameOriginOnly,
    userAgent: options.userAgent,
    clientProfile: options.clientProfile,
    includeRobotsAndSitemap: options.includeRobotsAndSitemap,
    adaptToHosting: options.adaptToHosting,
    includePaths: options.includePaths,
    excludePaths: options.excludePaths,
    loginFlow: options.loginFlow,
    initialQueue: options.initialQueue,
    dynamic: options.dynamic === true,
    headers: options.auth?.headers,
    cookies: options.auth?.cookies,
  };

  if (api?.startCrawl !== undefined) {
    const crawlId = `crawl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const unsubscribe = api.onCrawlProgress?.((event) => {
      if (event.crawlId === crawlId) {
        options.onProgress?.(event.progress);
      }
    });
    const onAbort = () => {
      void api.cancelCrawl?.(crawlId);
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });
    try {
      return await api.startCrawl({ ...payload, crawlId });
    } finally {
      unsubscribe?.();
      options.signal?.removeEventListener("abort", onAbort);
    }
  }

  if (api?.crawl !== undefined) {
    return api.crawl(payload);
  }

  return crawlInBrowser(startUrl, options);
}
