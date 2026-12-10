/**
 * Discovery crawler (Section 5.1 and 11.2, Phase 2).
 *
 * Breadth-first, read-only crawl. Every request goes through secureFetch, so
 * the scope policy and the request limit apply to every page and resource.
 * The crawler returns data. It does not write to the database.
 */

import { createHash } from "node:crypto";

import {
  GuardError,
  createRequestLimiter,
  secureFetch,
  type AddressResolver,
  type GuardCheck,
} from "../net/guard.ts";
import { isPlaywrightAvailable, renderGuarded } from "../net/playwrightAdapter.ts";
import { analyseExposure } from "../exposure/detect.ts";
import {
  classifyRendering,
  summariseRendering,
  type RenderingClassification,
  type RenderingSummary,
} from "../rendering/classify.ts";
import { parseHtml } from "../scan/parseHtml.ts";
import { parseCss } from "./parseCss.ts";
import { parseJs } from "./parseJs.ts";
import { parseManifest } from "./parseManifest.ts";
import { DEFAULT_MODE, resolveCrawlMode, selectRouteCandidates, type DiscoveryMode } from "./modes.ts";
import { canonicalizeUrl } from "./url.ts";

export type RouteConfidence = "observed" | "reconstructed" | "partial" | "inferred" | "unavailable";

export interface DiscoveredRoute {
  path: string;
  depth: number;
  parentPath: string | null;
  observed: boolean;
  source: "html-link" | "js-route" | "manifest" | "browser";
  confidence: RouteConfidence;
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
  /** Cookies for an authorized authenticated session. Held in memory only. */
  cookies?: Array<{ name: string; value: string; domain?: string }>;
  /**
   * When true and Playwright is installed, Mapper renders the start route in a
   * headless browser and classifies the post-JavaScript DOM. The static crawl is
   * unchanged; this only adds a dynamic observation (Section 6.3).
   */
  dynamic?: boolean;
}

export interface CrawlResult {
  pages: Array<{ url: string; status: number; title: string | null; depth: number; duplicate?: boolean }>;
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
  /** Evidence based rendering estimate per route, with a session summary (Section 6.4). */
  rendering?: {
    summary: RenderingSummary;
    routes: Record<string, RenderingClassification>;
    /** True when a headless browser observed the post-JavaScript DOM. */
    dynamic: boolean;
  };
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
  const sameOriginOnly = options.sameOriginOnly !== false;
  const startOrigin = new URL(start).origin;
  const limiter = createRequestLimiter(options.limiterPerMinute ?? 60);

  const queue: QueueEntry[] = [{ url: start, depth: 0, parentPath: null }];
  const queued = new Set<string>([canonicalizeUrl(start) ?? start]);
  const fetchedPages = new Set<string>();
  const resourceUrls = new Map<string, DiscoveredResource>();
  const fetchedResources = new Set<string>();
  const routes = new Map<string, DiscoveredRoute>();
  const components = new Map<string, DiscoveredComponent>();
  const relationships: DiscoveredRelationship[] = [];
  const checks: GuardCheck[] = [];
  const bodies = new Map<string, string>();
  const headers: Record<string, string> = {};
  const errors: Array<{ url: string; message: string }> = [];
  const pages: CrawlResult["pages"] = [];
  const renderingRoutes = new Map<string, RenderingClassification>();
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
    const key = canonicalizeUrl(normalized) ?? normalized;
    if (queued.has(key)) {
      return;
    }
    queued.add(key);
    queue.push({ url: normalized, depth, parentPath });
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
      addRoute({
        path: pathOf(normalized),
        depth,
        parentPath,
        observed: true,
        source: "html-link",
        confidence: "observed",
      });
      if (sameOriginOnly && new URL(normalized).origin !== startOrigin) {
        continue;
      }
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
      });
      checks.push(...result.checks);
      bodies.set(resource.url, result.body);
      for (const [name, value] of Object.entries(result.headers)) {
        if (typeof value === "string") {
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
        if (parsed.sourceMappingUrl !== null) {
          addResource({
            url: new URL(parsed.sourceMappingUrl, resource.url).toString(),
            kind: "sourcemap",
            contentType: null,
            bytes: null,
            sha256: null,
          });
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

  // In the deep mode, a headless browser reads each page and its links join the
  // same frontier. Bounded so a large site cannot render without limit.
  const playwrightReady = preset.renderCrawl ? await isPlaywrightAvailable() : false;
  let renderBudget = playwrightReady ? 5 : 0;

  while (queue.length > 0 && pages.length < maxPages) {
    const entry = queue.shift();
    if (entry === undefined) {
      break;
    }
    if (fetchedPages.has(entry.url)) {
      continue;
    }
    fetchedPages.add(entry.url);

    let data: PageData;
    try {
      const result = await secureFetch(entry.url, {
        localScope: options.localScope === true,
        localScopeReason: options.localScopeReason ?? null,
        resolver: options.resolver,
        limiter,
        headers: options.headers,
        cookies: options.cookies,
      });
      checks.push(...result.checks);
      bodies.set(result.url, result.body);
      for (const [name, value] of Object.entries(result.headers)) {
        if (typeof value === "string") {
          headers[name] = value;
        }
      }
      const parsed = parseHtml(result.body, result.url);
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
        });
        checks.push(...rendered.checks);
        if (rendered.html.trim() !== "") {
          bodies.set(rendered.finalUrl, rendered.html);
          const renderedPath = pathOf(rendered.finalUrl);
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
      });
      checks.push(...rendered.checks);
      dynamic = true;
      if (rendered.html.trim() !== "") {
        const observed = classifyRendering({ html: rendered.html, url: rendered.finalUrl });
        bodies.set(rendered.finalUrl, rendered.html);
        renderingRoutes.set(pathOf(rendered.finalUrl), {
          ...observed,
          confidence: "observed",
          evidence: ["Observed the post-JavaScript DOM in a headless browser.", ...observed.evidence],
        });
      }
    } catch (error) {
      errors.push({ url: start, message: error instanceof Error ? error.message : String(error) });
    }
  }

  const findings = analyseExposure({
    resources: [...resourceUrls.values()],
    bodies,
    headers,
  });

  const rendering = Object.fromEntries(renderingRoutes);

  return {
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
  };
}
