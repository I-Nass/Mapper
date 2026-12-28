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
  // Browser fetch hides cross-origin redirect destinations. Refuse redirects in
  // this fallback rather than following an uninspectable hop; the desktop
  // bridge uses secureFetch, which validates each redirect before requesting it.
  let response: Response;
  try {
    response = await fetch(request.url, { headers: request.headers, redirect: "error", credentials: "same-origin" });
  } catch {
    throw new Error("The browser could not refetch this resource without following an uninspectable redirect. Use the desktop guarded fetch path or review the redirect in a browser.");
  }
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
