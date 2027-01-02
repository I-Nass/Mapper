/**
 * Playwright adapter (Section 7.2 and 25.12, Phase 1).
 *
 * The adapter is guard-agnostic. It loads "playwright" with a dynamic import,
 * so Mapper builds and tests without Playwright installed. A caller that asks
 * for a render gets a typed GuardError when the package is absent.
 */

import { GuardError, type GuardCheck, type GuardOptions } from "./guard.ts";
import { getClientProfile } from "./clientProfiles.ts";
import {
  createBrowserGuard,
  type BlockedSubresource,
  type BrowserRoute,
  type BrowserWebSocketRoute,
} from "./browserGuard.ts";

export interface DynamicPage {
  url(): string;
  content(): Promise<string>;
  screenshot(options: { path?: string; fullPage?: boolean }): Promise<Buffer>;
  goto(url: string, options?: { waitUntil?: "load" | "domcontentloaded" | "networkidle" }): Promise<unknown>;
  fill?(selector: string, value: string): Promise<void>;
  click?(selector: string): Promise<void>;
  waitForLoadState?(state?: "load" | "domcontentloaded" | "networkidle"): Promise<void>;
}

export interface LoginFlowProfile {
  loginUrl: string;
  usernameSelector: string;
  passwordSelector: string;
  submitSelector: string;
  username: string;
  password: string;
}

export interface DynamicContext {
  newPage(): Promise<DynamicPage>;
  route(pattern: string, handler: (route: BrowserRoute) => void): Promise<void> | void;
  routeWebSocket?(pattern: string, handler: (route: BrowserWebSocketRoute) => void): Promise<void> | void;
  addCookies?(cookies: Array<{ name: string; value: string; url?: string; domain?: string; path?: string }>): Promise<void>;
  cookies?(urls?: string | string[]): Promise<Array<{ name: string; value: string; domain?: string }>>;
  close(): Promise<void>;
}

export interface DynamicBrowser {
  newContext(options?: Record<string, unknown>): Promise<DynamicContext>;
  close(): Promise<void>;
}

export interface RenderResult {
  finalUrl: string;
  status: number | null;
  html: string;
  screenshotBase64: string | null;
  blocked: BlockedSubresource[];
  checks: GuardCheck[];
}

interface PlaywrightModule {
  chromium: {
    launch(options?: Record<string, unknown>): Promise<DynamicBrowser>;
  };
}

async function loadPlaywright(): Promise<PlaywrightModule | null> {
  try {
    const moduleName = "playwright";
    const loaded = (await import(/* @vite-ignore */ moduleName)) as unknown;
    if (typeof loaded !== "object" || loaded === null || !("chromium" in loaded)) {
      return null;
    }
    return loaded as PlaywrightModule;
  } catch {
    return null;
  }
}

export async function isPlaywrightAvailable(): Promise<boolean> {
  return (await loadPlaywright()) !== null;
}

function responseStatus(response: unknown): number | null {
  if (typeof response !== "object" || response === null) {
    return null;
  }
  const status = (response as { status?: unknown }).status;
  if (typeof status !== "function") {
    return null;
  }
  const value = (status as () => unknown)();
  return typeof value === "number" ? value : null;
}

export async function renderGuarded(
  url: string,
  options: GuardOptions & { screenshot?: boolean; loginFlow?: LoginFlowProfile; clientProfile?: string } = {},
): Promise<RenderResult> {
  const module = await loadPlaywright();
  if (module === null) {
    throw new GuardError("invalid-configuration", "Playwright is not installed.", { url });
  }

  const browserGuard = createBrowserGuard(options);
  let browser: DynamicBrowser | null = null;
  let context: DynamicContext | null = null;

  try {
    browser = await module.chromium.launch({ headless: true });
    const profile = getClientProfile(options.clientProfile);
    const contextOptions: Record<string, unknown> = { serviceWorkers: "block", ...profile.context, userAgent: options.userAgent ?? profile.userAgent };
    if (options.headers !== undefined && Object.keys(options.headers).length > 0) {
      contextOptions.extraHTTPHeaders = options.headers;
    }
    context = await browser.newContext(contextOptions);

    if (options.cookies !== undefined && options.cookies.length > 0 && typeof context.addCookies === "function") {
      const originUrl = new URL(url);
      await context.addCookies(
        options.cookies.map((cookie) => ({
          name: cookie.name,
          value: cookie.value,
          url: cookie.domain ? undefined : `${originUrl.origin}/`,
          domain: cookie.domain,
          path: cookie.domain ? "/" : undefined,
        })),
      );
    }

    browserGuard.install(context);
    const routeWebSocket = context.routeWebSocket;
    if (typeof routeWebSocket === "function") {
      browserGuard.installWebSockets({
        routeWebSocket: (pattern, handler) => routeWebSocket.call(context, pattern, handler),
      });
    }

    const page = await context.newPage();
    if (
      options.loginFlow !== undefined &&
      typeof page.fill === "function" &&
      typeof page.click === "function"
    ) {
      await page.goto(options.loginFlow.loginUrl, { waitUntil: "domcontentloaded" });
      await page.fill(options.loginFlow.usernameSelector, options.loginFlow.username);
      await page.fill(options.loginFlow.passwordSelector, options.loginFlow.password);
      await page.click(options.loginFlow.submitSelector);
      if (typeof page.waitForLoadState === "function") {
        await page.waitForLoadState("networkidle").catch(() => undefined);
      }
    }
    const response = await page.goto(url, { waitUntil: "domcontentloaded" });
    if (typeof page.waitForLoadState === "function") {
      await Promise.race([
        page.waitForLoadState("networkidle").catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, 4000)),
      ]);
    }
    const html = await page.content();
    const screenshotBase64 = options.screenshot === true
      ? (await page.screenshot({ fullPage: true })).toString("base64")
      : null;

    return {
      finalUrl: page.url(),
      status: responseStatus(response),
      html,
      screenshotBase64,
      blocked: browserGuard.blocked,
      checks: browserGuard.checks,
    };
  } finally {
    if (context !== null) {
      await context.close();
    }
    if (browser !== null) {
      await browser.close();
    }
  }
}

export async function captureInteractiveSession(
  url: string,
  options: GuardOptions = {},
): Promise<{ cookies: Array<{ name: string; value: string }>; finalUrl: string }> {
  const module = await loadPlaywright();
  if (module === null) {
    throw new GuardError("invalid-configuration", "Playwright is not installed.", { url });
  }
  const browserGuard = createBrowserGuard(options);
  const browser = await module.chromium.launch({ headless: false });
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    browserGuard.install(context);
    const page = await context.newPage();
    await page.goto(url, { waitUntil: "domcontentloaded" });
    // Wait up to 90s or until the operator closes the page/browser.
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 90_000);
      const p = page as unknown as { on?: (ev: string, fn: () => void) => void };
      p.on?.("close", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    const cookies = (await context.cookies?.()) ?? [];
    return {
      cookies: cookies.map((c) => ({ name: c.name, value: c.value })),
      finalUrl: page.url(),
    };
  } finally {
    await context.close();
    await browser.close();
  }
}
