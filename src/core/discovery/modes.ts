/**
 * Crawl and discovery modes (Section 5.1, Phase 4).
 *
 * A modern site builds its navigation in JavaScript, so a plain link crawl can
 * miss most of it. Mapper offers four discovery modes. Each mode is a preset
 * over the same three knobs: how deep to follow HTML links, whether to feed
 * eligible JavaScript route candidates into the crawl queue, and whether to let
 * a headless browser add what it finds on the pages it reads.
 */

export type DiscoveryMode = "direct" | "links" | "js" | "deep";

export interface CrawlModePreset {
  id: DiscoveryMode;
  label: string;
  /** Follow `<a>` links to this depth unless the caller overrides it. */
  depth: number;
  /** Feed eligible JavaScript route candidates into the crawl queue. */
  jsCrawl: boolean;
  /** Let a headless browser discover links on the pages it reads. */
  renderCrawl: boolean;
}

const PRESETS: Record<DiscoveryMode, CrawlModePreset> = {
  direct: {
    id: "direct",
    label: "Direct - start route and its links",
    depth: 2,
    jsCrawl: false,
    renderCrawl: false,
  },
  links: {
    id: "links",
    label: "Link crawl - follow links to an adjustable depth",
    depth: 5,
    jsCrawl: false,
    renderCrawl: false,
  },
  js: {
    id: "js",
    label: "JavaScript routes - analyse bundles and queue them",
    depth: 3,
    jsCrawl: true,
    renderCrawl: false,
  },
  deep: {
    id: "deep",
    label: "Deep - JavaScript routes and a browser render",
    depth: 5,
    jsCrawl: true,
    renderCrawl: true,
  },
};

/** Every mode in display order. */
export const CRAWL_MODES: readonly CrawlModePreset[] = [PRESETS.direct, PRESETS.links, PRESETS.js, PRESETS.deep];

export const DEFAULT_MODE: DiscoveryMode = "direct";

export function presetOf(mode: DiscoveryMode): CrawlModePreset {
  return PRESETS[mode] ?? PRESETS.direct;
}

/**
 * The concrete depth and flags for a mode. An explicit maxDepth overrides the
 * preset's own depth, so a caller can still say "JavaScript mode, 4 deep".
 */
export function resolveCrawlMode(
  mode: DiscoveryMode,
  maxDepth?: number,
): { depth: number; jsCrawl: boolean; renderCrawl: boolean } {
  const preset = presetOf(mode);
  const depth = typeof maxDepth === "number" && maxDepth >= 0 ? maxDepth : preset.depth;
  return { depth, jsCrawl: preset.jsCrawl, renderCrawl: preset.renderCrawl };
}

/** Static-asset extensions a page route candidate should not use. */
const ASSET_EXTENSION =
  /\.(?:js|mjs|cjs|map|css|scss|sass|less|png|jpe?g|gif|svg|webp|avif|ico|bmp|woff2?|ttf|otf|eot|mp4|webm|ogg|ogv|mp3|wav|m4a|json|xml|txt|pdf|wasm|webmanifest|csv)$/i;

/**
 * True when a JavaScript string looks like a page Mapper can request. The
 * parser records any quoted "/"-string, so this drops protocol-relative hosts,
 * assets, whitespace and globs before anything is queued.
 */
export function isRouteCandidate(value: string): boolean {
  if (value.length < 2 || !value.startsWith("/") || value.startsWith("//")) {
    return false;
  }
  if (/\s/.test(value) || value.startsWith("/*")) {
    return false;
  }
  const withoutQuery = value.split(/[?#]/)[0] ?? value;
  return !ASSET_EXTENSION.test(withoutQuery);
}

/** The unique, eligible route candidates from a list of parsed strings. */
export function selectRouteCandidates(values: readonly string[]): string[] {
  return [...new Set(values.filter(isRouteCandidate))];
}

/** Match a URL pathname against a simple glob pattern (* and **). */
export function matchesPathGlob(path: string, pattern: string): boolean {
  const clean = pattern.trim();
  if (clean === "") return false;
  const escaped = clean
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, ".*")
    .replace(/\*/g, "[^/]*");
  return new RegExp(`^${escaped}$`, "i").test(path);
}

/** True when a path satisfies optional include/exclude glob lists. */
export function isPathInScope(
  path: string,
  includePaths?: readonly string[],
  excludePaths?: readonly string[],
): boolean {
  if (excludePaths !== undefined && excludePaths.some((pat) => matchesPathGlob(path, pat))) {
    return false;
  }
  if (includePaths !== undefined && includePaths.length > 0) {
    return includePaths.some((pat) => matchesPathGlob(path, pat));
  }
  return true;
}

const INTERNAL_NOISE_PATH =
  /^\/(?:webpack-dev-server|__manifest|socket\.io|engine\.io|_next\/data|@vite|@react-refresh|sockjs-node|__webpack_hmr|ws(?:\/|$))/i;

/** True when a route path looks like a dev-server or framework internal endpoint. */
export function isInternalNoiseRoute(path: string): boolean {
  return INTERNAL_NOISE_PATH.test(path.trim());
}
