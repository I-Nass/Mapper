/**
 * ARC confidence (Section 8, Phase 5).
 *
 * Four separate scores, then one classification. More evidence never lowers a
 * score. The scores are a simple, documented model; they are not a claim of
 * visual accuracy.
 */

import type { Classification } from "./reconstruct.ts";

export interface ArcInput {
  hasHtml?: boolean;
  textLines?: number;
  hasCss?: boolean;
  assets?: number;
  observed?: boolean;
  routeKnown?: boolean;
  jsRouteOnly?: boolean;
}

export interface ArcScore {
  structural: number;
  visual: number;
  resource: number;
  route: number;
  overall: Classification;
  rationale: string[];
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function scoreArc(input: ArcInput): ArcScore {
  const rationale: string[] = [];

  const structural = input.hasHtml === true ? 0.9 : input.textLines !== undefined && input.textLines > 0 ? 0.5 : 0.2;
  if (input.hasHtml === true) rationale.push("HTML evidence is present.");
  else if ((input.textLines ?? 0) > 0) rationale.push("Only text evidence is present.");
  else rationale.push("No HTML evidence is present.");

  const visual = input.hasCss === true ? 0.8 : 0.2;
  rationale.push(input.hasCss === true ? "Stylesheet evidence is present." : "No stylesheet evidence is present.");

  const assets = input.assets ?? 0;
  const resource = clamp(assets / 4);
  rationale.push(`${assets} asset${assets === 1 ? "" : "s"} found.`);

  let route = 0.25;
  if (input.observed === true) route = 1;
  else if (input.routeKnown === true && input.jsRouteOnly === true) route = 0.5;
  else if (input.routeKnown === true) route = 0.7;
  else rationale.push("The route is not known.");
  rationale.push(input.observed === true ? "The route was observed." : "The route is inferred.");

  let overall: Classification;
  if (structural >= 0.8 && visual >= 0.8 && resource >= 0.5 && input.observed === true) {
    overall = "observed";
  } else if (structural >= 0.5 && (visual >= 0.5 || resource >= 0.25)) {
    overall = "partial";
  } else if (structural > 0.2 || resource > 0 || input.routeKnown === true) {
    overall = "inferred";
  } else {
    overall = "unavailable";
  }

  return { structural, visual, resource, route, overall, rationale };
}
