/**
 * A plain URL list for another tool (Section 25.7, Phase 4).
 *
 * Burp Suite and OWASP ZAP can import a list of URLs. This builder prints one
 * absolute URL per line: every discovered route and resource, de-duplicated.
 * It is read-only and adds no attack surface of its own.
 */

import type { DiscoveredResource, DiscoveredRoute } from "../discovery/crawler.ts";

export interface UrlListInput {
  /** The session target, used to turn a route path into an absolute URL. */
  baseUrl: string;
  routes: readonly DiscoveredRoute[];
  resources: readonly DiscoveredResource[];
}

function originOf(baseUrl: string): string | null {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return null;
  }
}

function absolute(value: string, origin: string | null): string {
  try {
    return new URL(value, origin ?? undefined).toString();
  } catch {
    return value;
  }
}

/** One absolute URL per line: routes first, then resources, then the origin. */
export function buildUrlList(input: UrlListInput): string {
  const origin = originOf(input.baseUrl);
  const seen = new Set<string>();
  const lines: string[] = [];

  const add = (value: string): void => {
    if (value === "" || seen.has(value)) {
      return;
    }
    seen.add(value);
    lines.push(value);
  };

  for (const route of input.routes) {
    add(absolute(route.path, origin));
  }
  for (const resource of input.resources) {
    add(resource.url);
  }
  if (origin !== null) {
    add(`${origin}/`);
  }

  return lines.join("\n");
}
