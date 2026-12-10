/**
 * Target form logic (Section 25.5, Phase 4).
 *
 * Pure functions only. The React components call these, and the tests call
 * these, so the rules stay in one place.
 */

import { isLocalHostname, parseTarget, evaluateTarget } from "../core/scope/index.ts";
import type { PolicyReason, ScopeDecision } from "../core/scope/index.ts";

/** The shortest reason that Mapper accepts. */
export const MIN_REASON_LENGTH = 10;

export const SCOPE_RISK_SENTENCE =
  "Mapper will contact a host on this machine or in your local network. Use this switch only with written authorization.";

export const AUTHORIZATION_LABEL = "I have authorization to assess this host.";

export const TOGGLE_LABEL = "Allow local and private addresses for this target only";

export type NoteTone = "neutral" | "allowed" | "blocked" | "pending";

export interface InputClassification {
  /** Text for the live note under the target field. Null when the field is empty. */
  note: string | null;
  /** Short name of the class, for the blocked message. */
  className: string | null;
  tone: NoteTone;
  /** True when the input resolves to a name, so Mapper needs a DNS answer. */
  needsDns: boolean;
}

const CLASS_NAMES: Readonly<Record<string, string>> = {
  loopback: "loopback address",
  private: "private address",
  "link-local": "link-local address",
  "carrier-grade-nat": "carrier-grade NAT address",
  public: "public address",
  "cloud-metadata": "cloud metadata address",
  documentation: "documentation address",
  reserved: "reserved address",
  multicast: "multicast address",
  unspecified: "unspecified address",
  invalid: "unreadable address",
};

/** Classes that stay blocked in every mode, even with the switch on. */
const ALWAYS_BLOCKED: readonly string[] = [
  "cloud-metadata",
  "documentation",
  "reserved",
  "multicast",
  "unspecified",
  "invalid",
];

export function className(addressClass: string | null): string | null {
  if (addressClass === null) {
    return null;
  }
  return CLASS_NAMES[addressClass] ?? addressClass;
}

/** Classify the typed target for the live note. No network access. */
export function classifyInput(raw: string): InputClassification {
  const input = raw.trim();
  if (input === "") {
    return { note: null, className: null, tone: "neutral", needsDns: false };
  }

  const parsed = parseTarget(input);
  if (!parsed.ok) {
    return { note: parsed.message, className: null, tone: "blocked", needsDns: false };
  }

  const target = parsed.target;

  if (target.addressClass === "hostname") {
    if (isLocalHostname(target.host)) {
      return {
        note: "Detected: local hostname",
        className: "local hostname",
        tone: "blocked",
        needsDns: true,
      };
    }
    return {
      note: "Detected: public hostname. Mapper will resolve it before the first request.",
      className: "public hostname",
      tone: "pending",
      needsDns: true,
    };
  }

  const name = className(target.addressClass) ?? target.addressClass;
  const blocked = ALWAYS_BLOCKED.includes(target.addressClass);
  return {
    note: blocked
      ? `Detected: ${name}. Mapper blocks this class in all modes.`
      : `Detected: ${name}`,
    className: name,
    tone: blocked ? "blocked" : "neutral",
    needsDns: false,
  };
}

export interface ScopeDialogValues {
  reason: string;
  authorized: boolean;
}

export interface ScopeDialogErrors {
  reason?: string;
  authorized?: string;
}

export function normalizeReason(reason: string): string {
  return reason.trim().replace(/\s+/g, " ");
}

/** Check the dialog. Empty, short and unconfirmed values all fail. */
export function validateScopeDialog(values: ScopeDialogValues): ScopeDialogErrors {
  const errors: ScopeDialogErrors = {};
  const reason = normalizeReason(values.reason);

  if (reason === "") {
    errors.reason = "Enter a reason. Mapper refuses an empty reason.";
  } else if (reason.length < MIN_REASON_LENGTH) {
    errors.reason = `Enter at least ${MIN_REASON_LENGTH} characters. You wrote ${reason.length}.`;
  }

  if (values.authorized !== true) {
    errors.authorized = "Confirm that you have authorization to assess this host.";
  }

  return errors;
}

export function isScopeDialogValid(values: ScopeDialogValues): boolean {
  return Object.keys(validateScopeDialog(values)).length === 0;
}

/** Decide the target with the switch state from the form. */
export function evaluateFormTarget(
  raw: string,
  options: { localScope: boolean; localScopeReason?: string | null },
): ScopeDecision {
  return evaluateTarget(raw, {
    localScope: options.localScope,
    localScopeReason: options.localScopeReason ?? null,
  });
}

/** The message for a blocked target. It names the address class. */
export function blockedTargetMessage(decision: ScopeDecision): string {
  const name = className(decision.addressClass);
  const base = decision.message;
  if (name === null) {
    return base;
  }
  return `${base} Address class: ${name}.`;
}

/** Reason codes that show in the Scan History column and the report. */
export function reasonLabel(reason: PolicyReason): string {
  switch (reason) {
    case "allowed-public":
      return "Public address";
    case "allowed-local-scope":
      return "Local scope on";
    case "allowed-pending-dns":
      return "Public hostname, DNS check";
    case "blocked-local-scope-disabled":
      return "Private address, switch off";
    case "blocked-cloud-metadata":
      return "Cloud metadata, always blocked";
    default:
      return reason;
  }
}
