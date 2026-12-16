/**
 * Custom technology signature pack loader.
 */

import type { Confidence } from "../structure/hierarchy.ts";
import type { Signature, SourceField } from "./signatures.ts";

const VALID_FIELDS = new Set<SourceField>(["html", "js", "css", "headers", "resources"]);
const VALID_CATEGORIES = new Set<Signature["category"]>(["framework", "library", "build", "cdn", "integration"]);
const VALID_CONFIDENCE = new Set<Confidence>(["observed", "reconstructed", "partial", "inferred", "unavailable"]);

export function parseSignaturePack(rawJson: string): Signature[] {
  const parsed = JSON.parse(rawJson) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error("Signature pack must be a JSON array.");
  }

  const out: Signature[] = [];
  for (const item of parsed) {
    if (typeof item !== "object" || item === null) continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.name !== "string" || typeof obj.pattern !== "string" || typeof obj.field !== "string") continue;
    if (!VALID_FIELDS.has(obj.field as SourceField)) continue;

    const category = VALID_CATEGORIES.has(obj.category as Signature["category"])
      ? (obj.category as Signature["category"])
      : "integration";
    const confidence = VALID_CONFIDENCE.has(obj.confidence as Confidence)
      ? (obj.confidence as Confidence)
      : "inferred";
    out.push({
      name: obj.name,
      category,
      field: obj.field as SourceField,
      pattern: new RegExp(obj.pattern, "i"),
      evidence: typeof obj.evidence === "string" ? obj.evidence : obj.pattern,
      confidence,
    });
  }
  return out;
}
