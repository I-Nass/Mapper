/**
 * Playwright adapter (Section 7.2 and 25.12, Phase 1).
 *
 * The adapter is guard-agnostic. It loads "playwright" with a dynamic import,
 * so Mapper builds and tests without Playwright installed. A caller that asks
 * for a render gets a typed GuardError when the package is absent.
 */

import { GuardError, type GuardCheck, type GuardOptions } from "./guard.ts";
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
}

export interface DynamicContext {
  newPage(): Promise<DynamicPage>;
  route(pattern: string, handler: (route: BrowserRoute) => void): Promise<void> | void;
  routeWebSocket?(pattern: string, handler: (route: BrowserWebSocketRoute) => void): Promise<void> | void;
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
  options: GuardOptions & { screenshot?: boolean } = {},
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
    context = await browser.newContext({ serviceWorkers: "block" });

    browserGuard.install(context);
    const routeWebSocket = context.routeWebSocket;
    if (typeof routeWebSocket === "function") {
      browserGuard.installWebSockets({
        routeWebSocket: (pattern, handler) => routeWebSocket.call(context, pattern, handler),
      });
    }

    const page = await context.newPage();
    const response = await page.goto(url, { waitUntil: "domcontentloaded" });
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
