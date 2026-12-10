/**
 * Mapper scope core (Section 25, Phase 1).
 *
 * Usage:
 *   const decision = evaluateTarget("http://192.168.1.10:8080", {
 *     localScope: true,
 *     localScopeReason: "Home lab server, owner authorized.",
 *   });
 *   if (!decision.allowed) throw new Error(decision.message);
 *   storeSessionField(decision.record);
 */

export {
  classifyAddress,
  classifyIPv4,
  classifyIPv6,
  isLocalAddressClass,
  parseIPv4,
  parseIPv6,
  type AddressClass,
} from "./address.ts";

export {
  parseTarget,
  type HostKind,
  type TargetParseError,
  type TargetParseFailure,
  type TargetParseResult,
  type TargetParseSuccess,
  type TargetSpec,
} from "./target.ts";

export {
  SCOPE_POLICY_VERSION,
  evaluateResolvedAddress,
  evaluateTarget,
  isAllowedReason,
  isLocalHostname,
  type PolicyReason,
  type ScopeDecision,
  type ScopeOptions,
  type ScopeRecord,
} from "./policy.ts";
