/**
 * Scope comparison (Section 25.10, Phase 5).
 *
 * Mapper compares the scope values of two sessions of the same target. A
 * change of the switch state is the most important row.
 */

import type { ReportInput } from "./types.ts";
import { NO_REASON_TEXT } from "./scope.ts";

export interface ComparisonRow {
  field: string;
  label: string;
  before: string;
  after: string;
  changed: boolean;
}

export interface ScopeComparison {
  /** False when the two sessions have different targets. */
  comparable: boolean;
  scopeChanged: boolean;
  /** The switch changed state between the sessions. */
  switchChanged: boolean;
  rows: ComparisonRow[];
  message: string;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

function onOff(value: boolean): string {
  return value ? "On" : "Off";
}

function row(
  field: string,
  label: string,
  before: string,
  after: string,
): ComparisonRow {
  return { field, label, before, after, changed: before !== after };
}

export function compareScope(before: ReportInput, after: ReportInput): ScopeComparison {
  const comparable = hostOf(before.target.url) === hostOf(after.target.url);

  const beforeEnabled = before.scope.enabled === true;
  const afterEnabled = after.scope.enabled === true;

  const rows: ComparisonRow[] = [
    row("localScope", "Local and private scope", onOff(beforeEnabled), onOff(afterEnabled)),
    row(
      "reason",
      "Reason",
      beforeEnabled ? (before.scope.reason?.trim() || NO_REASON_TEXT) : "Not applicable",
      afterEnabled ? (after.scope.reason?.trim() || NO_REASON_TEXT) : "Not applicable",
    ),
    row(
      "enabledAt",
      "Switch turned on",
      beforeEnabled ? (before.scope.enabledAt ?? "Not recorded") : "Not applicable",
      afterEnabled ? (after.scope.enabledAt ?? "Not recorded") : "Not applicable",
    ),
    row("policyVersion", "Policy version", before.scope.policyVersion, after.scope.policyVersion),
    row(
      "tls",
      "TLS certificate check",
      before.scope.tlsVerificationDisabled === true ? "Off" : "On",
      after.scope.tlsVerificationDisabled === true ? "Off" : "On",
    ),
  ];

  const switchChanged = beforeEnabled !== afterEnabled;
  const scopeChanged =
    switchChanged || rows.some((entry) => entry.changed && entry.field !== "tls");

  let message: string;
  if (!comparable) {
    message = "The two sessions have different targets, so Mapper does not compare them.";
  } else if (switchChanged) {
    message = `Local scope changed from ${onOff(beforeEnabled).toLowerCase()} to ${onOff(afterEnabled).toLowerCase()}.`;
  } else if (scopeChanged) {
    message = "Local scope stayed the same, but a scope value changed.";
  } else {
    message = "The scope values are the same in both sessions.";
  }

  return { comparable, scopeChanged, switchChanged, rows, message };
}
