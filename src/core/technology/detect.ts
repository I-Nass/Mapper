/**
 * Technology detection (Section 5.4, Phase 4).
 *
 * A match needs a signature. A file name alone never declares a framework.
 */

import { CDN_SIGNATURES, META_GENERATORS, SIGNATURES, type Signature, type SourceField } from "./signatures.ts";
import type { Confidence } from "../structure/hierarchy.ts";

export interface TechnologyInput {
  html?: string;
  js?: string;
  css?: string;
  headers?: Record<string, string>;
  resources?: { url: string }[];
}

export interface TechnologyMatch {
  name: string;
  category: "framework" | "library" | "build" | "cdn" | "integration";
  confidence: Confidence;
  evidence: string[];
}

function sourceText(input: TechnologyInput, field: SourceField): string {
  if (field === "html") return input.html ?? "";
  if (field === "js") return input.js ?? "";
  if (field === "css") return input.css ?? "";
  if (field === "headers") {
    return Object.entries(input.headers ?? {})
      .map(([key, value]) => `${key}: ${value}`)
      .join("\n");
  }
  return (input.resources ?? []).map((resource) => resource.url).join("\n");
}

function matches(signature: Signature, input: TechnologyInput): boolean {
  const text = sourceText(input, signature.field);
  if (text === "") {
    return false;
  }
  return signature.pattern.test(text);
}

function confidenceRank(value: Confidence): number {
  if (value === "observed") return 5;
  if (value === "reconstructed") return 4;
  if (value === "partial") return 3;
  if (value === "inferred") return 2;
  return 1;
}

export function detectTechnologies(
  input: TechnologyInput,
  extraSignatures: readonly Signature[] = [],
): TechnologyMatch[] {
  const found = new Map<string, TechnologyMatch>();

  const add = (name: string, category: TechnologyMatch["category"], confidence: Confidence, evidence: string): void => {
    const existing = found.get(name);
    if (existing === undefined) {
      found.set(name, { name, category, confidence, evidence: [evidence] });
      return;
    }
    if (!existing.evidence.includes(evidence)) {
      existing.evidence.push(evidence);
    }
    if (confidenceRank(confidence) > confidenceRank(existing.confidence)) {
      existing.confidence = confidence;
    }
  };

  for (const signature of [...SIGNATURES, ...extraSignatures]) {
    if (matches(signature, input)) {
      add(signature.name, signature.category, signature.confidence, signature.evidence);
    }
  }

  for (const signature of CDN_SIGNATURES) {
    if (matches(signature, input)) {
      add(signature.name, signature.category, signature.confidence, signature.evidence);
    }
  }

  const html = input.html ?? "";
  const generator = /<meta\b[^>]*name\s*=\s*["']generator["'][^>]*content\s*=\s*["']([^"']*)["'][^>]*>/i.exec(html);
  if (generator !== null) {
    for (const entry of META_GENERATORS) {
      if (entry.match.test(generator[1])) {
        add(entry.name, "framework", "observed", `<meta name="generator" content="${generator[1]}">`);
      }
    }
  }

  return [...found.values()].sort((left, right) => left.name.localeCompare(right.name));
}
