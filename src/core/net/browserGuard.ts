/**
 * Browser guard (Section 25, Phase 1).
 *
 * The dynamic analysis engine loads a page in Playwright. That page can ask the
 * browser for any URL: images, fonts, scripts, fetch calls, WebSockets and
 * service workers. This module checks every such request with the same scope
 * policy.
 *
 * The module does not import Playwright. It takes route contexts with the same
 * shape, so the same code works in the app and in a test.
 */

import { createGuard, type Guard, type GuardCheck, type GuardOptions } from "./guard.ts";

export interface BrowserRequest {
  url(): string;
  /** Playwright returns a string such as "script" or "serviceworker". */
  resourceType?(): string;
  /** Playwright returns an object for a service-worker request. */
  serviceWorker?(): unknown;
}

export interface BrowserRoute {
  request(): BrowserRequest;
  abort(reason?: string): Promise<void> | void;
  continue(): Promise<void> | void;
}

export interface BrowserRouteContext {
  route(pattern: string, handler: (route: BrowserRoute) => void): Promise<void> | void;
}

export interface BrowserWebSocketRoute {
  url(): string;
  close(options?: { code?: number; reason?: string }): Promise<void> | void;
}

export interface BrowserWebSocketRouteContext {
  routeWebSocket(pattern: string, handler: (route: BrowserWebSocketRoute) => void): Promise<void> | void;
}

export interface BlockedSubresource {
  url: string;
  reason: string;
  message: string;
  blockedAt: string;
}

export interface BrowserGuard {
  guard: Guard;
  /** Every blocked subresource. Store with the session evidence. */
  blocked: BlockedSubresource[];
  /** Every allowed check. Large, so keep only in memory during the scan. */
  checks: GuardCheck[];
  /** Attach to a Playwright BrowserContext. */
  install(context: BrowserRouteContext): void;
  /** Attach the WebSocket route to a Playwright BrowserContext. */
  installWebSockets(context: BrowserWebSocketRouteContext): void;
  /** Check one request and answer it. Exported for tests. */
  handle(route: BrowserRoute): Promise<void>;
  /** Check one WebSocket and close it when the policy blocks it. */
  handleWebSocket(route: BrowserWebSocketRoute): Promise<void>;
  /** Abort service-worker traffic, which must not bypass the policy. */
  blockServiceWorkers(context: BrowserRouteContext): void;
}

const ALLOWED_SCHEMES = new Set(["data:", "blob:", "about:"]);
const CHECKED_SCHEMES = new Set(["http:", "https:", "ws:", "wss:"]);

function safeScheme(url: string): string | null {
  try {
    return new URL(url).protocol;
  } catch {
    return null;
  }
}

function checkableUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "ws:") {
      parsed.protocol = "http:";
    } else if (parsed.protocol === "wss:") {
      parsed.protocol = "https:";
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

function isServiceWorkerRequest(request: BrowserRequest): boolean {
  try {
    if (typeof request.serviceWorker === "function" && request.serviceWorker() !== null && request.serviceWorker() !== undefined) {
      return true;
    }
  } catch {
    // A stand-in request may not support this method.
  }
  const type = typeof request.resourceType === "function" ? request.resourceType() : "";
  return type === "serviceworker" || type === "service_worker";
}

export function createBrowserGuard(options: GuardOptions = {}): BrowserGuard {
  const guard = createGuard(options);
  const blocked: BlockedSubresource[] = [];
  const checks: GuardCheck[] = [];

  const record = (url: string, reason: string, message: string, blockedAt: string): void => {
    blocked.push({ url, reason, message, blockedAt });
  };

  const answer = async (route: BrowserRoute): Promise<void> => {
    const url = route.request().url();
    const scheme = safeScheme(url);

    if (scheme === null) {
      record(url, "blocked-invalid-target", "Mapper cannot read this request URL.", new Date().toISOString());
      await route.abort("blockedbyclient");
      return;
    }

    if (ALLOWED_SCHEMES.has(scheme)) {
      await route.continue();
      return;
    }

    if (isServiceWorkerRequest(route.request())) {
      record(
        url,
        "blocked-service-worker",
        "Service-worker traffic does not bypass the scope policy.",
        new Date().toISOString(),
      );
      await route.abort("blockedbyclient");
      return;
    }

    const check = await guard.checkUrl(url);
    checks.push(check);

    if (check.allowed) {
      await route.continue();
      return;
    }

    record(url, check.reason, check.message, check.record.evaluatedAt);

    // Playwright maps this code to net::ERR_BLOCKED_BY_CLIENT.
    await route.abort("blockedbyclient");
  };

  const answerWebSocket = async (route: BrowserWebSocketRoute): Promise<void> => {
    const url = route.url();
    const scheme = safeScheme(url);

    if (scheme === null) {
      record(url, "blocked-invalid-target", "Mapper cannot read this WebSocket URL.", new Date().toISOString());
      await route.close({ code: 1008, reason: "blockedbyclient" });
      return;
    }

    if (ALLOWED_SCHEMES.has(scheme)) {
      return;
    }

    if (!CHECKED_SCHEMES.has(scheme)) {
      record(url, "blocked-unsupported-scheme", "Mapper does not allow this WebSocket scheme.", new Date().toISOString());
      await route.close({ code: 1008, reason: "blockedbyclient" });
      return;
    }

    const check = await guard.checkUrl(checkableUrl(url));
    checks.push(check);

    if (check.allowed) {
      return;
    }

    record(url, check.reason, check.message, check.record.evaluatedAt);
    await route.close({ code: 1008, reason: "blockedbyclient" });
  };

  return {
    guard,
    blocked,
    checks,

    install(context: BrowserRouteContext): void {
      void context.route("**/*", (route) => {
        void answer(route);
      });
    },

    installWebSockets(context: BrowserWebSocketRouteContext): void {
      void context.routeWebSocket("**/*", (route) => {
        void answerWebSocket(route);
      });
    },

    handle: answer,
    handleWebSocket: answerWebSocket,

    blockServiceWorkers(context: BrowserRouteContext): void {
      void context.route("**/*", (route) => {
        if (isServiceWorkerRequest(route.request())) {
          record(
            route.request().url(),
            "blocked-service-worker",
            "Service-worker traffic does not bypass the scope policy.",
            new Date().toISOString(),
          );
          void route.abort("blockedbyclient");
          return;
        }
        void route.continue();
      });
    },
  };
}
