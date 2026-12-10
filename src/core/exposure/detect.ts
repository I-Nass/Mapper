/**
 * Exposure detection (Section 5.5, Phase 7).
 *
 * Heuristic only. A match is a lead, not proof that a value is sensitive.
 * Secret-like values are redacted before they leave this module.
 */

import { redact } from "./redact.ts";

export interface Disclosure {
  category: "source-map-exposure" | "config-disclosure" | "secret-like" | "comment-leak";
  severity: "info" | "low" | "medium" | "high";
  title: string;
  detail: string;
  evidence: string;
  redacted: boolean;
  /**
   * The unredacted match, kept only so the operator can reveal it on demand in
   * the app (Section 5.5 protected evidence workflow). It is never written to a
   * report or an export. Null when the evidence carries nothing sensitive.
   */
  reveal: string | null;
}

export interface ExposureResource {
  url: string;
  kind?: string;
  contentType?: string | null;
}

export interface ExposureInput {
  resources: readonly ExposureResource[];
  bodies: Map<string, string>;
  headers?: Record<string, string>;
}

const SECRET_PATTERNS: ReadonlyArray<{ name: string; pattern: RegExp; severity: Disclosure["severity"] }> = [
  { name: "AWS access key", pattern: /AKIA[0-9A-Z]{16}/g, severity: "high" },
  { name: "Google API key", pattern: /AIza[0-9A-Za-z_-]{35}/g, severity: "high" },
  {
    name: "Generic key or token",
    pattern: /(?:api[_-]?key|secret|token|password)\s*[:=]\s*["'][^"']{8,}["']/gi,
    severity: "high",
  },
];

const CONFIG_KEYS = ["apiUrl", "api_base", "environment", "debug", "featureFlag", "endpoint"];

function addUnique(rows: Disclosure[], row: Disclosure): void {
  const exists = rows.some(
    (entry) => entry.category === row.category && entry.title === row.title && entry.evidence === row.evidence,
  );
  if (!exists) {
    rows.push(row);
  }
}

export function analyseExposure(input: ExposureInput): Disclosure[] {
  const findings: Disclosure[] = [];
  const headerText = Object.entries(input.headers ?? {})
    .map(([name, value]) => `${name}: ${value}`)
    .join("\n");

  for (const resource of input.resources) {
    if (/\.map(?:[?#]|$)/i.test(resource.url)) {
      addUnique(findings, {
        category: "source-map-exposure",
        severity: "medium",
        title: "Public source map reference",
        detail: "A source map is referenced by a public resource.",
        evidence: resource.url,
        redacted: false,
        reveal: null,
      });
    }

    const body = input.bodies.get(resource.url);
    if (body === undefined) {
      continue;
    }

    const sourceMap = /\/\/[#@]\s*sourceMappingURL=(\S+)/i.exec(body);
    if (sourceMap !== null) {
      addUnique(findings, {
        category: "source-map-exposure",
        severity: "medium",
        title: "Source map comment in JavaScript",
        detail: "A public script points at a source map.",
        evidence: sourceMap[1],
        redacted: false,
        reveal: null,
      });
    }

    for (const secret of SECRET_PATTERNS) {
      for (const match of body.matchAll(secret.pattern)) {
        addUnique(findings, {
          category: "secret-like",
          severity: secret.severity,
          title: `Possible ${secret.name}`,
          detail: "A string looks like a credential. Verify it before you trust it.",
          evidence: redact(match[0]),
          redacted: true,
          reveal: match[0],
        });
      }
    }

    const trimmed = body.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        const value = JSON.parse(trimmed) as Record<string, unknown>;
        const keys = Object.keys(value).filter((key) => CONFIG_KEYS.some((entry) => key.toLowerCase().includes(entry.toLowerCase())));
        if (keys.length > 0) {
          addUnique(findings, {
            category: "config-disclosure",
            severity: "low",
            title: "Public configuration object",
            detail: `The resource exposes configuration keys: ${keys.join(", ")}.`,
            evidence: resource.url,
            redacted: false,
            reveal: null,
          });
        }
      } catch {
        // Not JSON. The other rules still apply.
      }
    }

    for (const match of body.matchAll(/<!--([\s\S]*?)-->/g)) {
      if (/internal|todo|fixme|staging|debug/i.test(match[1])) {
        addUnique(findings, {
          category: "comment-leak",
          severity: "info",
          title: "HTML comment with internal wording",
          detail: "An HTML comment contains a word that may describe an internal detail.",
          evidence: match[1].trim().slice(0, 200),
          redacted: false,
          reveal: null,
        });
      }
    }
  }

  if (/server|powered-by|x-aspnet-version/i.test(headerText)) {
    addUnique(findings, {
      category: "config-disclosure",
      severity: "info",
      title: "Framework header",
      detail: "A response header names the server or framework.",
      evidence: headerText.slice(0, 200),
      redacted: false,
      reveal: null,
    });
  }

  return findings;
}
