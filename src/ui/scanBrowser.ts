import { evaluateTarget, isAllowedReason } from "../core/scope/policy.ts";
import { parseHtml, type ScannedForm, type ScannedLink, type ScannedResource } from "../core/scan/parseHtml.ts";

export type { ScannedForm, ScannedLink, ScannedResource } from "../core/scan/parseHtml.ts";

export interface ScanResult {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  html: string;
  title: string | null;
  links: ScannedLink[];
  resources: ScannedResource[];
  forms: ScannedForm[];
  checks: { record: ReturnType<typeof evaluateTarget>["record"]; addresses: string[] }[];
  error: string | null;
}

export interface ScanAuth {
  headers?: Record<string, string>;
  cookies?: Array<{ name: string; value: string }>;
}

export async function runScan(
  requestedUrl: string,
  options: { localScope: boolean; localScopeReason?: string | null; auth?: ScanAuth },
): Promise<ScanResult> {
  const api = (window as unknown as { electronAPI?: { scanPage: (payload: unknown) => Promise<ScanResult> } }).electronAPI;
  if (api !== undefined) {
    return api.scanPage({
      requestedUrl,
      localScope: options.localScope === true,
      localScopeReason: options.localScopeReason ?? null,
      headers: options.auth?.headers,
      cookies: options.auth?.cookies,
    });
  }
  return scanPage(requestedUrl, options);
}

export async function scanPage(
  requestedUrl: string,
  options: { localScope: boolean; localScopeReason?: string | null; auth?: ScanAuth },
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
      checks: [{ record: decision.record, addresses: [] }],
      error: decision.message,
    };
  }

  try {
    const response = await fetch(requestedUrl, {
      redirect: "follow",
      headers: options.auth?.headers,
    });
    const html = await response.text();
    const parsed = parseHtml(html, response.url);
    return {
      requestedUrl,
      finalUrl: response.url,
      status: response.status,
      html,
      title: parsed.title,
      links: parsed.links,
      resources: parsed.resources,
      forms: parsed.forms,
      checks: [{ record: decision.record, addresses: [] }],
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
      checks: [{ record: decision.record, addresses: [] }],
      error: message,
    };
  }
}
