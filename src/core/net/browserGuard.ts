/**
 * Browser guard (Section 25, Phase 2).
 *
 * The dynamic analysis engine loads a page in Playwright. That page can ask the
 * browser for any URL: images, fonts, scripts and fetch calls. This module
 * checks every such request with the same scope policy.
 *
 * The module does not import Playwright. It takes a route context with the same
 * shape, so the same code works in the app and in a test.
 */

import { createGuard, type Guard, type GuardCheck, type GuardOptions } from "./guard.ts";

export interface BrowserRequest {
  url(): string;
}

export interface BrowserRoute {
  request(): BrowserRequest;
  abort(reason?: string): Promise<void> | void;
  continue(): Promise<void> | void;
}

export interface BrowserRouteContext {
  route(pattern: string, handler: (route: BrowserRoute) => void): Promise<void> | void;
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
  /** Check one request and answer it. Exported for tests. */
  handle(route: BrowserRoute): Promise<void>;
}

const ALLOWED_SCHEMES = new Set(["data:", "blob:", "about:"]);

export function createBrowserGuard(options: GuardOptions = {}): BrowserGuard {
  const guard = createGuard(options);
  const blocked: BlockedSubresource[] = [];
  const checks: GuardCheck[] = [];

  const answer = async (route: BrowserRoute): Promise<void> => {
    const url = route.request().url();

    let scheme = "";
    try {
      scheme = new URL(url).protocol;
    } catch {
      await route.abort("blockedbyclient");
      return;
    }

    if (ALLOWED_SCHEMES.has(scheme)) {
      await route.continue();
      return;
    }

    const check = await guard.checkUrl(url);
    checks.push(check);

    if (check.allowed) {
      await route.continue();
      return;
    }

    blocked.push({
      url,
      reason: check.reason,
      message: check.message,
      blockedAt: check.record.evaluatedAt,
    });

    // Playwright maps this code to net::ERR_BLOCKED_BY_CLIENT.
    await route.abort("blockedbyclient");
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

    handle: answer,
  };
}
