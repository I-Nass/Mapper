/**
 * Manifest and source-map parser (Section 5.3, Phase 2).
 *
 * Accepts either a web app manifest (JSON) or an HTML document that points at
 * one. The parser is pure, so tests need no server.
 */

export interface ParsedManifest {
  manifestUrl: string | null;
  sourceMapUrls: string[];
  appName: string | null;
  icons: string[];
}

function unique(values: Iterable<string>): string[] {
  return [...new Set(values)];
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(name + "\\s*=\\s*[\"']([^\"']*)[\"']", "i").exec(tag);
  return match === null ? null : match[1];
}

function parseJson(text: string): ParsedManifest | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const manifest = value as {
    name?: unknown;
    short_name?: unknown;
    icons?: unknown;
    sourceMappingURL?: unknown;
  };

  const icons: string[] = [];
  if (Array.isArray(manifest.icons)) {
    for (const icon of manifest.icons) {
      if (typeof icon === "object" && icon !== null && typeof (icon as { src?: unknown }).src === "string") {
        icons.push((icon as { src: string }).src);
      }
    }
  }

  const sourceMapUrls: string[] = [];
  if (typeof manifest.sourceMappingURL === "string") {
    sourceMapUrls.push(manifest.sourceMappingURL);
  }

  return {
    manifestUrl: null,
    sourceMapUrls: unique(sourceMapUrls),
    appName:
      typeof manifest.name === "string"
        ? manifest.name
        : typeof manifest.short_name === "string"
          ? manifest.short_name
          : null,
    icons: unique(icons),
  };
}

export function parseManifest(text: string): ParsedManifest {
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    const parsed = parseJson(trimmed);
    if (parsed !== null) {
      return parsed;
    }
  }

  const manifestTags = Array.from(text.matchAll(/<link\b[^>]*rel\s*=\s*["']manifest["'][^>]*>/gi), (match) => match[0]);
  const manifestUrl = manifestTags
    .map((tag) => attribute(tag, "href"))
    .find((value): value is string => value !== null && value !== "") ?? null;

  const metaTags = Array.from(text.matchAll(/<meta\b[^>]*>/gi), (match) => match[0]);
  const appName =
    metaTags
      .filter((tag) => (attribute(tag, "name") ?? "").toLowerCase() === "application-name")
      .map((tag) => attribute(tag, "content"))
      .find((value): value is string => value !== null && value.trim() !== "") ?? null;

  const iconTags = Array.from(text.matchAll(/<link\b[^>]*>/gi), (match) => match[0]);
  const icons = iconTags
    .filter((tag) => {
      const rel = (attribute(tag, "rel") ?? "").toLowerCase();
      return rel.includes("icon");
    })
    .map((tag) => attribute(tag, "href"))
    .filter((value): value is string => value !== null && value.trim() !== "");

  const sourceMapUrls = Array.from(text.matchAll(/sourceMappingURL=(\S+)/g), (match) => match[1]);

  return {
    manifestUrl,
    sourceMapUrls: unique(sourceMapUrls),
    appName,
    icons: unique(icons),
  };
}
