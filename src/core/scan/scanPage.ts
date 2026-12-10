/**
 * One-page scan (Section 25, Phase 7 follow-up).
 *
 * Node uses the guard. The browser uses the scope policy and fetch, but the
 * same shared parser (parseHtml.ts) reads the response in both places.
 */

import type { GuardCheck } from "../net/guard.ts";
import { evaluateTarget, isAllowedReason } from "../scope/policy.ts";
import { parseHtml, type ScannedForm, type ScannedLink, type ScannedResource } from "./parseHtml.ts";

export type { ScannedForm, ScannedLink, ScannedResource } from "./parseHtml.ts";

export interface ScanResult {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  html: string;
  title: string | null;
  links: ScannedLink[];
  resources: ScannedResource[];
  forms: ScannedForm[];
  checks: GuardCheck[];
  error: string | null;
}

export async function scanPage(
  requestedUrl: string,
  options: {
    localScope: boolean;
    localScopeReason?: string | null;
    headers?: Record<string, string>;
    cookies?: Array<{ name: string; value: string }>;
  },
): Promise<ScanResult> {
  if (typeof window !== "undefined") {
    return scanPageInBrowser(requestedUrl, options);
  }
  try {
    const { secureFetch } = await import(/* @vite-ignore */ "../net/guard.ts");
    const result = await secureFetch(requestedUrl, {
      localScope: options.localScope === true,
      localScopeReason: options.localScopeReason ?? null,
      headers: options.headers,
      cookies: options.cookies,
    });

    const parsed = parseHtml(result.body, result.url);

    return {
      requestedUrl,
      finalUrl: result.url,
      status: result.status,
      html: result.body,
      title: parsed.title,
      links: parsed.links,
      resources: parsed.resources,
      forms: parsed.forms,
      checks: result.checks,
      error: null,
    };
  } catch (error) {
    return {
      requestedUrl,
      finalUrl: requestedUrl,
      status: 0,
      html: "",
      title: null,
      links: [],
      resources: [],
      forms: [],
      checks: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function scanPageInBrowser(
  requestedUrl: string,
  options: { localScope: boolean; localScopeReason?: string | null },
): Promise<ScanResult> {
  const decision = evaluateTarget(requestedUrl, {
    localScope: options.localScope === true,
    localScopeReason: options.localScopeReason ?? null,
  });

  if (!isAllowedReason(decision.reason)) {
    return {
      requestedUrl,
      finalUrl: requestedUrl,
      status: 0,
      html: "",
      title: null,
      links: [],
      resources: [],
      forms: [],
      checks: [{ record: decision.record, addresses: [] } as unknown as GuardCheck],
      error: decision.message,
    };
  }

  try {
    const response = await fetch(requestedUrl, { redirect: "follow" });
    const html = await response.text();
    const parsed = parseHtml(html, response.url);

    const check = { record: decision.record, addresses: [] } as unknown as GuardCheck;

    return {
      requestedUrl,
      finalUrl: response.url,
      status: response.status,
      html,
      title: parsed.title,
      links: parsed.links,
      resources: parsed.resources,
      forms: parsed.forms,
      checks: [check],
      error: null,
    };
  } catch (error) {
    const message =
      error instanceof Error && /failed to fetch/i.test(error.message)
        ? "This site did not let the browser read its response. Use the desktop app for a full scan."
        : error instanceof Error
          ? error.message
          : String(error);
    return {
      requestedUrl,
      finalUrl: requestedUrl,
      status: 0,
      html: "",
      title: null,
      links: [],
      resources: [],
      forms: [],
      checks: [{ record: decision.record, addresses: [] } as unknown as GuardCheck],
      error: message,
    };
  }
}

export function scanIndex(): string {
  return "scan";
}
