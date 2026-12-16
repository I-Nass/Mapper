/**
 * Route evidence for the reconstruction preview.
 *
 * Two paths:
 *   - the crawl already fetched the route, so reuse the bodies Mapper holds, and
 *   - otherwise fetch the route on demand. The desktop shell does that through
 *     the guard; a plain browser falls back to fetch, the same way the scan does.
 */

import type { CrawlResult } from "../core/discovery/crawler.ts";
import { assembleRouteEvidence, failedRouteEvidence, type RouteEvidence } from "../core/visual/routeEvidence.ts";
import { parseHtml } from "../core/scan/parseHtml.ts";

import type { ScanAuth } from "./scanBrowser.ts";

/** Turn a route path into the absolute URL Mapper fetches and displays for copying. */
export function resolveVisualRouteUrl(route: string | null, base: string | null | undefined): string | null {
  if (!route || !base) return null;
  try {
    return new URL(route, base).toString();
  } catch {
    return route;
  }
}

export interface RouteEvidenceRequest {
  url: string;
  localScope: boolean;
  localScopeReason?: string | null;
  auth?: ScanAuth;
}

const MAX_STYLES = 12;
const MAX_SCRIPTS = 20;
const MAX_RESOURCE_CHARS = 512 * 1024;

function pathOf(raw: string): string {
  try {
    return new URL(raw).pathname || "/";
  } catch {
    return raw;
  }
}

function inlineStyles(html: string): string[] {
  const out: string[] = [];
  for (const match of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    if (match[1].trim() !== "") {
      out.push(match[1]);
    }
  }
  return out;
}

function inlineScripts(html: string): string[] {
  const out: string[] = [];
  for (const match of html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (match[1].trim() !== "") {
      out.push(match[1]);
    }
  }
  return out;
}

/** Build evidence for a route from data the crawl already fetched. Null when it did not. */
export function evidenceFromCrawl(crawl: CrawlResult | null, route: string): RouteEvidence | null {
  if (crawl === null) {
    return null;
  }
  const bodies = crawl.bodies ?? {};
  const page = crawl.pages.find((entry) => pathOf(entry.url) === route) ?? null;
  if (page === null) {
    return null;
  }
  const html = bodies[page.url];
  if (html === undefined || html.trim() === "") {
    return null;
  }

  const parsed = parseHtml(html, page.url);
  const css = [
    ...inlineStyles(html),
    ...parsed.resources
      .filter((resource) => resource.kind === "style")
      .map((resource) => bodies[resource.url] ?? ""),
  ].filter((part) => part.trim() !== "");
  const scripts = [
    ...parsed.resources
      .filter((resource) => resource.kind === "script")
      .map((resource) => bodies[resource.url])
      .filter((body): body is string => typeof body === "string"),
    ...inlineScripts(html),
  ].filter((source) => source.trim() !== "");

  return assembleRouteEvidence({
    requestedUrl: page.url,
    finalUrl: page.url,
    status: page.status,
    html,
    css: css.join("\n"),
    scripts,
  });
}

const CAP = (text: string): string => (text.length > MAX_RESOURCE_CHARS ? text.slice(0, MAX_RESOURCE_CHARS) : text);

async function browserEvidence(request: RouteEvidenceRequest): Promise<RouteEvidence> {
  try {
    const response = await fetch(request.url, { redirect: "follow", headers: request.auth?.headers });
    const html = await response.text();
    const parsed = parseHtml(html, response.url);

    const css = inlineStyles(html);
    const scripts = inlineScripts(html);

    for (const ref of parsed.resources.filter((resource) => resource.kind === "style").slice(0, MAX_STYLES)) {
      try {
        const result = await fetch(ref.url, { headers: request.auth?.headers });
        css.push(CAP(await result.text()));
      } catch {
        // A stylesheet the browser cannot read stays a missing part.
      }
    }
    for (const ref of parsed.resources.filter((resource) => resource.kind === "script").slice(0, MAX_SCRIPTS)) {
      try {
        const result = await fetch(ref.url, { headers: request.auth?.headers });
        scripts.push(CAP(await result.text()));
      } catch {
        // Same for a script.
      }
    }

    return assembleRouteEvidence({
      requestedUrl: request.url,
      finalUrl: response.url,
      status: response.status,
      html,
      css: css.join("\n"),
      scripts,
    });
  } catch (error) {
    const message =
      error instanceof Error && /failed to fetch/i.test(error.message)
        ? "This site did not let the browser read this route. Use the desktop app for the guarded fetch."
        : error instanceof Error
          ? error.message
          : String(error);
    return failedRouteEvidence(request.url, message);
  }
}

export async function fetchRouteEvidence(request: RouteEvidenceRequest): Promise<RouteEvidence> {
  const api = (
    window as unknown as { electronAPI?: { fetchRoute?: (payload: unknown) => Promise<RouteEvidence> } }
  ).electronAPI;
  if (api?.fetchRoute !== undefined) {
    return api.fetchRoute({
      url: request.url,
      localScope: request.localScope,
      localScopeReason: request.localScopeReason ?? null,
      headers: request.auth?.headers,
      cookies: request.auth?.cookies,
    });
  }
  return browserEvidence(request);
}
