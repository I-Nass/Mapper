import { evaluateTarget, isAllowedReason } from "../core/scope/policy.ts";

export interface RefetchedResource {
  url: string;
  status: number;
  contentType: string | null;
  body: string;
  bytes: number;
}

export interface RefetchResourceRequest {
  url: string;
  localScope: boolean;
  localScopeReason?: string | null;
  headers?: Record<string, string>;
  cookies?: Array<{ name: string; value: string }>;
  maxResponseBytes?: number;
}

export async function refetchResource(request: RefetchResourceRequest): Promise<RefetchedResource> {
  const api = (window as unknown as { electronAPI?: { fetchResource?: (payload: unknown) => Promise<RefetchedResource> } }).electronAPI;
  if (api?.fetchResource) {
    return api.fetchResource(request);
  }
  const decision = evaluateTarget(request.url, { localScope: request.localScope, localScopeReason: request.localScopeReason });
  if (!isAllowedReason(decision.reason)) throw new Error(decision.message);
  const response = await fetch(request.url, { headers: request.headers, redirect: "follow", credentials: "same-origin" });
  const limit = request.maxResponseBytes ?? 5 * 1024 * 1024;
  const reader = response.body?.getReader();
  if (!reader) throw new Error("The browser did not provide a readable response body.");
  const decoder = new TextDecoder();
  let body = "";
  let bytes = 0;
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    bytes += next.value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      throw new Error(`The response is larger than the selected ${limit} byte limit.`);
    }
    body += decoder.decode(next.value, { stream: true });
  }
  body += decoder.decode();
  return { url: response.url || request.url, status: response.status, contentType: response.headers.get("content-type"), body, bytes };
}
