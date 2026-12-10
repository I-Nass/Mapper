/**
 * Scope section of the report (Section 25.7).
 *
 * The section holds the six required items: the switch, the reason, the time,
 * the address classes Mapper contacted, the blocked addresses with a reason
 * code for each, and the policy version.
 */

import type { ReportDecision, ReportInput } from "./types.ts";

export const SCOPE_BANNER_TEXT =
  "Local scope was enabled for this assessment. Mapper contacted private or loopback addresses. Results describe a host on a local or private network, not a host on the public internet.";

export interface BlockedRow {
  url: string;
  host: string;
  addressClass: string;
  reason: string;
}

export interface ScopeRow {
  label: string;
  value: string;
}

export interface ScopeSection {
  /** Null when the switch was off. */
  banner: string | null;
  enabled: boolean;
  enabledText: "Yes" | "No";
  reason: string;
  enabledAt: string;
  policyVersion: string;
  tlsVerificationDisabled: string;
  contactedClasses: string[];
  blocked: BlockedRow[];
  rows: ScopeRow[];
}

export const NO_REASON_TEXT = "No reason recorded.";

function text(value: string | null | undefined, fallback = "Not recorded"): string {
  if (value === null || value === undefined || value.trim() === "") {
    return fallback;
  }
  return value;
}

export function buildScopeSection(input: ReportInput): ScopeSection {
  const enabled = input.scope.enabled === true;
  const decisions = input.decisions ?? [];

  const contacted = new Set<string>();
  for (const decision of decisions) {
    if (decision.decision === "allowed" && decision.addressClass) {
      contacted.add(decision.addressClass);
    }
  }

  const blocked = decisions
    .filter((decision) => decision.decision === "blocked")
    .map((decision) => ({
      url: decision.url,
      host: text(decision.host, "Unknown host"),
      addressClass: text(decision.addressClass, "Unknown class"),
      reason: decision.reason,
    }));

  const reason = enabled ? text(input.scope.reason, NO_REASON_TEXT) : "Not applicable";
  const enabledAt = enabled ? text(input.scope.enabledAt) : "Not applicable";

  const section: ScopeSection = {
    banner: enabled ? SCOPE_BANNER_TEXT : null,
    enabled,
    enabledText: enabled ? "Yes" : "No",
    reason,
    enabledAt,
    policyVersion: input.scope.policyVersion,
    tlsVerificationDisabled: input.scope.tlsVerificationDisabled === true ? "Yes" : "No",
    contactedClasses: [...contacted].sort(),
    blocked,
    rows: [],
  };

  section.rows = [
    { label: "Local and private scope", value: section.enabledText },
    { label: "Reason", value: section.reason },
    { label: "Switch turned on", value: section.enabledAt },
    { label: "Address classes contacted", value: section.contactedClasses.length === 0 ? "None recorded" : section.contactedClasses.join(", ") },
    { label: "Blocked addresses", value: blocked.length === 0 ? "None" : String(blocked.length) },
    { label: "Policy version", value: section.policyVersion },
    { label: "TLS certificate check", value: section.tlsVerificationDisabled === "Yes" ? "Off for this session" : "On" },
  ];

  return section;
}

/** The decision rows in the order that the report shows them. */
export function decisionRows(decisions: readonly ReportDecision[]): string[][] {
  return decisions.map((decision) => [
    decision.decision,
    decision.url,
    decision.reason,
    decision.addressClass ?? "",
    (decision.addresses ?? []).join(" "),
  ]);
}
