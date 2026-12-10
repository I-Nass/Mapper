/**
 * Route evidence CLI (Phase 5 wiring).
 *
 * The Electron shell spawns this script when the operator opens a route for
 * reconstruction. It fetches the route, its stylesheets and its scripts through
 * secureFetch, so the scope policy, the DNS check and the request limit apply to
 * every request. Images and video are not downloaded; their origins are reported
 * so the preview frame may load them itself. It prints one RouteEvidence row as
 * JSON and writes nothing to the database.
 */

import { secureFetch } from "../net/guard.ts";
import { parseHtml } from "../scan/parseHtml.ts";
import { assembleRouteEvidence, failedRouteEvidence } from "./routeEvidence.ts";

interface Input {
  url: string;
  localScope?: boolean;
  localScopeReason?: string | null;
  headers?: Record<string, string>;
  cookies?: Array<{ name: string; value: string }>;
  maxStyles?: number;
  maxScripts?: number;
  maxResourceBytes?: number;
}

const MAX_RESOURCE_CHARS_DEFAULT = 512 * 1024;

function cap(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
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

const raw = process.argv[2];
if (typeof raw !== "string" || raw.length === 0) {
  process.stderr.write("Missing route input.\n");
  process.exit(2);
}

let input: Input;
try {
  input = JSON.parse(raw) as Input;
} catch {
  process.stderr.write("Bad route input.\n");
  process.exit(2);
}

const guardOptions = {
  localScope: input.localScope === true,
  localScopeReason: input.localScopeReason ?? null,
  headers: input.headers,
  cookies: input.cookies,
};

const maxResourceChars = input.maxResourceBytes ?? MAX_RESOURCE_CHARS_DEFAULT;

try {
  const page = await secureFetch(input.url, guardOptions);
  const parsed = parseHtml(page.body, page.url);

  const css: string[] = inlineStyles(page.body);
  const scripts: string[] = inlineScripts(page.body);

  const styles = parsed.resources.filter((resource) => resource.kind === "style").slice(0, input.maxStyles ?? 12);
  const scriptRefs = parsed.resources.filter((resource) => resource.kind === "script").slice(0, input.maxScripts ?? 20);

  for (const ref of styles) {
    try {
      const result = await secureFetch(ref.url, guardOptions);
      css.push(cap(result.body, maxResourceChars));
    } catch {
      // A stylesheet Mapper cannot fetch stays a missing part, never an invented one.
    }
  }
  for (const ref of scriptRefs) {
    try {
      const result = await secureFetch(ref.url, guardOptions);
      scripts.push(cap(result.body, maxResourceChars));
    } catch {
      // Same for a script.
    }
  }

  const evidence = assembleRouteEvidence({
    requestedUrl: input.url,
    finalUrl: page.url,
    status: page.status,
    html: cap(page.body, MAX_RESOURCE_CHARS_DEFAULT * 4),
    css: css.join("\n"),
    scripts,
  });
  process.stdout.write(JSON.stringify(evidence));
  process.exit(0);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stdout.write(JSON.stringify(failedRouteEvidence(input.url, message)));
  process.exit(0);
}
