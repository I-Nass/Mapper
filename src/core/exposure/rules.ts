/**
 * Finding suppression rules & custom regex pattern packs.
 */

import type { DiscoveredFinding } from "../discovery/crawler.ts";

export interface CustomRegexRule {
  id: string;
  name: string;
  pattern: string;
  severity: "info" | "low" | "medium" | "high";
}

export interface SuppressionRule {
  id: string;
  pattern: string;
}

export function evaluateCustomRules(
  bodies: Record<string, string> | undefined,
  rules: readonly CustomRegexRule[],
): DiscoveredFinding[] {
  if (!bodies || rules.length === 0) return [];
  const findings: DiscoveredFinding[] = [];

  for (const rule of rules) {
    if (rule.pattern.trim() === "") continue;
    let re: RegExp;
    try {
      re = new RegExp(rule.pattern, "gi");
    } catch {
      continue;
    }
    for (const [url, text] of Object.entries(bodies)) {
      const m = re.exec(text);
      if (!m) continue;
      const prefix = text.slice(0, m.index).split("\n");
      findings.push({
        category: "custom-rule",
        severity: rule.severity,
        title: rule.name || `Custom rule: ${rule.pattern}`,
        detail: `Matched custom regex pack rule.`,
        evidence: m[0].slice(0, 140),
        redacted: false,
        reveal: null,
        sourceUrl: url,
        line: prefix.length,
        column: (prefix[prefix.length - 1]?.length ?? 0) + 1,
      });
    }
  }

  return findings;
}

export function applySuppressionRules<T extends { title: string; evidence?: string | null }>(
  findings: readonly T[],
  suppressions: readonly SuppressionRule[],
): T[] {
  if (suppressions.length === 0) return [...findings];
  const regexes: RegExp[] = [];
  for (const s of suppressions) {
    if (s.pattern.trim() === "") continue;
    try {
      regexes.push(new RegExp(s.pattern, "i"));
    } catch {
      // Ignore invalid regex.
    }
  }
  if (regexes.length === 0) return [...findings];

  return findings.filter((f) => {
    const text = `${f.title} ${f.evidence ?? ""}`;
    return !regexes.some((re) => re.test(text));
  });
}
