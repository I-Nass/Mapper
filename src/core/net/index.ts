/**
 * Mapper network layer (Section 25, Phase 2).
 *
 *   const result = await secureFetch("https://example.com", { localScope: false });
 *   const guard = createBrowserGuard({ localScope: true, localScopeReason: "..." });
 *   guard.install(browserContext);
 */

export {
  GuardError,
  createGuard,
  createRequestLimiter,
  secureFetch,
  systemResolver,
  type AddressResolver,
  type RequestLimiter,
  type Guard,
  type GuardCheck,
  type GuardErrorCode,
  type GuardOptions,
  type ResolvedAddress,
  type ResolvedGuardOptions,
  type SecureFetchResult,
} from "./guard.ts";

export {
  createBrowserGuard,
  type BlockedSubresource,
  type BrowserGuard,
  type BrowserRequest,
  type BrowserRoute,
  type BrowserRouteContext,
} from "./browserGuard.ts";
