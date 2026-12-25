/**
 * JSON report (Section 25.7, Phase 5).
 *
 * The export keeps a "scope" object with the same values as the HTML report.
 */

import { buildScopeSection } from "./scope.ts";
import type { ReportInput } from "./types.ts";

export interface ScopeJson {
  enabled: boolean;
  reason: string | null;
  enabledAt: string | null;
  policyVersion: string;
  contactedAddressClasses: string[];
  blocked: Array<{ url: string; host: string; addressClass: string; reason: string }>;
  tlsVerificationDisabled: boolean;
  banner: string | null;
}

export interface ReportJson {
  format: "mapper-report";
  version: 1;
  generatedAt: string;
  target: ReportInput["target"];
  session: ReportInput["session"];
  scope: ScopeJson;
  decisions: ReportInput["decisions"];
  artifacts: ReportInput["artifacts"] | null;
  coverage?: ReportInput["coverage"];
}

export function buildJsonReport(input: ReportInput, now: Date = new Date()): ReportJson {
  const section = buildScopeSection(input);

  return {
    format: "mapper-report",
    version: 1,
    generatedAt: input.generatedAt ?? now.toISOString(),
    target: input.target,
    session: input.session,
    scope: {
      enabled: section.enabled,
      reason: section.enabled ? (input.scope.reason ?? null) : null,
      enabledAt: section.enabled ? (input.scope.enabledAt ?? null) : null,
      policyVersion: section.policyVersion,
      contactedAddressClasses: section.contactedClasses,
      blocked: section.blocked,
      tlsVerificationDisabled: section.tlsVerificationDisabled === "Yes",
      banner: section.banner,
    },
    decisions: input.decisions ?? [],
    artifacts: input.artifacts ?? null,
    ...(input.coverage ? { coverage: input.coverage } : {}),
  };
}

export function renderJsonReport(input: ReportInput, now: Date = new Date()): string {
  return `${JSON.stringify(buildJsonReport(input, now), null, 2)}\n`;
}
