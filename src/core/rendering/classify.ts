/**
 * Rendering classification (Section 6.4, Phase 5).
 *
 * Mapper estimates the rendering model of a route from the HTML that the server
 * returned. The estimate is evidence based: every classification names the
 * signals that produced it. A single static fetch cannot separate a page that
 * the server rendered for this request from one that was pre-rendered at build
 * time, so "server side" and "static" are always reported as estimates and the
 * caller must not present them as observed facts.
 */

export type RenderingModel = "csr" | "ssr" | "hybrid" | "static" | "unknown";
export type RenderingConfidence = "observed" | "inferred" | "unavailable";

export interface RenderingClassification {
  model: RenderingModel;
  confidence: RenderingConfidence;
  /** Human readable signals, in the order they were found. */
  evidence: string[];
  /** Hydration markers found in the HTML. */
  hydrationMarkers: string[];
}

export interface RenderingInput {
  html: string;
  url?: string;
}

/** Data payloads that a framework embeds so the browser can hydrate a page. */
const HYDRATION_MARKERS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  { name: "Next.js data payload", pattern: /__NEXT_DATA__/ },
  { name: "Nuxt data payload", pattern: /__NUXT__/ },
  { name: "React hydration marker", pattern: /data-reactroot|data-reactid/ },
  { name: "Vue SSR marker", pattern: /data-server-rendered/ },
  { name: "Angular Universal marker", pattern: /ng-server-context/ },
  { name: "SvelteKit data", pattern: /__sveltekit|data-sveltekit/i },
  { name: "Preloaded state", pattern: /__PRELOADED_STATE__|__INITIAL_STATE__|__APOLLO_STATE__/ },
];

const MOUNT_IDS = "root|app|__next|__nuxt|___gatsby|svelte";
const FRAMEWORK_ROOT = new RegExp(`\\bid\\s*=\\s*["'](?:${MOUNT_IDS})["']`, "i");
const EMPTY_ROOT = new RegExp(
  `<([a-z][a-z0-9]*)\\b[^>]*\\bid\\s*=\\s*["'](?:${MOUNT_IDS})["'][^>]*>\\s*</\\1>`,
  "i",
);

/** A response below both thresholds looks like an application shell. */
const CONTENT_TEXT_THRESHOLD = 200;
const CONTENT_ELEMENT_THRESHOLD = 20;

export const RENDERING_LABELS: Record<RenderingModel, string> = {
  csr: "Client-side rendering",
  ssr: "Server-side rendering",
  hybrid: "Hybrid rendering",
  static: "Static generation",
  unknown: "Unknown or mixed",
};

function bodyOf(html: string): string {
  const match = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  return match === null ? html : match[1];
}

function visibleText(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function countElements(html: string): number {
  return (html.match(/<[a-z][a-z0-9]*\b[^>]*>/gi) ?? []).length;
}

function countScripts(html: string): { total: number; withSource: number } {
  return {
    total: (html.match(/<script\b/gi) ?? []).length,
    withSource: (html.match(/<script\b[^>]*\bsrc\s*=/gi) ?? []).length,
  };
}

export function classifyRendering(input: RenderingInput): RenderingClassification {
  const html = input.html ?? "";
  if (html.trim() === "") {
    return {
      model: "unknown",
      confidence: "unavailable",
      evidence: ["No HTML body was captured for this route."],
      hydrationMarkers: [],
    };
  }

  const body = bodyOf(html);
  const text = visibleText(body);
  const elements = countElements(body);
  const { total: scripts, withSource } = countScripts(html);
  const markers = HYDRATION_MARKERS.filter((entry) => entry.pattern.test(html)).map((entry) => entry.name);
  const hasRoot = FRAMEWORK_ROOT.test(html);
  const hasEmptyRoot = EMPTY_ROOT.test(body);
  const serverContent = text.length >= CONTENT_TEXT_THRESHOLD || elements >= CONTENT_ELEMENT_THRESHOLD;

  const evidence: string[] = [
    `The server response holds ${elements} HTML element${elements === 1 ? "" : "s"} and ${text.length} character${
      text.length === 1 ? "" : "s"
    } of visible text.`,
  ];
  if (scripts > 0) {
    evidence.push(
      `${scripts} script tag${scripts === 1 ? "" : "s"} found, ${withSource} with an external source.`,
    );
  }
  if (hasRoot) {
    evidence.push("A client mount point (root, app or a framework root) is present.");
  }

  if (markers.length > 0) {
    evidence.push(`Hydration markers found: ${markers.join(", ")}.`);
    if (serverContent) {
      return {
        model: "hybrid",
        confidence: "observed",
        hydrationMarkers: markers,
        evidence: [
          ...evidence,
          "Server markup and hydration data are both present, so the page is rendered on the server and hydrated in the browser.",
        ],
      };
    }
    return {
      model: "csr",
      confidence: "inferred",
      hydrationMarkers: markers,
      evidence: [
        ...evidence,
        "Hydration data is present but the response holds little server markup, so the interface is built in the browser.",
      ],
    };
  }

  if (!serverContent && scripts > 0) {
    return {
      model: "csr",
      confidence: hasEmptyRoot ? "observed" : "inferred",
      hydrationMarkers: [],
      evidence: [
        ...evidence,
        hasEmptyRoot
          ? "The mount point is empty and scripts are shipped, so the server sends an application shell."
          : "Little markup arrives from the server while scripts are shipped, consistent with client-side rendering.",
      ],
    };
  }

  if (serverContent && scripts > 0) {
    return {
      model: "ssr",
      confidence: "inferred",
      hydrationMarkers: [],
      evidence: [
        ...evidence,
        "Server markup and script bundles are both present. Without hydration data Mapper cannot separate per-request rendering from static generation, so this model is an estimate.",
      ],
    };
  }

  if (serverContent) {
    return {
      model: "static",
      confidence: "inferred",
      hydrationMarkers: [],
      evidence: [
        ...evidence,
        "Server markup is present with no client scripts, consistent with a pre-rendered or static page.",
      ],
    };
  }

  return {
    model: "unknown",
    confidence: "inferred",
    hydrationMarkers: [],
    evidence: [...evidence, "Mapper found too little evidence to estimate a rendering model."],
  };
}

export interface RenderingSummary {
  /** The most common known model. "unknown" when no route yielded a known one. */
  model: RenderingModel;
  /** True when routes disagreed, so one word does not describe the whole site. */
  mixed: boolean;
  counts: Record<RenderingModel, number>;
}

const ALL_MODELS: readonly RenderingModel[] = ["csr", "ssr", "hybrid", "static", "unknown"];
const KNOWN_MODELS: readonly RenderingModel[] = ["csr", "ssr", "hybrid", "static"];

export function summariseRendering(
  perRoute: Record<string, RenderingClassification>,
): RenderingSummary {
  const counts: Record<RenderingModel, number> = { csr: 0, ssr: 0, hybrid: 0, static: 0, unknown: 0 };
  for (const entry of Object.values(perRoute)) {
    counts[entry.model] += 1;
  }

  let model: RenderingModel = "unknown";
  let best = 0;
  for (const candidate of KNOWN_MODELS) {
    if (counts[candidate] > best) {
      best = counts[candidate];
      model = candidate;
    }
  }

  const distinct = KNOWN_MODELS.filter((entry) => counts[entry] > 0).length;
  return { model, mixed: distinct > 1, counts };
}

export function renderingModels(): readonly RenderingModel[] {
  return ALL_MODELS;
}
