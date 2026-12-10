/**
 * Scope policy (Section 25.2 and 25.3).
 *
 * One function decides if Mapper may contact a target. The decision carries a
 * record that the session and the report keep unchanged.
 */

import {
  classifyAddress,
  isLocalAddressClass,
  type AddressClass,
} from "./address.ts";
import { parseTarget, type HostKind } from "./target.ts";

/** Bump this value when a rule, a range or an exception changes. */
export const SCOPE_POLICY_VERSION = "1.0";

export type PolicyReason =
  | "allowed-public"
  | "allowed-local-scope"
  | "allowed-pending-dns"
  | "blocked-invalid-target"
  | "blocked-unsupported-scheme"
  | "blocked-local-scope-disabled"
  | "blocked-cloud-metadata"
  | "blocked-reserved-address"
  | "blocked-documentation-address"
  | "blocked-multicast-address"
  | "blocked-unspecified-address"
  | "blocked-unreadable-address"
  | "blocked-unresolvable-host";

export interface ScopeOptions {
  /** The operator turned on local and private scope for this target. */
  localScope?: boolean;
  /** Why the operator turned it on. Kept for the record and the report. */
  localScopeReason?: string | null;
}

export interface ScopeRecord {
  policyVersion: string;
  input: string;
  normalizedUrl: string | null;
  host: string | null;
  hostKind: HostKind | null;
  addressClass: AddressClass | "hostname" | null;
  localScopeEnabled: boolean;
  localScopeReason: string | null;
  decision: "allowed" | "blocked";
  reason: PolicyReason;
  dnsValidationRequired: boolean;
  warnings: string[];
  evaluatedAt: string;
}

export interface ScopeDecision {
  allowed: boolean;
  reason: PolicyReason;
  /** One sentence for the operator. */
  message: string;
  addressClass: AddressClass | "hostname";
  localScopeEnabled: boolean;
  dnsValidationRequired: boolean;
  warnings: string[];
  record: ScopeRecord;
}

const LOCAL_HOSTNAMES: readonly string[] = ["localhost"];

const LOCAL_HOST_SUFFIXES: readonly string[] = [
  ".localhost",
  ".local",
  ".internal",
  ".home.arpa",
  ".lan",
  ".localdomain",
];

/** True for names that only make sense inside a machine or a local network. */
export function isLocalHostname(host: string): boolean {
  const name = host.toLowerCase().replace(/\.$/, "");
  if (name === "") {
    return false;
  }
  if (LOCAL_HOSTNAMES.includes(name)) {
    return true;
  }
  return LOCAL_HOST_SUFFIXES.some((suffix) => name.endsWith(suffix));
}

interface DecisionInput {
  allowed: boolean;
  reason: PolicyReason;
  message: string;
  addressClass: AddressClass | "hostname";
  dnsValidationRequired: boolean;
}

export function evaluateTarget(
  input: string,
  options: ScopeOptions = {},
  now: Date = new Date(),
): ScopeDecision {
  const localScopeEnabled = options.localScope === true;
  const reasonText = (options.localScopeReason ?? "").trim();
  const warnings: string[] = [];
  const parsed = parseTarget(input);

  const finish = (decision: DecisionInput): ScopeDecision => {
    if (localScopeEnabled && reasonText === "") {
      warnings.push("Local scope has no recorded reason. Add one before the session starts.");
    }

    const record: ScopeRecord = {
      policyVersion: SCOPE_POLICY_VERSION,
      input,
      normalizedUrl: parsed.ok ? parsed.target.url : null,
      host: parsed.ok ? parsed.target.host : null,
      hostKind: parsed.ok ? parsed.target.hostKind : null,
      addressClass: parsed.ok ? parsed.target.addressClass : null,
      localScopeEnabled,
      localScopeReason: localScopeEnabled ? reasonText || null : null,
      decision: decision.allowed ? "allowed" : "blocked",
      reason: decision.reason,
      dnsValidationRequired: decision.dnsValidationRequired,
      warnings,
      evaluatedAt: now.toISOString(),
    };

    return {
      allowed: decision.allowed,
      reason: decision.reason,
      message: decision.message,
      addressClass: decision.addressClass,
      localScopeEnabled,
      dnsValidationRequired: decision.dnsValidationRequired,
      warnings,
      record,
    };
  };

  if (!parsed.ok) {
    const unsupported = parsed.reason === "unsupported-scheme";
    return finish({
      allowed: false,
      reason: unsupported ? "blocked-unsupported-scheme" : "blocked-invalid-target",
      message: parsed.message,
      addressClass: "hostname",
      dnsValidationRequired: false,
    });
  }

  const target = parsed.target;
  warnings.push(...target.warnings);

  if (target.addressClass === "invalid") {
    return finish({
      allowed: false,
      reason: "blocked-unreadable-address",
      message: "Mapper cannot read this address.",
      addressClass: "invalid",
      dnsValidationRequired: false,
    });
  }

  if (target.addressClass === "hostname") {
    if (isLocalHostname(target.host)) {
      if (localScopeEnabled) {
        return finish({
          allowed: true,
          reason: "allowed-local-scope",
          message: "Local scope is on. Mapper may contact this local host after the DNS check.",
          addressClass: "hostname",
          dnsValidationRequired: true,
        });
      }
      return finish({
        allowed: false,
        reason: "blocked-local-scope-disabled",
        message:
          "Mapper blocked this target because the host is local. Turn on local scope only if you are authorized to assess this host.",
        addressClass: "hostname",
        dnsValidationRequired: true,
      });
    }

    return finish({
      allowed: true,
      reason: "allowed-pending-dns",
      message: "Mapper will resolve this host before the first request and check every address in the answer.",
      addressClass: "hostname",
      dnsValidationRequired: true,
    });
  }

  const addressClass = target.addressClass;

  if (addressClass === "public") {
    return finish({
      allowed: true,
      reason: "allowed-public",
      message: "This target has a public address.",
      addressClass,
      dnsValidationRequired: false,
    });
  }

  if (isLocalAddressClass(addressClass)) {
    if (localScopeEnabled) {
      return finish({
        allowed: true,
        reason: "allowed-local-scope",
        message: "Local scope is on. Mapper may contact this private address.",
        addressClass,
        dnsValidationRequired: false,
      });
    }
    return finish({
      allowed: false,
      reason: "blocked-local-scope-disabled",
      message:
        "Mapper blocked this target because the address is private. Turn on local scope only if you are authorized to assess this host.",
      addressClass,
      dnsValidationRequired: false,
    });
  }

  if (addressClass === "cloud-metadata") {
    return finish({
      allowed: false,
      reason: "blocked-cloud-metadata",
      message: "Cloud metadata addresses are blocked in all modes.",
      addressClass,
      dnsValidationRequired: false,
    });
  }

  if (addressClass === "documentation") {
    return finish({
      allowed: false,
      reason: "blocked-documentation-address",
      message: "Documentation addresses are not real hosts. Mapper blocked this target.",
      addressClass,
      dnsValidationRequired: false,
    });
  }

  if (addressClass === "multicast") {
    return finish({
      allowed: false,
      reason: "blocked-multicast-address",
      message: "Multicast addresses are blocked in all modes.",
      addressClass,
      dnsValidationRequired: false,
    });
  }

  if (addressClass === "unspecified") {
    return finish({
      allowed: false,
      reason: "blocked-unspecified-address",
      message: "The unspecified address is blocked in all modes.",
      addressClass,
      dnsValidationRequired: false,
    });
  }

  return finish({
    allowed: false,
    reason: "blocked-reserved-address",
    message: "Reserved addresses are blocked in all modes.",
    addressClass,
    dnsValidationRequired: false,
  });
}

/** Decide from a host string alone. Used by the resolver check in Phase 2. */
export function evaluateResolvedAddress(address: string, options: ScopeOptions = {}): PolicyReason {
  const addressClass = classifyAddress(address);
  if (addressClass === "public" || addressClass === "hostname") {
    return "allowed-public";
  }
  if (isLocalAddressClass(addressClass)) {
    return options.localScope === true ? "allowed-local-scope" : "blocked-local-scope-disabled";
  }
  if (addressClass === "cloud-metadata") return "blocked-cloud-metadata";
  if (addressClass === "documentation") return "blocked-documentation-address";
  if (addressClass === "multicast") return "blocked-multicast-address";
  if (addressClass === "unspecified") return "blocked-unspecified-address";
  return "blocked-reserved-address";
}

/** True when the reason allows a request to go out. */
export function isAllowedReason(reason: PolicyReason): boolean {
  return reason === "allowed-public" || reason === "allowed-local-scope" || reason === "allowed-pending-dns";
}
