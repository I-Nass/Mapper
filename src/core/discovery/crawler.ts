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
import { analyseExposure } from "../exposure/detect.ts";
import { parseHtml } from "../scan/parseHtml.ts";
import { parseCss } from "./parseCss.ts";
import { parseJs } from "./parseJs.ts";
import { parseManifest } from "./parseManifest.ts";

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
}

export interface CrawlOptions {
  maxDepth?: number;
  maxPages?: number;
  sameOriginOnly?: boolean;
  localScope?: boolean;
  localScopeReason?: string | null;
  limiterPerMinute?: number;
  resolver?: AddressResolver;
}

export interface CrawlResult {
  pages: Array<{ url: string; status: number; title: string | null; depth: number }>;
  routes: DiscoveredRoute[];
  resources: DiscoveredResource[];
  components: DiscoveredComponent[];
  relationships: DiscoveredRelationship[];
  findings: DiscoveredFinding[];
  checks: GuardCheck[];
  blocked: [];
  errors: Array<{ url: string; message: string }>;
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

function contentTypeOf(headers: Record<string, unknown>): string | null {
  const value = headers["content-type"];
  return typeof value === "string" ? value : null;
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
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

  const maxDepth = options.maxDepth ?? 2;
  const maxPages = options.maxPages ?? 40;
  const sameOriginOnly = options.sameOriginOnly !== false;
  const startOrigin = new URL(start).origin;
  const limiter = createRequestLimiter(options.limiterPerMinute ?? 60);

  const queue: QueueEntry[] = [{ url: start, depth: 0, parentPath: null }];
  const queued = new Set<string>([start]);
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
  let resourceFetches = 0;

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

    pages.push({ url: data.url, status: data.status, title: data.title, depth: data.depth });
    const pagePath = pathOf(data.url);
    const parsed = parseHtml(data.body, data.url);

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
      sha256: sha256(data.body),
    });

    for (const link of parsed.links) {
      const normalized = normalizeUrl(link.href);
      if (normalized === null) {
        continue;
      }
      const linkPath = pathOf(normalized);
      addRoute({
        path: linkPath,
        depth: data.depth + 1,
        parentPath: pagePath,
        observed: true,
        source: "html-link",
        confidence: "observed",
      });

      if (sameOriginOnly && new URL(normalized).origin !== startOrigin) {
        continue;
      }
      if (data.depth + 1 <= maxDepth && !queued.has(normalized)) {
        queued.add(normalized);
        queue.push({ url: normalized, depth: data.depth + 1, parentPath: pagePath });
      }
    }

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

  const findings = analyseExposure({
    resources: [...resourceUrls.values()],
    bodies,
    headers,
  });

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
  };
}
