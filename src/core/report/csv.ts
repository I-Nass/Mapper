/**
 * CSV report (Section 25.7, Phase 5).
 *
 * One target row. The local_scope column holds "yes" or "no". A cell that
 * starts with a formula character gets a quote, so a spreadsheet shows text.
 */

import { buildScopeSection } from "./scope.ts";
import type { ReportInput } from "./types.ts";

export const CSV_HEADER: readonly string[] = [
  "target_url",
  "target_domain",
  "authorization_reference",
  "session_started_at",
  "session_status",
  "local_scope",
  "local_scope_reason",
  "local_scope_enabled_at",
  "scope_policy_version",
  "contacted_address_classes",
  "blocked_count",
  "route_count",
  "resource_count",
  "finding_count",
];

export function escapeCsvCell(value: string | null | undefined): string {
  const raw = value ?? "";
  const guarded = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;

  if (/[",\r\n]/.test(guarded)) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}

export function renderCsvReport(input: ReportInput): string {
  const scope = buildScopeSection(input);

  const row = [
    input.target.url,
    input.target.domain ?? "",
    input.target.authorizationReference ?? "",
    input.session.startedAt,
    input.session.status ?? "",
    scope.enabled ? "yes" : "no",
    scope.enabled ? (input.scope.reason ?? "") : "",
    scope.enabled ? (input.scope.enabledAt ?? "") : "",
    scope.policyVersion,
    scope.contactedClasses.join(" "),
    String(scope.blocked.length),
    String(input.artifacts?.routes.length ?? 0),
    String(input.artifacts?.resources.length ?? 0),
    String(input.artifacts?.findings.length ?? 0),
  ];

  return `${CSV_HEADER.join(",")}\r\n${row.map(escapeCsvCell).join(",")}\r\n`;
}
