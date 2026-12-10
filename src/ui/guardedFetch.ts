import { evaluateTarget, isAllowedReason } from "../core/scope/policy.ts";

interface BrowserScope {
  localScope: boolean;
  localScopeReason: string | null;
}

let currentScope: BrowserScope = { localScope: false, localScopeReason: null };

export function setBrowserScope(session: { localScopeEnabled: boolean; localScopeReason: string | null } | null): void {
  currentScope = {
    localScope: session?.localScopeEnabled === true,
    localScopeReason: session?.localScopeReason ?? null,
  };
}

function allowed(url: string): boolean {
  const decision = evaluateTarget(url, currentScope);
  return isAllowedReason(decision.reason);
}

export function installBrowserGuard(): void {
  if (typeof window === "undefined") {
    return;
  }

  const originalFetch = window.fetch.bind(window);
  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!allowed(url)) {
      throw new Error("Blocked by Mapper browser guard.");
    }
    return originalFetch(input, init);
  }) as typeof window.fetch;

  const OriginalWebSocket = window.WebSocket;
  window.WebSocket = function (url: string | URL, protocols?: string | string[]) {
    if (!allowed(String(url))) {
      throw new Error("Blocked by Mapper browser guard.");
    }
    return new OriginalWebSocket(url, protocols);
  } as unknown as typeof window.WebSocket;
}
