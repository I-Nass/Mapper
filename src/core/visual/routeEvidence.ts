/**
 * Route evidence (Section 5.2).
 *
 * One shape describes everything Mapper knows about a single route: the HTML it
 * received, the stylesheets and scripts it fetched, and the media the page
 * references. It is assembled from two sources:
 *   - the crawl result, when the route was fetched during the scan, and
 *   - a guarded on-demand fetch, when the operator opens a route that was not
 *     crawled (or a route from a scan that was reloaded from the database).
 *
 * The module is pure. The fetching lives in the CLI and the renderer.
 */

import { parseHtml } from "../scan/parseHtml.ts";

export type RouteResourceKind = "html" | "css" | "js" | "image" | "font" | "media" | "other";

export interface RouteEvidenceResource {
  url: string;
  kind: RouteResourceKind;
}

export interface RouteEvidence {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  title: string | null;
  html: string;
  css: string;
  scripts: string[];
  links: string[];
  resources: RouteEvidenceResource[];
  forms: number;
  /** Absolute URLs of media the page references: images, video, audio, fonts and CSS urls(). */
  media: string[];
  /** Unique origins behind that media, for the preview policy. */
  origins: string[];
  error: string | null;
}

const VIDEO_SOURCE_RE = /<(?:video|source|audio)\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi;
const POSTER_RE = /<video\b[^>]*\bposter\s*=\s*["']([^"']+)["']/gi;
const CSS_URL_RE = /url\(\s*['"]?([^'")]+)['"]?\s*\)/gi;

function resolveOrNull(value: string, base: string): string | null {
  const trimmed = value.trim();
  if (trimmed === "" || /^(data:|blob:|javascript:|mailto:|tel:)/i.test(trimmed)) {
    return null;
  }
  try {
    return new URL(trimmed, base).toString();
  } catch {
    return null;
  }
}

function collectMatches(source: string, pattern: RegExp, base: string): string[] {
  const out: string[] = [];
  pattern.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    const resolved = resolveOrNull(match[1], base);
    if (resolved !== null) {
      out.push(resolved);
    }
  }
  return out;
}

function isHttp(url: string): boolean {
  return /^https?:/i.test(url);
}

function originsOf(urls: readonly string[]): string[] {
  const origins = new Set<string>();
  for (const url of urls) {
    try {
      const origin = new URL(url).origin;
      if (origin !== "null" && /^https?:/i.test(origin)) {
        origins.add(origin);
      }
    } catch {
      // A URL Mapper cannot parse carries no origin to allow.
    }
  }
  return [...origins];
}

export interface AssembleRouteEvidenceInput {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  html: string;
  css: string;
  scripts: string[];
}

export function assembleRouteEvidence(input: AssembleRouteEvidenceInput): RouteEvidence {
  const base = input.finalUrl || input.requestedUrl;
  const parsed = parseHtml(input.html, base);

  const resources: RouteEvidenceResource[] = [{ url: base, kind: "html" }];
  for (const resource of parsed.resources) {
    resources.push({
      url: resource.url,
      kind: resource.kind === "script" ? "js" : resource.kind === "style" ? "css" : "image",
    });
  }

  const media = [
    ...resources.filter((resource) => resource.kind === "image" && isHttp(resource.url)).map((resource) => resource.url),
    ...collectMatches(input.html, VIDEO_SOURCE_RE, base),
    ...collectMatches(input.html, POSTER_RE, base),
    ...collectMatches(input.css, CSS_URL_RE, base),
  ];

  return {
    requestedUrl: input.requestedUrl,
    finalUrl: base,
    status: input.status,
    title: parsed.title,
    html: input.html,
    css: input.css,
    scripts: input.scripts,
    links: parsed.links.map((link) => link.text || link.href),
    resources,
    forms: parsed.forms.length,
    media,
    origins: originsOf(media),
    error: null,
  };
}

/** An evidence record that carries only a failure, so the view has something to show. */
export function failedRouteEvidence(requestedUrl: string, message: string): RouteEvidence {
  return {
    requestedUrl,
    finalUrl: requestedUrl,
    status: 0,
    title: null,
    html: "",
    css: "",
    scripts: [],
    links: [],
    resources: [],
    forms: 0,
    media: [],
    origins: [],
    error: message,
  };
}
