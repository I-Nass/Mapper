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
  "role_profile",
  "parent_session_id",
  "local_scope",
  "local_scope_reason",
  "local_scope_enabled_at",
  "scope_policy_version",
  "contacted_address_classes",
  "blocked_count",
  "route_count",
  "resource_count",
  "finding_count",
  "annotation_count",
  "capture_attempted",
  "capture_fetched",
  "capture_failed",
  "capture_skipped",
  "capture_capped",
  "capture_cancelled",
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
    input.session.roleProfileName ?? "",
    input.session.parentSessionId ?? "",
    scope.enabled ? "yes" : "no",
    scope.enabled ? (input.scope.reason ?? "") : "",
    scope.enabled ? (input.scope.enabledAt ?? "") : "",
    scope.policyVersion,
    scope.contactedClasses.join(" "),
    String(scope.blocked.length),
    String(input.artifacts?.routes.length ?? 0),
    String(input.artifacts?.resources.length ?? 0),
    String(input.artifacts?.findings.length ?? 0),
    String(input.artifacts?.annotations?.length ?? 0),
    String(input.coverage?.attempted ?? ""),
    String(input.coverage?.fetched ?? ""),
    String(input.coverage?.failed ?? ""),
    String(input.coverage?.skipped ?? ""),
    String(input.coverage?.capped ?? ""),
    input.coverage ? String(input.coverage.cancelled) : "",
  ];

  return `${CSV_HEADER.join(",")}\r\n${row.map(escapeCsvCell).join(",")}\r\n`;
}
